import hashlib,json,pathlib,unittest
import jsonschema
from lookup import lookup,takeoff
ROOT=pathlib.Path(__file__).parent
class FoundationTests(unittest.TestCase):
    def test_all_schemas(self):
        for p in (ROOT/'data').glob('*.json'):
            schema=json.loads((ROOT/'schemas'/p.name).read_text()); jsonschema.Draft202012Validator.check_schema(schema)
            jsonschema.validate(json.loads(p.read_text()),schema)
    def test_provenance_hashes(self):
        for r in json.loads((ROOT/'data/sources.json').read_text())['records']:
            self.assertEqual(hashlib.sha256((ROOT/r['path']).read_bytes()).hexdigest(),r['sha256'])
    def test_complete_unique_grid(self):
        d=json.loads((ROOT/'data/span_tables.json').read_text()); self.assertEqual(len(d['tables']),13); self.assertEqual(len(d['records']),954)
        self.assertEqual(len(set(r['id'] for r in d['records'])),954)
        for t in d['tables']:
            got={(r['superimposed_dead_load_psf'],r['span_in'],r['layup']) for r in d['records'] if r['table_id']==t['id']}
            expected={(dead,span,layup) for dead in t['dead_loads_psf'] for span in t['span_columns_in'] for layup in t['layup_columns']}
            self.assertEqual(got,expected)
    def query(self,**overrides):
        k=dict(load_kind='floor_live',load_psf=40,dead_load_psf=20,span_in=144,layup='TL300S'); k.update(overrides); return lookup(**k)
    def test_independently_read_boundaries(self):
        self.assertEqual(self.query()['published_cell_status'],'compliant')
        self.assertEqual(self.query(dead_load_psf=50)['published_cell_status'],'non_compliant')
        self.assertEqual(self.query(span_in=212,dead_load_psf=60,layup='TL500S')['published_cell_status'],'non_compliant')
        self.assertEqual(self.query(span_in=212,dead_load_psf=60,layup='TL700S')['published_cell_status'],'compliant')
        self.assertEqual(self.query(load_kind='roof_snow',load_psf=30,dead_load_psf=10,span_in=212)['published_cell_status'],'compliant')
        self.assertEqual(self.query(load_kind='roof_snow',load_psf=30,dead_load_psf=20,span_in=212)['published_cell_status'],'non_compliant')
        self.assertEqual(self.query(load_psf=150,dead_load_psf=50,span_in=212,layup='TL700S')['published_cell_status'],'non_compliant')
        self.assertEqual(self.query(load_kind='roof_snow',dead_load_psf=30,span_in=168)['published_cell_status'],'compliant')
        self.assertEqual(self.query(dead_load_psf=30,span_in=168)['published_cell_status'],'non_compliant')
    def test_fail_closed(self):
        for override in [{'span_in':145},{'span_in':95},{'span_in':213},{'load_psf':41},{'load_psf':151},{'dead_load_psf':25},{'dead_load_psf':0},{'species':'SPF-S'},{'grade':'V4+'},{'axis':'minor'},{'layup':'unknown'},{'load_kind':'unknown'},{'span_in':'144'},{'span_in':None},{'load_psf':True},{'dead_load_psf':float('nan')}]:
            self.assertEqual(self.query(**override)['status'],'unsupported')
        self.assertEqual(self.query(openings=True)['status'],'engineering_required')
        self.assertNotIn('published_cell_status',self.query(openings=True))
        self.assertFalse(self.query()['structural_approval'])
        for override in [{'support':'cantilever'},{'support':'continuous'},{'support':'simple'},{'support':None},{'openings':None},{'openings':'false'}]:
            r=self.query(**override); self.assertEqual(r['status'],'engineering_required'); self.assertNotIn('published_cell_status',r); self.assertFalse(r['structural_approval'])
    def test_catalog_and_takeoff(self):
        p=json.loads((ROOT/'data/panels.json').read_text())['records']; self.assertEqual(len(p),9)
        self.assertEqual({r['length_in'] for r in p},{164,186,212})
        self.assertEqual(takeoff('TL300S18',2)['gross_area_ft2'],92*212*2/144)
        self.assertIsNone(takeoff('TL300S18',2)['price_usd'])
        self.assertEqual(takeoff('TL300S18',2)['gross_volume_ft3'],92*212*4.125*2/1728)
        self.assertEqual(self.query(span_in=12)['status'],'unsupported') # feet cannot silently be inches
        self.assertEqual(self.query(span_in=144.0)['published_cell_status'],'compliant')
        with self.assertRaises(ValueError): takeoff('TL300S18',-1)
    def test_openings_separate(self):
        for r in json.loads((ROOT/'data/openings_modifiers.json').read_text())['records']:
            self.assertFalse(r['preserves_base_span']); self.assertIsNone(r['capacity_factor']); self.assertTrue(r['engineering_required'])
if __name__=='__main__': unittest.main(verbosity=2)
