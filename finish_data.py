import json,pathlib
R=pathlib.Path(__file__).parent
rules=[('floor_roof_cut_scope',3,'esr','Section 5.5','Cutting, drilling and notching floor/roof panels are not evaluated by ESR-5053.',None),('preferred_tool',27,'manual','Recommendations','Preferred first-pass CNC bit radius; shop-drawing coordination required.',{'radius_in':1}),('concealed_radius',27,'manual','Concealed opening illustration','Illustrated concealed opening radius; this differs from preferred workhorse bit.',{'radius_in':.5}),('chiselled_3ply',27,'manual','Max chiselled corner opening illustration','Fabrication guidance for illustrated 3-ply chiselled corner opening; not structural allowance.',{'plies':3,'width_in':7,'height_in':7}),('chiselled_5ply',27,'manual','Max chiselled corner opening illustration','Illustration prints 12X12 without repeated inch symbols; retain literal and do not normalize units.',{'plies':5,'literal_dimensions':'12X12','unit_status':'not_repeated_in_label'}),('concealed_edge',27,'manual','Avoid <4-inch concealed openings callout','Illustrated edge clearance recommendation; confirm applicability and measurement in shop drawings.',{'avoid_below_in':4}),('bevel_edge',28,'manual','Roof drain / bevels paragraph','Retain minimum edge to prevent breaking during bevel/sloped cuts; not a capacity factor.',{'minimum_remaining_edge_in':.5}),('door_shipping_base',29,'manual','Doors paragraph','Door opening shipping base keeps panel square; field-cut prior to installation.',{'temporary_base_in':2.5}),('window_routing',29,'manual','Windows paragraph','Frames can be pre-routed to precise design opening dimensions; illustrated details are not universal limits.',None),('performance_review',26,'manual','Machining','Over-machining, edge cuts and routing can compromise structural/fire performance; avoid thin fragile members.',None)]
records=[{'id':i,'category':'fabrication_guidance' if s=='manual' else 'evaluation_scope','description':d,'parameters':v,'capacity_factor':None,'preserves_base_span':False,'engineering_required':True,'provenance':[{'source_id':s,'pdf_page':p,'printed_page':p,'locator':l}]} for i,p,s,l,d,v in rules]
(R/'data/openings_modifiers.json').write_text(json.dumps({'version':'1.0.0','records':records,'notes':['Separate from unmodified base catalog and span cells. No generic opening allowance or capacity reduction is supplied.','Manual p27 diagram 1-inch minimum and >2-inch preferred spacing need context-specific shop drawing review; not encoded as universal structural checks.','No 7-ply chiselled-corner maximum is published in the inspected illustration.']},indent=2)+'\n')
def infer(values,key=''):
 vals=[v for v in values if v is not None]; nullable=len(vals)!=len(values)
 if not vals:return {'type':'null'}
 v=vals[0]
 if isinstance(v,dict):
  keys=set().union(*(x.keys() for x in vals)); schema={'type':'object','properties':{k:infer([x[k] for x in vals if k in x],k) for k in sorted(keys)},'required':sorted(set.intersection(*(set(x) for x in vals))),'additionalProperties':False}
 elif isinstance(v,list):
  allitems=[a for x in vals for a in x]; schema={'type':'array','items':infer(allitems) if allitems else {}}
 elif isinstance(v,bool):schema={'type':'boolean'}
 elif isinstance(v,(float,int)):schema={'type':'number'}
 else:
  schema={'type':'string'}
  if key in ['status','species','grade','load_kind','layup','role','category']:schema['enum']=sorted(set(vals))
 if key in ['width_in','length_in','thickness_in','span_in','lamination_thickness_in']:schema['exclusiveMinimum']=0
 if key in ['pdf_page','printed_page','plies']:schema={'type':'integer','minimum':1}
 if nullable:schema={'anyOf':[schema,{'type':'null'}]}
 return schema
(R/'schemas').mkdir(exist_ok=True)
for p in (R/'data').glob('*.json'):
 if p.name=='pricing-approx.json':continue # its schema is written by hand
 s=infer([json.loads(p.read_text())]); s.update({'$schema':'https://json-schema.org/draft/2020-12/schema','$id':'urn:sterling-clt:'+p.stem+':1.0.0','title':p.stem})
 (R/'schemas'/p.name).write_text(json.dumps(s,indent=2)+'\n')
print('Opening modifiers and schemas written')
