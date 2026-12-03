"""Validate normalized data before it is embedded in the offline HTML."""
from datetime import date
from pathlib import PurePosixPath
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import re

ID = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$')


def minute(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{2}:\d{2}', value):
        return None
    h, m = map(int, value.split(':'))
    return h * 60 + m if h < 24 and m < 60 else None


def validate(data, *, allow_unverified=False):
    errors, warnings = [], []

    def require(ok, message):
        if not ok:
            errors.append(message)

    if not isinstance(data, dict):
        return ['Root must be an object'], []
    require(data.get('schemaVersion') == 1, 'schemaVersion must be 1')
    require(data.get('dataClass') in ('synthetic', 'private'), 'dataClass must be synthetic or private')
    conf = data.get('conference')
    if not isinstance(conf, dict):
        return errors + ['conference must be an object'], warnings
    require(isinstance(conf.get('id'), str) and bool(ID.fullmatch(conf['id'])), 'conference.id must be a stable ASCII identifier')
    require(isinstance(conf.get('name'), str) and bool(conf['name'].strip()), 'conference.name is required')
    try:
        ZoneInfo(conf.get('timezone', ''))
    except ZoneInfoNotFoundError:
        try:
            ZoneInfo('Etc/UTC')
        except ZoneInfoNotFoundError:
            errors.append('IANA timezone data is unavailable. Install it with python -m pip install tzdata')
        else:
            errors.append('conference.timezone must be an IANA timezone')
    except (ValueError, TypeError):
        errors.append('conference.timezone must be an IANA timezone')
    dates = conf.get('dates', [])
    require(isinstance(dates, list) and bool(dates), 'conference.dates is required')
    if not isinstance(dates, list):
        dates = []
    for value in dates:
        try:
            require(date.fromisoformat(value).isoformat() == value, 'Date must be ISO format')
        except (ValueError, TypeError):
            errors.append('Invalid conference date')
    require(len(set(map(str, dates))) == len(dates), 'Duplicate conference dates')
    filename = conf.get('pdfFilename', '')
    require(isinstance(filename, str) and bool(filename) and filename == PurePosixPath(filename).name and '\\' not in filename and ':' not in filename and filename.lower().endswith('.pdf'), 'pdfFilename must be a basename ending in .pdf')
    pages = conf.get('pdfPages')
    require(type(pages) is int and pages > 0, 'conference.pdfPages must be a positive integer')
    pages = pages if type(pages) is int and pages > 0 else 0
    if data.get('dataClass') == 'private':
        require(isinstance(conf.get('sourceSha256'), str) and bool(re.fullmatch(r'[0-9a-f]{64}', conf['sourceSha256'])), 'Private data requires conference.sourceSha256 from prepare manifest')
    for key in ('profile',):
        require(isinstance(conf.get(key, ''), str), 'conference.' + key + ' must be a string')
    require(isinstance(conf.get('goals', []), list) and all(isinstance(g, str) for g in conf.get('goals', [])), 'conference.goals must contain strings')
    buckets = {}
    for collection in ('rooms', 'sessions', 'talks', 'assets'):
        records = data.get(collection, [])
        require(isinstance(records, list), collection + ' must be a list')
        buckets[collection] = {}
        if not isinstance(records, list):
            continue
        for record in records:
            if not isinstance(record, dict):
                errors.append(collection + ' contains a non-object'); continue
            rid = record.get('id', '')
            require(isinstance(rid, str) and bool(ID.fullmatch(rid)), collection + ': invalid ID')
            if not isinstance(rid, str):
                continue
            require(rid not in buckets[collection], collection + ': duplicate ID ' + rid)
            buckets[collection][rid] = record
    rooms, sessions, talks, assets = (buckets[k] for k in ('rooms', 'sessions', 'talks', 'assets'))
    require(bool(talks), 'At least one talk is required')
    expected = conf.get('expectedTalkCount')
    if expected is not None:
        require(type(expected) is int and expected == len(talks), 'expectedTalkCount does not match unique talks')

    def source(row, label, *, verified=False):
        s = row.get('source', {})
        if not isinstance(s, dict):
            errors.append(label + ': source must be an object'); return
        require(type(s.get('pdfPage')) is int and 1 <= s['pdfPage'] <= pages, label + ': PDF page outside source PDF')
        if verified:
            status = s.get('status')
            require(status in ('verified', 'needs_review', 'inferred'), label + ': invalid source.status')
            if status != 'verified':
                message = label + ': unverified source/time (' + str(status) + ')'
                (warnings if allow_unverified else errors).append(message)
        if s.get('programPdfPage') is not None:
            require(type(s['programPdfPage']) is int and 1 <= s['programPdfPage'] <= pages, label + ': invalid programPdfPage')

    for rid, room in rooms.items():
        require(isinstance(room.get('label'), str), rid + ': room.label must be a string')
        if room.get('mapId'):
            require(room['mapId'] in assets, rid + ': unknown mapId')
    for sid, session in sessions.items():
        require(isinstance(session.get('title'), str), sid + ': title must be a string')
        require(session.get('date') in dates, sid + ': date outside conference')
        require(isinstance(session.get('roomId'), str) and session['roomId'] in rooms, sid + ': unknown room')
        require(minute(session.get('start')) is not None, sid + ': invalid start')
        if session.get('end'):
            require(minute(session['end']) is not None and minute(session['end']) > (minute(session.get('start')) or 0), sid + ': invalid end')
        source(session, sid)
    for tid, talk in talks.items():
        require(isinstance(talk.get('title'), str) and bool(talk['title'].strip()), tid + ': title required')
        require(talk.get('date') in dates, tid + ': date outside conference')
        require(isinstance(talk.get('roomId'), str) and talk['roomId'] in rooms, tid + ': unknown room')
        require(isinstance(talk.get('sessionId'), str) and talk['sessionId'] in sessions, tid + ': unknown session')
        sess = sessions.get(talk.get('sessionId'), {}) if isinstance(talk.get('sessionId'), str) else {}
        require(not sess or (sess.get('date') == talk.get('date') and sess.get('roomId') == talk.get('roomId')), tid + ': session date/room mismatch')
        begin, finish = minute(talk.get('start')), minute(talk.get('end'))
        require(begin is not None, tid + ': invalid start')
        if talk.get('end'):
            require(finish is not None and begin is not None and finish > begin, tid + ': end must be after start')
        elif isinstance(talk.get('source'), dict) and talk['source'].get('status') == 'verified':
            errors.append(tid + ': a missing end time must be marked needs_review')
        if begin is not None and sess:
            lower, upper = minute(sess.get('start')), minute(sess.get('end'))
            require(lower is None or begin >= lower, tid + ': starts before session')
            require(upper is None or begin < upper, tid + ': starts after session')
            require(upper is None or finish is None or finish <= upper, tid + ': ends after session')
        require(talk.get('kind', 'talk') in ('talk', 'lunch', 'break', 'cancelled'), tid + ': invalid kind')
        authors = talk.get('authors', [])
        require(isinstance(authors, list), tid + ': authors must be a list')
        for a in authors if isinstance(authors, list) else []:
            require(isinstance(a, dict) and isinstance(a.get('name'), str) and isinstance(a.get('affiliation', ''), str) and type(a.get('presenting', False)) is bool, tid + ': invalid author')
        for field in ('abstract', 'focus', 'question'):
            require(isinstance(talk.get(field, ''), str), tid + ': ' + field + ' must be a string')
        require(talk.get('tier', 'B') in ('S', 'A', 'B', 'C'), tid + ': invalid tier')
        rec = talk.get('recommendation', {})
        require(isinstance(rec, dict), tid + ': recommendation must be an object')
        if isinstance(rec, dict):
            for key in ('attention', 'planned'):
                require(type(rec.get(key, False)) is bool, tid + ': recommendation.' + key + ' must be boolean')
            scores = rec.get('scores', {})
            require(isinstance(scores, dict), tid + ': scores must be an object')
            for value in scores.values() if isinstance(scores, dict) else []:
                require(type(value) is int and 0 <= value <= 5, tid + ': scores must be integers 0–5')
        source(talk, tid, verified=True)
    for aid, asset in assets.items():
        require(asset.get('kind') in ('map', 'timetable'), aid + ': invalid asset kind')
        require(isinstance(asset.get('label'), str), aid + ': asset label required')
        source(asset, aid)
        if asset.get('image'):
            require(isinstance(asset['image'], str) and bool(re.fullmatch(r'data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+', asset['image'])), aid + ': images must be embedded local raster data')
    return errors, warnings
