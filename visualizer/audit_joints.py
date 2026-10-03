import json,pathlib,hashlib,jsonschema
root=pathlib.Path(__file__).resolve().parent.parent
v=json.loads((root/'visualizer/joints.json').read_text());s=json.loads((root/'visualizer/joints.schema.json').read_text());jsonschema.Draft202012Validator.check_schema(s);jsonschema.validate(v,s)
r={x['id']:x for x in v['records']};assert set(r)=={'butt','half_lap','recessed_spline'};assert r['half_lap']['nominal_overlap_in']==4;assert r['recessed_spline']['nominal_overlap_in']==0
assert all(not x['structural_approval'] for x in r.values());assert set(v['interpretation']['exclusions'])=={'ridge','eave','corners','bearing supports','wall-to-gable horizontal joint'};assert v['interpretation']['hardware_quantities'] is None;assert 'x inches' in v['interpretation']['unknown_saw_depth'];assert v['relative_comparison']['single_plywood_surface_spline']['distinct_from_sterling_recessed_spline'] is True
for src in v['sources']:
 assert (root/src['path']).is_file()
 if 'sha256' in src:assert hashlib.sha256((root/src['path']).read_bytes()).hexdigest()==src['sha256']
print('Joint schema and semantic audit passed; scope, unknown depth, source hash and no approval/hardware claims checked.')
