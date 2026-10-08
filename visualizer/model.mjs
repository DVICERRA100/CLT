// Pure, deterministic conceptual shell geometry and conservative rectangular stock takeoff.
import {emptyRecess,cloneRecess,validateRecess} from './recess.mjs';
import {emptySupportLayout,cloneSupportLayout,validateSupportLayout,createSupportGeometry} from './support-geometry.mjs';
import {createSupportContext} from './support-context.mjs';
import {lowRoofHeight} from './floor-outlines.mjs';
import {validateProjectMetadata} from './project-state.mjs';
import {cloneFootprint,validateFootprint,isCustomFootprint,footprintWallStrips,porchSideStrips,enclosureEdges,occupiedRectangles,resizeFootprint,rectangleDifference,shellAtLevel} from './footprint.mjs';
import {measurePrismVolume} from './solid.mjs';
import {cutoutsForPiece} from './openings-cut.mjs';
import {validateRoofWings} from './roof-wings.mjs';
const EPS = 1e-8;
const LAYUPS = ['TL300S', 'TL500S', 'TL700S'];
const FIXED_THICKNESS = { TL300S: 4.125, TL500S: 6.875, TL700S: 9.625 };
// Dimension roles visually verified against Design Manual pp30 and32. These
// source callouts are independent of the chosen assembly-gap state parameter.
// Sterling panel length tolerance is ±1/4 in (Design Manual p8, Spec Guide p10; Spec p9 says 1/8 in). Cut pieces
// keep that much of each panel's length in reserve, so a piece is never longer than the shortest panel delivered.
export const PANEL_LENGTH_TOLERANCE_IN=.25;
export const jointClearanceRules = Object.freeze({halfLapHorizontalIn:.25,splinePanelGapMaxIn:.25,splineEdgeMinIn:.125,splineEdgeMaxIn:.25});
export const defaults = Object.freeze({
  length: 360, width: 216, storyHeights: Object.freeze([108]), floorPly: 'TL500S',
  floorAxis: 'width', roof: 'gable', pitch: 6, eaveOverhang: 12, rakeOverhang: 12,
  ridge: 'length', wallPly: 'TL300S', roofPly: 'TL500S', kerf: .125,
  joint: 'recessed_spline', splineThickness: .75, splinePanelGap: .125,recess:emptyRecess,supportLayout:emptySupportLayout,footprint:null,
});
export const assumptions = Object.freeze([
  'Inches are canonical. Exterior footprint is exact. Ridge-relative side walls own corners; end walls butt inside them without positive-volume corner overlap.',
  'Story heights are clear interior heights. Slabs occur only between stories, inside walls. Lower exterior walls continue through the slab edge; floor bearing and connections remain conceptual.',
  'Wall tops are conservatively blanked and clipped to the roof underside: an explicit conceptual bevel/seat gives geometric contact, without an engineered bearing or connection detail.',
  'Roof panels shear vertically downward by normal thickness divided by slope cosine. Ridge and hip boundaries are ideal miters; no roof-face overlap, tolerance, support or capacity approval is implied.',
  'Strong axes are vertical for walls, down-slope for roofs and the selected building axis for floors. Each panel blank keeps that direction; no grain rotation or unsupported cross-span splice is added to make stock fit.',
  'Hip roofs use the minimum of four equal-pitch planes over the projected roof rectangle. Independent overhangs can give different outer eave elevations; the geometric ridge follows the longer footprint axis.',
  'Manual p30 has 4-inch typical lap profiles, equal half-depths and two horizontal 1/4-inch lip-to-shoulder clearances: assembled overlap is 3.75 inches. Handedness is a reversible conceptual choice; no vertical machining tolerance is invented.',
  'Manual p32 has a 4-inch HOLD recess from shoulder to own panel edge, a 7.75-inch plywood strip, 0.75-inch preferred recess depth, 1/8–1/4-inch typical plywood-edge clearance and a 1/4-inch maximum panel gap. Mirrored 4-inch recesses and centered plywood are explicit assembly interpretations.',
  'The default 1/8-inch spline panel gap is a chosen assumption within the source maximum, not a manufacturer-mandated gap. Each lateral clearance is (8 + panel gap - 7.75)/2; zero-gap placement still leaves 1/8 inch at each plywood edge.',
  'Default 0.75-inch nominal plywood thickness is an ASSUMPTION; actual product thickness and grade are unverified. Explicit null retains unknown-thickness outlines. Preferred recess depth does not establish plywood thickness. Sheet layout, end splices, hardware and supplier quantities remain unresolved.',
  'Source-clearance profile revision reinterprets older saved designs: former half-lap zero-clearance profiles and 3.875-inch spline recess allocations are corrected. Imported legacy v2 missing a gap field uses zero panel gap to preserve prior panel positioning, but physical profiles/quantities may change.',
  'Shaped parts use conservative rectangular blanks, without triangular nesting. Best-found guillotine packing compares two seam distributions, three orders and three stock-length preferences; it is not a global optimum.',
  'Potential reusable rectangles at least 12 by 12 inches are uncredited inventory. Stock-incomplete demand withholds complete purchase/waste/utilization metrics. Openings, foundation, capacity equations, prices and engineering approval are excluded.',
  'Disabled end recesses preserve the original shell. Active end setbacks apply to every story and follow the selected roof planes; roof support, return-wall joints, split floor-domain connections and exposed balcony suitability require engineering. Access flags create no opening; guard outlines have no assumed height or material quantity.',
  'Interior support geometry is conceptual. The manual bay target and editable beam/post sections are chosen assumptions; no required or safe member size, strength, engineered connection, foundation size or floor-seat detail is inferred.',
  'A full transverse interior bearing line divides a floor into independent panel bays with unmachined conceptual butt end seams. Bearing-face clear spans, centerline-to-centerline panel cut lengths and beam clear spans have distinct roles. Continuity and adequate bearing are not established.',
  'CLT bearing walls use the sourced panel catalog and contribute to CLT purchases. Beam and post gross volumes remain separate glulam or generic timber quantities; procurement stock, machining, prices and structural capacity are unknown.',
  'Roof beam width is horizontal and chosen depth is vertical. Raked and segmented roof beams and roof-clipped posts follow actual underside planes as concept geometry; no standard rectangular glulam section or strength is inferred. Roof-face slope distances, projected plan distances and panel blank lengths are separate.',
]);
export function cloneState(s) {return {...s,storyHeights:[...s.storyHeights],recess:cloneRecess(s.recess),supportLayout:cloneSupportLayout(s.supportLayout),footprint:cloneFootprint(s.footprint),...(s.roofWings?{roofWings:structuredClone(s.roofWings)}:{}),...(s.floorOutlines?{floorOutlines:structuredClone(s.floorOutlines)}:{})};}
function ownFields(s, fields, label) {
  if (!s || typeof s !== 'object' || Array.isArray(s) ||
      Object.keys(s).some(k => !fields.includes(k)) || fields.some(k => !Object.hasOwn(s, k)))
    throw Error(`${label}: unsupported or missing fields`);
}
function finite(n, label, min, max) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw Error(`${label}: enter a finite number`);
  if (n < min || n > max) throw Error(`${label}: use ${min}–${max} inches`);
}
export function validate(s) {
  // Optional: roofWings, the owner's settings for each wing of a drawn outline's roof (roof-wings.mjs); floorOutlines,
  // upper floors with their own outline (footprint.mjs validateFloorOutlines).
  ownFields(s, [...Object.keys(defaults), ...['roofWings','floorOutlines'].filter(k => Object.hasOwn(s ?? {}, k))], 'Design state');
  finite(s.length, 'Length', 48, 1200); finite(s.width, 'Width', 48, 1200);
  if (!Array.isArray(s.storyHeights) || s.storyHeights.length < 1 || s.storyHeights.length > 4 ||
      Object.keys(s.storyHeights).length !== s.storyHeights.length) throw Error('Stories: provide 1–4 clear wall heights');
  s.storyHeights.forEach((h, i) => finite(h, `Story ${i + 1} clear height`, 24, 300));
  // Sterling design manual p.35: about 5′ in a roof panel's strong (down-slope) direction.
  finite(s.eaveOverhang, 'Eave overhang', 0, 60); finite(s.rakeOverhang, 'Rake overhang', 0, 48);
  finite(s.kerf, 'Kerf', 0, 1);
  finite(s.splinePanelGap, 'Chosen spline panel gap', 0, jointClearanceRules.splinePanelGapMaxIn);
  if (!['length', 'width'].includes(s.ridge) || !['length', 'width'].includes(s.floorAxis)) throw Error('Select a valid ridge and floor axis');
  if (!['gable', 'shed', 'flat', 'hip'].includes(s.roof)) throw Error('Unsupported roof type');
  if (typeof s.pitch !== 'number' || !Number.isFinite(s.pitch) ||
      (s.roof === 'flat' ? s.pitch !== 0 : s.pitch < 1 || s.pitch > 18))
    throw Error(s.roof === 'flat' ? 'Flat roof: pitch must be 0' : 'Pitch: use 1–18 rise per 12 run');
  if (!['butt', 'recessed_spline', 'half_lap'].includes(s.joint)) throw Error('Unsupported side-edge joint');
  for (const k of ['wallPly', 'roofPly', 'floorPly']) if (!LAYUPS.includes(s[k])) throw Error(`${k}: unsupported layup`);
  validateFootprint(s,{wallInsetIn:FIXED_THICKNESS[s.wallPly]});
  validateRecess(s,FIXED_THICKNESS[s.wallPly]);
  validateSupportLayout(s.supportLayout,s);
  if (s.splineThickness !== null) {
    finite(s.splineThickness, 'Conceptual plywood thickness', Number.EPSILON, .75);
  }
  const eaveZ = s.storyHeights.reduce((a, b) => a + b, 0) + (s.storyHeights.length - 1) * FIXED_THICKNESS[s.floorPly];
  const drop = s.roof === 'flat' ? 0 : (s.roof === 'hip' ? Math.max(s.eaveOverhang, s.rakeOverhang) : s.eaveOverhang) * s.pitch / 12;
  if (eaveZ - drop <= EPS) throw Error('Roof underside at an overhang must stay above the base datum; increase clear heights or reduce pitch/overhang');
  validateRoofWings(s, eaveZ);
  return s;
}
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => Math.hypot(...a);
const unit = a => a.map(v => v / norm(a));
// The infill on a lower storey's outside wall strip that runs along the side of a sloped low roof on top of that storey
// (floor-outlines.mjs exposedSurfaces): from the wall's top up to the roof's top, rising from the eave to the wall of the
// floor above. Null for any other strip.
function lowRoofInfill(exposed,level,horizontal,lo,hi,r,at,wallTop) {
  for (const area of exposed?.areas ?? []) {
    const s=area.slope;if(!s||area.level!==level||Math.abs(s.dir[horizontal?0:1])<.5)continue;
    const R=s.rect,[c0,c1]=horizontal?[r.y0,r.y1]:[r.x0,r.x1],[s0,s1]=horizontal?[R.y0,R.y1]:[R.x0,R.x1];
    if(Math.abs(c1-s0)>1e-6&&Math.abs(c0-s1)>1e-6)continue;
    const [a0,a1]=horizontal?[R.x0,R.x1]:[R.y0,R.y1],from=Math.max(lo,a0),to=Math.min(hi,a1);if(to-from<=EPS)continue;
    const h=v=>Math.max(wallTop,lowRoofHeight(s,s.z,at(v,0))),polygon=clean([at(from,wallTop),at(to,wallTop),at(to,h(to)),at(from,h(from))]);
    return polygon.length>=3?polygon:null;
  }
  return null;
}
function clean(poly) {
  const out = [];
  for (const p of poly) if (!out.length || norm(sub(p, out.at(-1))) > EPS) out.push(p);
  if (out.length > 1 && norm(sub(out[0], out.at(-1))) <= EPS) out.pop();
  let changed = true;
  while (out.length > 3 && changed) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = sub(out[i], out[(i + out.length - 1) % out.length]);
      const b = sub(out[(i + 1) % out.length], out[i]);
      if (norm(cross(a, b)) <= EPS * Math.max(1, norm(a), norm(b))) { out.splice(i, 1); changed = true; break; }
    }
  }
  return out;
}
function area(poly) {
  if (poly.length < 3) return 0;
  let a = [0, 0, 0];
  for (let i = 0; i < poly.length; i++) a = a.map((v, j) => v + cross(poly[i], poly[(i+1)%poly.length])[j]);
  return norm(a) / 2;
}
function orient(poly, extrusion) {
  poly = clean(poly);
  if (poly.length >= 3 && dot(cross(sub(poly[1], poly[0]), sub(poly[2], poly[0])), extrusion) > 0) poly.reverse();
  return poly;
}
function clip(poly, normal, constant) {
  if (!poly.length) return [];
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i+1)%poly.length], da = dot(normal, a) - constant, db = dot(normal, b) - constant;
    if (da <= EPS) out.push(a);
    if ((da < -EPS && db > EPS) || (da > EPS && db < -EPS)) {
      const f = da / (da - db); out.push(a.map((v, j) => v + (b[j] - v) * f));
    }
  }
  return clean(out);
}
function strip(poly, axis, a, b) { return clip(clip(poly, axis, b), axis.map(v => -v), -a); }
function extents(poly, axis) { const x = poly.map(p => dot(p, axis)); return [Math.min(...x), Math.max(...x)]; }
function lineAt(poly, axis, coordinate) {
  let pts = [];
  for (let i=0;i<poly.length;i++) {
    const a=poly[i],b=poly[(i+1)%poly.length], da=dot(a,axis)-coordinate,db=dot(b,axis)-coordinate;
    if(Math.abs(da)<=EPS) pts.push(a);
    if(da*db< -EPS*EPS) {const f=da/(da-db);pts.push(a.map((v,j)=>v+(b[j]-v)*f));}
  }
  pts=pts.filter((p,i)=>!pts.slice(0,i).some(q=>norm(sub(p,q))<=EPS));
  if(pts.length<2)return null;
  let pair=null,d=0;for(const a of pts)for(const b of pts){const n=norm(sub(a,b));if(n>d){d=n;pair=[a,b];}}
  return d>EPS?pair:null;
}
function coverageBands(span, maxWidth, mode, overlap) {
  const count=Math.max(1,Math.ceil((span-overlap-EPS)/(maxWidth-overlap)));
  const rawTotal=span+(count-1)*overlap;
  const raw=mode==='even'?Array(count).fill(rawTotal/count):Array.from({length:count},(_,i)=>Math.min(maxWidth,rawTotal-i*maxWidth));
  let cursor=0;
  return raw.map((w,i)=>{const net=w-(i?overlap/2:0)-(i<count-1?overlap/2:0);const band={a:cursor,b:cursor+net};cursor+=net;return band;});
}
function readInputs(catalog, jointRules, s) {
  if (!Array.isArray(catalog) || !catalog.length) throw Error('Panel catalog records are required');
  if (!jointRules || typeof jointRules !== 'object' || !Array.isArray(jointRules.records)) throw Error('Parsed joint rules are required as the third build argument');
  const info={};
  for(const layup of LAYUPS){
    const records=catalog.filter(p=>p.layup===layup);
    if(!records.length||records.some(p=>typeof p.id!=='string'||![p.width_in,p.length_in,p.thickness_in].every(v=>Number.isFinite(v)&&v>0)))throw Error(`Invalid catalog for ${layup}`);
    if(records.some(p=>p.thickness_in!==records[0].thickness_in))throw Error(`Inconsistent thickness for ${layup}`);
    info[layup]={records,thickness:records[0].thickness_in,maxWidth:Math.max(...records.map(p=>p.width_in))};
  }
  const rule=jointRules.records.find(r=>r.id===s.joint);
  if(!rule||!Array.isArray(rule.provenance)||!Array.isArray(rule.applications)||!Number.isFinite(rule.nominal_overlap_in)||rule.nominal_overlap_in<0)throw Error('Selected joint rule is unavailable or invalid');
  if(s.joint==='half_lap'&&rule.nominal_overlap_in<=0)throw Error('Half-lap requires a positive sourced overlap');
  if(s.joint==='half_lap'&&(!Number.isFinite(rule.shoulder_clearance_in)||rule.shoulder_clearance_in<=0||rule.nominal_overlap_in<=rule.shoulder_clearance_in))throw Error('Half-lap requires a sourced positive horizontal clearance below its profile width');
  if(s.joint==='recessed_spline') {
    if(![rule.spline_width_in,rule.preferred_recess_depth_in,rule.edge_hold_in,rule.recess_width_in,rule.panel_gap_max_in,rule.spline_edge_clearance_min_in,rule.spline_edge_clearance_max_in].every(v=>Number.isFinite(v)&&v>0)||Math.abs(rule.edge_hold_in-rule.recess_width_in)>EPS||rule.spline_edge_clearance_min_in>rule.spline_edge_clearance_max_in)throw Error('Recessed spline requires consistent sourced strip width, recess HOLD, depth and clearance limits');
    if(s.splinePanelGap>rule.panel_gap_max_in+EPS)throw Error('Chosen panel gap exceeds the selected source rule maximum');
    if(s.splineThickness!==null&&s.splineThickness>rule.preferred_recess_depth_in+EPS)throw Error('Assumed plywood thickness exceeds the selected recess depth');
    const clearance=(2*rule.recess_width_in+s.splinePanelGap-rule.spline_width_in)/2;
    if(clearance<rule.spline_edge_clearance_min_in-EPS||clearance>rule.spline_edge_clearance_max_in+EPS)throw Error('Spline width, recess HOLD and chosen panel gap cannot satisfy the sourced plywood-edge clearance range');
  }
  return {info,rule};
}
function geometry(s, info, rule, jointRules, mode, context, supportGeometry, wallAdapter = null) {
  const {t,rt,ft,U,V,world,vector,k,cos,roofSlope,roofBlank,stories:storyRecords,eaveZ,roofPlanes,heightAt,rise,supportSource,roofClips,recessGeometry}=context;
  const supports={...supportGeometry,review:[...supportGeometry.review]};
  const floorDomains=supports.active?supports.floorDomains:context.floorDomains;
  const roofDomains=supports.active?(supports.roofDomains??context.roofDomains):context.roofDomains;
  const customFootprint=isCustomFootprint(s);
  const exteriorMetadata=['exteriorSegmentId','exteriorSegmentIndex','exteriorSegmentLengthIn','exteriorSegmentStart','exteriorSegmentEnd','exteriorSegmentAxis','exteriorSegmentPosition','exteriorSegmentPerpendicularAxis','exteriorSegmentInwardNormal','exteriorSegmentOutwardNormal','editableFootprintWallId','sourceWallId','recessEnd','recessPart','recessField','footprintPolygon','exposedUse','exposedAreaId','lowRoofPitch'];
  const horizontalClearance=s.joint==='half_lap'?rule.shoulder_clearance_in:s.joint==='recessed_spline'?(2*rule.recess_width_in+s.splinePanelGap-rule.spline_width_in)/2:null;
  const effectiveOverlap=s.joint==='half_lap'?rule.nominal_overlap_in-horizontalClearance:s.joint==='recessed_spline'?-s.splinePanelGap:0;
  const jointSource={kind:'joint_rule',ruleId:rule.id,provenance:rule.provenance,geometryRevision:'source-clearance-1',
    interpretation:s.joint==='recessed_spline'
      ? '4-inch HOLD is recess shoulder to own panel edge; mirrored recesses plus chosen panel gap contain the centered 7.75-inch spline with derived typical lateral clearance. Preferred recess depth is separate from assumed plywood thickness; front-flush placement remains conceptual.'
      : s.joint==='half_lap'?'4-inch TYP is each raw lap profile width; both 1/4-inch callouts are horizontal lip-to-opposing-shoulder clearances; EQ specifies half-depth profiles. Their effective overlap is profile width minus horizontal clearance.':'Butt seams retain an unapproved zero-gap geometric study; no manufacturer gap inferred.',
    dimensionInterpretation:s.joint==='recessed_spline'?{edgeHold:'recess shoulder to own panel edge',panelGap:'between adjacent full-depth panel edges',edgeClearance:'plywood edge to recess shoulder',preferredDepth:'outer surface to recess bottom'}:s.joint==='half_lap'?{profileWidth:'raw lip/rebate edge to its own shoulder',horizontalClearance:'lip end to opposing shoulder on each side',equalDepth:'half normal thickness'}:{},
    sourceEdgeHoldIn:rule.edge_hold_in??null,recessAllocationIn:s.joint==='recessed_spline'?rule.recess_width_in:null,
    sourceHorizontalClearanceIn:s.joint==='half_lap'?horizontalClearance:null,
    panelGapAssumption:s.joint==='recessed_spline'?{kind:'chosen_assumption',valueIn:s.splinePanelGap,sourceMaximumIn:rule.panel_gap_max_in,manufacturerFixedValue:false}:null,
    sourcedLimits:s.joint==='recessed_spline'?{panelGapMaxIn:rule.panel_gap_max_in,edgeClearanceMinIn:rule.spline_edge_clearance_min_in,edgeClearanceMaxIn:rule.spline_edge_clearance_max_in}:s.joint==='half_lap'?{shoulderClearanceIn:rule.shoulder_clearance_in}:null};
  let pieces=[],seams=[],regions=[],serial=0,seamSerial=0;const cutoutRecords=[];
  // Stairwells are cut out of the floor they pass through; the floor around them is panelled as usual.
  function cutRect(poly,r){let out=poly;for(const [axis,v,keepAbove] of [[0,r.x0,true],[0,r.x1,false],[1,r.y0,true],[1,r.y1,false]]){const next=[];for(let i=0;i<out.length;i++){const a=out[i],b=out[(i+1)%out.length],da=keepAbove?a[axis]-v:v-a[axis],db=keepAbove?b[axis]-v:v-b[axis];if(da>=-EPS)next.push([...a]);if((da>EPS&&db< -EPS)||(da< -EPS&&db>EPS)){const t=da/(da-db);next.push(a.map((q,j)=>q+(b[j]-q)*t));}}out=next;if(out.length<3)return [];}return out;}
  function floorAroundOpenings(domain,d){
    const openings=(wallAdapter?.floorOpenings??[]).filter(o=>o.storyIndex===d.storyIndex);if(!openings.length)return [{domain,d}];
    const xs=domain.map(p=>p[0]),ys=domain.map(p=>p[1]),box={x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};
    if(!openings.some(o=>Math.min(o.x1,box.x1)-Math.max(o.x0,box.x0)>EPS&&Math.min(o.y1,box.y1)-Math.max(o.y0,box.y0)>EPS))return [{domain,d}];
    return rectangleDifference([box],openings.map(o=>({x0:o.x0,x1:o.x1,y0:o.y0,y1:o.y1}))).map((r,i)=>({domain:cutRect(domain,r),d:{...d,regionId:`${d.regionId}-around-stair-${i+1}`,stairwellAdjacent:true}})).filter(x=>x.domain.length>=3);
  }
  function panelize(domain, d) {
    if(d.application==='floor'&&wallAdapter?.floorOpenings?.length){for(const part of floorAroundOpenings(domain,d))panelizeDomain(part.domain,part.d);return;}
    if(wallAdapter?.transform && ['wall','gable'].includes(d.application)) {
      const domains=wallAdapter.transform({...d,polygon:domain},context);
      if(!Array.isArray(domains))throw Error('Wall domain adapter must return an array');
      for(const replacement of domains)panelizeDomain(replacement.polygon,replacement);
      return;
    }
    panelizeDomain(domain,d);
  }
  function panelizeDomain(domain, d) {
    const wAxis=unit(d.widthAxis),lAxis=unit(d.lengthAxis),overlap=effectiveOverlap;
    const profileSource={...jointSource,application:d.application,
      applicationStatus:rule.applications.includes(d.application==='bearing_wall'?'wall':d.application)?'sourced_profile_dimensions_conceptual_assembly':'conceptual_extension_outside_catalog_application_list',
      ...(d.application==='balcony'?{weatherExposureApproval:false,balconySupportApproval:false,interpretation:`${jointSource.interpretation} Application to a weather-exposed balcony is a conceptual extension; exposure suitability, support, fastening and engineering remain unresolved.`}:{})};
    const bounds=extents(domain,wAxis),maxWidth=info[d.layup].maxWidth;
    if(overlap>=maxWidth)throw Error('Joint overlap is incompatible with catalog width');
    const bands=coverageBands(bounds[1]-bounds[0],maxWidth,mode,overlap).map(b=>({a:b.a+bounds[0],b:b.b+bounds[0]}));
    const group=[];
    for(let bi=0;bi<bands.length;bi++) {
      const {a,b}=bands[bi];
      const physicalA=a+(s.joint==='recessed_spline'&&bi?s.splinePanelGap/2:0),physicalB=b-(s.joint==='recessed_spline'&&bi<bands.length-1?s.splinePanelGap/2:0);
      const coverage=strip(domain,wAxis,physicalA,physicalB);if(area(coverage)<=EPS)continue;
      let raw=strip(d.rawDomain||domain,wAxis,a-(bi?overlap/2:0),b+(bi<bands.length-1?overlap/2:0));
      raw=orient(raw,d.extrusion);const poly=orient(coverage,d.extrusion);
      const wb=extents(raw,wAxis),lb=extents(raw,lAxis),shift=Math.abs(dot(d.extrusion,lAxis));
      const id=`${({wall:'W',bearing_wall:'BW',gable:'G',roof:'R',floor:'F',balcony:'B'})[d.application]}${String(++serial).padStart(3,'0')}`;
      const p={id,application:d.application,layup:d.layup,thickness:d.thickness,strongAxis:d.strongAxis,
        widthAxis:wAxis,lengthAxis:lAxis,polygon:poly,solidPolygon:raw,extrusion:d.extrusion,
        clipPlanes:d.clipPlanes||[],operations:[],regionId:d.regionId,storyIndex:d.storyIndex??null,
        floorNumber:d.floorNumber??null,localBounds:d.localBounds?{...d.localBounds}:null,
        area:area(poly),rawSurfaceAreaIn2:area(raw),cutWidth:wb[1]-wb[0],cutLength:lb[1]-lb[0]+shift,
        stockId:null,sku:null,bevelAllowance:shift,source:{kind:'catalog_and_conceptual_geometry',catalogVersion:'1.0.0',layup:d.layup,provenance:info[d.layup].records[0].provenance||[],geometry:d.source||supportSource},status:'conceptual',
        coverageBounds:[physicalA,physicalB],allocationBounds:[a,b],rawWidthBounds:wb};
      for(const key of ['architecturalId','architecturalIds','architecturalRanges','architecturalKind','floorLevel','construction','bearing','memberRole','assemblyId','supportAssemblyId','supportedFloor','bayId','panelClearSpanIn','clearPanelSpanIn','panelCutLengthIn','requiredPanelLengthIn','panelStockLengthIn','bearingIds','endBearings','structuralStatus'])if(d[key]!==undefined)p[key]=structuredClone(d[key]);
      if(customFootprint)for(const key of exteriorMetadata)if(d[key]!==undefined)p[key]=structuredClone(d[key]);
      if(supports.active||customFootprint)for(const key of ['targetKind','ownerStoryIndex','surfaceId','baseDomainId','faceId','roofFaceId','roofSegmentIndex','segmentId','footprintPolygon','panelSurfaceLengthIn','panelProjectedClearSpanIn','projectedPanelClearSpanIn','projectedClearSpanIn','slopeClearSpanIn','roofProjectedClearSpanIn','roofSlopeClearSpanIn','panelProjectedLengthIn','projectedPanelLengthIn','projectedIntervalIn','slopeIntervalIn','supportCondition','fullySupported','missingBearing','unsupportedStrip','spanMetric','stockLengthMeaning'])if(d[key]!==undefined)p[key]=structuredClone(d[key]);
      if(d.bayId){p.panelCutLengthIn=p.cutLength;p.requiredPanelLengthIn=p.cutLength;}
      if(p.cutWidth<=EPS||p.cutLength<=EPS)continue;
      // Doors, windows and garage doors are machined out of the whole panel: its blank is unchanged, its net area is not.
      if(wallAdapter?.cutouts?.length&&['wall','bearing_wall'].includes(d.application)){
        const cut=cutoutsForPiece(p,wallAdapter.cutouts);
        if(cut.operations.length){p.operations.push(...cut.operations);p.cutoutAreaIn2=cut.areaIn2;p.area=Math.max(0,p.area-cut.areaIn2);cutoutRecords.push(...cut.offcuts.map(o=>({...o,pieceId:p.id})));if(p.area<=EPS&&cut.areaIn2>EPS){cutoutRecords.length-=cut.offcuts.length;continue;}}
      }
      pieces.push(p);group.push({p,bi,a,b});
    }
    for(let i=1;i<group.length;i++) {
      const left=group[i-1],right=group[i];if(right.bi!==left.bi+1)continue;
      const coordinate=right.a,pts=lineAt(domain,wAxis,coordinate);if(!pts)continue;
      const id=`J${String(++seamSerial).padStart(3,'0')}`;
      const seam={id,application:d.application,regionId:d.regionId,length:norm(sub(pts[1],pts[0])),points:pts,
        participants:[{pieceId:left.p.id,localEdge:'width_end',edge:lineAt(left.p.polygon,wAxis,left.p.coverageBounds[1])},{pieceId:right.p.id,localEdge:'width_start',edge:lineAt(right.p.polygon,wAxis,right.p.coverageBounds[0])}],
        source:profileSource,status:'conceptual',profileScopeStatus:profileSource.applicationStatus,jointId:s.joint,operationIds:[],splineSpec:null};
      if(s.joint==='half_lap') {
        for(const [q,ds,de,start,end] of [[left.p,0,.5,left.p.rawWidthBounds[1]-rule.nominal_overlap_in,left.p.rawWidthBounds[1]],[right.p,.5,1,right.p.rawWidthBounds[0],right.p.rawWidthBounds[0]+rule.nominal_overlap_in]]) {
          const operation={id:`${id}-${q.id}-lap`,kind:'half_lap',start,end,depthStart:ds,depthEnd:de,source:profileSource,status:'conceptual'};
          q.operations.push(operation);seam.operationIds.push(operation.id);
        }
        seam.fit={profileWidthIn:rule.nominal_overlap_in,horizontalClearanceIn:horizontalClearance,effectiveOverlapIn:effectiveOverlap,cutDepthFraction:.5,verticalClearanceIn:0,fabricationStatus:'unresolved',source:profileSource};
      } else if(s.joint==='recessed_spline') {
        const half=rule.spline_width_in/2,depth=rule.preferred_recess_depth_in;
        if(depth>=d.thickness)throw Error('Recess depth must be less than panel thickness');
        for(const [q,a,b] of [[left.p,left.p.rawWidthBounds[1]-rule.recess_width_in,left.p.rawWidthBounds[1]],[right.p,right.p.rawWidthBounds[0],right.p.rawWidthBounds[0]+rule.recess_width_in]]) {
          const operation={id:`${id}-${q.id}-recess`,kind:'recess',start:a,end:b,depthStart:0,depthEnd:depth/d.thickness,source:profileSource,status:'conceptual'};
          q.operations.push(operation);seam.operationIds.push(operation.id);
        }
        let footprint=strip(domain,wAxis,coordinate-half,coordinate+half);
        const lb=extents(pts,lAxis);footprint=strip(footprint,lAxis,lb[0],lb[1]);
        seam.splineSpec={id:`P-${id}`,jointId:id,polygon:orient(footprint,d.extrusion),widthAxis:wAxis,thickness:s.splineThickness,
          extrusion:s.splineThickness===null?null:d.extrusion.map(v=>v*s.splineThickness/d.thickness),source:profileSource,
          ...(customFootprint&&d.clipPlanes?.length?{clipPlanes:structuredClone(d.clipPlanes)}:{}),
          status:s.splineThickness===null?'unresolved':'conceptual',preferredRecessDepthIn:depth,
          placementAssumption:'Front-flush with the panel outer face; conceptual placement, clearance and fastening require design',
          thicknessSource:s.splineThickness===null
            ? {kind:'unresolved',input:'state.splineThickness',interpretation:'Recess depth does not establish plywood thickness'}
            : {kind:'nominal_assumption',input:'state.splineThickness',valueIn:s.splineThickness,actualThicknessStatus:'unverified',gradeStatus:'unresolved',status:'conceptual'},
          residualDepthClearanceIn:s.splineThickness===null?null:depth-s.splineThickness,
          panelGapIn:s.splinePanelGap,recessWidthIn:rule.recess_width_in,splineWidthIn:rule.spline_width_in,horizontalClearanceIn:horizontalClearance,
          plywoodActualThicknessStatus:'unverified',fabricationStatus:'unresolved',
          stockCount:null,stockSpliceStatus:'unresolved',
          assumption:s.splineThickness===null?'Plywood thickness unknown; outline only, no physical volume or sheet count':'ASSUMPTION: nominal plywood thickness; actual product thickness and grade unverified, sheet layout/end splices unresolved'};
        seam.fit={panelGapIn:s.splinePanelGap,recessWidthIn:rule.recess_width_in,pocketWidthIn:2*rule.recess_width_in+s.splinePanelGap,splineWidthIn:rule.spline_width_in,horizontalClearanceIn:horizontalClearance,preferredRecessDepthIn:depth,nominalPlywoodThicknessIn:s.splineThickness,residualDepthClearanceIn:seam.splineSpec.residualDepthClearanceIn,plywoodActualThicknessStatus:'unverified',fabricationStatus:'unresolved',source:profileSource};
      }
      seams.push(seam);
    }
    const region={id:d.regionId,application:d.application,polygon:orient(domain,d.extrusion),pieceIds:group.map(g=>g.p.id),storyIndex:d.storyIndex??null,floorNumber:d.floorNumber??null,localBounds:d.localBounds?{...d.localBounds}:null,source:d.source||supportSource,status:'conceptual'};
    for(const key of ['architecturalId','architecturalIds','architecturalRanges','architecturalKind','floorLevel','construction','bearing','memberRole','assemblyId','supportAssemblyId','supportedFloor','bayId','panelClearSpanIn','clearPanelSpanIn','panelCutLengthIn','requiredPanelLengthIn','panelStockLengthIn','bearingIds','endBearings','structuralStatus'])if(d[key]!==undefined)region[key]=structuredClone(d[key]);
    if(customFootprint)for(const key of exteriorMetadata)if(d[key]!==undefined)region[key]=structuredClone(d[key]);
    if(supports.active||customFootprint)for(const key of ['targetKind','ownerStoryIndex','surfaceId','baseDomainId','faceId','roofFaceId','roofSegmentIndex','segmentId','footprintPolygon','panelSurfaceLengthIn','panelProjectedClearSpanIn','projectedPanelClearSpanIn','projectedClearSpanIn','slopeClearSpanIn','roofProjectedClearSpanIn','roofSlopeClearSpanIn','panelProjectedLengthIn','projectedPanelLengthIn','projectedIntervalIn','slopeIntervalIn','supportCondition','fullySupported','missingBearing','unsupportedStrip','spanMetric','stockLengthMeaning'])if(d[key]!==undefined)region[key]=structuredClone(d[key]);
    regions.push(region);
  }
  // Walls own corner volumes; clipped raw tops provide an exact conceptual roof seat.
  if(!customFootprint)for(const st of storyRecords) {
    const isTop=st.index===storyRecords.length-1;
    for(const side of [0,V]) {
      const ext=vector(0,side===0?t:-t,0),wa=vector(1,0,0);
      const surfaceTop=isTop?heightAt(U/2,side):st.wallTopZ;
      const maximum=isTop?Math.max(st.wallTopZ,...[0,U/2,U].flatMap(u=>[side,side===0?t:V-t].map(v=>heightAt(u,v)))):st.wallTopZ;
      const bottom=st.baseZ;
      const domain=[world(0,side,bottom),world(U,side,bottom),world(U,side,surfaceTop),world(0,side,surfaceTop)];
      const raw=[world(0,side,bottom),world(U,side,bottom),world(U,side,maximum),world(0,side,maximum)];
      panelize(domain,{application:'wall',layup:s.wallPly,thickness:t,widthAxis:wa,lengthAxis:[0,0,1],strongAxis:'vertical',extrusion:ext,rawDomain:raw,clipPlanes:isTop?roofClips:[],regionId:`story-${st.index+1}-side-${side===0?'low':'high'}`,storyIndex:st.index});
    }
    if(!recessGeometry.active)for(const end of [0,U]) {
      const ext=vector(end===0?t:-t,0,0),wa=vector(0,1,0);
      const wallTop=st.wallTopZ;
      const domain=[world(end,t,st.baseZ),world(end,V-t,st.baseZ),world(end,V-t,wallTop),world(end,t,wallTop)];
      let raw=domain;
      if(isTop&&s.roof==='hip')raw=[world(end,t,st.baseZ),world(end,V-t,st.baseZ),world(end,V-t,wallTop+k*t),world(end,t,wallTop+k*t)];
      panelize(domain,{application:'wall',layup:s.wallPly,thickness:t,widthAxis:wa,lengthAxis:[0,0,1],strongAxis:'vertical',extrusion:ext,rawDomain:raw,clipPlanes:isTop?roofClips:[],regionId:`story-${st.index+1}-end-${end===0?'low':'high'}`,storyIndex:st.index});
      if(isTop&&(s.roof==='gable'||s.roof==='shed')) {
        const points=[world(end,t,eaveZ),world(end,V-t,eaveZ),world(end,V-t,heightAt(end,V-t))];
        if(s.roof==='gable')points.push(world(end,V/2,eaveZ+rise));
        points.push(world(end,t,heightAt(end,t)));
        panelize(clean(points),{application:'gable',layup:s.wallPly,thickness:t,widthAxis:wa,lengthAxis:[0,0,1],strongAxis:'vertical',extrusion:ext,clipPlanes:roofClips,regionId:`roof-infill-end-${end===0?'low':'high'}`,storyIndex:st.index});
      }
    }
    if(!recessGeometry.active)for(const d of floorDomains.filter(d=>d.storyIndex===st.index))panelize(d.polygon,d);
  }
  if(customFootprint){
    const height=(x,y)=>context.heightAtWorld(x,y);
    const planes=roofPlanes.map(p=>({a:-p.normal[0]/p.normal[2],b:-p.normal[1]/p.normal[2],c:p.constant/p.normal[2]}));
    function maximumInRectangle(r){
      const points=[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]],inside=(x,y)=>x>=r.x0-EPS&&x<=r.x1+EPS&&y>=r.y0-EPS&&y<=r.y1+EPS;
      for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++){
        const a=planes[i].a-planes[j].a,b=planes[i].b-planes[j].b,c=planes[j].c-planes[i].c;
        for(const x of [r.x0,r.x1])if(Math.abs(b)>EPS){const y=(c-a*x)/b;if(inside(x,y))points.push([x,y]);}
        for(const y of [r.y0,r.y1])if(Math.abs(a)>EPS){const x=(c-b*y)/a;if(inside(x,y))points.push([x,y]);}
        for(let n=j+1;n<planes.length;n++){const d=planes[i].a-planes[n].a,e=planes[i].b-planes[n].b,f=planes[n].c-planes[i].c,det=a*e-b*d;if(Math.abs(det)>EPS){const x=(c*e-b*f)/det,y=(a*f-c*d)/det;if(inside(x,y))points.push([x,y]);}}
      }
      return Math.max(...points.map(p=>height(...p)));
    }
    // Each story's walls follow its own outline (a setback that starts higher up leaves the floors below it whole).
    const stripsFor=new Map(),stripsAt=level=>{const ls=shellAtLevel(s,level);if(!stripsFor.has(ls))stripsFor.set(ls,[...footprintWallStrips(ls,{wallInsetIn:t}),...porchSideStrips(ls,{wallInsetIn:t})]);return stripsFor.get(ls);};
    // Under a compound roof each top-storey wall is split where the wing above it changes and seats under that wing.
    const compound=context.compoundRoof,roofWingStrips=compound?compound.splitStrips(stripsAt(storyRecords.length)):null,wholeRoof={planes,height,roofClips,maximumInRectangle};
    for(const st of storyRecords)for(const r of (roofWingStrips&&st.index===storyRecords.length-1?roofWingStrips:stripsAt(st.index+1))){
      const planes=r.roofPlanes?r.roofPlanes.map(p=>({a:-p.normal[0]/p.normal[2],b:-p.normal[1]/p.normal[2],c:p.constant/p.normal[2]})):wholeRoof.planes,height=r.roofHeight??wholeRoof.height,roofClips=r.roofClips??wholeRoof.roofClips,maximumInRectangle=r.roofMaximum!==undefined?()=>r.roofMaximum:wholeRoof.maximumInRectangle;
      const e=r.edge,horizontal=e.axis==='length',n=e.inwardNormal,isTop=st.index===storyRecords.length-1;
      const pos=horizontal?(n[1]>0?r.y0:r.y1):(n[0]>0?r.x0:r.x1),lo=horizontal?r.x0:r.y0,hi=horizontal?r.x1:r.y1,depth=horizontal?r.y1-r.y0:r.x1-r.x0;
      const at=(v,z)=>horizontal?[v,pos,z]:[pos,v,z],stations=[lo,hi];
      if(isTop)for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++){
        const p=planes[i],q=planes[j],den=horizontal?p.a-q.a:p.b-q.b,c=horizontal?q.c-p.c+(q.b-p.b)*pos:q.c-p.c+(q.a-p.a)*pos;
        if(Math.abs(den)>EPS){const v=c/den;if(v>lo+EPS&&v<hi-EPS)stations.push(v);}
      }
      stations.sort((a,b)=>a-b);const top=stations.filter((v,i)=>!i||Math.abs(v-stations[i-1])>EPS).map(v=>{const p=at(v,0);return at(v,isTop?height(p[0],p[1]):st.wallTopZ);});
      const domain=clean([at(lo,st.baseZ),at(hi,st.baseZ),...top.reverse()]),maximum=isTop?maximumInRectangle(r):st.wallTopZ;
      const rawDomain=[at(lo,st.baseZ),at(hi,st.baseZ),at(hi,maximum),at(lo,maximum)];
      const wallDomain={application:'wall',layup:s.wallPly,thickness:depth,widthAxis:horizontal?[1,0,0]:[0,1,0],lengthAxis:[0,0,1],strongAxis:'vertical',extrusion:[n[0]*depth,n[1]*depth,0],rawDomain,clipPlanes:isTop?roofClips:[],regionId:`story-${st.index+1}-${r.stripId}`,storyIndex:st.index,
        exteriorSegmentId:e.id,exteriorSegmentIndex:e.index,exteriorSegmentLengthIn:e.length,exteriorSegmentStart:e.start,exteriorSegmentEnd:e.end,exteriorSegmentAxis:e.axis,exteriorSegmentPosition:e.position,exteriorSegmentPerpendicularAxis:e.perpendicularAxis,exteriorSegmentInwardNormal:e.inwardNormal,exteriorSegmentOutwardNormal:e.outwardNormal,editableFootprintWallId:e.editableFootprintWallId,sourceWallId:e.sourceWallId,recessEnd:e.recessEnd,recessPart:e.recessPart,recessField:e.recessField,footprintPolygon:r.polygon,
        source:{kind:'conceptual_geometry',feature:'custom_footprint',wallSource:e.source,interpretation:'Exact composed exterior wall ring with one corner owner, chosen vertical grain and clipped underside seat. Reentrant corners, roof junctions, bearing and connections require engineering.',structuralApproval:false}};
      panelize(domain,wallDomain);
      // A sloped low roof on top of this storey (floor-outlines.mjs): the wall along its side carries on up to meet it,
      // a CLT infill from the slab at the eave to the roof's top against the wall of the floor above.
      const infill=isTop?null:lowRoofInfill(context.exposedGeometry,st.index+1,horizontal,lo,hi,r,at,st.wallTopZ);
      if(infill)panelize(infill,{...wallDomain,application:'gable',rawDomain:infill,clipPlanes:[],regionId:`story-${st.index+1}-${r.stripId}-low-roof-infill`});
    }
    for(const d of [...floorDomains,...recessGeometry.balconyDomains,...(context.exposedGeometry?.domains??[])])panelize(d.polygon,d);
  }else if(recessGeometry.active)for(const d of [...recessGeometry.wallDomains,...floorDomains,...recessGeometry.balconyDomains])panelize(d.polygon,d);
  // A stud bearing wall carries the panels above but is framing, not CLT stock.
  if(supports.active)for(const d of supports.wallDomains)if(d.layup!=='framed')panelize(d.polygon,d);
  for(const d of roofDomains)panelize(d.polygon,d);
  for(const d of wallAdapter?.additionalDomains??[])panelizeDomain(d.polygon,d);
  const floorArea=pieces.filter(p=>p.application==='floor').reduce((n,p)=>n+p.area,0);
  const balconyArea=pieces.filter(p=>p.application==='balcony').reduce((n,p)=>n+p.area,0);
  const partitionConnections=[];
  // Factory partitions keep full connected strong-axis intervals. Their touching
  // domain boundaries are real interfaces, but no automatic join profile is invented.
  for(let i=0;i<floorDomains.length;i++)for(let j=i+1;j<floorDomains.length;j++){
    const a=floorDomains[i],b=floorDomains[j];if((!recessGeometry.active&&!customFootprint)||a.storyIndex!==b.storyIndex||(a.baseDomainId??a.regionId)===(b.baseDomainId??b.regionId))continue;
    const bounds=d=>({x0:Math.min(...d.polygon.map(p=>p[0])),x1:Math.max(...d.polygon.map(p=>p[0])),y0:Math.min(...d.polygon.map(p=>p[1])),y1:Math.max(...d.polygon.map(p=>p[1]))});
    const x=bounds(a),y=bounds(b);let points=null;
    const x0=Math.max(x.x0,y.x0),x1=Math.min(x.x1,y.x1),y0=Math.max(x.y0,y.y0),y1=Math.min(x.y1,y.y1),z=a.polygon[0][2];
    if(y1-y0>EPS&&(Math.abs(x.x1-y.x0)<=EPS||Math.abs(y.x1-x.x0)<=EPS)){
      const pos=Math.abs(x.x1-y.x0)<=EPS?x.x1:y.x1;points=[[pos,y0,z],[pos,y1,z]];
    }else if(x1-x0>EPS&&(Math.abs(x.y1-y.y0)<=EPS||Math.abs(y.y1-x.y0)<=EPS)){
      const pos=Math.abs(x.y1-y.y0)<=EPS?x.y1:y.y1;points=[[x0,pos,z],[x1,pos,z]];
    }
    if(points)partitionConnections.push({id:`RC${String(partitionConnections.length+1).padStart(3,'0')}`,application:'floor',storyIndex:a.storyIndex,regionIds:[a.regionId,b.regionId],points,lengthIn:norm(sub(points[1],points[0])),operationsModeled:false,status:'unmodeled',source:{kind:'conceptual_interface',interpretation:'Recess floor-domain boundary; panel matching, connection and bearing are unmodeled and require engineering'},structuralApproval:false});
  }
  const guardOutlines=[...recessGeometry.guardOutlines,...(context.exposedGeometry?.guardOutlines??[])].map(g=>{
    const balconyRegionId=`balcony-${g.source.end}-floor-${g.floorNumber}`;
    return {...g,points:g.points.map(p=>[...p]),balconyRegionId,participantIds:pieces.filter(p=>g.balconyRegionIds?g.balconyRegionIds.includes(p.regionId):p.regionId===balconyRegionId).map(p=>p.id)};
  });
  const recess={active:recessGeometry.active,ends:recessGeometry.ends,guardOutlines,partitionConnections,
    floorAreaPerLevelIn2:customFootprint?occupiedRectangles(s,{wallInsetIn:t}).reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0):recessGeometry.floorAreaPerLevelIn2??(U-2*t)*(V-2*t),floorAreaRemovedPerLevelIn2:recessGeometry.floorAreaRemovedPerLevelIn2??0,
    balconyAreaIn2:recessGeometry.balconyAreaIn2??0,review:[...recessGeometry.review,...(partitionConnections.length?[`${partitionConnections.length} touching recess floor-domain interfaces have no modeled matching/profile connection; no cross-grain rotation, span splice or approval is inferred.`]:[])],structuralApproval:false};
  const splineArea=seams.reduce((n,j)=>n+(j.splineSpec?area(j.splineSpec.polygon):0),0);
  const customSplineVolume=customFootprint&&s.splineThickness!==null?seams.reduce((n,j)=>n+(j.splineSpec?measurePrismVolume({...j.splineSpec,operations:[]}):0),0):null;
  const seamLength=seams.reduce((n,j)=>n+j.length,0),operationCount=pieces.reduce((n,p)=>n+p.operations.filter(o=>o.kind!=='cutout').length,0);
  const joint={id:s.joint,label:rule.label,nominalOverlapIn:s.joint==='half_lap'?rule.nominal_overlap_in:0,effectiveOverlapIn:effectiveOverlap,
    panelGapIn:s.joint==='recessed_spline'?s.splinePanelGap:null,horizontalClearanceIn:horizontalClearance,
    recessWidthIn:s.joint==='recessed_spline'?rule.recess_width_in:null,splineWidthIn:s.joint==='recessed_spline'?rule.spline_width_in:null,preferredRecessDepthIn:s.joint==='recessed_spline'?rule.preferred_recess_depth_in:null,
    residualDepthClearanceIn:s.joint==='recessed_spline'&&s.splineThickness!==null?rule.preferred_recess_depth_in-s.splineThickness:null,
    nominalPlywoodThicknessIn:s.joint==='recessed_spline'?s.splineThickness:null,plywoodActualThicknessStatus:s.joint==='recessed_spline'?'unverified':'not_applicable',fabricationStatus:'unresolved',
    seamLengthFt:seamLength/12,edgeProfileOperations:operationCount,
    plywoodSplineAreaFt2:s.joint==='recessed_spline'?splineArea/144:0,plywoodSplineLengthFt:s.joint==='recessed_spline'?seamLength/12:0,
    plywoodSplineVolumeIn3:s.joint==='recessed_spline'?(s.splineThickness===null?null:customFootprint?customSplineVolume:splineArea*s.splineThickness):0,plywoodSplineStockCount:s.joint==='recessed_spline'?null:0,
    splineThickness:s.splineThickness,hardwareCount:null,source:jointSource,status:'conceptual',
    floorJointStatus:s.storyHeights.length===1?'not_applicable':rule.applications.includes('floor')?'source_rule_application_conceptual_assembly':'conceptual_extension_not_in_sterling_application_list',
    balconyJointStatus:balconyArea<=EPS?'not_applicable':'conceptual_extension_not_in_sterling_application_list',
    coverageInterpretation:s.joint==='half_lap'?'Exact assembled envelope; source-width laps overlap by nominal width minus horizontal clearance, shared projection assigned once':s.joint==='recessed_spline'?'CLT projection excludes chosen panel gaps; separate centered plywood bridges the source recesses':'Exact unapproved zero-gap butt coverage',excludedJoints:[...(jointRules.interpretation?.exclusions||['ridge','eave','corners','bearing supports','wall-to-gable horizontal joint']),'hips','floor bearing','story wall horizontal interfaces']};
  const requiredRoofBlank=customFootprint||s.roof==='hip'||s.supportLayout.assemblies.some(a=>a.supportedFloor==='roof')?Math.max(...pieces.filter(p=>p.application==='roof').map(p=>p.cutLength)):roofBlank;
  const measuredRoofSlope=s.roof==='hip'?requiredRoofBlank-rt*k:roofSlope;
  if(partitionConnections.length)joint.excludedJoints.push('recess floor-domain partition connections');
  const supportEndSeams=(supports.endSeams||[]).map(seam=>{
    const application=seam.application??(seam.targetKind==='roof'?'roof':'floor');
    const related=pieces.filter(p=>p.application===application&&(seam.bayIds||[]).includes(p.bayId));
    return {...seam,application,jointId:'butt',length:seam.length??norm(sub(seam.points[1],seam.points[0])),participants:related.map(p=>({pieceId:p.id,localEdge:'panel_end',edge:lineAt(p.polygon,p.lengthAxis,dot(seam.points[0],p.lengthAxis))})).filter(p=>p.edge),operationIds:[],splineSpec:null,structuralStatus:'NOT_EVALUATED',structuralApproval:false};
  });
  if(supportEndSeams.length)joint.excludedJoints.push('interior bearing-line end butt seams; continuity and bearing design unresolved');
  supports.endSeams=supportEndSeams;
  supports.partitionConnections=(supports.partitionConnections||[]).map(connection=>({...connection,participantIds:pieces.filter(p=>connection.regionIds.includes(p.regionId)).map(p=>p.id),operationsModeled:false,status:'unmodeled',structuralStatus:'NOT_EVALUATED',structuralApproval:false}));
  if(supports.partitionConnections.length){joint.excludedJoints.push('roof support width-strip lateral domain interfaces');supports.review.push(`${supports.partitionConnections.length} roof width-strip interfaces have no modeled matching/profile connection; separate slope-face domains retain their grain, and lateral connections remain unresolved.`);}
  return {pieces,cutouts:cutoutRecords,seams:[...seams,...supportEndSeams],regions,joint,recess,supports,partitionConnections:[...partitionConnections,...supports.partitionConnections],guardOutlines,stories:storyRecords,t,rt,ft,floorSlabThickness:ft,U,V,rise,roofSlope:measuredRoofSlope,roofBlank:requiredRoofBlank,cos,eaveZ,roofPlanes:roofPlanes.map(p=>({...p,normal:[...p.normal]})),occupiedDomains:context.occupiedDomains,baseFloorDomains:context.floorDomains,baseRoofDomains:context.roofDomains,floorArea,balconyArea,splineArea,operationCount,...(context.exposedGeometry?.areas?.some(a=>a.use==='roof')?{lowRoofs:context.exposedGeometry.areas.filter(a=>a.use==='roof')}:{}),...(customFootprint?{footprintGeometry:{...context.footprintGeometry,exteriorEdges:enclosureEdges(s),structuralApproval:false}}:{})};
}
function pack(pieces,catalog,kerf,order,stockTarget) {
  const stocks=[],bad=[];
  const sorted=[...pieces].sort((a,b)=>(order==='length'?b.cutLength-a.cutLength:order==='width'?b.cutWidth-a.cutWidth:b.cutWidth*b.cutLength-a.cutWidth*a.cutLength)||a.id.localeCompare(b.id));
  for(const p of sorted) {
    const fits=[];
    for(const st of stocks)if(st.layup===p.layup)for(let j=0;j<st.free.length;j++){const f=st.free[j];if(p.cutWidth<=f.w+EPS&&p.cutLength<=f.l+EPS)fits.push({st,j,f,waste:f.w*f.l-p.cutWidth*p.cutLength});}
    fits.sort((a,b)=>a.waste-b.waste||a.st.id.localeCompare(b.st.id)||a.j-b.j);let fit=fits[0];
    if(!fit) {
      const choices=catalog.filter(c=>c.layup===p.layup&&c.width_in>=p.cutWidth-EPS&&c.length_in-PANEL_LENGTH_TOLERANCE_IN>=p.cutLength-EPS).sort((a,b)=>a.length_in-b.length_in||a.width_in-b.width_in||a.id.localeCompare(b.id));
      if(!choices.length){bad.push(p.id);continue;}
      const c=choices.find(c=>c.length_in>=stockTarget)||choices[0];
      const st={id:`S${String(stocks.length+1).padStart(3,'0')}`,sku:c.id,layup:c.layup,width:c.width_in,length:c.length_in,thickness:c.thickness_in,free:[{x:0,y:0,w:c.width_in,l:c.length_in-PANEL_LENGTH_TOLERANCE_IN}],assignments:[],cuts:0};
      stocks.push(st);fit={st,j:0,f:st.free[0]};
    }
    const {st,j,f}=fit;st.free.splice(j,1);p.stockId=st.id;p.sku=st.sku;
    st.assignments.push({piece:p.id,x:f.x,y:f.y,width:p.cutWidth,length:p.cutLength});
    const rw=f.w-p.cutWidth,rl=f.l-p.cutLength;
    if(rw>EPS){st.cuts++;if(rw>kerf+EPS)st.free.push({x:f.x+p.cutWidth+kerf,y:f.y,w:rw-kerf,l:f.l});}
    if(rl>EPS){st.cuts++;if(rl>kerf+EPS)st.free.push({x:f.x,y:f.y+p.cutLength+kerf,w:p.cutWidth,l:rl-kerf});}
  }
  return {stocks,bad};
}
function lowerScore(a,b) {for(let i=0;i<a.length;i++){if(a[i]<b[i])return true;if(a[i]>b[i])return false;}return false;}
export function build(state,catalog,jointRules) {
  return buildWithWallDomains(state,catalog,jointRules);
}
// Additive extension used by the architectural builder. The legacy path has no
// adapter and keeps identical domain order, panelization, seams and purchases.
export function buildWithWallDomains(state,catalog,jointRules,wallAdapter=null) {
  validate(state);const s=cloneState(state);const {info,rule}=readInputs(catalog,jointRules,s);
  validateRecess(s,info[s.wallPly].thickness);
  validateSupportLayout(s.supportLayout,s);
  const context=createSupportContext(s,{layupThickness:Object.fromEntries(Object.entries(info).map(([layup,value])=>[layup,value.thickness]))});
  const supportGeometry=createSupportGeometry(s,context);
  let best;
  // Panel geometry depends only on the seam layout; packing order and preferred stock length only change the packing.
  // A caller may hold the layout (seamModes), e.g. while a slider drags, so seams do not jump between layouts.
  const modes=wallAdapter?.seamModes?.length?wallAdapter.seamModes:['full','even'];
  for(const mode of modes){
    const g=geometry(s,info,rule,jointRules,mode,context,supportGeometry,wallAdapter);
    for(const order of ['area','length','width'])for(const stockTarget of [164,186,212]) {
      const p=pack(g.pieces,catalog,s.kerf,order,stockTarget);
      const bought=p.stocks.reduce((n,st)=>n+st.width*st.length,0);
      const score=[p.bad.length,bought,p.stocks.length,p.stocks.reduce((n,st)=>n+st.cuts,0),g.seams.length];
      if(!best||lowerScore(score,best.score))best={...g,...p,score,mode,order,stockTarget};
    }
  }
  // Every packing pass labelled the shared pieces; restore the winning pass's labels.
  for(const piece of best.pieces){piece.stockId=null;piece.sku=null;}
  const byId=new Map(best.pieces.map(piece=>[piece.id,piece]));
  for(const st of best.stocks)for(const a of st.assignments){const piece=byId.get(a.piece);piece.stockId=st.id;piece.sku=st.sku;}
  const installed=best.pieces.reduce((n,p)=>n+p.area,0),assigned=best.pieces.filter(p=>p.stockId),feasible=assigned.reduce((n,p)=>n+p.area+(p.cutoutAreaIn2??0),0);
  const allBlank=best.pieces.reduce((n,p)=>n+p.cutWidth*p.cutLength,0),blank=assigned.reduce((n,p)=>n+p.cutWidth*p.cutLength,0);
  const offcuts=best.stocks.flatMap(st=>st.free.map(f=>({...f,stockId:st.id,area:f.w*f.l})));
  const reusable=offcuts.filter(f=>f.w>=12&&f.l>=12).reduce((n,f)=>n+f.area,0),remaining=offcuts.reduce((n,f)=>n+f.area,0),purchased=best.score[1];
  const incomplete=best.bad.length>0;
  if(context.compoundRoof){best.roofWings=structuredClone(context.compoundRoof.summary);best.joint.excludedJoints.push('roof valleys and wing junctions');}
  const review=['Every panel seam and floor interface needs an engineered connection/support strategy.','Wall-top bevels/roof seats, ridge/hip miters and floor edges provide conceptual geometric contacts only.',
    ...(s.roof==='flat'?['Flat roof drainage, waterproofing and minimum service slope are unresolved.']:[]),
    ...(s.roof==='hip'?['Hip roof compound cuts use conservative blanks; hip connections and bearing are unresolved.']:[]),
    ...(s.joint==='recessed_spline'?[`Chosen spline panel gap ${s.splinePanelGap} in is an assumption within the 0.25-in source maximum; each lateral plywood-edge clearance is ${best.joint.horizontalClearanceIn} in.`,`Spline sheet layout and end splices are unresolved; no plywood sheet count is assigned.`,...(s.splineThickness===null?['Plywood thickness is unknown; spline outlines have no physical volume.']:[`ASSUMPTION: ${s.splineThickness}-in nominal plywood; actual product thickness and grade are unverified.`,...(best.joint.residualDepthClearanceIn<=EPS?['Zero nominal depth clearance: assumed plywood equals the preferred recess depth. Actual fit, fabrication tolerance and approval remain unresolved.']:[])])]:[]),
    ...(s.joint==='half_lap'?['Half-lap source profiles are 4 in nominal with 0.25-in horizontal clearances; assembled overlap is 3.75 in. Vertical fabrication tolerances remain unresolved.']:[]),
    ...(best.pieces.some(p=>p.application==='floor')&&!rule.applications.includes('floor')?['Selected joint profile on floors is a conceptual extension outside the catalog rule application list.']:[]),
    ...(best.balconyArea>EPS?['Selected joint profile on balconies is a conceptual extension outside the catalog rule application list.']:[]),
    ...(isCustomFootprint(s)?[context.compoundRoof?'Custom orthogonal enclosure follows the actual outline. Each wing has its own roof planes, run into the roof it joins until buried; reentrant corners, valleys, hips, ridges, the framing under them, floor partitions and all connections remain conceptual and require engineering. Walls under a valley at an inside corner are seated on one wing roof, leaving a small conceptual gap.':'Custom orthogonal enclosure and roof domains follow the actual outline. Roof planes use the overall bounding dimensions; reentrant corners, roof valleys/ridges, floor partitions and all connections remain conceptual and require engineering.']:[]),
    ...best.recess.review,
    ...best.supports.review,
    ...(incomplete?[`${best.bad.length} pieces exceed available stock; no cross-span split is made. Complete purchase, waste and utilization metrics are withheld.`]:[])];
  return {...best,state:s,catalogVersion:'1.0.0',lookupRevision:'1.0.1',structuralApproval:false,structuralStatus:'NOT_EVALUATED',status:'conceptual',takeoffComplete:!incomplete,assumptions:[...assumptions],review,offcuts,
    totals:{installedFt2:installed/144,netCoverageFt2:installed/144,purchasedFt2:incomplete?null:purchased/144,blankFt2:incomplete?null:blank/144,
      rawBlankDemandFt2:allBlank/144,reusableFt2:incomplete?null:reusable/144,scrapFt2:incomplete?null:Math.max(0,purchased-feasible-reusable)/144,
      kerfFt2:incomplete?null:Math.max(0,purchased-blank-remaining)/144,unassignedInstalledFt2:(installed-feasible)/144,utilization:incomplete?null:installed/purchased,
      partialPurchasedFt2:purchased/144,partialBlankFt2:blank/144,partialReusableFt2:reusable/144,partialScrapFt2:Math.max(0,purchased-feasible-reusable)/144,
      partialKerfFt2:Math.max(0,purchased-blank-remaining)/144,floorFt2:best.floorArea/144,balconyFt2:best.balconyArea/144,splineAreaFt2:s.joint==='recessed_spline'?best.splineArea/144:0,
      splineLengthFt:best.joint.plywoodSplineLengthFt,splineVolumeIn3:best.joint.plywoodSplineVolumeIn3,splineStockCount:best.joint.plywoodSplineStockCount,
      edgeProfileOperations:best.operationCount,...(best.cutouts.length?{cutoutFt2:best.pieces.reduce((n,p)=>n+(p.cutoutAreaIn2??0),0)/144,cutoutCount:best.cutouts.length,cutoutOffcutFt2:best.cutouts.reduce((n,o)=>n+o.areaIn2,0)/144,cutoutReusableFt2:best.cutouts.filter(o=>o.reusablePotential).reduce((n,o)=>n+o.areaIn2,0)/144}:{}),physicalCltVolumeIn3:null,removedVolumeIn3:null,stockCount:incomplete?null:best.stocks.length,partialStockCount:best.stocks.length},
  };
}
export function saveState(s) {
  validate(s);return JSON.stringify({format:'sterling-shell-v2',units:'inches',catalogVersion:'1.0.0',state:cloneState(s),assumptions},null,2);
}
export function loadState(text, {onMigration,onMetadata} = {}) {
  const v=JSON.parse(text);
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['format','units','catalogVersion','state','assumptions','intent','design'].includes(k))||v.units!=='inches'||v.catalogVersion!=='1.0.0')throw Error('Unsupported design format, fields, units or catalog version');
  const metadata=validateProjectMetadata(v);
  let state;
  if(v.format==='sterling-shell-v2') {
    state=v.state;
    if(state&&typeof state==='object'&&!Array.isArray(state)&&!Object.hasOwn(state,'footprint')) {
      state={...state,footprint:null};
      onMigration?.('Imported legacy v2 has no editable footprint field; the original rectangular/setback outline stays unchanged. No custom wall placement is inferred.');
    }
    if(state&&typeof state==='object'&&!Array.isArray(state)&&!Object.hasOwn(state,'recess')) {
      state={...state,recess:cloneRecess(emptyRecess)};
      onMigration?.('Imported v2 has no gable-end recess field; recesses stay disabled, with no inferred balcony, guard or access opening.');
    }
    if(state&&typeof state==='object'&&!Array.isArray(state)&&!Object.hasOwn(state,'splinePanelGap')) {
      state={...state,splinePanelGap:0};
      onMigration?.('Imported v2 keeps zero panel-gap placement, but source-clearance joint profiles are reinterpreted: 4-inch spline recesses and 1/4-inch half-lap shoulder clearances may change physical volumes and stock takeoff. Explicit unknown plywood thickness is preserved.');
    }
    if(state&&typeof state==='object'&&!Array.isArray(state)&&!Object.hasOwn(state,'supportLayout')) {
      state={...state,supportLayout:cloneSupportLayout(emptySupportLayout)};
      onMigration?.('Imported legacy v2 has no interior support layout; the layout remains empty and existing shell geometry is preserved. No support size or capacity is inferred.');
    }
    const loads=state?.supportLayout?.loads;
    if(loads&&typeof loads==='object'&&!Array.isArray(loads)&&Object.keys(loads).length===2&&['livePsf','superimposedDeadPsf'].every(key=>Object.hasOwn(loads,key)&&(loads[key]===null||typeof loads[key]==='number'&&Number.isFinite(loads[key])&&loads[key]>=0))){
      state={...state,supportLayout:{...state.supportLayout,loads:{...loads,snowPsf:null}}};
      onMigration?.('Imported legacy support loads retain floor live and superimposed dead values; roof snow remains unknown and is not inferred from floor live load.');
    }
  }
  else if(v.format==='sterling-shell-v1') {
    const fields=['length','width','height','pitch','overhang','ridge','roof','wallPly','roofPly','kerf','joint'];ownFields(v.state,fields,'Legacy design state');
    if(v.state.roof!=='gable')throw Error('Legacy v1 supports only gable roofs');
    state={...defaults,length:v.state.length,width:v.state.width,storyHeights:[v.state.height],pitch:v.state.pitch,eaveOverhang:v.state.overhang,rakeOverhang:v.state.overhang,ridge:v.state.ridge,roof:v.state.roof,wallPly:v.state.wallPly,roofPly:v.state.roofPly,kerf:v.state.kerf,joint:v.state.joint};
    state.splineThickness=null;state.splinePanelGap=0;
    onMigration?.('Imported v1 retains unknown plywood and zero panel-gap placement; source-clearance joint profiles now reinterpret physical volumes and stock takeoff.');
  } else throw Error('Unsupported design format');
  validate(state);onMetadata?.(metadata);return cloneState(state);
}
function cell(v){const s=String(v??'');return /[",\n]/.test(s)?`"${s.replaceAll('"','""')}"`:s;}
export function csv(m) {
  const head=['piece_id','application','layup','strong_axis','cut_width_in','cut_length_in','net_coverage_ft2','raw_blank_ft2','stock_id','sku','operations','physical_volume_in3','status','structural_approval'];
  const members=m.supports?.members||[],active=Boolean(m.supports?.active);
  const supportHead=['material','support_assembly_id','supported_floor','occupied_story','section_width_in','section_depth_in','member_length_in','gross_member_volume_in3','panel_clear_span_in','panel_cut_length_in','catalog_stock_length_in','beam_clear_spans_in','structural_status','quantity_scope','target_kind','surface_id','roof_face_id','projected_member_length_in','profile_member_length_in','projected_clear_span_in','slope_clear_span_in','member_shape_trim_volume_in3','section_depth_role','projected_beam_clear_spans_in','beam_span_scope','assembly_projected_length_in','assembly_profile_length_in'];
  const stockLengths=new Map(m.stocks.map(stock=>[stock.id,stock.length]));
  const pieceRows=m.pieces.map(p=>{
    const row=[p.id,p.application,p.layup,p.strongAxis,p.cutWidth.toFixed(3),p.cutLength.toFixed(3),(p.area/144).toFixed(3),(p.cutWidth*p.cutLength/144).toFixed(3),p.stockId||'UNASSIGNED',p.sku,p.operations.length,p.physicalVolumeIn3??'',p.status,false];
    if(active)row.push('clt',p.supportAssemblyId??p.assemblyId??'',p.supportedFloor??'',p.ownerStoryIndex==null?(p.storyIndex==null?'':p.storyIndex+1):p.ownerStoryIndex+1,'','','','',p.panelClearSpanIn??'',p.panelCutLengthIn??'',stockLengths.get(p.stockId)??'', '', 'NOT_EVALUATED','catalog_clt',p.targetKind??'',p.surfaceId??p.baseDomainId??'',p.faceId??p.roofFaceId??'','','',p.projectedClearSpanIn??p.roofProjectedClearSpanIn??'',p.slopeClearSpanIn??p.roofSlopeClearSpanIn??'','','','','','','');
    return row.map(cell).join(',');
  });
  const memberRows=members.map(member=>[member.id,member.application,'',member.strongAxis??'','','','','','','',0,member.volumeIn3??member.grossVolumeIn3,member.status??'conceptual',false,member.material,member.supportAssemblyId??member.assemblyId,member.supportedFloor,(member.ownerStoryIndex??member.storyIndex)+1,member.sectionWidthIn,member.sectionDepthIn,member.lengthIn,member.grossVolumeIn3??member.volumeIn3,'','','',(member.beamClearSpansIn??[]).join('|'),'NOT_EVALUATED','concept_gross_member_stock_unknown',member.targetKind??(member.supportedFloor==='roof'?'roof':'floor'),member.surfaceId??member.baseDomainId??'',member.faceId??member.roofFaceId??'',member.projectedLengthIn??member.lengthIn,member.profileLengthIn??member.lengthIn,'','',member.shapeTrimVolumeIn3??0,member.sectionDepthInterpretation??(member.application==='beam'?'vertical_concept_depth':'world_y_section_depth'),(member.beamProjectedClearSpansIn??member.projectedBeamClearSpansIn??member.beamClearSpansIn??[]).join('|'),member.beamSpansScope??(member.application==='beam'?'assembly_between_column_contacts':''),member.assemblyProjectedLengthIn??member.projectedLengthIn??member.lengthIn,member.assemblyProfileLengthIn??member.profileLengthIn??member.lengthIn].map(cell).join(','));
  return [(active?[...head,...supportHead]:head).join(','),...pieceRows,...memberRows].join('\n');
}
export function suggest(s) {validate(s);return resizeFootprint(s,{length:Math.max(48,Math.round(s.length/92)*92),width:Math.max(48,Math.round(s.width/92)*92)});}
