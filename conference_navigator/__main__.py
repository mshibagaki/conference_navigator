"""Run from the repository: python -m conference_navigator --help."""
import argparse
import base64
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

from .validate import validate
from .pipeline import compose, validate_bundle, artifact_digest, conference_digest, expanded_program

ROOT = Path(__file__).resolve().parent.parent


def private_path(value):
    path = Path(value).expanduser().resolve()
    if path == ROOT or ROOT in path.parents:
        raise ValueError('Private workspace/output must be OUTSIDE the repository')
    return path


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def prepare(args):
    workspace = private_path(args.workspace)
    pdf = Path(args.pdf).expanduser().resolve()
    if not pdf.is_file() or pdf.suffix.lower() != '.pdf':
        raise ValueError('Supply a local PDF file')
    for tool in ('pdfinfo', 'pdftotext'):
        if not shutil.which(tool):
            raise ValueError('Install Poppler first: missing ' + tool)
    workspace.mkdir(parents=True, exist_ok=True)
    if (workspace / 'manifest.json').exists():
        raise ValueError('Workspace already initialized; use a new directory to preserve the existing extraction')
    source_dir, pages_dir = workspace / 'sources', workspace / 'extracted'
    source_dir.mkdir(exist_ok=True); pages_dir.mkdir(exist_ok=True)
    target = source_dir / 'abstracts.pdf'
    if target.exists():
        raise ValueError('Existing source file; choose a fresh workspace')
    shutil.copyfile(pdf, target)
    info = subprocess.run(['pdfinfo', str(target)], check=True, capture_output=True, text=True).stdout
    page_line = next((line for line in info.splitlines() if line.startswith('Pages:')), None)
    if not page_line:
        raise ValueError('Could not determine PDF physical page count')
    count = int(page_line.split(':', 1)[1].strip())
    raw_path = pages_dir / 'all-layout.txt'
    subprocess.run(['pdftotext', '-enc', 'UTF-8', '-layout', str(target), str(raw_path)], check=True, capture_output=True)
    text = raw_path.read_text(encoding='utf-8')
    pages = text.split('\f')
    if pages and not pages[-1].strip():
        pages.pop()
    if len(pages) != count:
        raise ValueError('Extracted page boundaries do not match PDF page count; inspect PDF before continuing')
    page_index = []
    for number, body in enumerate(pages, 1):
        (pages_dir / f'page-{number:04d}.txt').write_text(body, encoding='utf-8')
        page_index.append({'pdfPage': number, 'characters': len(body.strip()), 'needsOCR': len(body.strip()) < 40})
    manifest = {'format': 'conference-navigator-workspace', 'version': 1, 'source': {'file': 'sources/abstracts.pdf', 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'pages': count}, 'stage': 'extracted', 'pageIndex': page_index}
    dump(workspace / 'manifest.json', manifest)
    (workspace / 'START_HERE.md').write_text('''# 個人作業フォルダ（公開・コミット禁止）

リポジトリの CODEX_START_HERE.md と AGENTS.md に従ってください。
まず extracted/page-*.txt を確認し、公式情報だけのconference.jsonを作ります。
次に俯瞰・関心確認・推薦確認・予定確定を順に行い、composeで束ねてからbuildします。
PDFの印刷ページとPDFの物理ページを区別してください。
未抽出・不確かな時刻や著者を推測で埋めないでください。
関心分野が未指定の場合は仮の候補を明記し、聴講予定を勝手に確定しません。
関心・候補・予定の確認を勝手に済ませず、最後にcompose → build → 出典・機能確認を行います。
このフォルダ全体と生成HTML・メモJSONを公開リポジトリに入れないでください。
''', encoding='utf-8')
    print(f'Prepared {count} physical pages in the private workspace.')
    print(f'OCR/review candidates: {sum(p["needsOCR"] for p in page_index)}')
    print('Next: read CODEX_START_HERE.md; follow the phase prompts; create official facts and separate AI artifacts.')


def apply_title_translations(data, path):
    """Apply optional display titles after validating the original source data."""
    if not path.is_file():
        return
    if data['dataClass'] == 'private':
        private_path(path)
    overlay = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(overlay, dict) or overlay.get('conferenceId') != data['conference']['id']:
        raise ValueError('Title translations belong to a different conference')
    titles = overlay.get('titles')
    by_id = {t['id']: t for t in data['talks']}
    if not isinstance(titles, dict) or titles.keys() - by_id.keys():
        raise ValueError('Invalid title translations or unknown presentation ID')
    for talk_id, entry in titles.items():
        talk = by_id[talk_id]
        if not isinstance(entry, dict) or entry.get('original') != talk['title']:
            raise ValueError('Original title changed; review translation before building')
        translation = entry.get('titleJa')
        if not isinstance(translation, str) or not translation.strip():
            raise ValueError('Missing Japanese title')
        talk['titleOriginal'] = talk['title']
        talk['titleJa'] = translation
        talk['titleJaSource'] = entry.get('method', '')
        talk['title'] += ' / ' + translation


def read_poster_review(path, data):
    review = json.loads(private_path(path).read_text(encoding='utf-8'))
    if not isinstance(review, dict) or review.get('conferenceId') != data['conference']['id']:
        raise ValueError('Poster review: conference ID mismatch')
    weights = review.get('scoreWeights', [30, 25, 20, 15, 10])
    if (not isinstance(weights, list) or len(weights) != 5
            or any(type(weight) is not int or weight < 0 for weight in weights) or sum(weights) != 100):
        raise ValueError('Poster review: expected five nonnegative score weights summing to 100')
    sessions = {s['id']: s for s in data['sessions']}
    def is_poster(talk):
        if talk.get('kind', 'talk') != 'talk':
            return False
        if talk.get('presentationType'):
            return talk['presentationType'] == 'poster'
        return 'poster' in (talk.get('format'), sessions[talk['sessionId']].get('format'))

    posters = {t['id']: t for t in data['talks'] if is_poster(t)}
    rows, rankings, blocks = (review.get(key) for key in ('rows', 'rankings', 'blocks'))
    if not all(isinstance(value, list) and all(isinstance(item, dict) for item in value)
               for value in (rows, rankings, blocks)):
        raise ValueError('Poster review: rows, rankings and blocks must be lists of records')
    ids = set()
    for row in rows:
        key = row.get('presentationId')
        scores = row.get('scores')
        if not isinstance(key, str) or key not in posters or key in ids:
            raise ValueError('Poster review: unknown or duplicate poster')
        tags = row.get('tags', [])
        if not isinstance(tags, list) or any(not isinstance(tag, str) for tag in tags):
            raise ValueError('Poster review: tags must be a list of strings')
        if not isinstance(scores, list) or len(scores) != 5 or any(
            type(score) is not int or not 0 <= score <= maximum
            for score, maximum in zip(scores, (30, 25, 20, 15, 10))
        ):
            raise ValueError('Poster review: invalid component scores')
        ids.add(key)

    def check_ids(keys, allowed):
        if (not isinstance(keys, list) or not all(isinstance(key, str) for key in keys)
                or len(keys) != len(set(keys)) or not set(keys) <= allowed):
            raise ValueError('Poster review: invalid poster references')

    for ranking in rankings:
        check_ids(ranking.get('ids'), ids)
    used_sessions = set()
    for block in blocks:
        key = block.get('sessionId')
        session = sessions.get(key) if isinstance(key, str) else None
        if not session or key in used_sessions:
            raise ValueError('Poster review: unknown or duplicate session')
        used_sessions.add(key)
        eligible = {pid for pid in ids if posters[pid]['sessionId'] == key}
        check_ids(block.get('priorityIds'), eligible)
        check_ids(block.get('alternativeIds'), eligible)
        visits = block.get('visits')
        if not isinstance(visits, list) or not all(isinstance(visit, dict) for visit in visits):
            raise ValueError('Poster review: visits must be a list')
        check_ids([v.get('presentationId') for v in visits], eligible)
        previous_end = session['start']
        for visit in visits:
            start, end = visit.get('start', ''), visit.get('end', '')
            if not all(isinstance(time, str) and re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', time) for time in (start, end)):
                raise ValueError('Poster review: malformed visit time')
            if not session.get('end') or not previous_end <= start < end <= session['end']:
                raise ValueError('Poster review: overlapping or out-of-session visit')
            previous_end = end
        fixed = block.get('fixedPresentationId')
        if fixed and (not isinstance(fixed, str) or visits or fixed not in posters or posters[fixed]['sessionId'] != key):
            raise ValueError('Poster review: invalid fixed presentation')
    return review


def build(args):
    data_path = Path(args.data).expanduser().resolve()
    data = json.loads(data_path.read_text(encoding='utf-8'))
    data = validate_bundle(data, allow_unverified=args.allow_unverified)
    errors, warnings = validate(data, allow_unverified=args.allow_unverified)
    if data.get('analysis', {}).get('preview'):
        warnings.append('Preview: interests/recommendations/schedule are not all user-confirmed')
    if errors:
        raise ValueError('\n'.join(errors))
    if data['dataClass'] == 'private':
        private_path(data_path)
    output = private_path(args.output)
    if output.exists() and not args.force:
        raise ValueError('Output already exists; choose another filename or use --force')
    conf = data['conference']
    pdf = Path(args.pdf).expanduser().resolve() if args.pdf else None
    if pdf and not pdf.is_file():
        raise ValueError('PDF not found')
    if data['dataClass'] == 'private' and pdf is None:
        raise ValueError('Private build requires --pdf for page-count/source verification')
    if pdf:
        if not shutil.which('pdfinfo'):
            raise ValueError('Install Poppler: pdfinfo required for source verification')
        info = subprocess.run(['pdfinfo', str(pdf)], check=True, text=True, capture_output=True).stdout
        count = int(next(line for line in info.splitlines() if line.startswith('Pages:')).split(':', 1)[1])
        if count != conf['pdfPages']:
            raise ValueError('PDF page count does not match conference.pdfPages')
        digest = hashlib.sha256(pdf.read_bytes()).hexdigest()
        if data['dataClass'] == 'private' and digest != conf['sourceSha256']:
            raise ValueError('PDF SHA does not match the normalized data source')
        target = output.parent / conf['pdfFilename']
        if target.resolve() != pdf.resolve() and target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise ValueError('A different PDF already exists beside the output. Choose another output directory')
    apply_title_translations(data, data_path.with_name('presentation_titles.ja.json'))
    if args.poster_review:
        data['posterReview'] = read_poster_review(args.poster_review, data)
    if args.render_assets and not pdf:
        raise ValueError('--render-assets requires --pdf')
    if args.render_assets:
        if not shutil.which('pdftoppm'):
            raise ValueError('Install Poppler: pdftoppm required for assets')
        assets_dir = output.parent / 'assets'
        assets_dir.mkdir(parents=True, exist_ok=True)
        for asset in data.get('assets', []):
            page, prefix = asset['source']['pdfPage'], assets_dir / asset['id']
            subprocess.run(['pdftoppm', '-f', str(page), '-l', str(page), '-scale-to', '1600', '-singlefile', '-png', str(pdf), str(prefix)], check=True, capture_output=True)
            asset['image'] = 'data:image/png;base64,' + base64.b64encode(Path(str(prefix) + '.png').read_bytes()).decode('ascii')
    # Visible build time lets a user tell a stale copy (e.g. an offline phone copy) from the current one.
    data['build'] = {'builtAt': datetime.now().astimezone().isoformat(timespec='minutes')}
    embedded = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('&', '\\u0026').replace('<', '\\u003c').replace('>', '\\u003e')
    html = (ROOT / 'web/index.html').read_text(encoding='utf-8')
    replacements = {'/* CN_CSS */': (ROOT/'web/app.css').read_text(encoding='utf-8'), '/* CN_DATA */': embedded, '/* CN_CORE */': (ROOT/'web/core.js').read_text(encoding='utf-8'), '/* CN_QR */': (ROOT/'web/qr.js').read_text(encoding='utf-8'), '/* CN_APP */': (ROOT/'web/app.js').read_text(encoding='utf-8')}
    for marker, value in replacements.items():
        if html.count(marker) != 1:
            raise ValueError('Template marker missing or duplicated: ' + marker)
        html = html.replace(marker, value)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(html, encoding='utf-8')
    if pdf:
        target = output.parent / conf['pdfFilename']
        if target.resolve() != pdf.resolve():
            if target.exists() and hashlib.sha256(target.read_bytes()).digest() != hashlib.sha256(pdf.read_bytes()).digest():
                raise ValueError('A different PDF already exists beside the output. Choose another output directory')
            if not target.exists():
                shutil.copyfile(pdf, target)
    report = {'format': 'conference-navigator-build-report', 'schemaVersion': 1, 'conferenceId': conf['id'], 'talkCount': len(data['talks']), 'sourcePdfPages': conf['pdfPages'], 'sourceSha256': hashlib.sha256(pdf.read_bytes()).hexdigest() if pdf else None, 'warnings': warnings, 'htmlSha256': hashlib.sha256(output.read_bytes()).hexdigest(), 'privateOutput': True}
    dump(output.with_suffix('.build-report.json'), report)
    print('Built offline HTML. Source PDF copied beside it when provided.')
    if args.versioned_copy:
        # A new file name per build defeats apps that reopen an old handed-over copy (e.g. mobile "open in").
        stamp = data['build']['builtAt'][:16].replace('-', '').replace(':', '').replace('T', '-')
        copy = output.with_name(f'{output.stem}-{stamp}{output.suffix}')
        copy.write_text(html, encoding='utf-8')
        print('Versioned copy: ' + copy.name)
        older = sorted(x.name for x in output.parent.glob(output.stem + '-' + '[0-9]' * 8 + '-' + '[0-9]' * 4 + output.suffix) if x != copy)
        if older:
            print('Older versioned copies (not deleted): ' + ', '.join(older))
    print(f'Talks: {len(data["talks"])}; warnings: {len(warnings)}')
    for warning in warnings:
        print('REVIEW: ' + warning)


def main():
    parser = argparse.ArgumentParser(description='Local-only PDF preparation and offline app builder')
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('prepare', help='Copy and extract PDF to an external private workspace')
    p.add_argument('--pdf', required=True); p.add_argument('--workspace', required=True); p.set_defaults(run=prepare)
    p = sub.add_parser('validate', help='Validate AI-normalized conference JSON')
    p.add_argument('--data', required=True); p.add_argument('--allow-unverified', action='store_true')
    def validate_command(a):
        data = json.loads(Path(a.data).read_text(encoding='utf-8'))
        errors, warnings = validate(validate_bundle(data, allow_unverified=a.allow_unverified), allow_unverified=a.allow_unverified)
        for error in errors:
            print('ERROR: ' + error)
        for warning in warnings:
            print('REVIEW: ' + warning)
        if errors:
            raise ValueError(f'Validation failed: {len(errors)} errors')
        print('Validation passed.')
    p.set_defaults(run=validate_command)
    p = sub.add_parser('fingerprint', help='Print canonical input digest without disclosing its contents')
    p.add_argument('--data', required=True); p.add_argument('--official', action='store_true')
    def fingerprint_command(a):
        data = json.loads(Path(a.data).read_text(encoding='utf-8'))
        print(conference_digest(data) if a.official else artifact_digest(data))
    p.set_defaults(run=fingerprint_command)
    p = sub.add_parser('compose', help='Combine official facts and separate phase artifacts; never touch user state')
    p.add_argument('--conference', required=True); p.add_argument('--topic-map'); p.add_argument('--interest'); p.add_argument('--recommendations'); p.add_argument('--schedule'); p.add_argument('--output', required=True); p.add_argument('--preview', action='store_true'); p.add_argument('--allow-unverified', action='store_true'); p.add_argument('--force', action='store_true')
    def compose_command(a):
        official_path = Path(a.conference).expanduser().resolve()
        official = json.loads(official_path.read_text(encoding='utf-8'))
        inputs = {'topicMap': a.topic_map, 'interest': a.interest, 'recommendations': a.recommendations, 'schedule': a.schedule}
        artifacts = {}
        for kind, source in inputs.items():
            if source:
                source_path = Path(source).expanduser().resolve()
                if official.get('dataClass') == 'private':
                    private_path(source_path)
                artifacts[kind] = json.loads(source_path.read_text(encoding='utf-8'))
        if official.get('dataClass') == 'private':
            private_path(official_path)
        out = private_path(a.output)
        if out in [official_path, *[Path(v).expanduser().resolve() for v in inputs.values() if v]]:
            raise ValueError('Do not overwrite phase input files with the composed bundle')
        if out.exists() and not a.force:
            raise ValueError('Output exists; choose another filename or use --force')
        bundle = compose(official, artifacts, preview=a.preview, allow_unverified=a.allow_unverified)
        additions = official_path.with_name('program_additions.json')
        if additions.is_file():
            if official.get('dataClass') == 'private':
                private_path(additions)
            if additions.resolve() == out:
                raise ValueError('Do not overwrite the program additions input')
            bundle['programAdditions'] = json.loads(additions.read_text(encoding='utf-8'))
            expanded_program(bundle, allow_unverified=a.allow_unverified)
        out.parent.mkdir(parents=True, exist_ok=True); dump(out, bundle)
        print('Composed a delivery bundle. Official/AI inputs and user state were not modified.')
    p.set_defaults(run=compose_command)
    p = sub.add_parser('build', help='Create self-contained HTML in an external private directory')
    p.add_argument('--data', required=True); p.add_argument('--output', required=True); p.add_argument('--pdf'); p.add_argument('--render-assets', action='store_true'); p.add_argument('--allow-unverified', action='store_true'); p.add_argument('--force', action='store_true'); p.add_argument('--versioned-copy', action='store_true', help='Also write <name>-YYYYMMDD-HHMM.html beside the output'); p.add_argument('--poster-review', help='Optional private poster evaluation and route JSON'); p.set_defaults(run=build)
    try:
        args = parser.parse_args(); args.run(args)
    except (ValueError, OSError, subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        print('ERROR: ' + str(exc), file=sys.stderr); return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
