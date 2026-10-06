// Procedural surface patterns for the look (builder-look.mjs): siding, battens, stucco, roofing. Painted on a canvas at
// run time, no image files, grey on white so the owner's colour tints them. Seeded, so a picture always looks the same.
import * as THREE from './vendor/three.module.js';

const SIZE=256,cache=new Map();
const rng=seed=>()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};
const grey=(v,a=1)=>'rgba('+Math.round(v*255)+','+Math.round(v*255)+','+Math.round(v*255)+','+a+')';
// Draw at the spot and at its wrapped copies near an edge, so the pattern tiles without a seam.
function wrapped(x,y,r,draw){for(const dx of [-SIZE,0,SIZE])for(const dy of [-SIZE,0,SIZE])if(x+dx+r>=0&&x+dx-r<=SIZE&&y+dy+r>=0&&y+dy-r<=SIZE)draw(x+dx,y+dy);}
const painters={
 // Horizontal boards 6 in tall over a 48 x 24 in tile, each a little different, with grain and a shadow line.
 wood(g,r){
  g.fillStyle=grey(.94);g.fillRect(0,0,SIZE,SIZE);
  for(let i=0;i<4;i++){
   const y0=i*64;g.fillStyle=grey(.86+r()*.12);g.fillRect(0,y0,SIZE,64);
   for(let n=0;n<26;n++){const y=y0+4+r()*56,x=r()*SIZE,w=30+r()*120;g.fillStyle=grey(.55+r()*.25,.10+r()*.14);wrapped(x,y,w,(px,py)=>g.fillRect(px,py,w,1+r()*1.4));}
   for(let n=0;n<2;n++){const x=r()*SIZE,y=y0+14+r()*36;g.fillStyle=grey(.55,.28);wrapped(x,y,10,(px,py)=>{g.beginPath();g.ellipse(px,py,5+r()*3,2+r()*1.5,0,0,Math.PI*2);g.fill();});}
   g.fillStyle=grey(.5,.6);g.fillRect(0,y0+61,SIZE,3);g.fillStyle=grey(1,.5);g.fillRect(0,y0,SIZE,1);
  }
 },
 // Vertical boards 8 in wide with a narrow batten over each joint, on a 24 x 24 in tile.
 batten(g,r){
  g.fillStyle=grey(.92);g.fillRect(0,0,SIZE,SIZE);
  for(let n=0;n<90;n++){const x=r()*SIZE,y=r()*SIZE,h=20+r()*90;g.fillStyle=grey(.6+r()*.25,.06+r()*.07);wrapped(x,y,h,(px,py)=>g.fillRect(px,py,1,h));}
  for(let i=0;i<3;i++){
   const x=Math.round(i*SIZE/3);
   g.fillStyle=grey(.55,.55);wrapped(x-10,0,8,(px)=>g.fillRect(px,0,3,SIZE));wrapped(x+11,0,8,(px)=>g.fillRect(px,0,3,SIZE));
   g.fillStyle=grey(1,1);wrapped(x,0,8,(px)=>g.fillRect(px-8,0,16,SIZE));
   g.fillStyle=grey(.78,.5);wrapped(x,0,8,(px)=>g.fillRect(px+5,0,3,SIZE));
  }
 },
 // Fine speckle and soft blotches on a 48 in tile.
 stucco(g,r){
  g.fillStyle=grey(.95);g.fillRect(0,0,SIZE,SIZE);
  for(let n=0;n<46;n++){const x=r()*SIZE,y=r()*SIZE,rad=14+r()*34,grad=(px,py)=>{const q=g.createRadialGradient(px,py,0,px,py,rad);q.addColorStop(0,grey(.78+r()*.2,.12));q.addColorStop(1,grey(1,0));g.fillStyle=q;g.fillRect(px-rad,py-rad,rad*2,rad*2);};wrapped(x,y,rad,grad);}
  for(let n=0;n<3600;n++){const x=r()*SIZE,y=r()*SIZE,rad=.5+r()*1.2;g.fillStyle=grey(r()<.5?.7+r()*.15:1,.18+r()*.25);wrapped(x,y,rad,(px,py)=>{g.beginPath();g.arc(px,py,rad,0,Math.PI*2);g.fill();});}
 },
 // Standing-seam metal: two 16 in panels per 32 in tile, a raised seam between them, a soft sheen across each.
 metal(g,r){
  for(let i=0;i<2;i++){
   const x0=i*128,q=g.createLinearGradient(x0,0,x0+128,0);q.addColorStop(0,grey(.97));q.addColorStop(.5,grey(.9));q.addColorStop(1,grey(.96));g.fillStyle=q;g.fillRect(x0,0,128,SIZE);
   g.fillStyle=grey(1);g.fillRect(x0,0,6,SIZE);g.fillStyle=grey(.62,.9);g.fillRect(x0+6,0,2,SIZE);g.fillStyle=grey(.78,.5);g.fillRect(x0+8,0,3,SIZE);
  }
  for(let n=0;n<40;n++){const x=r()*SIZE,y=r()*SIZE;g.fillStyle=grey(.8,.05);g.fillRect(x,y,2,30+r()*80);}
 },
 // Asphalt-style shingles: 5 in courses with 6 in tabs, each tab a little different, offset every other course.
 shingle(g,r){
  g.fillStyle=grey(.8);g.fillRect(0,0,SIZE,SIZE);
  const tab=SIZE*6/36;
  for(let c=0;c<4;c++){
   const y0=c*64,off=(c%2)*tab/2;
   for(let x=-tab;x<SIZE+tab;x+=tab){
    const v=.8+r()*.2,bx=x+off;g.fillStyle=grey(v);wrapped(bx,y0,tab,(px,py)=>g.fillRect(px,py,tab,64));
    g.fillStyle=grey(.38,.55);wrapped(bx,y0,3,(px,py)=>g.fillRect(px,py,1.5,64));
   }
   const q=g.createLinearGradient(0,y0+30,0,y0+64);q.addColorStop(0,grey(0,0));q.addColorStop(1,grey(0,.32));g.fillStyle=q;g.fillRect(0,y0+30,SIZE,34);
   g.fillStyle=grey(.3,.8);g.fillRect(0,y0+62,SIZE,2);
  }
 },
 // Wood shakes: 7 in courses of uneven 4-9 in shakes with strong grain.
 shake(g,r){
  g.fillStyle=grey(.7);g.fillRect(0,0,SIZE,SIZE);
  for(let c=0;c<4;c++){
   const y0=c*64;let x=-r()*40;
   while(x<SIZE){
    const w=22+r()*26,v=.68+r()*.32;g.fillStyle=grey(v);wrapped(x,y0,w,(px,py)=>g.fillRect(px,py,w,64));
    for(let n=0;n<7;n++){const gx=x+r()*w;g.fillStyle=grey(.4+r()*.3,.16);wrapped(gx,y0,2,(px,py)=>g.fillRect(px,py,1,20+r()*44));}
    g.fillStyle=grey(.25,.7);wrapped(x,y0,2,(px,py)=>g.fillRect(px,py,1.6,64));x+=w;
   }
   const q=g.createLinearGradient(0,y0+28,0,y0+64);q.addColorStop(0,grey(0,0));q.addColorStop(1,grey(0,.4));g.fillStyle=q;g.fillRect(0,y0+28,SIZE,36);
   g.fillStyle=grey(.2,.85);g.fillRect(0,y0+62,SIZE,2);
  }
 },
};
/** The seamless pattern for a look texture name, painted once and shared. */
export function lookTexture(name){
 if(!name||!painters[name])return null;
 if(cache.has(name))return cache.get(name);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE;
 const g=canvas.getContext('2d');painters[name](g,rng(name.split('').reduce((n,c)=>n*31+c.charCodeAt(0),7)));
 const texture=new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;
 texture.userData={shared:true};cache.set(name,texture);return texture;
}
/** How shiny each pattern reads: metal catches the light, the rest are matte. */
export const lookRoughness=name=>name==='metal'?.5:.9;
/**
 * A part's geometry with a texture projected on it: one set of texture coordinates per face, laid along the face the way
 * the material runs (courses level on a wall, up the slope on a roof). `tile` is the size in inches of one pattern repeat.
 */
export function lookGeometry(part,tile){
 const positions=[],uvs=[],[tu,tv]=tile;
 for(const t of part.triangles){
  const p=t.map(i=>part.vertices[i]),a=new THREE.Vector3(...p[0]),b=new THREE.Vector3(...p[1]),c=new THREE.Vector3(...p[2]);
  const n=new THREE.Vector3().crossVectors(b.clone().sub(a),c.clone().sub(a)).normalize();
  // u runs level along the face; v runs up it (up the slope on a roof).
  const u=Math.abs(n.z)>.999?new THREE.Vector3(1,0,0):new THREE.Vector3(0,0,1).cross(n).normalize(),v=new THREE.Vector3().crossVectors(n,u).normalize();
  for(const q of [a,b,c]){positions.push(q.x,q.y,q.z);uvs.push(q.dot(u)/tu,q.dot(v)/tv);}
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
 geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
 return geometry;
}
