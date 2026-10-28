import json,pathlib,statistics,unittest
try: import jsonschema
except ImportError: jsonschema=None
ROOT=pathlib.Path(__file__).parent
DATA=json.loads((ROOT/'data/pricing-approx.json').read_text())
class PricingApproxTests(unittest.TestCase):
    @unittest.skipIf(jsonschema is None,'jsonschema is not installed')
    def test_schema(self):
        schema=json.loads((ROOT/'schemas/pricing-approx.json').read_text()); jsonschema.Draft202012Validator.check_schema(schema); jsonschema.validate(DATA,schema)
    def test_prices_derive_from_observations(self):
        ids=set(s['id'] for s in DATA['sources']); self.assertEqual(len(ids),len(DATA['sources']))
        for r in DATA['records']:
            u=[o['unit_price_usd'] for o in r['observations']]
            for o in r['observations']:
                self.assertAlmostEqual(o['unit_price_usd'],o['price_usd']/o['quantity'],delta=1.5e-4); self.assertIn(o['source_id'],ids)
            self.assertAlmostEqual(r['low'],min(u),delta=1.5e-4); self.assertAlmostEqual(r['high'],max(u),delta=1.5e-4); self.assertAlmostEqual(r['typical'],statistics.median(u),delta=1.5e-4)
            self.assertLessEqual(r['low'],r['typical']); self.assertLessEqual(r['typical'],r['high'])
    def test_every_source_is_public_and_dated(self):
        for s in DATA['sources']:
            self.assertTrue(s['url'].startswith('https://')); self.assertRegex(s['retrieved'],r'^\d{4}-\d{2}-\d{2}$'); self.assertLessEqual(s['retrieved'],DATA['retrieved'])
    def test_core_datasets_stay_unpriced(self):
        for r in json.loads((ROOT/'data/panels.json').read_text())['records']: self.assertIsNone(r['price_usd'])
        self.assertIn('Approximate',DATA['label']); self.assertIn('not a quote',DATA['label'])
if __name__=='__main__': unittest.main(verbosity=2)
