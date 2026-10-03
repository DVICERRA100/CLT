"""Validate canonical workbench exports and representative rejecting schema boundaries."""
from copy import deepcopy
from pathlib import Path
import json
import jsonschema

root = Path(__file__).resolve().parent
schema = json.loads((root/'visualizer/design.schema.json').read_text())
jsonschema.Draft202012Validator.check_schema(schema)
validator = jsonschema.Draft202012Validator(schema)
paths = [root/'qa/rebuild/design-v2.json', root/'qa/rebuild/design-recess.json', root/'qa/rebuild/design-support.json', root/'qa/rebuild/design-integrated-support.json', root/'qa/rebuild/design-integrated-handover.json']
paths += [root/'qa/rebuild/guided-handover-house.json', root/'qa/rebuild/guided-courtyard-house.json', root/'qa/rebuild/guided-phone-house.json']
paths += sorted(path for path in (root/'qa/rebuild').glob('footprint-*.json')
                if json.loads(path.read_text()).get('format') == 'sterling-shell-v2')
records = []
for path in paths:
    value = json.loads(path.read_text())
    validator.validate(value)
    records.append({'path': str(path.relative_to(root)), 'status': 'passed'})
base = json.loads(paths[1].read_text())
mutations = [
    ('unsupported fields', lambda s: s.update(unknownSetting=1)),
    ('negative setback', lambda s: s['recess']['front'].update(depth=-1)),
    ('zero segment width', lambda s: s['recess']['front']['segment'].update(width=0)),
    ('unsupported balcony floor', lambda s: s['recess']['front'].update(balconyFloor=5)),
    ('unresolved access flag cannot be false', lambda s: s['recess']['front'].update(accessRequired=False)),
]
for name, mutate in mutations:
    value = deepcopy(base)
    mutate(value['state'])
    assert list(validator.iter_errors(value)), name
    records.append({'boundary': name, 'status': 'rejected as required'})
support_base = json.loads(paths[2].read_text())
support_mutations = [
    ('explicit null support layout', lambda s: s.update(supportLayout=None)),
    ('empty malformed support layout', lambda s: s.update(supportLayout={})),
    ('unknown support setting', lambda s: s['supportLayout'].update(engineeringApproved=True)),
    ('negative manual target', lambda s: s['supportLayout'].update(manualTargetBayIn=-1)),
    ('load numeric string', lambda s: s['supportLayout']['loads'].update(livePsf='40')),
    ('negative live load', lambda s: s['supportLayout']['loads'].update(livePsf=-1)),
    ('unknown source-scope material', lambda s: s['supportLayout']['assemblies'].append({'id':'invalid','supportedFloor':2,'kind':'beam_columns','axis':'length','position':100,'start':10,'end':200,'beam':{'material':'manufacturer_approved_beam','width':6,'depth':12},'columns':[]})),
    ('invalid zone headroom', lambda s: s['supportLayout']['keepOpenZones'].append({'id':'zone-invalid','story':1,'x':10,'y':10,'width':20,'depth':20,'minHeadroomIn':0})),
    ('negative roof snow load', lambda s: s['supportLayout']['loads'].update(snowPsf=-1)),
    ('roof snow numeric string', lambda s: s['supportLayout']['loads'].update(snowPsf='40')),
    ('unsupported support target', lambda s: s['supportLayout']['assemblies'].append({'id':'invalid-target','supportedFloor':'balcony','kind':'bearing_wall','axis':'length','position':100,'start':10,'end':200,'layup':'TL300S'})),
    ('out of supported occupied-story range', lambda s: s['supportLayout']['keepOpenZones'].append({'id':'invalid-story','story':5,'x':10,'y':10,'width':20,'depth':20,'minHeadroomIn':None})),
]
for name, mutate in support_mutations:
    value = deepcopy(support_base)
    mutate(value['state'])
    assert list(validator.iter_errors(value)), name
    records.append({'boundary': name, 'status': 'rejected as required'})
metadata_base = json.loads((root/'qa/rebuild/guided-courtyard-house.json').read_text())
assert metadata_base['intent'] and metadata_base['design']
metadata_mutations = [
    ('unknown intent setting', lambda d: d['intent'].update(approved=True)),
    ('missing intent setting', lambda d: d['intent'].pop('fixedWidth')),
    ('zero minimum footprint', lambda d: d['intent'].update(minFootprintAreaIn2=0)),
    ('numeric-string desired footprint', lambda d: d['intent'].update(desiredFootprintAreaIn2='540')),
    ('negative flexibility', lambda d: d['intent'].update(maxDimensionChangeIn=-1)),
    ('unsupported room preference', lambda d: d['intent'].update(supportPreference='safe')),
    ('unknown design metadata', lambda d: d['design'].update(engineeringApproved=True)),
    ('empty design name', lambda d: d['design'].update(name='')),
    ('missing design parent identity', lambda d: d['design'].pop('parentId')),
]
for name, mutate in metadata_mutations:
    value = deepcopy(metadata_base)
    mutate(value)
    assert list(validator.iter_errors(value)), name
    records.append({'boundary': name, 'status': 'rejected as required'})
for roof in ['gable','shed','flat','hip']:
    value = deepcopy(base)
    value['state'].update(roof=roof, pitch=0 if roof == 'flat' else 6,
        supportLayout={'assemblies':[{'id':'schema-roof-wall','supportedFloor':'roof','kind':'bearing_wall','axis':'length','position':100,'start':10,'end':200,'layup':'TL300S'}],
                       'keepOpenZones':[], 'manualTargetBayIn':96,
                       'loads':{'livePsf':40,'superimposedDeadPsf':20,'snowPsf':60}})
    validator.validate(value)
    records.append({'combination':f'{roof} with active recess and roof target', 'status':'schema accepted; physical occupancy additionally enforced by model'})
footprint_base = deepcopy(base)
length, width = footprint_base['state']['length'], footprint_base['state']['width']
footprint_base['state']['footprint'] = {
    'version': 1,
    'vertices': [[0, 0], [length, 0], [length, width/2],
                 [length*2/3, width/2], [length*2/3, width], [0, width]],
    'wallIds': [f'ext-wall-{i}' for i in range(1, 7)],
}
validator.validate(footprint_base)
records.append({'combination':'L-shaped outline with stable wall IDs', 'status':'schema accepted; exact topology and physical occupancy additionally enforced by model'})
for name, mutate in [
    ('unknown footprint version', lambda f: f.update(version=2)),
    ('missing wall identities', lambda f: f.pop('wallIds')),
    ('duplicate wall identity', lambda f: f['wallIds'].__setitem__(1, f['wallIds'][0])),
    ('footprint numeric string', lambda f: f['vertices'][1].__setitem__(0, str(length))),
    ('negative normalized footprint coordinate', lambda f: f['vertices'][0].__setitem__(0, -1)),
    ('unsupported footprint approval field', lambda f: f.update(structuralApproval=True)),
]:
    value = deepcopy(footprint_base)
    mutate(value['state']['footprint'])
    assert list(validator.iter_errors(value)), name
    records.append({'boundary':name, 'status':'rejected as required'})
for value in [None]:
    document = deepcopy(base)
    document['state']['footprint'] = value
    validator.validate(document)
records.append({'combination':'Null or absent footprint retains legacy recipe', 'status':'schema accepted; no custom outline inferred'})
report = {'completed': True, 'errors': [], 'checks': records,
          'cross_field_policy': 'Model validation additionally enforces simple orthogonal footprint topology, matching unique wall IDs, normalized exact envelope bounds, valid wall inset and composed recess/support occupancy; actual story/target count, unique support IDs, actual occupied-domain member footprints excluding inset voids/balconies, profiled roof/slab contacts, positive-volume support intersections and nonintersecting recess geometry. Geometric conflicts and load-path flags are not structural approval. Missing legacy footprint migrates to null and preserves the existing model; missing legacy snow load migrates to null; live and snow loads stay separate.'}
(root/'qa/rebuild/schema-validation.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
