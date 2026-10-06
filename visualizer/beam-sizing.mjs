// Preliminary beam and post sizing from first principles: a simply supported glulam beam under a uniform load,
// checked for bending, shear and deflection; a glulam post checked for axial compression with buckling.
// These are design-stage sizes with stated assumptions, not an engineered design.

// Glulam reference design values: 24F-V4 Douglas fir-larch beams and combination 2 DF columns (NDS Supplement,
// Tables 5A and 5B). Wood density for self-weight 35 pcf.
export const GLULAM=Object.freeze({FbPsi:2400,FvPsi:265,EPsi:1.8e6,columnFcPsi:1950,columnEminPsi:0.85e6,densityPcf:35});
// Standard western glulam widths and depths (1½″ laminations).
export const BEAM_WIDTHS_IN=[5.125,6.75,8.75,10.75];
// A beam flush with the wall it sits on may also be 3⅛″ wide (a standard glulam width) to fit a 3½″ stud or 4⅛″ CLT wall.
export const FLUSH_BEAM_WIDTHS_IN=[3.125,...BEAM_WIDTHS_IN];
export const BEAM_DEPTHS_IN=Array.from({length:21},(_,i)=>9+i*1.5);// 9″ … 39″
export const POST_SIZES_IN=[5.125,6.75,8.75,10.75];
// Deflection limits: floors L/360 under live load and L/240 under total; roofs L/240 under snow and L/180 under total.
export const DEFLECTION={floor:{live:360,total:240},roof:{live:240,total:180}};
// Load duration: 1.0 for floor live load, 1.15 for snow.
const CD={floor:1,roof:1.15};

/**
 * Checks a w × d beam over spanIn (in) carrying totalPlf and livePlf (lb per ft, excluding the beam's own weight).
 * The top edge is held sideways by the CLT panels fastened to it, so no lateral-buckling reduction applies.
 */
export function beamChecks({widthIn:b,depthIn:d,spanIn:L,totalPlf,livePlf,kind='floor'}){
  const self=GLULAM.densityPcf*b*d/144,w=(totalPlf+self)/12,wl=livePlf/12;// lb/in
  const S=b*d*d/6,I=b*d**3/12,A=b*d,Lft=L/12;
  const CV=Math.min(1,(21/Lft)**.1*(12/d)**.1*(5.125/b)**.1);
  const M=w*L*L/8,V=w*L/2,fb=M/S,Fb=GLULAM.FbPsi*CD[kind]*CV,fv=1.5*V/A,Fv=GLULAM.FvPsi*CD[kind];
  const dl=5*wl*L**4/(384*GLULAM.EPsi*I),dt=5*w*L**4/(384*GLULAM.EPsi*I),lim=DEFLECTION[kind];
  return {bending:fb/Fb,shear:fv/Fv,liveDeflection:dl/(L/lim.live),totalDeflection:dt/(L/lim.total),selfPlf:self,
    ok:fb<=Fb&&fv<=Fv&&dl<=L/lim.live&&dt<=L/lim.total};
}
/** The lightest standard section that works for this span and load with depth ≤ maxDepthIn, or null. */
export function sizeBeam({spanIn,totalPlf,livePlf,kind='floor',maxDepthIn=24,widths=BEAM_WIDTHS_IN}){
  let best=null;
  for(const d of BEAM_DEPTHS_IN)if(d<=maxDepthIn+1e-9)for(const b of widths){
    if(d<b)continue;const c=beamChecks({widthIn:b,depthIn:d,spanIn,totalPlf,livePlf,kind});
    if(c.ok&&(!best||b*d<best.widthIn*best.depthIn-1e-9||Math.abs(b*d-best.widthIn*best.depthIn)<1e-9&&d<best.depthIn))best={widthIn:b,depthIn:d,checks:c};
  }
  return best;
}
/** Longest span the deepest allowed section can carry (to the nearest inch). */
export function maxBeamSpan({totalPlf,livePlf,kind='floor',maxDepthIn=24}){
  let lo=12,hi=1200;if(!sizeBeam({spanIn:lo,totalPlf,livePlf,kind,maxDepthIn}))return 0;
  while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(sizeBeam({spanIn:mid,totalPlf,livePlf,kind,maxDepthIn}))lo=mid;else hi=mid;}
  return lo;
}
/**
 * Axial use of a b × d post (pinned ends, NDS column stability): 1 means at capacity. A post built into a wall is
 * held sideways by the wall's sheathing and studs, so only its in-wall dimension can buckle (`braced`).
 */
export function postUtilization({loadLb,heightIn,widthIn:b,depthIn:d,kind='floor',braced=false}){
  const least=braced?Math.max(b,d):Math.min(b,d),FcStar=GLULAM.columnFcPsi*CD[kind],FcE=.822*GLULAM.columnEminPsi/(heightIn/least)**2,a=FcE/FcStar,c=.9;
  const CP=(1+a)/(2*c)-Math.sqrt(((1+a)/(2*c))**2-a/c);
  return loadLb/(b*d)/(FcStar*CP);
}
/** The given b × d post if it carries loadLb, or the smallest square post that does (null if none). */
export function sizePost({loadLb,heightIn,kind='floor',widthIn,depthIn,braced=false}){
  if(widthIn&&depthIn){const u=postUtilization({loadLb,heightIn,widthIn,depthIn,kind,braced});return u<=1?{widthIn,depthIn,utilization:u}:null;}
  for(const d of POST_SIZES_IN){const u=postUtilization({loadLb,heightIn,widthIn:d,depthIn:d,kind});if(u<=1)return {widthIn:d,depthIn:d,utilization:u};}
  return null;
}
