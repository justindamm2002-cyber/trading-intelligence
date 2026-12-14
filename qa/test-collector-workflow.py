import pathlib,unittest,re
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Tests(unittest.TestCase):
    def test_only_existing_schedule(self):
        w=(ROOT/'.github/workflows/bitunix-history-cache.yml').read_text()
        self.assertIn("cron: '2,7,12,17,22,27,32,37,42,47,52,57 * * * *'",w)
        self.assertNotIn('  push:',w)
        self.assertEqual(w.count('legacy-collect.py . /tmp/ti-captures.json'),1)
        self.assertNotIn('urllib.request.urlopen',w)
    def test_partial_publication(self):
        w=(ROOT/'.github/workflows/bitunix-history-cache.yml').read_text()
        self.assertEqual(w.count("if: steps.collect.outputs.complete == 'true'"),2)
        self.assertIn('git add market-collection/state.json',w)
        self.assertIn('if [ "${{ steps.collect.outputs.complete }}" = true ]; then git add market-history/',w)
        self.assertLess(w.index('git push origin HEAD:market-data'),w.index('Mark incomplete collection'))
    def test_exact_revision_and_no_extra_collector(self):
        w=(ROOT/'.github/workflows/bitunix-history-cache.yml').read_text()
        self.assertIn('git fetch --depth=1 origin "$GITHUB_SHA"',w)
        self.assertIn('collector-capture.py . /tmp/ti-captures.json',w)
        self.assertNotIn('workflow_dispatch:',w.split('permissions:')[1])
if __name__=='__main__':unittest.main(verbosity=2)
