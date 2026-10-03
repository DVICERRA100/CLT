import assert from 'node:assert/strict';
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>mul(a,1/Math.hypot(...a));
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,`${a} differs from ${b}`);
function rayFrame(snapshot,rect){const c=snapshot.view.camera,forward=unit(sub(c.target,c.position)),right=unit(cross(forward,c.up)),up=cross(right,forward);return {c,forward,right,up,rect};}
function screenPoint(snapshot,point,rect){const {c,right,up}=rayFrame(snapshot,rect),v=sub(point,c.position),sx=dot(v,right)*snapshot.view.zoom,sy=dot(v,up)*snapshot.view.zoom;return {x:rect.x+(sx-c.left)/(c.right-c.left)*rect.width,y:rect.y+(c.top-sy)/(c.top-c.bottom)*rect.height};}
function screenRay(snapshot,x,y,rect){const {c,forward,right,up}=rayFrame(snapshot,rect),nx=(x-rect.x)/rect.width*2-1,ny=1-(y-rect.y)/rect.height*2,sx=(c.left+(nx+1)/2*(c.right-c.left))/snapshot.view.zoom,sy=(c.bottom+(ny+1)/2*(c.top-c.bottom))/snapshot.view.zoom;return {origin:add(add(c.position,mul(right,sx)),mul(up,sy)),direction:forward};}
function triangleDistance(origin,direction,a,b,c,frontOnly=true){const e1=sub(b,a),e2=sub(c,a),pv=cross(direction,e2),det=dot(e1,pv);if(frontOnly?det<1e-8:Math.abs(det)<1e-8)return null;const inv=1/det,tv=sub(origin,a),u=dot(tv,pv)*inv;if(u<1e-5||u>1-1e-5)return null;const qv=cross(tv,e1),v=dot(direction,qv)*inv;if(v<1e-5||u+v>1-1e-5)return null;const t=dot(e2,qv)*inv;return t>1e-5?t:null;}
function pointInside(part,point){const distances=[];for(const tri of part.triangles){const t=triangleDistance(point,[1,0,0],...tri.map(i=>part.vertices[i]),false);if(t!==null&&!distances.some(value=>Math.abs(value-t)<1e-5))distances.push(t);}return distances.length%2===1;}
export function nearestTriangleRay(snapshot,x,y,rect){
 const {origin,direction}=screenRay(snapshot,x,y,rect),visible=new Map(snapshot.view.visibleParts.map(p=>[p.pieceId||p.id,p])),capIds=new Set(snapshot.view.caps?.map(c=>c.id)||[]);let closest=Infinity,id=null,cap=false;
 for(const part of snapshot.solids.parts){const display=visible.get(part.pieceId||part.id);if(!display)continue;const offset=display.displayOffset||[0,0,0];
  for(const tri of part.triangles){const t=triangleDistance(origin,direction,...tri.map(i=>add(part.vertices[i],offset)));if(t===null||t>=closest)continue;const point=add(origin,mul(direction,t));if(snapshot.view.section&&point[0]>snapshot.view.section.constant+1e-5)continue;closest=t;id=part.pieceId||part.id;cap=false;}
  if(snapshot.view.section&&capIds.has(part.pieceId||part.id)&&direction[0]<-1e-8){const t=(snapshot.view.section.constant-origin[0])/direction[0],point=sub(add(origin,mul(direction,t)),offset);if(t>0&&t<closest&&pointInside(part,point)){closest=t;id=part.pieceId||part.id;cap=true;}}
 }
 return id?{id,distance:closest,cap}:null;
}
export function candidateRays(snapshot,rect,applications){
 const visible=new Map(snapshot.view.visibleParts.map(p=>[p.pieceId||p.id,p])),points=[];
 for(const part of snapshot.solids.parts){const display=visible.get(part.pieceId||part.id);if(!display||!applications.includes(part.application))continue;const offset=display.displayOffset||[0,0,0];
  for(const tri of part.triangles)for(const weights of [[1/3,1/3,1/3],[.15,.15,.7],[.15,.7,.15],[.7,.15,.15]]){const vertices=tri.map(i=>part.vertices[i]),world=add([0,1,2].map(axis=>vertices.reduce((sum,p,i)=>sum+p[axis]*weights[i],0)),offset),screen=screenPoint(snapshot,world,rect);if(screen.x<=rect.x+3||screen.x>=rect.x+rect.width-3||screen.y<=rect.y+3||screen.y>=rect.y+rect.height-3)continue;const hit=nearestTriangleRay(snapshot,screen.x,screen.y,rect);if(hit?.id===(part.pieceId||part.id))points.push({...screen,...hit,application:part.application});}
 }
 return points;
}
export function expectedFit(snapshot){const visible=new Map(snapshot.view.visibleParts.map(p=>[p.pieceId||p.id,p])),points=[];for(const part of snapshot.solids.parts){const display=visible.get(part.pieceId||part.id);if(display)points.push(...part.vertices.map(p=>add(p,display.displayOffset||[0,0,0])));}for(let i=0;i<3;i++){near(snapshot.view.bounds.min[i],Math.min(...points.map(p=>p[i])));near(snapshot.view.bounds.max[i],Math.max(...points.map(p=>p[i])));}}
