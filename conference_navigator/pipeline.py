"""Compose immutable source facts and independently regenerated AI artifacts.

No user-state file is accepted or rewritten by this module.
"""
import copy
import hashlib
import json

from .validate import minute, validate
from .contracts import contract


ARTIFACTS = ('topicMap', 'interest', 'recommendations', 'schedule')


def artifact_digest(data):
    raw = json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(raw.encode()).hexdigest()


def conference_digest(data):
    official = copy.deepcopy(data)
    official.pop('analysis', None)
    # Raster images are derived packaging assets; page/source identity is stable.
    for asset in official.get('assets', []):
        asset.pop('image', None)
    raw = json.dumps(official, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(raw.encode()).hexdigest()


def validate_official(data, allow_unverified=False):
    shape_errors = contract('conference', data)
    if shape_errors:
        return shape_errors, []
    errors, warnings = validate(data, allow_unverified=allow_unverified)
    for key in ('profile', 'goals'):
        if key in data.get('conference', {}):
            errors.append('Official conference data must not contain user ' + key)
    for talk in data.get('talks', []):
        for key in ('recommendation', 'focus', 'question', 'tier'):
            if key in talk:
                errors.append('Official talk must not contain AI/user field ' + key)
    if 'analysis' in data:
        errors.append('Official input must not already contain an analysis bundle')
    return errors, warnings


def compose(official, artifacts, *, preview=False, allow_unverified=False):
    errors, warnings = validate_official(official, allow_unverified)
    if errors:
        raise ValueError('\n'.join(errors))
    digest = conference_digest(official)
    cid = official['conference']['id']
    talks = {t['id']: t for t in official['talks']}
    rooms = {r['id'] for r in official['rooms']}
    dates = official['conference']['dates']
    layer = {}
    for kind in ARTIFACTS:
        obj = artifacts.get(kind)
        if obj is None:
            (warnings if preview else errors).append('Missing phase artifact: ' + kind)
            continue
        schema_name = {'topicMap': 'topic_map', 'interest': 'interest', 'recommendations': 'recommendations', 'schedule': 'schedule'}[kind]
        shape_errors = contract(schema_name, obj)
        if shape_errors:
            errors += [kind + ': ' + e for e in shape_errors]; continue
        if obj.get('schemaVersion') != 1 or obj.get('kind') != kind or obj.get('conferenceId') != cid:
            errors.append(kind + ': wrong version, kind, or conference identity')
        if obj.get('conferenceDigest') != digest:
            errors.append(kind + ': stale source digest; review against the current official data')
        if obj.get('dataClass') != official['dataClass']:
            errors.append(kind + ': dataClass mismatch')
        layer[kind] = copy.deepcopy(obj)
    interest = layer.get('interest', {})
    recs = layer.get('recommendations', {})
    schedule = layer.get('schedule', {})
    if recs and (not interest or recs.get('interestDigest') != artifact_digest(interest)):
        errors.append('recommendations: stale/missing interest input')
    if schedule and (not recs or not interest or schedule.get('recommendationsDigest') != artifact_digest(recs) or schedule.get('interestDigest') != artifact_digest(interest)):
        errors.append('schedule: stale/missing interest or recommendations input')
    for kind, obj, key in [('interest', interest, 'confirmed'), ('recommendations', recs, 'reviewed'), ('schedule', schedule, 'confirmed')]:
        if obj and obj.get(key) is not True:
            (warnings if preview else errors).append(kind + ': user confirmation/review is required')
    for topic in layer.get('topicMap', {}).get('topics', []):
        if any(pid not in talks for pid in topic.get('presentationIds', [])):
            errors.append('topicMap: unknown presentation reference')
    seen_recs = set()
    for rec in recs.get('items', []):
        pid = rec.get('presentationId')
        if pid not in talks or pid in seen_recs:
            errors.append('recommendations: unknown/duplicate presentation reference')
        seen_recs.add(pid)
        reasons = rec.get('reasons')
        if not isinstance(reasons, dict) or not any(isinstance(reasons.get(k), str) and reasons[k].strip() for k in ('direct', 'method', 'career')):
            errors.append('recommendations: require an explicit direct/method/career reason')
        score = rec.get('score')
        if score is not None and (type(score) not in (int, float) or not 0 <= score <= 1):
            errors.append('recommendations: score is a subjective 0–1 value, not a probability')
        if type(rec.get('recommended')) is not bool:
            errors.append('recommendations: recommended must be boolean')
    prep_seen = set()
    for card in recs.get('preparationCards', []):
        pid = card['presentationId']
        if pid not in talks or pid in prep_seen:
            errors.append('preparationCards: unknown/duplicate presentation reference')
        prep_seen.add(pid)
    people_seen = set()
    for person in recs.get('networking', {}).get('people', []):
        if person['id'] in people_seen or any(pid not in talks for pid in person['presentationIds']):
            errors.append('networking: duplicate person or unknown presentation reference')
        people_seen.add(person['id'])
    for kind in ('flexibleBlocks', 'supplementaryEvents'):
        for block in schedule.get(kind, []):
            a, b = minute(block['start']), minute(block.get('end'))
            if block['date'] not in dates or a is None or (b is not None and b <= a):
                errors.append('schedule: invalid supplementary date/time')
            ids = block.get('priorityIds', []) + block.get('additionalIds', [])
            if len(ids) != len(set(ids)) or any(pid not in talks or talks[pid]['date'] != block['date'] for pid in ids):
                errors.append('schedule: unknown/duplicate or wrong-date flexible presentation')
    if any(item['presentationId'] not in talks for item in schedule.get('alternatives', [])):
        errors.append('schedule: unknown alternative presentation')
    slots = []
    scheduled = set()
    for item in schedule.get('items', []):
        pid = item.get('presentationId')
        if item.get('kind') == 'talk':
            if pid not in talks or pid in scheduled:
                errors.append('schedule: unknown/duplicate talk'); continue
            talk = talks[pid]; scheduled.add(pid)
            start, end = item.get('start', talk['start']), item.get('end', talk.get('end'))
            date, room = talk['date'], talk['roomId']
            partial = start != talk['start'] or end != talk.get('end')
            if partial and not interest.get('allowPartialAttendance', False):
                errors.append('schedule: partial attendance needs explicit user permission')
            lo, hi = minute(talk['start']), minute(talk.get('end'))
            if minute(start) is not None and lo is not None and minute(start) < lo:
                errors.append('schedule: attendance starts before the talk')
            if minute(end) is not None and hi is not None and minute(end) > hi:
                errors.append('schedule: attendance ends after the talk')
            if talk.get('kind') in ('cancelled', 'break'):
                errors.append('schedule: cannot attend a cancelled talk or break as a talk')
        elif item.get('kind') == 'fixed':
            date, room, start, end = (item.get(k) for k in ('date', 'roomId', 'start', 'end'))
            for member in item.get('presentationIds', []):
                talk = talks.get(member)
                if (not talk or member in scheduled or talk['date'] != date
                        or talk['roomId'] != room
                        or talk.get('source', {}).get('timeScope') != 'session_start_only'):
                    errors.append('schedule: invalid/duplicate session-only presentation')
                    continue
                session = next((s for s in official['sessions'] if s['id'] == talk['sessionId']), {})
                if session.get('start') != start or session.get('end') != end:
                    errors.append('schedule: session-only window must match the official session')
                scheduled.add(member)
        else:
            errors.append('schedule: kind must be talk or fixed'); continue
        a, b = minute(start), minute(end)
        if date not in dates or room not in rooms or a is None or b is None or b <= a:
            errors.append('schedule: invalid date/room/time'); continue
        slots.append({'date': date, 'roomId': room, 'start': a, 'end': b})
    for i, a in enumerate(slots):
        for b in slots[i+1:]:
            if a['date'] == b['date'] and min(a['end'], b['end']) > max(a['start'], b['start']):
                errors.append('schedule: overlapping attendance/fixed commitments')
    must = interest.get('mustAttend', [])
    if any(pid not in talks for pid in must):
        errors.append('interest: unknown mustAttend reference')
    if not set(must).issubset(scheduled):
        (warnings if preview else errors).append('schedule: missing mustAttend item')
    for constraint in interest.get('fixedCommitments', []):
        matches = [item for item in schedule.get('items', []) if item.get('kind') == 'fixed' and item.get('constraintId') == constraint['id']]
        if len(matches) != 1 or any(matches[0].get(k) != constraint[k] for k in ('date', 'start', 'end', 'roomId')):
            (warnings if preview else errors).append('schedule: a fixed user commitment is missing/changed')
    travel = {}
    for edge in schedule.get('travelTimes', []):
        a, b, cost = edge.get('from'), edge.get('to'), edge.get('minutes')
        if a not in rooms or b not in rooms or type(cost) is not int or cost < 0 or not isinstance(edge.get('basis'), str) or not edge['basis'].strip():
            errors.append('schedule: invalid travel estimate or missing basis'); continue
        travel[(a, b)] = cost
    ordered = sorted(slots, key=lambda s: (s['date'], s['start']))
    for a, b in zip(ordered, ordered[1:]):
        if a['date'] != b['date'] or a['roomId'] == b['roomId']:
            continue
        needed = travel.get((a['roomId'], b['roomId']))
        if needed is None:
            (warnings if preview else errors).append('schedule: unknown travel time; do not claim feasible')
        elif b['start'] - a['end'] < needed:
            errors.append('schedule: insufficient travel time')
    if errors:
        raise ValueError('\n'.join(errors))
    bundle = copy.deepcopy(official)
    bundle['analysis'] = {**layer, 'conferenceDigest': digest, 'preview': preview, 'warnings': warnings}
    return bundle


def expanded_program(data, *, allow_unverified=False):
    """Validate late official listings separately from previously reviewed plans."""
    if 'programAdditions' not in data:
        return data
    base = dict(data)
    extra = base.pop('programAdditions')
    if not isinstance(extra, dict) or extra.get('conferenceDigest') != conference_digest(base):
        raise ValueError('programAdditions: official source mismatch')
    if extra.keys() - {'conferenceDigest', 'rooms', 'sessions', 'talks'}:
        raise ValueError('programAdditions: only official program records can be added')
    for key in ('rooms', 'sessions', 'talks'):
        records = extra.get(key, [])
        if not isinstance(records, list):
            raise ValueError('programAdditions: expected a list of ' + key)
        base[key] = base[key] + records
    if 'expectedTalkCount' in base['conference']:
        base['conference'] = dict(base['conference'], expectedTalkCount=base['conference']['expectedTalkCount'] + len(extra.get('talks', [])))
    errors, _ = validate_official({k: v for k, v in base.items() if k != 'analysis'}, allow_unverified)
    if errors:
        raise ValueError('\n'.join(errors))
    return base


def validate_bundle(data, *, allow_unverified=True):
    """Re-check the reviewed inputs and return the validated presentation catalogue."""
    analysis = data.get('analysis')
    if not isinstance(analysis, dict):
        if 'programAdditions' in data:
            raise ValueError('Program additions require a composed bundle')
        return data
    official = copy.deepcopy(data); official.pop('analysis'); official.pop('programAdditions', None)
    compose(official, {k: analysis.get(k) for k in ARTIFACTS}, preview=analysis.get('preview') is True, allow_unverified=True)
    return expanded_program(data, allow_unverified=allow_unverified)
