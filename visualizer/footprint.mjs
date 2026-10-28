// Pure orthogonal exterior plans. Canonical inches; geometric contacts are not
// engineering approval. The null path preserves the original rectangle exactly.
// effectiveFootprint is the requested outline; effectiveEnclosure subtracts the
// existing ridge-relative setbacks. Custom footprintAreaIn2 measures that gross
// enclosure, while null recipes retain their legacy length × width area meaning.
// Floor rectangles partition the inset enclosure into full connected grain runs.
// Roof outsets dilate the raw outline (the legacy roof still covers end setbacks).
// Every editor returns a complete cloned state. Rebased origins move support and
// keep-open coordinates with the outline; invalid placements reject the edit.
import {validateRecess} from './recess.mjs';
const EPS=1e-8,MAX_VERTICES=64;
const copy=value=>structuredClone(value);
const near=(a,b)=>Math.abs(a-b)<=EPS;
const pointKey=p=>JSON.stringify(p);
const thickness={TL300S:4.125,TL500S:6.875,TL700S:9.625};
function finite(value,label){if(typeof value!=='number'||!Number.isFinite(value))throw Error(`${label}: enter a finite number of inches`);}
function fields(value,keys,label){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(value,k)))throw Error(`${label}: unsupported or missing fields`);}
function dense(value,label){if(!Array.isArray(value)||Object.keys(value).length!==value.length||Object.keys(value).some((k,i)=>k!==String(i)))throw Error(`${label}: provide a dense array without extra fields`);}
function area(poly){return poly.reduce((n,p,i)=>{const q=poly[(i+1)%poly.length];return n+p[0]*q[1]-q[0]*p[1];},0)/2;}
function bounds(poly){return {x0:Math.min(...poly.map(p=>p[0])),x1:Math.max(...poly.map(p=>p[0])),y0:Math.min(...poly.map(p=>p[1])),y1:Math.max(...poly.map(p=>p[1]))};}
function clean(poly){let result=poly.filter((p,i)=>!i||!p.every((v,j)=>near(v,poly[i-1][j]))).map(p=>[...p]);if(result.length>1&&result[0].every((v,j)=>near(v,result.at(-1)[j])))result.pop();let changed=true;while(changed&&result.length>3){changed=false;for(let i=0;i<result.length;i++){const a=result[(i+result.length-1)%result.length],b=result[i],c=result[(i+1)%result.length];if(near(a[0],b[0])&&near(b[0],c[0])||near(a[1],b[1])&&near(b[1],c[1])){result.splice(i,1);changed=true;break;}}}return result;}
function pointInside(p,poly,boundary=true){let result=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i];if(boundary&&Math.abs((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]))<=EPS&&p[0]>=Math.min(a[0],b[0])-EPS&&p[0]<=Math.max(a[0],b[0])+EPS&&p[1]>=Math.min(a[1],b[1])-EPS&&p[1]<=Math.max(a[1],b[1])+EPS)return true;if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])result=!result;}return result;}
function intersects(a,b,c,d){const ax=Math.min(a[0],b[0]),bx=Math.max(a[0],b[0]),ay=Math.min(a[1],b[1]),by=Math.max(a[1],b[1]),cx=Math.min(c[0],d[0]),dx=Math.max(c[0],d[0]),cy=Math.min(c[1],d[1]),dy=Math.max(c[1],d[1]);return Math.min(bx,dx)>=Math.max(ax,cx)-EPS&&Math.min(by,dy)>=Math.max(ay,cy)-EPS;}
function validPolygon(poly,label,{maximum=MAX_VERTICES}={}){dense(poly,label);if(poly.length<4||poly.length>maximum)throw Error(`${label}: provide 4–${maximum} vertices`);for(const p of poly){dense(p,label+' vertex');if(p.length!==2)throw Error(`${label}: each vertex needs exactly x and y`);p.forEach(v=>finite(v,label));}for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],c=poly[(i+2)%poly.length],horizontal=a[1]===b[1],vertical=a[0]===b[0];if(horizontal===vertical)throw Error(`${label}: every wall must have positive length and run horizontally or vertically`);if(horizontal&&near(b[1],c[1])||vertical&&near(b[0],c[0]))throw Error(`${label}: adjacent walls cannot be collinear`);for(let j=i+1;j<poly.length;j++){if(j===i+1||i===0&&j===poly.length-1)continue;if(intersects(a,b,poly[j],poly[(j+1)%poly.length]))throw Error(`${label}: walls self-intersect or touch`);}}if(area(poly)<=EPS)throw Error(`${label}: use one counterclockwise outline with positive area`);return poly;}
const rectangle=r=>[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];
function coordinates(values){return [...new Set(values)].sort((a,b)=>a-b).filter((v,i,a)=>!i||!near(v,a[i-1]));}
function raster(rects,predicate){if(!rects.length)return {xs:[],ys:[],cells:new Set()};const xs=coordinates(rects.flatMap(r=>[r.x0,r.x1])),ys=coordinates(rects.flatMap(r=>[r.y0,r.y1])),cells=new Set();for(let i=0;i<xs.length-1;i++)for(let j=0;j<ys.length-1;j++)if(xs[i+1]-xs[i]>EPS&&ys[j+1]-ys[j]>EPS&&predicate([(xs[i]+xs[i+1])/2,(ys[j]+ys[j+1])/2]))cells.add(`${i},${j}`);return {xs,ys,cells};}
const inRect=(p,r)=>p[0]>r.x0-EPS&&p[0]<r.x1+EPS&&p[1]>r.y0-EPS&&p[1]<r.y1+EPS;
function rectanglesFromRaster({xs,ys,cells},axis='length'){const alongX=axis==='length',widths=alongX?ys:xs,lengths=alongX?xs:ys,strips=[];for(let w=0;w<widths.length-1;w++){const spans=[];let start=null;for(let l=0;l<lengths.length-1;l++){const present=cells.has(alongX?`${l},${w}`:`${w},${l}`);if(present&&start===null)start=lengths[l];if(start!==null&&(!present||l===lengths.length-2)){spans.push([start,present?lengths[l+1]:lengths[l]]);start=null;}}const previous=strips.at(-1);if(previous&&previous.spans.length===spans.length&&spans.every((s,i)=>s.every((v,j)=>near(v,previous.spans[i][j]))))previous.w1=widths[w+1];else strips.push({w0:widths[w],w1:widths[w+1],spans});}return strips.flatMap(s=>s.spans.map(([l0,l1])=>{const r=alongX?{x0:l0,x1:l1,y0:s.w0,y1:s.w1}:{x0:s.w0,x1:s.w1,y0:l0,y1:l1};return {...r,polygon:rectangle(r)};}));}
export function rectangleUnion(rects,{axis='length'}={}){return rectanglesFromRaster(raster(rects,p=>rects.some(r=>inRect(p,r))),axis);}
export function rectangleDifference(rects,cuts,{axis='length'}={}){return rectanglesFromRaster(raster([...rects,...cuts],p=>rects.some(r=>inRect(p,r))&&!cuts.some(r=>inRect(p,r))),axis);}
export function polygonRectangles(poly,{axis='length'}={}){const xs=coordinates(poly.map(p=>p[0])),ys=coordinates(poly.map(p=>p[1])),cells=new Set();for(let i=0;i<xs.length-1;i++)for(let j=0;j<ys.length-1;j++)if(pointInside([(xs[i]+xs[i+1])/2,(ys[j]+ys[j+1])/2],poly,false))cells.add(`${i},${j}`);return rectanglesFromRaster({xs,ys,cells},axis);}
export function rectangleBoundaries(rects){const {xs,ys,cells}=raster(rects,p=>rects.some(r=>inRect(p,r))),edges=new Map();const add=(a,b)=>{const key=pointKey(a);if(edges.has(key))throw Error('Exterior enclosure: boundaries touch at an isolated corner');edges.set(key,[a,b]);};for(const value of cells){const [i,j]=value.split(',').map(Number),x0=xs[i],x1=xs[i+1],y0=ys[j],y1=ys[j+1];if(!cells.has(`${i},${j-1}`))add([x0,y0],[x1,y0]);if(!cells.has(`${i+1},${j}`))add([x1,y0],[x1,y1]);if(!cells.has(`${i},${j+1}`))add([x1,y1],[x0,y1]);if(!cells.has(`${i-1},${j}`))add([x0,y1],[x0,y0]);}const loops=[];while(edges.size){const first=[...edges.values()].sort((a,b)=>a[0][0]-b[0][0]||a[0][1]-b[0][1])[0][0],poly=[],start=pointKey(first);let key=start;do{const edge=edges.get(key);if(!edge)throw Error('Exterior enclosure: broken boundary');poly.push(edge[0]);edges.delete(key);key=pointKey(edge[1]);}while(key!==start);loops.push(clean(poly));}return loops.sort((a,b)=>Math.abs(area(b))-Math.abs(area(a)));}
function edgeRecords(poly,ids){return poly.map((start,i)=>{const end=poly[(i+1)%poly.length],dx=end[0]-start[0],dy=end[1]-start[1],length=Math.abs(dx)+Math.abs(dy),axis=near(dy,0)?'length':'width',inwardNormal=[-dy/length,dx/length].map(v=>v||0);return {id:ids[i],index:i,start:[...start],end:[...end],length,lengthIn:length,axis,inwardNormal,outwardNormal:inwardNormal.map(v=>-v||0),position:axis==='length'?start[1]:start[0],perpendicularAxis:axis==='length'?'y':'x'};});}
export const isCustomFootprint=state=>state.footprint!==null&&state.footprint!==undefined;
export function cloneFootprint(value){return value===null||value===undefined?null:copy(value);}
export function effectiveFootprint(state){return isCustomFootprint(state)?state.footprint.vertices.map(p=>[...p]):[[0,0],[state.length,0],[state.length,state.width],[0,state.width]];}
export function footprintEdges(state){const poly=effectiveFootprint(state),ids=isCustomFootprint(state)?state.footprint.wallIds:poly.map((_,i)=>`exterior-wall-${i+1}`);return edgeRecords(poly,ids);}
export function footprintBounds(state){const b=bounds(effectiveFootprint(state));return {...b,length:b.x1-b.x0,width:b.y1-b.y0};}
export function rawFootprintAreaIn2(state){return area(effectiveFootprint(state));}
export function recessCutRectangles(state){const result=[],U=state.ridge==='width'?state.width:state.length,V=state.ridge==='width'?state.length:state.width;for(const end of ['front','back']){const spec=state.recess?.[end];if(!spec)continue;const a=spec.segment===null?0:spec.segment.start,b=spec.segment===null?V:a+spec.segment.width,u0=end==='front'?0:U-spec.depth,u1=end==='front'?spec.depth:U,r=state.ridge==='width'?{x0:a,x1:b,y0:u0,y1:u1}:{x0:u0,x1:u1,y0:a,y1:b};result.push({...r,end,spec,polygon:rectangle(r)});}return result;}
/**
 * The shell as one floor sees it. A floor with its own outline (shell.floorOutlines, levels 2 and up) uses that outline
 * in place of the drawn footprint; a front or back setback that starts on a higher floor (recess startFloor) leaves this
 * floor's end where it was. With neither this is the shell itself, so every existing house is unchanged. Every per-floor
 * consumer (walls, rooms, stairs, slabs, supports, plans) reads its floor through here.
 */
export function shellAtLevel(state,level){const r=state.recess;if(!Number.isInteger(level))return state;
  const own=state.floorOutlines?.find(f=>f.level===level);
  const keep=spec=>spec&&(spec.startFloor??1)<=level?spec:null,front=r?keep(r.front):null,back=r?keep(r.back):null;
  if(!own&&(!r||front===r.front&&back===r.back))return state;
  return {...state,...(r?{recess:{front,back}}:{}),...(own?{footprint:{version:1,vertices:own.vertices.map(p=>[...p]),wallIds:[...own.wallIds]}}:{})};}
export const hasFloorOutlines=state=>Boolean(state.floorOutlines?.length);
const outlineBounds=state=>[effectiveFootprint(state),...(state.floorOutlines??[]).map(f=>f.vertices)].reduce((b,poly)=>{const q=bounds(poly);return {x0:Math.min(b.x0,q.x0),x1:Math.max(b.x1,q.x1),y0:Math.min(b.y0,q.y0),y1:Math.max(b.y1,q.y1)};},{x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity});
/**
 * Per-floor outlines (optional shell.floorOutlines): [{level, vertices, wallIds}], one entry per floor 2–4 that differs
 * from the ground floor's drawn outline, in ascending level order; absent when every floor follows the ground floor.
 * Each is an orthogonal outline in the house's coordinates with one stable id per outside wall. A floor may be smaller
 * than the one below (its top is open there) or larger (it overhangs), but it must stand partly on the floor below,
 * keep room inside its walls, and the overall length and width are the box around every floor.
 */
export function validateFloorOutlines(state,{wallInsetIn=0}={}){
  if(state.floorOutlines===undefined)return null;const list=state.floorOutlines;dense(list,'Floor outlines');
  if(!list.length)throw Error('Floor outlines: leave them out when every floor follows the ground floor');
  if(!isCustomFootprint(state))throw Error('Floor outlines: the ground floor needs a drawn outline first');
  let previous=1;
  for(const f of list){
    // lowRoofs (optional): outside walls of the floor below whose open area beside them is a low roof, not a balcony.
    // lowRoofPitch (optional): {wallId: steepness in 12} for low roofs that slope (a shed falling away from the wall above).
    fields(f,['level','vertices','wallIds',...['lowRoofs','lowRoofPitch'].filter(k=>Object.hasOwn(f??{},k))],'Floor outline');const label=`Floor ${f.level} outline`;
    if(f.lowRoofs!==undefined){dense(f.lowRoofs,label+' low roofs');if(!f.lowRoofs.length||new Set(f.lowRoofs).size!==f.lowRoofs.length||f.lowRoofs.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error(label+': low roofs name each wall below once (or leave them out)');}
    if(f.lowRoofPitch!==undefined){const p=f.lowRoofPitch;if(!p||typeof p!=='object'||Array.isArray(p)||!Object.keys(p).length||Object.entries(p).some(([id,v])=>!f.lowRoofs?.includes(id)||typeof v!=='number'||!Number.isFinite(v)||v<1||v>6))throw Error(label+': a sloped low roof names its walls below, each 1 to 6 in 12 (or leave it out)');}
    if(!Number.isInteger(f.level)||f.level<=previous||f.level>state.storyHeights.length)throw Error('Floor outlines: one per upper floor (2–'+state.storyHeights.length+'), in order');previous=f.level;
    validPolygon(f.vertices,label);dense(f.wallIds,label+' wall IDs');
    if(f.wallIds.length!==f.vertices.length||new Set(f.wallIds).size!==f.wallIds.length||f.wallIds.some(id=>typeof id!=='string'||!id.length||id.length>128||!/^[A-Za-z0-9_-]+$/.test(id)))throw Error(label+': each outside wall needs one unique stable ID');
    const here=shellAtLevel(state,f.level),below=shellAtLevel(state,f.level-1);
    if(!occupiedRectangles(here,{wallInsetIn}).length)throw Error(label+' must keep room inside its walls');
    const shared=rectangleIntersection(polygonRectangles(effectiveEnclosure(here)),polygonRectangles(effectiveEnclosure(below)));
    if(!shared.some(r=>r.x1-r.x0>EPS&&r.y1-r.y0>EPS))throw Error(`Floor ${f.level} must stand at least partly on floor ${f.level-1}`);
  }
  return list;
}
export function rectangleIntersection(a,b,{axis='length'}={}){return rectanglesFromRaster(raster([...a,...b],p=>a.some(r=>inRect(p,r))&&b.some(r=>inRect(p,r))),axis);}
const sameOutline=(a,b)=>a===b||JSON.stringify(effectiveEnclosure(a))===JSON.stringify(effectiveEnclosure(b));
/**
 * The slab on top of floor `level`, inside that floor's outside walls: `floor` is the part the floor above stands on
 * (inside its walls too), `exposed` the part outside the floor above's rooms (under its new walls and open to the sky,
 * where a balcony deck goes) and `overhang` the part of the floor above that reaches past this floor's walls. A house
 * whose floors share one outline has neither, and its floor is exactly occupiedRectangles of the shell.
 */
export function slabParts(state,level,{wallInsetIn,axis=state.floorAxis??'length'}={}){
  const lower=shellAtLevel(state,level),upper=shellAtLevel(state,level+1),below=occupiedRectangles(lower,{wallInsetIn,axis});
  if(sameOutline(lower,upper))return {floor:below,exposed:[],overhang:[]};
  const above=occupiedRectangles(upper,{wallInsetIn,axis});
  // Where the floor above reaches past this floor's outside walls, the slab carries on out to its outside face.
  const overhang=rectangleDifference(polygonRectangles(effectiveEnclosure(upper)),polygonRectangles(effectiveEnclosure(lower)),{axis});
  return {floor:rectangleIntersection(below,above,{axis}),exposed:rectangleDifference(below,above,{axis}),overhang};
}
/**
 * The open edges of decks on top of a lower floor: stretches of that floor's outside walls with deck just inside and no
 * wall or room of the floor above on top. Each is a line on the outer face of the lower wall, where a railing goes.
 */
export function deckEdges(lowerState,upperState,decks,{wallInsetIn}){
  // The floor above's porch side walls stand on the lower walls too (a recessed balcony has walls at its sides).
  if(!decks.length)return [];const upper=effectiveEnclosure(upperState),sides=porchSideStrips(upperState,{wallInsetIn}),out=[];
  for(const e of enclosureEdges(lowerState)){
    const q=e.axis==='length'?0:1,lo=Math.min(e.start[q],e.end[q]),hi=Math.max(e.start[q],e.end[q]);
    const cuts=coordinates([lo,hi,...decks.flatMap(r=>q===0?[r.x0,r.x1]:[r.y0,r.y1]),...upper.map(p=>p[q])].filter(v=>v>=lo-EPS&&v<=hi+EPS));
    let run=null;
    for(let i=0;i<cuts.length-1;i++){
      const at=depth=>{const p=[0,0];p[q]=(cuts[i]+cuts[i+1])/2;p[1-q]=e.position+e.inwardNormal[1-q]*depth;return p;};
      const open=decks.some(r=>inRect(at(wallInsetIn+.5),r))&&!pointInside(at(wallInsetIn/2),upper,false)&&!sides.some(r=>inRect(at(wallInsetIn/2),r));
      if(!open){run=null;continue;}
      if(run&&near(run.end,cuts[i]))run.end=cuts[i+1];else{run={edge:e,start:cuts[i],end:cuts[i+1]};out.push(run);}
    }
  }
  return out.map(({edge,start,end})=>{const q=edge.axis==='length'?0:1,point=v=>{const p=[0,0];p[q]=v;p[1-q]=edge.position;return p;};
    return {edgeId:edge.id,axis:edge.axis,position:edge.position,outwardNormal:[...edge.outwardNormal],start,end,points:[point(start),point(end)]};});
}
export function effectiveEnclosure(state){const poly=effectiveFootprint(state),cuts=recessCutRectangles(state);if(!cuts.length)return poly;const loops=rectangleBoundaries(rectangleDifference(polygonRectangles(poly),cuts));if(loops.length!==1||area(loops[0])<=EPS)throw Error('Exterior enclosure: setbacks must leave one connected occupied outline without holes');validPolygon(loops[0],'Exterior enclosure',{maximum:256});return loops[0];}
export function footprintAreaIn2(state){return isCustomFootprint(state)?area(effectiveEnclosure(state)):state.length*state.width;}
function offsetInward(poly,inset){if(!inset)return poly.map(p=>[...p]);const edges=edgeRecords(poly,poly.map((_,i)=>String(i))),result=poly.map((p,i)=>{const previous=edges[(i+edges.length-1)%edges.length],current=edges[i];return p.map((v,j)=>v+inset*(previous.inwardNormal[j]+current.inwardNormal[j]));});validPolygon(result,'Occupied wall inset',{maximum:256});for(let i=0;i<result.length;i++){const e=edges[i],q=result[(i+1)%result.length],p=result[i];if((q[0]-p[0])*(e.end[0]-e.start[0])+(q[1]-p[1])*(e.end[1]-e.start[1])<=EPS||!pointInside(p,poly))throw Error('Exterior outline: a wing or neck is too narrow for the wall thickness');}return result;}
export function occupiedRectangles(state,{wallInsetIn=0,axis=state.floorAxis??'length'}={}){finite(wallInsetIn,'Wall inset');if(wallInsetIn<0)throw Error('Wall inset must be zero or positive');return polygonRectangles(offsetInward(effectiveEnclosure(state),wallInsetIn),{axis}).map((r,i)=>({...r,id:`occupied-plan-${i+1}`}));}
export function expandedFootprintRectangles(state,{xOutsetIn=0,yOutsetIn=0,axis='length'}={}){for(const [name,value]of [['x outset',xOutsetIn],['y outset',yOutsetIn]]){finite(value,name);if(value<0)throw Error('Roof outset must be zero or positive');}return rectangleUnion(polygonRectangles(effectiveFootprint(state)).map(r=>({x0:r.x0-xOutsetIn,x1:r.x1+xOutsetIn,y0:r.y0-yOutsetIn,y1:r.y1+yOutsetIn})),{axis});}
export function enclosureEdges(state){
  const requested=footprintEdges(state),cuts=recessCutRectangles(state),poly=effectiveEnclosure(state),uses=new Map();
  return edgeRecords(poly,poly.map((_,i)=>`enclosure-wall-${i+1}`)).map(e=>{
    const mid=[(e.start[0]+e.end[0])/2,(e.start[1]+e.end[1])/2];
    const parent=requested.find(r=>r.axis===e.axis&&near(r.position,e.position)&&mid[e.axis==='length'?0:1]>=Math.min(r.start[e.axis==='length'?0:1],r.end[e.axis==='length'?0:1])-EPS&&mid[e.axis==='length'?0:1]<=Math.max(r.start[e.axis==='length'?0:1],r.end[e.axis==='length'?0:1])+EPS);
    if(parent){const n=(uses.get(parent.id)??0)+1;uses.set(parent.id,n);return {...e,id:n===1?parent.id:`${parent.id}-remnant-${n}`,sourceWallId:parent.id,editableFootprintWallId:parent.id,source:{kind:'footprint_wall',wallId:parent.id}};}
    const cut=cuts.find(r=>inRect(mid,r)&&(e.axis==='length'?(near(mid[1],r.y0)||near(mid[1],r.y1)):(near(mid[0],r.x0)||near(mid[0],r.x1))));
    const end=cut?.end??null,facade=state.ridge==='width'?e.axis==='length':e.axis==='width',role=facade?'facade':'return';
    const field=facade?'depth':((state.ridge==='length'?e.position: e.position)=== (state.ridge==='length'?cut?.y0:cut?.x0)?'segment.start':'segment.width');
    const base=`recess-${end??'composed'}-${facade?'facade':field==='segment.start'?'return-low':'return-high'}`,n=(uses.get(base)??0)+1;uses.set(base,n);
    return {...e,id:`${base}-${n}`,sourceWallId:null,editableFootprintWallId:null,recessEnd:end,recessPart:role,recessField:field,source:{kind:'recess_wall',end,part:role,field}};
  });
}
// Corner cells have one owner. This partitions the exact wall ring rather than
// extruding every edge through another wall at convex or reentrant corners.
/**
 * Walls along the outline where it runs past a porch. A rectangular plan keeps its side walls full length, so a porch
 * at either end has a wall on each side; a drawn outline (L, stepped, a moved wall) gets the same walls here. One strip
 * per stretch of outline edge that bounds a porch from the side, one wall thickness into the porch. A part-width porch's
 * inner side is already an enclosure wall (a return) and is not repeated.
 */
export function porchSideStrips(state,{wallInsetIn}={}){
  finite(wallInsetIn,'Wall thickness');if(wallInsetIn<=0)throw Error('Wall thickness must be positive');
  const cuts=recessCutRectangles(state);if(!cuts.length)return [];
  const lateral=state.ridge==='width'?'width':'length',q=lateral==='length'?0:1,out=[];
  for(const r of cuts){const [lo,hi]=q===0?[r.x0,r.x1]:[r.y0,r.y1];
    for(const e of footprintEdges(state).filter(e=>e.axis===lateral)){
      const side=q===0?[r.y0,r.y1]:[r.x0,r.x1];if(!side.some(v=>near(v,e.position)))continue;
      const a=Math.max(lo,Math.min(e.start[q],e.end[q])),b=Math.min(hi,Math.max(e.start[q],e.end[q]));if(b-a<=EPS)continue;
      const n=e.inwardNormal[1-q],c0=Math.min(e.position,e.position+n*wallInsetIn),c1=Math.max(e.position,e.position+n*wallInsetIn);
      const rect=q===0?{x0:a,x1:b,y0:c0,y1:c1}:{x0:c0,x1:c1,y0:a,y1:b};
      out.push({...rect,polygon:rectangle(rect),edge:{...e,editableFootprintWallId:e.id,sourceWallId:e.id,recessEnd:r.end,recessPart:'porch_side',source:{kind:'footprint_wall',wallId:e.id}},segmentId:e.id,stripId:`${e.id}-porch-${r.end}-${out.length+1}`});}
  }
  return out;
}
export function footprintWallStrips(state,{wallInsetIn}={}){
  finite(wallInsetIn,'Wall thickness');if(wallInsetIn<=0)throw Error('Wall thickness must be positive');
  const outer=effectiveEnclosure(state),inner=offsetInward(outer,wallInsetIn),edges=enclosureEdges(state);
  const plan=polygonRectangles(outer),cuts=polygonRectangles(inner),grid=raster([...plan,...cuts],p=>pointInside(p,outer,false)&&!pointInside(p,inner,false));
  const assigned=new Map(edges.map(e=>[e.id,new Set()]));
  for(const cell of grid.cells){
    const [i,j]=cell.split(',').map(Number),p=[(grid.xs[i]+grid.xs[i+1])/2,(grid.ys[j]+grid.ys[j+1])/2];
    const eligible=edges.filter(e=>{const q=e.axis==='length'?0:1,d=(p[0]-e.start[0])*e.inwardNormal[0]+(p[1]-e.start[1])*e.inwardNormal[1];return d>=-EPS&&d<=wallInsetIn+EPS&&p[q]>=Math.min(e.start[q],e.end[q])-wallInsetIn-EPS&&p[q]<=Math.max(e.start[q],e.end[q])+wallInsetIn+EPS;});
    eligible.sort((a,b)=>Number(b.axis===state.ridge)-Number(a.axis===state.ridge)||a.index-b.index);
    if(!eligible.length)throw Error('Wall ring has an unresolved corner cell');assigned.get(eligible[0].id).add(cell);
  }
  return edges.flatMap(e=>rectanglesFromRaster({...grid,cells:assigned.get(e.id)},e.axis).map((r,i)=>({...r,edge:e,segmentId:e.id,stripId:`${e.id}-strip-${i+1}`})));
}
export function validateFootprint(state,{wallInsetIn=0}={}){if(state.footprint===undefined)throw Error('Footprint: use explicit null for a rectangular plan');if(!isCustomFootprint(state)){validateFloorOutlines(state,{wallInsetIn});return null;}const f=state.footprint;fields(f,['version','vertices','wallIds'],'Footprint');if(f.version!==1)throw Error('Footprint: unsupported version');validPolygon(f.vertices,'Footprint');dense(f.wallIds,'Footprint wall IDs');if(f.wallIds.length!==f.vertices.length||new Set(f.wallIds).size!==f.wallIds.length||f.wallIds.some(id=>typeof id!=='string'||!id.length||id.length>128||!/^[A-Za-z0-9_-]+$/.test(id)))throw Error('Footprint: each outgoing wall needs one unique stable ID');const b=hasFloorOutlines(state)?(q=>({...q,length:q.x1-q.x0,width:q.y1-q.y0}))(outlineBounds(state)):footprintBounds(state);if(!near(b.x0,0)||!near(b.y0,0)||!near(b.length,state.length)||!near(b.width,state.width))throw Error('Footprint bounds must start at zero and equal the overall length and width');if(b.length<48||b.length>1200||b.width<48||b.width>1200)throw Error('Footprint overall dimensions must be 48–1200 inches');finite(wallInsetIn,'Wall inset');if(wallInsetIn<0)throw Error('Wall inset must be zero or positive');if(!occupiedRectangles(state,{wallInsetIn}).length)throw Error('Footprint must retain positive occupied area');validateFloorOutlines(state,{wallInsetIn});return f;}
function nextIds(ids,count){const result=[];for(let i=1;result.length<count;i++){const id=`exterior-wall-${i}`;if(!ids.includes(id)&&!result.includes(id))result.push(id);}return result;}
function editable(state){const next=copy(state);next.footprint={version:1,vertices:effectiveFootprint(state),wallIds:footprintEdges(state).map(e=>e.id)};return next;}
function ensureExistingPlacement(next){
  const occupied=occupiedRectangles(next,{wallInsetIn:thickness[next.wallPly]??0});
  const check=(r,label)=>{if(rectangleDifference([r],occupied).length){const error=Error(`${label} falls outside the occupied outline; move it or explicitly remove it before changing this wall`);error.proposedState=copy(next);error.placementKind=label.includes('zone')?'keep_open_zone':'support';throw error;}};
  for(const a of next.supportLayout?.assemblies??[]){const w=a.kind==='bearing_wall'?thickness[a.layup]:a.beam.width;check(a.axis==='length'?{x0:a.start,x1:a.end,y0:a.position-w/2,y1:a.position+w/2}:{x0:a.position-w/2,x1:a.position+w/2,y0:a.start,y1:a.end},'An existing support');for(const c of a.columns??[]){const x=a.axis==='length'?c.at:a.position,y=a.axis==='length'?a.position:c.at;check({x0:x-c.width/2,x1:x+c.width/2,y0:y-c.depth/2,y1:y+c.depth/2},'An existing post');}}
  for(const z of next.supportLayout?.keepOpenZones??[])check({x0:z.x,x1:z.x+z.width,y0:z.y,y1:z.y+z.depth},'An existing keep-open zone');
}
function edited(next){const b=hasFloorOutlines(next)?outlineBounds(next):bounds(next.footprint.vertices),dx=-b.x0,dy=-b.y0;next.footprint.vertices=next.footprint.vertices.map(p=>[p[0]+dx,p[1]+dy]);for(const f of next.floorOutlines??[])f.vertices=f.vertices.map(p=>[p[0]+dx,p[1]+dy]);next.length=b.x1-b.x0;next.width=b.y1-b.y0;if(next.supportLayout){for(const a of next.supportLayout.assemblies){a.position+=a.axis==='length'?dy:dx;a.start+=a.axis==='length'?dx:dy;a.end+=a.axis==='length'?dx:dy;for(const p of a.columns??[])p.at+=a.axis==='length'?dx:dy;}for(const z of next.supportLayout.keepOpenZones){z.x+=dx;z.y+=dy;}}validateRecess(next,thickness[next.wallPly]??4.125);validateFootprint(next,{wallInsetIn:thickness[next.wallPly]??0});ensureExistingPlacement(next);return next;}
export function resizeFootprint(state,{length=state.length,width=state.width}){finite(length,'Overall length');finite(width,'Overall width');if(length<48||length>1200||width<48||width>1200)throw Error('Overall dimensions must be 48–1200 inches');const next=copy(state);if(isCustomFootprint(state)){next.footprint.vertices=state.footprint.vertices.map(p=>[p[0]*length/state.length,p[1]*width/state.width]);for(const f of next.floorOutlines??[])f.vertices=f.vertices.map(p=>[p[0]*length/state.length,p[1]*width/state.width]);next.length=length;next.width=width;return edited(next);}next.length=length;next.width=width;validateRecess(next,thickness[next.wallPly]??4.125);ensureExistingPlacement(next);return next;}
export function pushFootprintWall(state,id,offsetIn){finite(offsetIn,'Wall push');const next=editable(state),e=footprintEdges(next).find(e=>e.id===id);if(!e)throw Error('Select an existing exterior wall');for(const i of [e.index,(e.index+1)%next.footprint.vertices.length])next.footprint.vertices[i]=next.footprint.vertices[i].map((v,j)=>v+offsetIn*e.inwardNormal[j]);return edited(next);}
/**
 * Drag one outside wall of an upper floor in or out: only that floor changes. It gets its own outline in
 * shell.floorOutlines (a box house gets a drawn ground outline first), and an outline that ends up the same as the ground
 * floor's is dropped again, so the house is back to one outline. Floors without their own outline keep following the
 * ground floor. A setback's walls are changed in the Porch step instead.
 */
export function pushFloorOutlineWall(state,level,id,offsetIn){
  finite(offsetIn,'Wall push');if(!Number.isInteger(level)||level<2||level>state.storyHeights.length)throw Error('Choose an upper floor');
  const next=editable(state),list=next.floorOutlines??[];let entry=list.find(f=>f.level===level);
  if(!entry){entry={level,vertices:next.footprint.vertices.map(p=>[...p]),wallIds:[...next.footprint.wallIds]};list.push(entry);list.sort((a,b)=>a.level-b.level);}
  next.floorOutlines=list;
  const here=shellAtLevel(next,level),e=enclosureEdges(here).find(e=>e.id===id);if(!e)throw Error('Select an existing exterior wall');
  if(!e.editableFootprintWallId)throw Error('This wall belongs to the porch or balcony; change it in the Porch step');
  const raw=footprintEdges(here).find(r=>r.id===e.editableFootprintWallId);
  for(const i of [raw.index,(raw.index+1)%entry.vertices.length])entry.vertices[i]=entry.vertices[i].map((v,j)=>v+offsetIn*raw.inwardNormal[j]);
  entry.vertices=clean(entry.vertices);if(entry.vertices.length!==entry.wallIds.length)throw Error('That would close up a wall of this floor; drag it less far');
  if(JSON.stringify(entry.vertices)===JSON.stringify(next.footprint.vertices)&&JSON.stringify(entry.wallIds)===JSON.stringify(next.footprint.wallIds)&&!entry.lowRoofs)list.splice(list.indexOf(entry),1);
  if(list.length)return edited(next);
  delete next.floorOutlines;const result=edited(next);backToBox(result);return result;
}
// With every floor on one outline again, a plain rectangle goes back to the box plan it came from (footprint null), so
// the house builds exactly as it did before a floor was shaped.
function backToBox(next){
  delete next.floorOutlines;const L=next.length,W=next.width;
  if(next.footprint&&JSON.stringify(next.footprint.vertices)===JSON.stringify([[0,0],[L,0],[L,W],[0,W]])&&JSON.stringify(next.footprint.wallIds)===JSON.stringify(nextIds([],4)))next.footprint=null;
}
/** An upper floor back to the ground floor's outline (its own outline, and any low-roof choices on it, removed). */
export function matchGroundOutline(state,level){
  if(!state.floorOutlines?.some(f=>f.level===level))return state;const next=copy(state);
  next.floorOutlines=next.floorOutlines.filter(f=>f.level!==level);if(next.floorOutlines.length)return edited(next);
  // The overall size shrinks back to the ground floor's (edited); then a plain rectangle is the box plan again.
  delete next.floorOutlines;const result=edited(next);backToBox(result);return result;
}
export function setFootprintWallPosition(state,id,position){finite(position,'Wall position');const e=footprintEdges(state).find(e=>e.id===id);if(!e)throw Error('Select an existing exterior wall');return pushFootprintWall(state,id,(position-e.position)*e.inwardNormal[e.perpendicularAxis==='x'?0:1]);}
function actualEdge(state,id){const e=enclosureEdges(state).find(e=>e.id===id);if(!e)throw Error('Select an existing exterior wall');return e;}
function recessEdited(next,id,expected={}){
  validateRecess(next,thickness[next.wallPly]??4.125);validateFootprint(next,{wallInsetIn:thickness[next.wallPly]??0});
  // The composed path is checked even for a legacy null footprint.
  occupiedRectangles(next,{wallInsetIn:thickness[next.wallPly]??0});ensureExistingPlacement(next);
  const edge=actualEdge(next,id);for(const [key,value]of Object.entries(expected))if(!near(edge[key],value))throw Error('This wall edit cannot produce that exact length or position within the current outline; change the adjoining wall or setback interval first');
  return next;
}
export function pushEnclosureWall(state,id,offsetIn){
  finite(offsetIn,'Wall push');const e=actualEdge(state,id);
  if(e.editableFootprintWallId){const next=pushFootprintWall(state,e.editableFootprintWallId,offsetIn);return recessEdited(next,id);}
  return setEnclosureWallPosition(state,id,e.position+offsetIn*e.inwardNormal[e.perpendicularAxis==='x'?0:1]);
}
export function setEnclosureWallPosition(state,id,position){
  finite(position,'Wall position');const e=actualEdge(state,id),next=copy(state);
  if(e.editableFootprintWallId){const result=setFootprintWallPosition(state,e.editableFootprintWallId,position);return recessEdited(result,id);}
  const spec=next.recess?.[e.recessEnd];if(!spec)throw Error('This composed wall has no editable setback source');
  if(e.recessPart==='facade'){const U=state.ridge==='length'?state.length:state.width;spec.depth=e.recessEnd==='front'?position:U-position;}
  else{const V=state.ridge==='length'?state.width:state.length,a=spec.segment?.start??0,b=a+(spec.segment?.width??V);spec.segment=e.recessField==='segment.start'?{start:position,width:b-position}:{start:a,width:position-a};}
  return recessEdited(next,id,{position});
}
export function setEnclosureWallLength(state,id,lengthIn){
  finite(lengthIn,'Wall length');if(lengthIn<=EPS)throw Error('Wall length must be positive');const e=actualEdge(state,id);
  if(e.editableFootprintWallId){const raw=footprintEdges(state).find(r=>r.id===e.editableFootprintWallId),next=setFootprintWallLength(state,raw.id,raw.length+lengthIn-e.length);return recessEdited(next,id,{length:lengthIn});}
  const next=copy(state),spec=next.recess?.[e.recessEnd];if(!spec)throw Error('This composed wall has no editable setback source');
  if(e.recessPart==='return')spec.depth+=lengthIn-e.length;
  else{const q=state.ridge==='length'?1:0,sign=Math.sign(e.end[q]-e.start[q]),finish=e.start[q]+sign*lengthIn;spec.segment={start:Math.min(e.start[q],finish),width:lengthIn};}
  return recessEdited(next,id,{length:lengthIn});
}
export function setFootprintWallLength(state,id,lengthIn){finite(lengthIn,'Wall length');if(lengthIn<=EPS)throw Error('Wall length must be positive');const next=editable(state),e=footprintEdges(next).find(e=>e.id===id);if(!e)throw Error('Select an existing exterior wall');const delta=lengthIn-e.length,tangent=e.start.map((v,j)=>(e.end[j]-v)/e.length);for(const i of [(e.index+1)%next.footprint.vertices.length,(e.index+2)%next.footprint.vertices.length])next.footprint.vertices[i]=next.footprint.vertices[i].map((v,j)=>v+delta*tangent[j]);return edited(next);}
export function addFootprintStep(state,id,{startIn,lengthIn,depthIn}){for(const [name,value]of [['Step start',startIn],['Step length',lengthIn],['Step depth',depthIn]])finite(value,name);const next=editable(state),e=footprintEdges(next).find(e=>e.id===id);if(!e)throw Error('Select an existing exterior wall');if(startIn<=EPS||lengthIn<=EPS||depthIn<=EPS||startIn+lengthIn>=e.length-EPS)throw Error('Step: use a positive inward depth and leave a positive wall length on both sides');const tangent=e.start.map((v,j)=>(e.end[j]-v)/e.length),p=e.start.map((v,j)=>v+startIn*tangent[j]),q=e.start.map((v,j)=>v+(startIn+lengthIn)*tangent[j]),a=p.map((v,j)=>v+depthIn*e.inwardNormal[j]),b=q.map((v,j)=>v+depthIn*e.inwardNormal[j]);next.footprint.vertices.splice(e.index+1,0,p,a,b,q);next.footprint.wallIds.splice(e.index+1,0,...nextIds(next.footprint.wallIds,4));return edited(next);}
export function footprintPreset(state,kind){const next=copy(state),L=state.length,W=state.width;let vertices;if(kind==='rectangle')vertices=[[0,0],[L,0],[L,W],[0,W]];else if(kind==='l')vertices=[[0,0],[L,0],[L,W*.6],[L*.6,W*.6],[L*.6,W],[0,W]];else if(kind==='step'||kind==='stepped')vertices=[[0,0],[L,0],[L,W*.3],[L*.75,W*.3],[L*.75,W*.7],[L,W*.7],[L,W],[0,W]];else throw Error('Choose rectangle, L-shaped or stepped footprint');const old=footprintEdges(state).map(e=>e.id),extra=nextIds(old,Math.max(0,vertices.length-old.length)),ids=vertices.map((_,i)=>old[i]??extra[i-old.length]);next.footprint={version:1,vertices,wallIds:ids};delete next.floorOutlines;return edited(next);}
