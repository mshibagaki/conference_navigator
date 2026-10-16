import copy
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from conference_navigator.__main__ import ROOT
from conference_navigator.pipeline import artifact_digest, compose, validate_bundle


class PhaseTests(unittest.TestCase):
    def setUp(self):
        root = ROOT / 'examples/synthetic'
        self.official = json.loads((root / 'official.json').read_text())
        self.layers = {kind: json.loads((root / (filename + '.json')).read_text()) for kind, filename in [('topicMap', 'topic_map'), ('interest', 'user_interest'), ('recommendations', 'recommendations'), ('schedule', 'schedule')]}

    def rehash(self):
        self.layers['recommendations']['interestDigest'] = artifact_digest(self.layers['interest'])
        self.layers['schedule']['interestDigest'] = artifact_digest(self.layers['interest'])
        self.layers['schedule']['recommendationsDigest'] = artifact_digest(self.layers['recommendations'])

    def test_composition_leaves_sources_and_user_state_independent(self):
        before = copy.deepcopy((self.official, self.layers))
        bundle = compose(self.official, self.layers)
        self.assertEqual((self.official, self.layers), before)
        self.assertTrue(bundle['analysis']['recommendations']['items'][0]['recommended'])
        self.assertNotIn('recommendation', bundle['talks'][0])
        self.assertNotIn('registers', bundle)
        validate_bundle(bundle)

    def test_human_checkpoints_are_required_unless_explicit_preview(self):
        self.layers['interest']['confirmed'] = False; self.rehash()
        with self.assertRaisesRegex(ValueError, 'confirmation'):
            compose(self.official, self.layers)
        bundle = compose(self.official, self.layers, preview=True)
        self.assertTrue(bundle['analysis']['preview']); self.assertTrue(bundle['analysis']['warnings'])

    def test_stale_recommendations_and_stale_source_cannot_be_reused(self):
        self.layers['interest']['keywords'].append('new synthetic interest')
        with self.assertRaisesRegex(ValueError, 'stale'):
            compose(self.official, self.layers)
        self.rehash(); self.official['talks'][0]['start'] = '09:01'
        with self.assertRaisesRegex(ValueError, 'digest'):
            compose(self.official, self.layers)

    def test_schedule_detects_overlap_and_insufficient_or_unknown_travel(self):
        self.layers['schedule']['items'].insert(1, {'kind': 'talk', 'presentationId': 'T004'})
        with self.assertRaisesRegex(ValueError, 'overlapping'):
            compose(self.official, self.layers)
        self.setUp(); self.layers['schedule']['travelTimes'][0]['minutes'] = 20
        with self.assertRaisesRegex(ValueError, 'travel'):
            compose(self.official, self.layers)
        self.layers['schedule']['travelTimes'] = []
        with self.assertRaisesRegex(ValueError, 'unknown travel'):
            compose(self.official, self.layers)
        self.assertTrue(compose(self.official, self.layers, preview=True)['analysis']['warnings'])

    def test_official_layer_rejects_ai_fields_and_schema_rejects_wrong_types(self):
        self.official['talks'][0]['focus'] = 'should be AI data'
        with self.assertRaises(ValueError):
            compose(self.official, self.layers)
        self.setUp(); self.layers['recommendations']['items'] = 'not an array'
        with self.assertRaisesRegex(ValueError, 'type'):
            compose(self.official, self.layers)

    def test_fixed_commitments_and_partial_attendance_require_explicit_handling(self):
        self.layers['interest']['fixedCommitments'] = [{'id': 'fixed-user', 'title': 'Synthetic appointment', 'date': '2099-06-01', 'start': '12:00', 'end': '12:30', 'roomId': 'A'}]
        self.rehash()
        with self.assertRaisesRegex(ValueError, 'fixed user commitment'):
            compose(self.official, self.layers)
        self.setUp(); self.layers['schedule']['items'][0]['start'] = '09:05'
        with self.assertRaisesRegex(ValueError, 'partial attendance'):
            compose(self.official, self.layers)

    def test_build_revalidates_a_manually_modified_bundle(self):
        bundle = compose(self.official, self.layers)
        bundle['analysis']['schedule']['items'].append({'kind': 'talk', 'presentationId': 'T004'})
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp); source = tmp/'bundle.json'; source.write_text(json.dumps(bundle)); output = tmp/'index.html'
            result = subprocess.run(['python3','-m','conference_navigator','build','--data',str(source),'--output',str(output)],cwd=ROOT,capture_output=True,text=True)
            self.assertNotEqual(result.returncode,0); self.assertFalse(output.exists())


if __name__ == '__main__':
    unittest.main()
