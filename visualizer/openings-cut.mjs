// Door, window and garage-door cut-outs in wall panels. A cut-out is a fabrication operation: the panel is still
// ordered whole (its blank is unchanged), the CNC machines the opening and, where it can be noted, the offcut stays
// with the order. Pure and deterministic; no capacity, hardware or price result is produced here.
//
// What Sterling's Design Manual says (pp27-29, data/openings_modifiers.json): openings are machined by CNC and
// coordinated in shop drawings; the preferred bit leaves a 1 in corner radius; door openings ship with a 2 1/2 in base
// that is field cut; window frames can be pre-routed to the exact opening. Edge-distance and spacing figures there are
// illustrations, not universal limits, so none is checked here. Cutting wall panels is not covered by ESR-5053 either.
const EPS=1e-7;
export const DOOR_SHIPPING_BASE_IN=2.5,CUTOUT_CORNER_RADIUS_IN=1,REUSABLE_OFFCUT_IN=12;
export const cutoutSource=Object.freeze({kind:'sterling_machining_guidance',records:['preferred_tool','door_shipping_base','window_routing','performance_review'],
  interpretation:'Openings are CNC machined from the whole panel and coordinated in shop drawings. Square corners are drawn; the preferred 1 in bit radius, the 2 1/2 in door shipping base and edge distances are fabrication details for the shop drawings. The panel around each opening is not checked.',structuralApproval:false});
const wAxisIndex=piece=>Math.abs(piece.widthAxis[0])>.5?0:1;
const extent=(poly,k)=>{let lo=Infinity,hi=-Infinity;for(const p of poly){const v=typeof k==='function'?k(p):p[k];if(v<lo)lo=v;if(v>hi)hi=v;}return [lo,hi];};
// Area of a polygon (world points on a vertical plane) inside a width × height window, as (width coordinate, z).
function areaInside(poly,wa,w0,w1,z0,z1){
  let pts=poly.map(p=>[p[0]*wa[0]+p[1]*wa[1]+p[2]*wa[2],p[2]]);
  for(const [k,v,keepAbove] of [[0,w0,true],[0,w1,false],[1,z0,true],[1,z1,false]]){
    const out=[];
    for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length],da=keepAbove?a[k]-v:v-a[k],db=keepAbove?b[k]-v:v-b[k];
      if(da>=-EPS)out.push(a);
      if(da>EPS&&db<-EPS||da<-EPS&&db>EPS){const t=da/(da-db);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
    pts=out;if(pts.length<3)return 0;
  }
  let s=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}
  return Math.abs(s)/2;
}
/**
 * The cut-outs that fall in one wall panel. `cutouts` are {id,openingId,role:'opening'|'header',openingKind,axis:0|1,
 * line,lo,hi,z0,z1}: the opening's span along its wall (world), the wall line it sits on and its height range.
 * A cut-out matches a panel standing on that line, in that height range, across the part of the wall the panel covers;
 * one that straddles a seam is cut in each piece. Returns {operations, areaIn2 (net of the coverage polygon), offcuts}.
 */
export function cutoutsForPiece(piece,cutouts){
  if(!cutouts?.length||!piece.widthAxis||!piece.extrusion||!piece.solidPolygon&&!piece.polygon)return {operations:[],areaIn2:0,offcuts:[]};
  const axis=wAxisIndex(piece),perp=1-axis,raw=piece.solidPolygon??piece.polygon,wa=piece.widthAxis;
  const [p0,p1]=[raw[0][perp],raw[0][perp]+piece.extrusion[perp]].sort((a,b)=>a-b);
  const [rz0,rz1]=extent(raw,2),[rw0,rw1]=extent(raw,p=>p[0]*wa[0]+p[1]*wa[1]+p[2]*wa[2]);
  const [cw0,cw1]=piece.coverageBounds??[rw0,rw1];
  const operations=[],offcuts=[];let areaIn2=0;
  for(const c of cutouts){
    if(c.axis!==axis||c.line<p0-.01||c.line>p1+.01||c.z1<=rz0+EPS||c.z0>=rz1-EPS)continue;
    const s=Math.max(c.lo,rw0),e=Math.min(c.hi,rw1);if(e-s<=EPS)continue;
    const l0=Math.max(c.z0,rz0),l1=Math.min(c.z1,rz1);if(l1-l0<=EPS)continue;
    const shipping=c.role==='opening'&&c.shippingBaseIn?c.shippingBaseIn:0;
    // A header pocket is recessed into one face: its plane range becomes a fraction of the panel's thickness.
    let d0=0,d1=1;
    if(c.plane){const ext=piece.extrusion[perp],f=q=>(q-raw[0][perp])/ext,a=f(c.plane[0]),b=f(c.plane[1]);d0=Math.max(0,Math.min(a,b));d1=Math.min(1,Math.max(a,b));if(d1-d0<=EPS)continue;}
    operations.push({id:`${c.id}-${piece.id}-cut`,kind:'cutout',role:c.role,openingId:c.openingId,openingKind:c.openingKind,start:s,end:e,depthStart:d0,depthEnd:d1,lengthStart:l0,lengthEnd:l1,
      shippingBaseIn:shipping||null,source:cutoutSource,status:'conceptual'});
    // Net coverage lost: the cut-out within the part of the wall this panel is responsible for.
    areaIn2+=areaInside(piece.polygon,wa,Math.max(c.lo,cw0),Math.min(c.hi,cw1),c.z0,c.z1);
    const w=e-s,h=l1-l0-shipping;
    offcuts.push({operationId:operations.at(-1).id,openingId:c.openingId,role:c.role,widthIn:w,heightIn:Math.max(0,h),areaIn2:w*Math.max(0,h),reusablePotential:w>=REUSABLE_OFFCUT_IN&&h>=REUSABLE_OFFCUT_IN});
  }
  return {operations,areaIn2,offcuts};
}
