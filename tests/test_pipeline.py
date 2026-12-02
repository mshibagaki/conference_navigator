import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from conference_navigator.__main__ import ROOT, private_path, apply_title_translations
from conference_navigator.validate import validate

FIXTURE = ROOT / 'examples/synthetic/conference.json'


def pdf(path, pages=5):
    """Small entirely fictional PDF, generated in temporary storage only."""
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'']
    kids = []
    for index in range(pages):
        page_id = len(objects) + 1
        content_id = page_id + 1
        kids.append(f'{page_id} 0 R')
        objects.append(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 {3 + pages * 2} 0 R >> >> /Contents {content_id} 0 R >>'.encode())
        content = f'BT /F1 12 Tf 20 200 Td (Synthetic test page {index + 1}. Fictional content for extraction checks only.) Tj ET'.encode()
        objects.append(b'<< /Length ' + str(len(content)).encode() + b' >>\nstream\n' + content + b'\nendstream')
    objects[1] = ('<< /Type /Pages /Kids [' + ' '.join(kids) + f'] /Count {pages} >>').encode()
    objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    out = bytearray(b'%PDF-1.4\n'); offsets = [0]
    for i, body in enumerate(objects, 1):
        offsets.append(len(out)); out.extend(f'{i} 0 obj\n'.encode() + body + b'\nendobj\n')
    xref = len(out)
    out.extend(f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode())
    for offset in offsets[1:]:
        out.extend(f'{offset:010d} 00000 n \n'.encode())
    out.extend(f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    path.write_bytes(out)


def cli(*args):
    return subprocess.run([sys.executable, '-m', 'conference_navigator', *map(str, args)], cwd=ROOT, capture_output=True, text=True)


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(FIXTURE.read_text())

    def test_synthetic_schema_and_cross_references(self):
        self.assertEqual(validate(self.data), ([], []))
        self.data['talks'][0]['sessionId'] = 'missing'
        self.assertTrue(any('session' in x for x in validate(self.data)[0]))

    def test_display_translation_rejects_reused_id_with_changed_title(self):
        talk = self.data['talks'][0]
        entry = {'original': talk['title'], 'titleJa': '架空の表示訳'}
        overlay = {'conferenceId': self.data['conference']['id'], 'titles': {talk['id']: entry}}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'presentation_titles.ja.json'
            path.write_text(json.dumps(overlay), encoding='utf-8')
            translated = copy.deepcopy(self.data)
            apply_title_translations(translated, path)
            self.assertEqual(translated['talks'][0]['titleOriginal'], talk['title'])
            self.assertEqual(translated['talks'][0]['titleJa'], entry['titleJa'])
            talk['title'] = 'Different fictional presentation'
            with self.assertRaisesRegex(ValueError, 'Original title changed'):
                apply_title_translations(self.data, path)

    def test_optional_poster_review_build_from_session_format(self):
        talk = self.data['talks'][0]
        session = next(s for s in self.data['sessions'] if s['id'] == talk['sessionId'])
        session['format'] = 'poster'
        talk.pop('presentationType', None)
        review = {'conferenceId': self.data['conference']['id'],
                  'rows': [{'presentationId': talk['id'], 'scores': [12, 14, 9, 3, 5]}],
                  'rankings': [], 'blocks': []}
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            data, overlay, html = (root / name for name in ('input.json', 'review.json', 'index.html'))
            data.write_text(json.dumps(self.data))
            overlay.write_text(json.dumps(review))
            result = cli('build', '--data', data, '--poster-review', overlay, '--output', html)
            self.assertEqual(result.returncode, 0, result.stderr)
            def embedded():
                return json.loads(html.read_text(encoding='utf-8').split('id="conference-data">')[1].split('</script>')[0])
            self.assertEqual(embedded()['posterReview'], review)
            self.assertEqual(cli('build', '--data', data, '--output', html, '--force').returncode, 0)
            self.assertNotIn('posterReview', embedded())
            talk['presentationType'] = 'oral'
            data.write_text(json.dumps(self.data))
            rejected = cli('build', '--data', data, '--poster-review', overlay, '--output', html, '--force')
            self.assertNotEqual(rejected.returncode, 0)
            self.assertIn('unknown or duplicate poster', rejected.stderr)
            self.assertNotIn('posterReview', embedded())

    def test_unverified_times_are_visible_and_strict_build_stops(self):
        self.data['talks'][0]['end'] = ''
        self.data['talks'][0]['source']['status'] = 'needs_review'
        self.assertTrue(validate(self.data)[0])
        errors, warnings = validate(self.data, allow_unverified=True)
        self.assertFalse(errors); self.assertTrue(warnings)

    def test_page_counts_duplicate_ids_and_end_times_are_checked(self):
        for mutate in [lambda d: d['talks'][0]['source'].update(pdfPage=99), lambda d: d['talks'].append(copy.deepcopy(d['talks'][0])), lambda d: d['talks'][0].update(end='08:59')]:
            data = copy.deepcopy(self.data); mutate(data); self.assertTrue(validate(data)[0])

    def test_private_source_hash_and_external_workspace_required(self):
        self.data['dataClass'] = 'private'
        self.assertTrue(any('sourceSha256' in x for x in validate(self.data)[0]))
        with self.assertRaises(ValueError):
            private_path(ROOT / '.private/test')
        result = cli('build', '--data', FIXTURE, '--output', ROOT / 'dist/index.html')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('OUTSIDE', result.stderr)

    def test_self_contained_build_escapes_html_breakout_and_preserves_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp); self.data['talks'][0]['abstract'] = '</script><img src=x onerror=alert(1)>'
            source = tmp / 'input.json'; source.write_text(json.dumps(self.data)); output = tmp / 'app/index.html'
            result = cli('build', '--data', source, '--output', output)
            self.assertEqual(result.returncode, 0, result.stderr)
            html = output.read_text(); self.assertNotIn('/* CN_DATA */', html)
            embedded = html.split('<script type="application/json" id="conference-data">')[1].split('</script>')[0]
            self.assertNotIn('</script>', embedded)
            self.assertEqual(json.loads(embedded)['talks'][0]['abstract'], self.data['talks'][0]['abstract'])
            self.assertRegex(json.loads(embedded)['build']['builtAt'], r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}')
            self.assertNotIn('build', self.data)
            self.assertEqual(list(output.parent.glob('index-*.html')), [])
            versioned = cli('build', '--data', source, '--output', output, '--force', '--versioned-copy')
            self.assertEqual(versioned.returncode, 0, versioned.stderr)
            copies = list(output.parent.glob('index-[0-9]*-[0-9]*.html'))
            self.assertEqual(len(copies), 1)
            self.assertEqual(copies[0].read_text(encoding='utf-8'), output.read_text(encoding='utf-8'))
            self.assertNotIn('<script src=', html)
            self.assertTrue(output.with_suffix('.build-report.json').exists())
            self.assertNotEqual(cli('build', '--data', source, '--output', output).returncode, 0)

    @unittest.skipUnless(shutil.which('pdftotext') and shutil.which('pdfinfo'), 'Poppler not installed')
    def test_pdf_prepare_physical_pages_and_private_build_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp); source = tmp / 'fictional.pdf'; pdf(source)
            workspace = tmp / 'private'; result = cli('prepare', '--pdf', source, '--workspace', workspace)
            self.assertEqual(result.returncode, 0, result.stderr)
            manifest = json.loads((workspace / 'manifest.json').read_text())
            self.assertEqual(manifest['source']['pages'], 5)
            self.assertIn('Synthetic test page 3', (workspace / 'extracted/page-0003.txt').read_text())
            self.assertNotEqual(cli('prepare', '--pdf', source, '--workspace', workspace).returncode, 0)
            self.data['dataClass'] = 'private'; self.data['conference']['sourceSha256'] = manifest['source']['sha256']
            normalized = workspace / 'normalized.json'; normalized.write_text(json.dumps(self.data))
            out = workspace / 'app/index.html'
            result = cli('build', '--data', normalized, '--pdf', source, '--output', out, *(['--render-assets'] if shutil.which('pdftoppm') else []))
            self.assertEqual(result.returncode, 0, result.stderr)
            if shutil.which('pdftoppm'):
                self.assertIn('data:image/png;base64,', out.read_text())
            self.assertEqual(hashlib.sha256((out.parent/'conference.pdf').read_bytes()).hexdigest(), manifest['source']['sha256'])
            other = tmp / 'other.pdf'; pdf(other); other.write_bytes(other.read_bytes() + b'\n% alternate source\n')
            self.assertNotEqual(cli('build', '--data', normalized, '--pdf', other, '--output', workspace/'other/index.html').returncode, 0)

    def test_privacy_filter_blocks_binary_secrets_email_and_real_fixture(self):
        spec = importlib.util.spec_from_file_location('privacy', ROOT / 'scripts/privacy_check.py')
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        self.assertTrue(module.scan('input.pdf', b'pdf'))
        booklet = 'examples/synthetic/learning-forum/forum-demo.pdf'
        raw = (ROOT / booklet).read_bytes()
        self.assertEqual(module.scan(booklet, raw), [])
        self.assertTrue(module.scan(booklet, raw + b'changed'))
        self.assertTrue(module.scan('elsewhere.pdf', raw))
        self.assertTrue(module.scan('test.md', ('gh' + 'p_' + 'a'*30).encode()))
        self.assertTrue(module.scan('test.md', ('person' + '@' + 'example' + '.invalid').encode()))
        self.assertTrue(module.scan('test.md', b'private passage', ['private passage']))
        self.data['dataClass'] = 'private'
        self.assertTrue(module.scan('examples/synthetic/conference.json', json.dumps(self.data).encode()))


if __name__ == '__main__':
    unittest.main()
