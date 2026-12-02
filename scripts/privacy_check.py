#!/usr/bin/env python3
"""Inspect the exact proposed public files. Does not print matched private text."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
BLOCKED_EXT = {'.pdf', '.zip', '.png', '.jpg', '.jpeg', '.webp', '.csv', '.sqlite', '.db', '.log'}
BLOCKED_DIRS = {'private', '.private', 'workspaces', 'input', 'inputs', 'output', 'outputs', 'dist', 'extracted', 'backups', 'upload', 'sources'}
SECRET = [
    re.compile(r'\bgh[pousr]_[A-Za-z0-9]{25,}\b'),
    re.compile(r'\bgithub_pat_[A-Za-z0-9_]{25,}\b'),
    re.compile(r'\bsk-[A-Za-z0-9_-]{25,}\b'),
    re.compile(r'\bAKIA[A-Z0-9]{16}\b'),
    re.compile(r'-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----'),
]
# Original-event specific identifiers are provided through an EXTERNAL denylist.
# Never commit that denylist or echo matched passages in logs/CI output.
EMAIL = re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b')


def scan(path, raw, deny=()):
    issues = []
    # The reviewed teaching booklet is the only public binary. Reject a replacement even at the same path.
    if path == 'examples/synthetic/learning-forum/forum-demo.pdf':
        if hashlib.sha256(raw).hexdigest() == '25d1a3f691b9031d70f229092f1bcc8606fc247622df7c03f2c9f08ec4efc8d7':
            return []
        return ['unreviewed demo PDF']
    p = Path(path)
    if p.suffix.lower() in BLOCKED_EXT or any(part in BLOCKED_DIRS for part in p.parts) or p.name.startswith('.env'):
        issues.append('private/binary input or output path')
    if len(raw) > 500_000:
        issues.append('unexpected large file / possible embedded data')
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError:
        return issues + ['non-UTF-8 binary content']
    if any(regex.search(text) for regex in SECRET):
        issues.append('credential-shaped string')
    if EMAIL.search(text):
        issues.append('email address requires removal/review')
    if any(term and term in text for term in deny):
        issues.append('private source denylist match (content omitted)')
    if p.suffix == '.json':
        try:
            data = json.loads(text)
            if path.startswith('examples/synthetic/') and path.endswith('.json'):
                if data.get('dataClass') != 'synthetic':
                    issues.append('public fixture is not explicitly synthetic')
                # Keep the printed titles intact for the source-matching tutorial.
                reviewed_catalog = (path == 'examples/synthetic/learning-forum/official.json'
                                    and hashlib.sha256(text.replace('\r\n', '\n').encode()).hexdigest()
                                    == '1fdaf7886412d27832b555a191c57a85bc497777ec2cb458f014edcb819021b6')
                if not reviewed_catalog:
                    for t in data.get('talks', []):
                        if '架空' not in t.get('title', ''):
                            issues.append('fixture talk is not labelled fictional')
            elif path.startswith('schemas/') and path.endswith('.schema.json'):
                if not isinstance(data.get('$schema'), str):
                    issues.append('schema file lacks a JSON Schema declaration')
            elif path != 'package.json':
                issues.append('unapproved JSON (possible personal backup)')
        except (ValueError, AttributeError):
            issues.append('invalid/unexpected JSON')
    if path == 'web/index.html' and '<script type="application/json" id="conference-data">/* CN_DATA */</script>' not in text:
        issues.append('template contains embedded conference data')
    return issues


def git(*args):
    return subprocess.run(['git', '-C', str(ROOT), *args], check=True, capture_output=True).stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--staged', action='store_true', help='Inspect staged blobs, not working-tree bytes')
    parser.add_argument('--denylist', help='EXTERNAL UTF-8 file of private phrases; never print it')
    args = parser.parse_args()
    manifest = ROOT / 'PUBLIC_FILES.txt'
    allowed = {line.strip() for line in manifest.read_text().splitlines() if line.strip() and not line.startswith('#')}
    if args.denylist:
        deny_path = Path(args.denylist).resolve()
        if deny_path == ROOT or ROOT in deny_path.parents:
            parser.error('denylist must be outside the repository')
        deny = [x for x in deny_path.read_text(encoding='utf-8').splitlines() if len(x.strip()) >= 4]
    else:
        deny = []
    # Normal mode inspects the complete checkout, including untracked files.
    # Staged mode inspects the future commit blobs, including previously tracked paths.
    names = set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').decode().split('\0')) - {''}
    if args.staged:
        names = set(git('ls-files', '-z', '--cached').decode().split('\0')) - {''}
    errors = []
    for path in sorted(names):
        if path not in allowed:
            errors.append((path, ['not on public file allowlist']))
            continue
        try:
            raw = git('show', ':' + path) if args.staged else (ROOT / path).read_bytes()
            problems = scan(path, raw, deny)
        except (OSError, subprocess.CalledProcessError):
            problems = ['cannot inspect file']
        if problems:
            errors.append((path, problems))
    if not args.staged:
        for path in sorted(allowed - names):
            errors.append((path, ['allowlisted file is missing']))
    for path, problems in errors:
        print('BLOCK: ' + path + ': ' + '; '.join(problems))
    print(f'Privacy scan: {len(names)} files; {len(errors)} blocked; external deny phrases: {len(deny)}')
    if not names:
        print('BLOCK: nothing was inspected'); return 1
    return 1 if errors else 0


if __name__ == '__main__':
    raise SystemExit(main())
