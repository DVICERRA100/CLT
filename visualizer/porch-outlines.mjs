// A balcony open to the sky, written as floor outlines: the Porch step's shortcut for shell.floorOutlines. From the floor
// it steps back on up, each floor's outline is the ground floor's outline minus one rectangle at the front or back end
// (ridge-local, measured like shell.recess: depth along the ridge, an optional part-width segment across it). The open
// top it leaves is an ordinary floor-outline open top (floor-outlines.mjs): a deck with a railing on its open edges, or
// a low roof, and its walls drag on the plan like any floor outline's.
// shell.recess keeps what floor outlines cannot say: an open porch under the main roof (the ground floor is narrower
// than the roof, with porch side walls, posts and beams), and a balcony under the roof (the main roof and the upper
// floors' side walls carry on over it). Saved houses keep their recess and build exactly as before.
import {hasFloorOutlines,isCustomFootprint,effectiveFootprint,footprintEdges,polygonRectangles,rectangleDifference,rectangleBoundaries,validateFootprint} from './footprint.mjs';
const EPS=1e-6,ENDS=['front','back'],T={TL300S:4.125,TL500S:6.875,TL700S:9.625};
const copy=v=>structuredClone(v);
const dims=s=>s.ridge==='width'?{U:s.width,V:s.length}:{U:s.length,V:s.width};
const near=(a,b)=>Math.abs(a-b)<=EPS;
// The rectangle a setback takes out of the house, in world inches.
function cutOf(s,end,spec){
  const {U,V}=dims(s),a=spec.segment?spec.segment.start:0,b=spec.segment?a+spec.segment.width:V,u0=end==='front'?0:U-spec.depth,u1=end==='front'?spec.depth:U;
  return s.ridge==='width'?{x0:a,x1:b,y0:u0,y1:u1}:{x0:u0,x1:u1,y0:a,y1:b};
}
const ground=s=>polygonRectangles(effectiveFootprint(s));
const sameRects=(a,b)=>rectangleDifference(a,b).length===0&&rectangleDifference(b,a).length===0;
// The outline of floor `level` with these setbacks, or null when none reaches it (the floor follows the ground floor).
function outlineAt(s,level,specs){
  const cuts=ENDS.filter(e=>specs[e]&&level>=specs[e].startFloor).map(e=>cutOf(s,e,specs[e]));if(!cuts.length)return null;
  const loops=rectangleBoundaries(rectangleDifference(ground(s),cuts));
  if(loops.length!==1)throw Error('That setback would split the floor in two; make it shallower or narrower');
  return loops[0];
}
/**
 * The open-to-the-sky balconies a house's floor outlines describe: {front, back}, each {depth, segment, startFloor} or
 * null, and custom:true when the outlines are something else (an upper floor shaped on the plan), which the Porch step
 * leaves to the plan.
 */
export function outlineSetbacks(s){
  const none={front:null,back:null,custom:false};if(!hasFloorOutlines(s))return none;
  const G=ground(s),{U}=dims(s),u=s.ridge==='width'?['y0','y1']:['x0','x1'],v=s.ridge==='width'?['x0','x1']:['y0','y1'],found={front:null,back:null};
  for(let level=2;level<=s.storyHeights.length;level++){
    const entry=s.floorOutlines.find(f=>f.level===level),mine=entry?polygonRectangles(entry.vertices):G;
    if(rectangleDifference(mine,G).length)return {...none,custom:true};
    const cut=rectangleDifference(G,mine);
    for(const end of ENDS){
      const part=cut.filter(r=>end==='front'?near(r[u[0]],0):near(r[u[1]],U));if(!part.length)continue;
      const lo=Math.min(...part.map(r=>r[v[0]])),hi=Math.max(...part.map(r=>r[v[1]])),depth=end==='front'?Math.max(...part.map(r=>r[u[1]])):U-Math.min(...part.map(r=>r[u[0]]));
      const full={depth,segment:null},spec=sameRects(rectangleDifference(G,[cutOf(s,end,full)]),rectangleDifference(G,part))?full:{depth,segment:{start:lo,width:hi-lo}};
      const seen=found[end];
      if(!seen)found[end]={...spec,startFloor:level};
      else if(!near(seen.depth,spec.depth)||JSON.stringify(seen.segment)!==JSON.stringify(spec.segment))return {...none,custom:true};
    }
    for(const end of ENDS)if(found[end]&&found[end].startFloor<level&&!cut.some(r=>end==='front'?near(r[u[0]],0):near(r[u[1]],U)))return {...none,custom:true};
  }
  // Exactly what these setbacks would write, floor by floor; anything else was shaped on the plan.
  try{for(let level=2;level<=s.storyHeights.length;level++){
    const entry=s.floorOutlines.find(f=>f.level===level),want=outlineAt(s,level,found);
    if(!sameRects(entry?polygonRectangles(entry.vertices):G,want?polygonRectangles(want):G))return {...none,custom:true};
  }}catch{return {...none,custom:true};}
  return {...found,custom:false};
}
/** The setback at one end as the Porch step shows it: shell.recess's, or an open-to-the-sky balcony (outline:true). */
export function porchSpec(s,end){
  if(s.recess?.[end])return s.recess[end];const o=outlineSetbacks(s)[end];
  return o?{depth:o.depth,segment:o.segment?{...o.segment}:null,balconyFloor:o.startFloor,accessRequired:true,startFloor:o.startFloor,outline:true}:null;
}
// Stable wall ids for an upper floor's outline: an edge on the line of a ground-floor wall keeps that wall's id, a new
// edge (the stepped-back wall, its returns) gets the next free one.
function wallIdsFor(s,vertices,old){
  const ref=footprintEdges(s),used=new Set(),taken=new Set([...ref.map(e=>e.id),...(old?.wallIds??[])]),ids=[];
  const fresh=()=>{for(let i=1;;i++){const id='exterior-wall-'+i;if(!taken.has(id)&&!used.has(id))return id;}};
  vertices.forEach((p,i)=>{const q=vertices[(i+1)%vertices.length],axis=near(p[1],q[1])?'length':'width',k=axis==='length'?0:1,lo=Math.min(p[k],q[k]),hi=Math.max(p[k],q[k]),pos=axis==='length'?p[1]:p[0];
    const hit=ref.find(e=>e.axis===axis&&near(e.position,pos)&&!used.has(e.id)&&Math.min(hi,Math.max(e.start[k],e.end[k]))-Math.max(lo,Math.min(e.start[k],e.end[k]))>EPS);
    const id=hit?hit.id:fresh();used.add(id);ids.push(id);});
  return ids;
}
/**
 * The shell with these open-to-the-sky balconies ({front, back}: {depth, segment, startFloor} or null), written as floor
 * outlines; a box house gets a drawn ground outline, and goes back to the box plan when none is left. A floor's own
 * low-roof choices stay with it. Throws in words when the house cannot take it.
 */
export function withOutlineSetbacks(s,specs){
  const next=copy(s),n=next.storyHeights.length,boxed=!isCustomFootprint(next);
  if(boxed)next.footprint={version:1,vertices:effectiveFootprint(next),wallIds:footprintEdges(next).map(e=>e.id)};
  for(const end of ENDS){const sp=specs[end];if(!sp)continue;
    if(next.recess?.[end])throw Error('That end already has a porch; choose one or the other');
    if(!(sp.depth>0)||!Number.isInteger(sp.startFloor)||sp.startFloor<2||sp.startFloor>n)throw Error('A balcony open to the sky needs a floor above the ground floor to step back');}
  const entries=[];
  for(let level=2;level<=n;level++){
    const vertices=outlineAt(next,level,specs);if(!vertices)continue;
    const old=s.floorOutlines?.find(f=>f.level===level);
    entries.push({level,vertices,wallIds:wallIdsFor(next,vertices,old),...(old?.lowRoofs?{lowRoofs:[...old.lowRoofs]}:{}),...(old?.lowRoofPitch?{lowRoofPitch:{...old.lowRoofPitch}}:{})});
  }
  if(entries.length)next.floorOutlines=entries;
  else{delete next.floorOutlines;const L=next.length,W=next.width;
    if(JSON.stringify(next.footprint.vertices)===JSON.stringify([[0,0],[L,0],[L,W],[0,W]])&&JSON.stringify(next.footprint.wallIds)===JSON.stringify(['exterior-wall-1','exterior-wall-2','exterior-wall-3','exterior-wall-4']))next.footprint=null;}
  validateFootprint(next,{wallInsetIn:T[next.wallPly]??4.125});
  return next;
}
/** One end's open-to-the-sky balcony set (spec) or removed (null), keeping the other end's. */
export function withOutlineSetback(s,end,spec){
  const cur=outlineSetbacks(s);if(cur.custom)throw Error('An upper floor has its own outline; shape it on the plan, or use Match floor 1 in the Floors step first');
  const specs={front:cur.front,back:cur.back};specs[end]=spec?{depth:spec.depth,segment:spec.segment?{...spec.segment}:null,startFloor:spec.startFloor}:null;
  return withOutlineSetbacks(s,specs);
}
/**
 * The house with a new number of floors: an open-to-the-sky balcony steps back on the new top floor at most, and with
 * one floor left it becomes an open porch (shell.recess), the same way a balcony under the roof does.
 */
export function outlineSetbacksForStories(s,count){
  const cur=outlineSetbacks(s);if(cur.custom||!cur.front&&!cur.back)return null;
  const next=copy(s);next.storyHeights=Array.from({length:count},(_,i)=>s.storyHeights[i]??s.storyHeights.at(-1));
  const specs={front:null,back:null};
  for(const end of ENDS){const sp=cur[end];if(!sp)continue;
    if(count>1)specs[end]={...sp,startFloor:Math.min(sp.startFloor,count)};
    else next.recess={...next.recess,[end]:{depth:sp.depth,segment:sp.segment?{...sp.segment}:null,balconyFloor:null,accessRequired:true}};}
  return withOutlineSetbacks(next,specs);
}
