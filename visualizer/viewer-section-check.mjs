import fs from 'node:fs';import * as THREE from './vendor/three.module.js';import {build,defaults} from './model.mjs';import {buildSolids} from './solid.mjs';
const text=fs.readFileSync(new URL('./viewer.mjs',import.meta.url),'utf8');const start=text.indexOf('function sectionCap('),end=text.indexOf('\nfunction labelTexture',start);const fn=new Function('THREE','pointKey',text.slice(start,end)+';return sectionCap;')(THREE,p=>p.map(n=>Math.round(n*1e6)).join(','));const cat=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
let checked=0,errors=[];
for(const roof of ['gable','flat','shed','hip'])for(const ridge of ['length','width'])for(const joint of ['butt','half_lap','recessed_spline']){
 const model=build({...defaults,roof,pitch:roof==='flat'?0:6,ridge,joint,storyHeights:[108,84],splineThickness:joint==='recessed_spline'?.5:null},cat,joints);const solids=buildSolids(model);
 for(const part of solids.parts)for(const fraction of [.237,.481,.613]){
  const min=Math.min(...part.vertices.map(p=>p[0])),max=Math.max(...part.vertices.map(p=>p[0])),cut=min+(max-min)*fraction;if(max-min<1e-6)continue;
  let signed=0;
  for(const tri of part.triangles){const ps=tri.map(i=>new THREE.Vector3(...part.vertices[i])),normal=ps[1].clone().sub(ps[0]).cross(ps[2].clone().sub(ps[0]));const tangent=new THREE.Vector3(0,-normal.z,normal.y),cross=[];
   for(let i=0;i<3;i++){const a=ps[i],b=ps[(i+1)%3],da=a.x-cut,db=b.x-cut;if(da*db<0)cross.push(a.clone().lerp(b,da/(da-db)));}
   if(cross.length!==2)continue;if(cross[1].clone().sub(cross[0]).dot(tangent)<0)cross.reverse();signed+=(cross[0].y*cross[1].z-cross[1].y*cross[0].z)/2;
  }
  const cap=fn(part,cut),positions=cap?.attributes.position;let actual=0;for(let i=0;positions&&i<positions.count;i+=3){const a=new THREE.Vector3().fromBufferAttribute(positions,i),b=new THREE.Vector3().fromBufferAttribute(positions,i+1),c=new THREE.Vector3().fromBufferAttribute(positions,i+2);actual+=b.sub(a).cross(c.sub(a)).length()/2;}const expected=Math.abs(signed);checked++;if(Math.abs(actual-expected)>Math.max(.02,expected*1e-5))errors.push({roof,ridge,joint,id:part.id,cut,actual,expected});cap?.dispose();
 }
}
const data={method:'Section cap triangle area versus independently oriented surface/plane boundary integral',checked,errorCount:errors.length,errors};fs.writeFileSync(new URL('../qa/rebuild/viewer-section-evidence.json',import.meta.url),JSON.stringify(data,null,2));console.log(JSON.stringify({...data,errors:errors.slice(0,10)},null,2));if(errors.length)process.exit(1);
