import {applyBuilderCommand,openingWall,polygonAreaFt2} from './builder-model.mjs';
import {stairGeometry} from './builder-stairs.mjs';

/**
 * Plain design facts worth a look, read from geometry the model already has.
 * They never block an edit and never claim anything about code, egress or structure.
 *
 *  - a room you cannot walk into from the front door (or, upstairs, from the stairs)
 *    through doors and open edges;
 *  - stairs that come up inside a bathroom, closet or garage.
 *
 * Each issue names the objects it concerns and, where the app can fix it in one step,
 * carries that step as an ordinary builder command (one Undo step).
 */
const USE_NAMES={living:'living room',kitchen:'kitchen',dining:'dining room',bedroom:'bedroom',bath:'bathroom',office:'office',garage:'garage',closet:'closet',laundry:'laundry',other:'room'};
// Where a new inside door should lead, best first: halls and shared rooms before private ones.
const NEIGHBOUR_ORDER={other:0,living:1,dining:2,kitchen:3,laundry:4,office:5,bedroom:6,garage:7,bath:8,closet:9};
const DOOR_WIDTH=32;
const centroid=poly=>poly.reduce((s,p)=>[s[0]+p[0]/poly.length,s[1]+p[1]/poly.length],[0,0]);
function inside(point,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
const roomAt=(floor,point)=>floor?.rooms.find(r=>inside(point,r.polygon))??null;
const len=w=>Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]);

/** Where the stairs from `level` arrive on the floor above. */
export function stairTop(project,level,stair){
 // Just past the top step, along the last flight (round the turn for a turning stair).
 const g=stairGeometry(project.shell,level,stair),[q,p]=g.path.slice(-2),len=Math.hypot(p[0]-q[0],p[1]-q[1])||1;return [p[0]+2*(p[0]-q[0])/len,p[1]+2*(p[1]-q[1])/len];
}
/** Rooms on each floor you can walk into, starting from outside doors (floor 1) or the top of the stairs. */
export function reachableRooms(project){
 const out=new Map();
 for(const floor of project.architecture.floors){
  const links=new Map(floor.rooms.map(r=>[r.id,new Set()])),start=new Set();
  const link=(a,b)=>{if(links.has(a)&&links.has(b)){links.get(a).add(b);links.get(b).add(a);}};
  for(const w of floor.walls)if(w.open&&w.roomIds.length===2)link(...w.roomIds);
  for(const o of floor.openings??[]){
   if(o.kind==='window')continue;const w=openingWall(floor,o);if(!w)continue;
   if(w.source==='exterior')w.roomIds.forEach(id=>start.add(id));else if(w.roomIds.length===2)link(...w.roomIds);
  }
  const below=project.architecture.floors.find(f=>f.level===floor.level-1);
  for(const st of below?.stairs??[]){try{const r=roomAt(floor,stairTop(project,below.level,st));if(r)start.add(r.id);}catch{}}
  // Rooms the stairs leave from are reachable from the stairs too (the stair is how you get between floors).
  const seen=new Set(start),queue=[...start];
  while(queue.length){for(const n of links.get(queue.shift())??[])if(!seen.has(n)){seen.add(n);queue.push(n);}}
  out.set(floor.level,seen);
 }
 return out;
}
// A door in the wall between `room` and the best reachable neighbour, at a spot that leaves the stairs alone.
export function doorCommandFor(project,level,roomId,reach=reachableRooms(project).get(level),{reachableOnly=false}={}){
 const floor=project.architecture.floors.find(f=>f.level===level),room=floor?.rooms.find(r=>r.id===roomId);if(!room)return null;
 const candidates=floor.walls.filter(w=>!w.open&&w.source!=='exterior'&&w.roomIds.length===2&&w.roomIds.includes(roomId)&&len(w)>=DOOR_WIDTH+14&&(!reachableOnly||w.roomIds.some(id=>id!==roomId&&reach?.has(id))))
  .map(w=>{const other=floor.rooms.find(r=>r.id===w.roomIds.find(id=>id!==roomId));return {w,other,score:(reach?.has(other?.id)?0:100)+(NEIGHBOUR_ORDER[other?.use]??5)*10-Math.min(9,len(w)/48)};})
  .sort((a,b)=>a.score-b.score);
 const stairs=JSON.stringify(project.architecture.floors.map(f=>f.stairs??[]));
 for(const {w} of candidates)for(const t of [.5,.3,.7,.15,.85]){
  const point=[w.a[0]+(w.b[0]-w.a[0])*t,w.a[1]+(w.b[1]-w.a[1])*t],command={type:'addOpening',level,kind:'door',point};
  const along=Math.abs(w.a[1]-w.b[1])<1e-6?0:1;if((floor.openings??[]).some(o=>openingWall(floor,o)===w&&Math.abs(o.center[along]-point[along])<(o.width+DOOR_WIDTH)/2+6))continue;
  try{const next=applyBuilderCommand(project,command);if(JSON.stringify(next.architecture.floors.map(f=>f.stairs??[]))!==stairs)continue;
   const added=next.architecture.floors.find(f=>f.level===level).openings.at(-1);if(added.width<DOOR_WIDTH-1e-6)continue;return command;}catch{}
 }
 return null;
}
/**
 * Doors that join unreachable rooms to the rest of the house, one at a time, each into a room
 * you can already reach. With `target` it stops as soon as that room can be reached.
 * Returns the commands (apply them as one batch, one Undo step) and the resulting project.
 */
export function accessDoors(project,{level=null,target=null}={}){
 let p=project;const commands=[];
 for(let guard=0;guard<40;guard++){
  const reach=reachableRooms(p);if(target&&reach.get(level)?.has(target))break;
  let added=false;
  for(const floor of p.architecture.floors){
   if(level!==null&&floor.level!==level)continue;
   const seen=reach.get(floor.level);if(!seen.size)continue;
   for(const r of floor.rooms){if(seen.has(r.id))continue;
    const c=doorCommandFor(p,floor.level,r.id,seen,{reachableOnly:true});
    if(c){p=applyBuilderCommand(p,c);commands.push(c);added=true;break;}}
   if(added)break;
  }
  if(!added)break;
 }
 return {commands,project:p};
}
export const addAccessDoors=project=>accessDoors(project).project;
const batch=commands=>commands.length===1?commands[0]:{type:'batch',commands};
// The front is the gable end at the start of the house (as the plan's FRONT marker shows).
export function frontDoorCommand(project){
 const floor=project.architecture.floors.find(f=>f.level===1),s=project.shell,q=s.ridge==='width'?1:0;
 const ext=floor.walls.filter(w=>w.source==='exterior'&&!w.open&&len(w)>=DOOR_WIDTH+14).sort((a,b)=>Math.min(a.a[q],a.b[q])-Math.min(b.a[q],b.b[q])||(Math.abs(a.a[q]-a.b[q])<1e-6?0:1)-(Math.abs(b.a[q]-b.b[q])<1e-6?0:1)||len(b)-len(a));
 const front=ext.find(w=>Math.abs(w.a[q]-w.b[q])<1e-6)??ext[0];if(!front)return null;
 const command={type:'addOpening',level:1,kind:'door',point:[(front.a[0]+front.b[0])/2,(front.a[1]+front.b[1])/2]};
 try{applyBuilderCommand(project,command);return command;}catch{return null;}
}
const roomWord=r=>r.name||USE_NAMES[r.use]||'This room';
export function designIssues(project){
 const out=[],reach=reachableRooms(project),floors=project.architecture.floors;
 for(const floor of floors){
  const seen=reach.get(floor.level);
  // A floor nobody can get onto says so once, rather than naming every room on it.
  if(!seen.size&&floor.rooms.length){const front=floor.level===1?frontDoorCommand(project):null;out.push({id:'issue:floor-access:'+floor.level,kind:'issue',level:floor.level,objectIds:floor.rooms.map(r=>r.id),title:floor.level===1?'No front door yet':'Floor '+floor.level+' has no stairs up to it',fix:front?{label:'Add a front door',command:front}:null});continue;}
  for(const r of floor.rooms){
   if(seen.has(r.id)||polygonAreaFt2(r.polygon)<4)continue;
   const {commands}=accessDoors(project,{level:floor.level,target:r.id}),reached=commands.length&&reachableRooms(commands.reduce((p,c)=>applyBuilderCommand(p,c),project)).get(floor.level).has(r.id);
   out.push({id:'issue:access:'+r.id,kind:'issue',level:floor.level,objectIds:[r.id],title:roomWord(r)+' has no way in',detail:'No door or open edge joins it to the rest of the house.',fix:reached?{label:commands.length===1?'Add a door':'Add '+commands.length+' doors',command:batch(commands)}:null});
  }
 }
 for(const floor of floors)for(const st of floor.stairs??[]){
  const above=floors.find(f=>f.level===floor.level+1);let top=null;try{top=roomAt(above,stairTop(project,floor.level,st));}catch{}
  if(top&&['bath','closet','garage'].includes(top.use))out.push({id:'issue:stair-top:'+st.id,kind:'issue',level:floor.level,objectIds:[st.id],title:'The stairs come up in '+roomWord(top),detail:'Turn or move the stairs so they arrive in a hall or living space.',fix:null});
 }
 return out;
}

/** What an edit did to the rooms, in house words: rooms that joined another, or went away. */
export function roomChanges(before,after){
 const notes=[];
 for(const f of before.architecture.floors){
  const next=after.architecture.floors.find(x=>x.level===f.level);if(!next)continue;
  for(const r of f.rooms){
   if(next.rooms.some(x=>x.id===r.id))continue;
   const into=roomAt(next,centroid(r.polygon));
   notes.push(into?{kind:'merged',id:r.id,into:into.id,text:roomWord(r)+' joined '+roomWord(into)}:{kind:'removed',id:r.id,text:roomWord(r)+' was removed'});
  }
 }
 return notes;
}
