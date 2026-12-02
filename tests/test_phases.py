import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from conference_navigator.__main__ import ROOT
from conference_navigator.pipeline import artifact_digest, compose, validate_bundle, expanded_program, conference_digest


class PhaseTests(unittest.TestCase):
    def setUp(self):
        root = ROOT / 'examples/synthetic'
        self.official = json.loads((root / 'official.json').read_text())
        self.layers = {kind: json.loads((root / (filename + '.json')).read_text()) for kind, filename in [('topicMap', 'topic_map'), ('interest', 'user_interest'), ('recommendations', 'recommendations'), ('schedule', 'schedule')]}

    def test_late_official_listings_preserve_reviewed_plan_and_reject_collisions(self):
        bundle = compose(self.official, self.layers)
        talk = dict(bundle['talks'][0], id='LUNCH-FICTIONAL', kind='lunch')
        extra = {'conferenceDigest': conference_digest(self.official), 'talks': [talk]}
        bundle['programAdditions'] = extra
        validate_bundle(bundle)
        program = expanded_program(bundle)
        self.assertEqual(program['talks'][-1], talk)
        self.assertNotIn(talk, self.official['talks'])
        self.assertEqual(program['analysis']['schedule'], self.layers['schedule'])
        extra['talks'] = [bundle['talks'][0]]
        with self.assertRaisesRegex(ValueError, 'duplicate ID'):
            expanded_program(bundle)
        extra['conferenceDigest'] = 'outdated'
        with self.assertRaisesRegex(ValueError, 'source mismatch'):
            expanded_program(bundle)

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
            result = subprocess.run([sys.executable,'-m','conference_navigator','build','--data',str(source),'--output',str(output)],cwd=ROOT,capture_output=True,text=True)
            self.assertNotEqual(result.returncode,0); self.assertFalse(output.exists())

    def test_preparation_rejects_unknown_duplicate_and_malformed_cards(self):
        recs = self.layers['recommendations']
        recs['preparationCards'] = [{'presentationId': 'T001', 'summary': 'Synthetic summary', 'listenFor': 'Synthetic focus'}]
        self.rehash()
        self.assertEqual(len(compose(self.official, self.layers)['analysis']['recommendations']['preparationCards']), 1)
        recs['preparationCards'].append(copy.deepcopy(recs['preparationCards'][0])); self.rehash()
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            compose(self.official, self.layers)
        recs['preparationCards'][1]['presentationId'] = 'missing'; self.rehash()
        with self.assertRaisesRegex(ValueError, 'unknown'):
            compose(self.official, self.layers)
        recs['preparationCards'] = [{'presentationId': 'T001'}]; self.rehash()
        with self.assertRaises(ValueError):
            compose(self.official, self.layers)

    def test_networking_rejects_unknown_talk(self):
        self.layers['recommendations']['networking'] = {'people': [{
            'id': 'synthetic-person', 'name': 'Synthetic Person', 'affiliation': 'Synthetic institute',
            'presentationIds': ['missing'], 'reason': 'Synthetic reason', 'topic': 'Synthetic topic',
            'question': 'Synthetic question', 'opener': 'Synthetic opener', 'attendanceStatus': 'unknown'
        }]}
        self.rehash()
        with self.assertRaisesRegex(ValueError, 'networking'):
            compose(self.official, self.layers)

    def test_flexible_blocks_reject_wrong_date_duplicate_and_unknown_references(self):
        block = {'date': '2099-06-01', 'start': '09:00', 'end': '10:00',
                 'title': 'Synthetic flexible visit', 'note': 'Travel not assessed',
                 'priorityIds': ['T001']}
        self.layers['schedule']['flexibleBlocks'] = [block]
        compose(self.official, self.layers)
        for change in ({'date': '2099-06-02'}, {'additionalIds': ['T001']},
                       {'priorityIds': ['missing']}, {'end': '08:00'}):
            with self.subTest(change=change):
                self.layers['schedule']['flexibleBlocks'] = [{**block, **change}]
                with self.assertRaisesRegex(ValueError, 'schedule:'):
                    compose(self.official, self.layers)

    def test_session_only_members_use_official_window_without_inventing_talk_times(self):
        from conference_navigator.pipeline import conference_digest
        talk = self.official['talks'][0]
        talk['source']['timeScope'] = 'session_start_only'
        talk['source']['status'] = 'needs_review'
        talk['end'] = ''
        for obj in self.layers.values():
            obj['conferenceDigest'] = conference_digest(self.official)
        self.layers['interest']['mustAttend'] = ['T001']
        self.layers['schedule']['items'] = [{
            'kind': 'fixed', 'title': 'Synthetic session', 'date': talk['date'],
            'roomId': talk['roomId'], 'start': '09:00', 'end': '10:00',
            'presentationIds': ['T001']}]
        self.rehash()
        compose(self.official, self.layers, allow_unverified=True)
        self.layers['schedule']['items'][0]['end'] = '09:30'
        with self.assertRaisesRegex(ValueError, 'official session'):
            compose(self.official, self.layers, allow_unverified=True)


if __name__ == '__main__':
    unittest.main()
