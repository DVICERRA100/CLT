// The design sliders, shared by the app and the background sweep so both apply a value the same way.
// A slider key names one design number: length, width, height<i> (a floor's ceiling), pitch, eaveOverhang,
// rakeOverhang, or recess(Depth|Start|Width)-(front|back) for a porch.
import {resizeHouse,changeShell,resizeMaps,carrySupports} from './builder-resize.mjs';
import {resizeFootprint} from './footprint.mjs';
import {WING_KEY,withRoofWingSetting,roofWingLayout,roofWingSettings,roofWingValue} from './roof-wings.mjs';
import {openTops,setLowRoofPitch,LOW_ROOF_PITCH} from './floor-outlines.mjs';
import {porchSpec,withOutlineSetback} from './porch-outlines.mjs';
// A sloped low roof's steepness over an open top (floor-outlines.mjs): 'lowroof:<open area id>:pitch'.
export const LOW_ROOF_KEY=/^lowroof:(.+):pitch$/;
const WALL_T={TL300S:4.125,TL500S:6.875,TL700S:9.625},lowRoofs=shell=>{try{return openTops(shell,{wallThickness:WALL_T[shell.wallPly]??4.125}).filter(a=>a.pitch!==null);}catch{return [];}};
/** A slider's current value on a shell, including a roof wing's own ('wing:<id>:<field>') and a sloped low roof's. */
export const shellValue=(shell,key)=>WING_KEY.test(key)?roofWingValue(shell,key):LOW_ROOF_KEY.test(key)?lowRoofs(shell).find(a=>a.id===LOW_ROOF_KEY.exec(key)[1])?.pitch:shell[key];

const copy=value=>structuredClone(value);
export const endLength=s=>s.ridge==='length'?s.width:s.length;
export const withoutAutoSupports=shell=>({...copy(shell),supportLayout:{...copy(shell.supportLayout),assemblies:shell.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'))}});

/**
 * Every slider the person can move on this design, with its range, step and current value.
 * grow: a larger value is more house, so the guidance may point out free room upward.
 * reach: how far either side of the current value the sweep looks, in inches (or pitch units).
 */
export function sliderSpecs(shell){
 const s=shell,out=[];
 const add=(key,value,min,max,step,{grow=true,reach=Infinity,unit='in'}={})=>out.push({key,value,min:Math.min(min,value),max:Math.max(max,value),step,grow,reach,unit});
 add('length',s.length,144,720,3,{reach:120});
 add('width',s.width,120,480,3,{reach:96});
 s.storyHeights.forEach((h,i)=>add('height'+i,h,84,168,1));
 if(s.roof!=='flat')add('pitch',s.pitch,1,18,.5,{grow:false,reach:6,unit:'pitch'});
 add('eaveOverhang',s.eaveOverhang,0,60,1);
 if(s.roof!=='hip')add('rakeOverhang',s.rakeOverhang,0,36,1);
 // Wings of a compound roof that have their own look get their own steepness and overhang sliders.
 for(const seg of roofWingLayout(s)?.segments??[]){const st=roofWingSettings(s,seg);if(st.match)continue;const key=f=>'wing:'+seg.id+':'+f;
  if(st.roof!=='flat')add(key('pitch'),st.pitch,1,18,.5,{grow:false,reach:6,unit:'pitch'});add(key('eaveOverhang'),st.eaveOverhang,0,60,1);if(st.roof!=='hip')add(key('rakeOverhang'),st.rakeOverhang,0,36,1);}
 for(const a of lowRoofs(s))add('lowroof:'+a.id+':pitch',a.pitch,LOW_ROOF_PITCH.min,LOW_ROOF_PITCH.max,LOW_ROOF_PITCH.step,{grow:false,reach:3,unit:'pitch'});
 for(const end of ['front','back']){
  const r=porchSpec(s,end);if(!r)continue;const len=endLength(s);
  add('recessDepth-'+end,r.depth,12,Math.max(24,Math.min(144,(s.ridge==='length'?s.length:s.width)/2)),1);
  if(r.segment){add('recessStart-'+end,r.segment.start,0,Math.max(1,len-24),1,{grow:false,reach:48});add('recessWidth-'+end,r.segment.width,24,len,1,{reach:48});}
 }
 return out;
}
export const sliderSpec=(shell,key)=>sliderSpecs(shell).find(s=>s.key===key)??null;

/** The shell with slider values applied. The app's own supports are dropped; the solver re-adds them. */
export function designShell(patch,base,notes=[]){
 let s=withoutAutoSupports(base);
 for(const [k,v] of Object.entries(patch)){
  if(k==='length'||k==='width')continue;
  if(/^height\d+$/.test(k)){s.storyHeights[Number(k.slice(6))]=v;continue;}
  // A balcony open to the sky is floor outlines (porch-outlines.mjs): 'outlineSetback-<end>' sets or removes it, and the
  // porch sliders reshape it like a porch.
  const sky=/^outlineSetback-(front|back)$/.exec(k);if(sky){s=withOutlineSetback(s,sky[1],v);continue;}
  const m=/^recess(Depth|Start|Width)-(front|back)$/.exec(k);
  if(m&&!s.recess[m[2]]){const o=porchSpec(s,m[2]);if(!o)continue;const seg=o.segment??{start:0,width:endLength(s)/2};
   s=withOutlineSetback(s,m[2],{...o,depth:m[1]==='Depth'?v:o.depth,segment:m[1]==='Depth'?o.segment:{...seg,[m[1]==='Start'?'start':'width']:v}});continue;}
  if(m){const r=s.recess[m[2]];if(!r)continue;if(m[1]==='Depth')r.depth=v;else{r.segment??={start:0,width:endLength(s)/2};r.segment[m[1]==='Start'?'start':'width']=v;}continue;}
  // A roof wing's own setting (roof-wings.mjs): 'wing:<id>:<field>', or every wing's at once as 'roofWings'.
  if(k==='roofWings'||WING_KEY.test(k)){s=withRoofWingSetting(s,k,v,notes);continue;}
  if(LOW_ROOF_KEY.test(k)){s=setLowRoofPitch(s,LOW_ROOF_KEY.exec(k)[1],v,{wallThickness:WALL_T[s.wallPly]??4.125});continue;}
  s[k]=v;
 }
 if('length' in patch||'width' in patch)s=resizeFootprint(s,{length:patch.length??s.length,width:patch.width??s.width});
 return s;
}

/** The whole house after a slider change: rooms follow the envelope; anything that no longer fits is trimmed. */
export function applySliderPatch(project,patch){
 const {length,width,...rest}=patch;let p=project;
 if(length!==undefined||width!==undefined)p=resizeHouse(project,{length:length??project.shell.length,width:width??project.shell.width});
 if(!Object.keys(rest).length)return {project:p,trimmed:[],removed:[],lostOpenings:null};
 const notes=[],r=changeShell(p,designShell(rest,p.shell,notes));
 return {project:r.project,trimmed:r.trimmed,removed:r.removed,lostOpenings:r.lostOpenings,roofWingNotes:notes};
}

/**
 * While a value is previewed, the posts and beams the app last placed stay with the house, so structure never blinks
 * out. After a resize they follow the envelope the way rooms do.
 */
export function withSupportsFrom(base,p){
 let kept=base.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-')&&!p.shell.supportLayout.assemblies.some(x=>x.id===a.id));
 if(!kept.length)return p;
 if(Math.abs(p.shell.length-base.shell.length)>1e-6||Math.abs(p.shell.width-base.shell.width)>1e-6){
  // Ends and posts within 2′ of an outside wall keep their distance to it, so beams stay seated on the walls.
  try{const maps=resizeMaps(base,{length:p.shell.length,width:p.shell.width});kept=carrySupports(base.shell,{length:p.shell.length,width:p.shell.width},kept,maps);}catch{return p;}
 }
 const q=copy(p);q.shell.supportLayout.assemblies=[...q.shell.supportLayout.assemblies,...copy(kept)];return q;
}
