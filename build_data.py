"""Reproduce source transcription. No structural equations are used."""
import hashlib,json,pathlib
import pymupdf as pdf
ROOT=pathlib.Path(__file__).parent
def save(name,obj):
    (ROOT/'data').mkdir(exist_ok=True)
    (ROOT/'data'/name).write_text(json.dumps(obj,indent=2)+'\n')
def prov(source,page,locator):
    return {'source_id':source,'pdf_page':page,'printed_page':page,'locator':locator}
names=['20250725_SterlingSpecGuide2025-1.pdf','20251008_Sterling-Design-Manual_web.pdf','ESR-5053.pdf','00_START_HERE_Sterling_Reference_Index.pdf']
ids=['libfile_377c7767547881919656243ae01d04da','libfile_986ada032920819185119d332b1e48b1','libfile_f45716e29f1081919ec1934fb31ab5fd','libfile_9253ad2383f88191927785a789e9947b']
save('sources.json',{'version':'1.0.0','records':[{'id':s,'path':'sources/'+n,'library_file_id':i,'sha256':hashlib.sha256((ROOT/'sources'/n).read_bytes()).hexdigest(),'role':'primary' if s!='index' else 'navigation_only'} for s,n,i in zip(['spec','manual','esr','index'],names,ids)]})
panels=[]
for layup,ply,thick in [('TL300S',3,4.125),('TL500S',5,6.875),('TL700S',7,9.625)]:
    for suffix,length in [('14',164),('16',186),('18',212)]:
        panels.append({'id':layup+suffix,'layup':layup,'species':'Southern Pine','grade':'V3+','plies':ply,'width_in':92,'length_in':length,'thickness_in':thick,'lamination_thickness_in':1.375,'layer_axes':['major' if i%2==0 else 'minor' for i in range(ply)],'price_usd':None,'availability':'supplier_confirmation_required','provenance':[prov('spec',10,'Product dimensions; layup diagrams'),prov('manual',8,'Panel dimensions; starred 212-inch rows'),prov('esr',4,'Table 2, V3+')]})
save('panels.json',{'version':'1.0.0','records':panels})
values=[[2150,95,.53,1820,290,3.6,.53,605],[4950,363,1.05,3025,2525,95,1.05,1820],[8750,900,1.58,4225,5825,363,1.58,3025]]
save('reference_values.json',{'version':'1.0.0','records':[{'id':p,'grade':'V3+','species':'Southern Pine','major':dict(zip(['FbS_lb_ft_per_ft','EI_million_lb_in2_per_ft','GA_million_lb_per_ft','Vs_lb_per_ft'],v[:4])),'minor':dict(zip(['FbS_lb_ft_per_ft','EI_million_lb_in2_per_ft','GA_million_lb_per_ft','Vs_lb_per_ft'],v[4:])),'status':'unadjusted_ASD_reference_only','provenance':[prov('spec',14,'ASD reference design values, '+p),prov('esr',5,'Table 3 V3+, '+p)]} for p,v in zip(['TL300S','TL500S','TL700S'],values)],'notes':['Specification guide GA heading prints a dimensionally conflicting in2 unit; ESR Table 3 states million lbf/ft. Both original PDFs retained; normalized unit follows ESR, not an assumed equation.','ESR Table 3 footnote 1 and section 4.3 require adjustments; reference values are not allowable project capacities.','Specification table cites shear analogy method PRG 320-2019.']})
def cells(page):
    rows={}
    for d in page.get_drawings():
        c=d['fill']
        if c and (abs(c[0]-.98)<.01 or abs(c[0]-.577)<.01):
            for it in d['items']:
                if it[0]=='re' and 20<it[1].width<30 and 10<it[1].height<16:
                    r=it[1]; rows.setdefault(round(r.y0,1),[]).append((r,'compliant' if c[0]>.9 else 'non_compliant'))
    return [sorted(v,key=lambda x:x[0].x0) for _,v in sorted(rows.items()) if len(v)==18]
doc=pdf.open(ROOT/'sources'/names[0]); tables=[]; records=[]; audit=[]
for page,kind,loads,nrows in [(14,'floor_live',[40],5),(15,'floor_live',[50,60,80],5),(16,'floor_live',[100,125,150],5),(18,'roof_snow',[30,40],3),(19,'roof_snow',[50,60,80,100],3)]:
    rows=cells(doc[page-1]); assert len(rows)==len(loads)*nrows
    pix=doc[page-1].get_pixmap(matrix=pdf.Matrix(2,2),alpha=False)
    for t,load in enumerate(loads):
        tid=f'{kind}_{load}'; table_rows=rows[t*nrows:(t+1)*nrows]
        tables.append({'id':tid,'load_kind':kind,'load_psf':load,'dead_loads_psf':[20,30,40,50,60] if nrows==5 else [10,20,30],'span_columns_in':[96,120,144,168,192,212],'layup_columns':['TL300S','TL500S','TL700S'],'conditions_id':'spec_span_guidance','provenance':[prov('spec',page,f'{kind} {load} PSF, full grid')]})
        for ri,row in enumerate(table_rows):
            for ci,(r,status) in enumerate(row):
                dead=(20 if nrows==5 else 10)+10*ri
                x=int((r.x0+r.x1)*pix.width/doc[page-1].rect.width/2); y=int((r.y0+r.y1)*pix.height/doc[page-1].rect.height/2)
                rgb=pix.pixel(x,y); raster='compliant' if rgb[0]>230 else 'non_compliant' if 130<rgb[0]<170 else 'unknown'
                assert raster==status,(page,ri,ci,rgb)
                records.append({'id':f'{tid}_d{dead}_c{ci+1}','table_id':tid,'layup':['TL300S','TL500S','TL700S'][ci%3],'span_in':[96,120,144,168,192,212][ci//3],'superimposed_dead_load_psf':dead,'status':status,'provenance':[dict(prov('spec',page,f'{load} PSF grid; dead load row {ri+1}; data column {ci+1}'),cell_bbox_pdf_points=[round(v,3) for v in r]) ]})
        audit.append({'table_id':tid,'cells':18*nrows,'raster_vector_agreement':True,'matrix':[''.join('C' if s=='compliant' else 'N' for _,s in row) for row in table_rows]})
save('span_tables.json',{'version':'1.0.0','tables':tables,'records':records})
save('conditions.json',{'version':'1.0.0','records':[{'id':'spec_span_guidance','span_definition':'distance_between_supports','panel_self_weight_included':True,'dead_load_basis':'superimposed','intended_axis':'major_long_direction_parallel_face_layer','axis_provenance':prov('manual',26,'Panel orientation and grain direction'),'support_condition':'not_explicitly_defined_in_table_notes','bearing_length_in':None,'deflection_ratio_limit':None,'vibration_numeric_limit':None,'load_distribution':'not_explicitly_defined_in_table_notes','factors':{'Cd':1.0,'Cm':1.0,'Ct':1.0,'Cl':1.0,'Kcr':2.0},'notes':['Tables cite IBC/NDS minimum flexure, shear and long-term creep requirements.','Minimum vibration checks cite CLT Handbook US edition; detailed demand and analysis require a design professional.','Guidance only; final design belongs to the design professional of record.','Notes printed on p18 are retained with their exact scope location; no numeric deflection or support model is inferred.','ESR sections 4.3/5.2 require dry service, lumber in-service moisture below 16%.'],'provenance':[prov('spec',14,'Span introduction'),prov('spec',18,'Notes 1-5'),prov('esr',2,'4.3'),prov('esr',3,'5.2')]}]})
save('assumptions.json',{'version':'1.0.0','records':[{'id':'scope','basis':'user_selected','value':'V3+ Southern Pine only; Austin TX intended region; preliminary selection and takeoff','status':'not_site_or_code_approval'},{'id':'lookup_policy','basis':'implementation_policy','value':'Exact table keys only; no interpolation, extrapolation, monotonic inference, structural equations or opening reduction factors','status':'explicit_assumption'},{'id':'dimensions','basis':'implementation_policy','value':'Inches are authoritative nominal catalog dimensions; rounded printed feet values are display only','status':'explicit_assumption'},{'id':'pricing','basis':'missing_supplier_input','value':'No supplier pricing, freight, fabrication, connection costs or quote established','status':'unknown'}]})
save('issues.json',{'version':'1.0.0','records':[{'id':'length_tolerance','status':'unresolved_conflict','values':[{'length_plus_minus_in':.125,'provenance':prov('spec',9,'Tolerances')},{'length_plus_minus_in':.25,'provenance':prov('spec',10,'Product dimensions tolerance row')},{'length_plus_minus_in':.25,'provenance':prov('manual',8,'Panel dimensions tolerance row')}],'resolution':'Confirm with manufacturer; no tolerance selected for fabrication.'},{'id':'212_species','status':'verified','detail':'Manual p8 stars only 212-inch rows as V3+ SP only; spec p10 footnote has no visible row stars. Dataset deliberately scoped to SP.'},{'id':'production','status':'verified_scope_limit','detail':'ESR 5.12 covers Phoenix IL; manual p2 mentions Lufkin TX and Phoenix. Do not infer certified Texas production.','provenance':[prov('esr',3,'5.12'),prov('manual',2,'Company introduction')]},{'id':'machining_placeholder','status':'not_found_in_supplied_version','detail':'Delegation mentioned unfinished x inches text; extracted manual text and inspected machining pages26-29 do not substantiate a numeric replacement. Do not use that placeholder as a rule.'},{'id':'engineering','status':'engineering_required','detail':'Support model, bearing, deflection limits, actual site loads, connections, fire, vibration, diaphragm/wall design and opening effects require qualified engineering.'}]})
save('qa_report.json',{'version':'1.0.0','scope':'All 13 SP specification floor/snow grids, 954 cells; nine catalog SKUs; three V3+ reference rows','records':audit,'methods':['Visual inspection of rendered actual source pages14-16,18-19 and headers/legends/notes.','Every cell PDF vector fill independently compared with center pixel in 2x rendered raster.','Manual p9 60 PSF grid visually corroborated against spec p15.','Catalog p10 and manual p8 visually corroborated; V3+ reference values compared visually with ESR p5.'],'limitations':['Visual inspection performed by one agent; no independent licensed engineering review.','No other species tables or ESR non-V3+ values included.']})
print(f'Built {len(panels)} panels, {len(tables)} tables, {len(records)} cells; raster checks passed.')
