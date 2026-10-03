"""Exact published-cell lookup for preliminary selection, never structural approval."""
import json,pathlib
ROOT=pathlib.Path(__file__).parent
def lookup(*,load_kind,load_psf,dead_load_psf,span_in,layup,species='Southern Pine',grade='V3+',openings=False,axis='major',support='unconfirmed'):
    result={'status':'unsupported','structural_approval':False}
    if type(openings) is not bool:
        return dict(result,status='engineering_required',reason='Opening condition is unknown; supply an explicit boolean.')
    if support!='unconfirmed':
        return dict(result,status='engineering_required',reason='Specified or changed support condition cannot be matched to an explicit source support model.')
    if any(type(v) not in (int,float) for v in (load_psf,dead_load_psf,span_in)):
        return result
    if species!='Southern Pine' or grade!='V3+' or axis!='major': return result
    if openings:
        return dict(result,status='engineering_required',reason='Opening effects are outside base table scope; no preserved span result.')
    data=json.loads((ROOT/'data/span_tables.json').read_text())
    table=next((t for t in data['tables'] if t['load_kind']==load_kind and t['load_psf']==load_psf),None)
    if not table: return result
    record=next((r for r in data['records'] if r['table_id']==table['id'] and r['superimposed_dead_load_psf']==dead_load_psf and r['span_in']==span_in and r['layup']==layup),None)
    if not record: return result
    return dict(result,status='published_guidance',published_cell_status=record['status'],record_id=record['id'],provenance=record['provenance'],conditions_id=table['conditions_id'],engineering_required=True,support_verification='required; source does not explicitly define support model',input_units={'load_psf':'lb/ft2','dead_load_psf':'lb/ft2','span_in':'in'})
def takeoff(sku,count):
    if isinstance(count,bool) or not isinstance(count,int) or count<1: raise ValueError('Positive integer panel count required')
    p=next((p for p in json.loads((ROOT/'data/panels.json').read_text())['records'] if p['id']==sku),None)
    if p is None: raise ValueError('Unsupported SKU')
    return {'sku':sku,'count':count,'gross_area_ft2':p['width_in']*p['length_in']*count/144,'gross_volume_ft3':p['width_in']*p['length_in']*p['thickness_in']*count/1728,'price_usd':None,'basis':'nominal rectangular billet, before machining; excludes waste, joints, supports and openings','provenance':p['provenance']}
