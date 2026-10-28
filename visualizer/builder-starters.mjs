// Starter houses for the start screen. Each is a complete, named house: rooms with a purpose,
// a front door and windows. Construction is left to builder-autobuild, like any other design.
import {createBuilderProject,applyBuilderCommand,addMissingStairs} from './builder-model.mjs';
import {defaults} from './model.mjs';
import {footprintPreset} from './footprint.mjs';
import {starterLook} from './builder-look.mjs';

const shellWith=patch=>({...structuredClone(defaults),...patch});
const porch=(depth=72)=>({front:{depth,segment:null,balconyFloor:null,accessRequired:true},back:null});
function build(shell,commands){let p=createBuilderProject(shell);for(const c of commands)p=applyBuilderCommand(p,c);return addMissingStairs(p);}
const room=(level,a,b,name,use)=>({type:'addRoom',level,a,b,name,use});
const door=(level,point,kind='door')=>({type:'addOpening',level,kind,point});
const win=(level,point)=>({type:'addOpening',level,kind:'window',point});
// Small elevation sketches for the start screen tiles.
const sketch=(body,roof)=>'<svg viewBox="0 0 160 96" aria-hidden="true"><path d="M8 86h144" stroke="#b7c3b3" stroke-width="2"/>'+body+roof+'</svg>';
const g='fill="#efe6d2" stroke="#4f5b52" stroke-width="1.6" stroke-linejoin="round"',r='fill="#a9b7a8" stroke="#4f5b52" stroke-width="1.6" stroke-linejoin="round"';

export const starters=[
 {id:'cabin',name:'Cabin',summary:'1 bedroom · 1 bath · front porch · 24′ × 16′',
  svg:sketch(`<path d="M44 86V52h76v34z" ${g}/><path d="M60 86V66h12v20" fill="#c9a77a" stroke="#4f5b52" stroke-width="1.4"/><path d="M84 60h14v10H84z" fill="#dfe9ef" stroke="#4f5b52" stroke-width="1.2"/>`,`<path d="M36 54 82 22l46 32z" ${r}/>`),
  project:()=>build(shellWith({length:288,width:192,pitch:8,recess:porch(72)}),[
   room(1,[72,0],[200,192],'Living','living'),room(1,[200,0],[288,110],'Bedroom','bedroom'),room(1,[200,110],[288,192],'Bath','bath'),
   door(1,[72,96]),win(1,[136,0]),win(1,[136,192]),win(1,[244,0]),win(1,[288,55])])},
 {id:'adu',name:'Backyard cottage (ADU)',summary:'1 bedroom · 1 bath · 24′ × 20′',
  svg:sketch(`<path d="M40 86V50h80v36z" ${g}/><path d="M54 86V64h12v22" fill="#c9a77a" stroke="#4f5b52" stroke-width="1.4"/><path d="M80 58h28v12H80z" fill="#dfe9ef" stroke="#4f5b52" stroke-width="1.2"/>`,`<path d="M34 52 80 30l46 22z" ${r}/>`),
  project:()=>build(shellWith({length:288,width:240,pitch:5}),[
   room(1,[0,0],[170,240],'Living & kitchen','living'),room(1,[170,0],[288,140],'Bedroom','bedroom'),room(1,[170,140],[288,240],'Bath','bath'),
   door(1,[0,120]),win(1,[85,0]),win(1,[85,240]),win(1,[229,0]),win(1,[288,70])])},
 {id:'family',name:'Two-storey family home',summary:'3 bedrooms · 2 baths · porch · 36′ × 24′',
  svg:sketch(`<path d="M40 86V34h84v52z" ${g}/><path d="M40 60h84" stroke="#7c6a52" stroke-width="2.4"/><path d="M58 86V68h12v18" fill="#c9a77a" stroke="#4f5b52" stroke-width="1.4"/><path d="M84 70h14v9H84zM56 42h14v10H56zM92 42h14v10H92z" fill="#dfe9ef" stroke="#4f5b52" stroke-width="1.2"/>`,`<path d="M32 36 82 10l50 26z" ${r}/>`),
  project:()=>build(shellWith({length:432,width:288,storyHeights:[108,99],pitch:7,recess:porch(72)}),[
   room(1,[72,0],[260,288],'Living','living'),room(1,[260,0],[432,170],'Kitchen','kitchen'),room(1,[260,170],[340,288],'Bath','bath'),room(1,[340,170],[432,288],'Office','office'),
   room(2,[72,0],[220,150],'Bedroom','bedroom'),room(2,[72,150],[220,288],'Bedroom 2','bedroom'),room(2,[220,0],[300,120],'Bath 2','bath'),room(2,[220,120],[300,288],'Hall','other'),room(2,[300,0],[432,288],'Main bedroom','bedroom'),
   door(1,[72,144]),win(1,[166,0]),win(1,[166,288]),win(1,[346,0]),win(1,[432,229]),win(2,[146,0]),win(2,[146,288]),win(2,[366,0]),win(2,[366,288]),win(2,[432,144])])},
 {id:'ranch',name:'L-shaped ranch',summary:'2 bedrooms · 1 bath · single storey · 48′ × 28′',
  svg:sketch(`<path d="M24 86V54h70v32zM94 86V62h44v24z" ${g}/><path d="M38 86V68h12v18" fill="#c9a77a" stroke="#4f5b52" stroke-width="1.4"/><path d="M62 62h18v10H62zM106 68h18v9h-18z" fill="#dfe9ef" stroke="#4f5b52" stroke-width="1.2"/>`,`<path d="M18 56 59 30l41 26zM90 64l26-16 28 16z" ${r}/>`),
  project:()=>{const shell=footprintPreset(shellWith({length:576,width:336,pitch:5}),'l');return build(shell,[
   room(1,[0,0],[240,201.6],'Living','living'),room(1,[240,0],[576,201.6],'Kitchen & dining','kitchen'),room(1,[0,201.6],[170,336],'Bedroom','bedroom'),room(1,[170,201.6],[250,336],'Bath','bath'),room(1,[250,201.6],[345.6,336],'Bedroom 2','bedroom'),
   door(1,[0,100]),win(1,[120,0]),win(1,[408,0]),win(1,[576,100]),win(1,[85,336]),win(1,[298,336])]);}},
 {id:'carriage',name:'Carriage house',summary:'Garage and workshop below, apartment above',
  svg:sketch(`<path d="M40 86V36h84v50z" ${g}/><path d="M40 62h84" stroke="#7c6a52" stroke-width="2.4"/><path d="M78 86V66h38v20z" fill="#d8cfbd" stroke="#4f5b52" stroke-width="1.4"/><path d="M52 42h14v10H52zM96 42h14v10H96z" fill="#dfe9ef" stroke="#4f5b52" stroke-width="1.2"/>`,`<path d="M32 38 82 14l50 24z" ${r}/>`),
  project:()=>build(shellWith({storyHeights:[108,108],recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},back:null}}),[
   room(1,[24,0],[168,168],'Workshop','office'),room(1,[168,0],[360,168],'Garage','garage'),room(1,[24,168],[360,216],'Entry & stairs','other'),
   room(2,[24,0],[216,216],'Living & kitchen','living'),room(2,[216,0],[360,130],'Bedroom','bedroom'),room(2,[216,130],[360,216],'Bath','bath'),
   door(1,[24,192]),door(1,[264,0],'double_door'),win(1,[96,0]),win(2,[120,0]),win(2,[288,0]),win(2,[360,72])])},
 {id:'blank',name:'Start from scratch',summary:'An empty 30′ × 18′ box to shape yourself',
  svg:sketch(`<path d="M44 86V52h76v34z" ${g}/>`,`<path d="M36 54 82 26l46 28z" ${r}/>`),
  project:()=>createBuilderProject()},
];
export function starterProject(id){const s=starters.find(x=>x.id===id);if(!s)throw Error('Choose one of the starter houses.');const p=s.project(),look=starterLook(id);return look?{...p,look}:p;}
