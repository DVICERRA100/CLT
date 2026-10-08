// One quiet line on a selected object's card: "about $X to $Y" for its own materials, from the same price table and the
// same quantity rules as the house total (a pure function of that object's quantities). A stair has no sourced price,
// so it says so. Prices are approximate, materials only, never a quote.
import {estimateCost,priceRange} from './builder-pricing.mjs';
import {openingWall} from './builder-model.mjs';

const EPS=1e-6,FRAMING_SECTION_IN2=1.5*3.5,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const OPENING_NAMES={door_interior:'Inside door',door_double_interior:'Inside double door',door_exterior:'Outside door',door_double_exterior:'Outside double door',garage_door_single:'Single garage door',garage_door_double:'Double garage door',window:'Window'};
/** The takeoff line of one door, window or garage door: the same item the house total uses for it. */
export function openingTakeoff(floor,o){
  if(o.kind==='window')return {item:'window',label:OPENING_NAMES.window,qty:o.width*o.height/144,unit:'ft2'};
  if(o.kind==='garage_door'){const item=o.width>120?'garage_door_double':'garage_door_single';return {item,label:OPENING_NAMES[item],qty:1,unit:'each'};}
  const item=(o.kind==='double_door'?'door_double_':'door_')+(openingWall(floor,o)?.source==='exterior'?'exterior':'interior');
  return {item,label:OPENING_NAMES[item],qty:1,unit:'each'};
}
const sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0);
/**
 * The takeoff lines for a selected object, or null when it has none. kind is the card's kind (wall, support, column, opening,
 * stair); `o` the object; `ctx` {project, built, level}. Beams and posts are priced by the volume of their solid parts.
 */
export function objectTakeoff(kind,o,{project,built,level}){
  const parts=built?.solids?.parts??[],floor=project?.architecture?.floors?.find(f=>f.level===level);
  if(kind==='opening')return floor?[openingTakeoff(floor,o)]:null;
  if(kind==='stair')return [{item:'stairs',label:'Stairs',qty:1,unit:'each'}];
  if(kind==='column'){const p=parts.find(x=>x.id==='builder-column-'+o.id);return p?[{item:'timber_post',label:'Post',qty:p.volumeIn3/144,unit:'bf'}]:null;}
  if(kind==='support'){
    const mine=parts.filter(p=>p.supportAssemblyId===o.id||p.assemblyId===o.id),bf=app=>sum(mine.filter(p=>p.application===app&&['glulam','generic_timber'].includes(p.material)),p=>p.volumeIn3)/144;
    const lines=[];if(bf('beam')>EPS)lines.push({item:'glulam_beam',label:'Beam',qty:bf('beam'),unit:'bf'});if(bf('column')>EPS)lines.push({item:'timber_post',label:'Posts',qty:bf('column'),unit:'bf'});
    return lines.length?lines:null;
  }
  if(kind==='wall'&&o.construction==='framed'){
    // Studs, plates and framing by length; drywall on both faces over the wall's full height.
    const mine=parts.filter(p=>p.architecturalIds?.includes(o.id)&&(['stud','plate'].includes(p.memberRole)||p.memberRole==='header'&&p.headerKind==='framing'));
    if(!mine.length)return null;
    const z0=Math.min(...mine.map(p=>p.bounds?.z0??Infinity)),z1=Math.max(...mine.map(p=>p.bounds?.z1??-Infinity)),len=Math.hypot(o.b[0]-o.a[0],o.b[1]-o.a[1]);
    return [{item:'framing_2x4',label:'Studs and plates',qty:sum(mine,p=>p.volumeIn3)/FRAMING_SECTION_IN2/12,unit:'lf'},...(Number.isFinite(z1-z0)&&z1>z0?[{item:'drywall_half',label:'Drywall',qty:2*len*(z1-z0)/144,unit:'ft2'}]:[])];
  }
  return null;
}
/** The estimate for a selected object (the same record shape as the house's), or null. */
export function objectPrice(kind,o,ctx,table){
  const lines=table&&o?objectTakeoff(kind,o,ctx):null;
  return lines?estimateCost({lines},table):null;
}
/** The line on the card. */
export function objectPriceHTML(est){
  if(!est)return '';
  if(!est.lines.length)return est.unpriced.length?'<p class="object-price">Not priced: ask Sterling</p>':'';
  return '<p class="object-price">about <strong>'+esc(priceRange(est).text)+'</strong> <span>approximate, materials only</span></p>';
}
