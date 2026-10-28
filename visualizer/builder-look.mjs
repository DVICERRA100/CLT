// The owner's choices for how the outside of the house looks: wall cladding, roof, trim, doors, window frames,
// porch posts and railings. Display only: a look never changes panels, supports or any other construction choice, so it
// is left out of builderSignature and the solver never reads it. Pure data, no imports (builder-model.mjs validates with it).
export const CLADDING=[
 {id:'wood',name:'Natural wood',palette:'stain'},
 {id:'smooth',name:'Smooth paint',palette:'paint'},
 {id:'batten',name:'Board and batten',palette:'paint'},
 {id:'stucco',name:'Stucco',palette:'paint'},
];
export const ROOFING=[{id:'metal',name:'Metal'},{id:'shingle',name:'Shingles'},{id:'shake',name:'Wood shakes'}];
export const POSTS=[{id:'square',name:'Square'},{id:'round',name:'Round'},{id:'tapered',name:'Tapered'}];
export const RAILS=[{id:'none',name:'None'},{id:'simple',name:'Simple'},{id:'picket',name:'Picket'},{id:'cable',name:'Cable'}];
// Colours are named for people; the file keeps the hex.
const sw=(hex,name)=>({hex,name});
export const PALETTES={
 stain:[sw('#d9bf88','Natural'),sw('#c9a27a','Cedar'),sw('#c58f4f','Honey'),sw('#8a5a35','Walnut'),sw('#5c4033','Espresso'),sw('#9a9488','Weathered grey')],
 paint:[sw('#f2eee4','Warm white'),sw('#e4d9c0','Cream'),sw('#d9c7a3','Sand'),sw('#a9b8a0','Sage'),sw('#8fa7b8','Sky'),sw('#5f7a8a','Slate blue'),sw('#4a5a52','Pine'),sw('#3a3f44','Charcoal'),sw('#9b4a3c','Barn red'),sw('#c7885a','Clay')],
 roof:[sw('#3f464a','Charcoal'),sw('#6b7780','Slate'),sw('#3d5a48','Forest'),sw('#8a4b3c','Terracotta'),sw('#8a8f8b','Silver'),sw('#6a5240','Brown')],
 trim:[sw('#f4f1ea','White'),sw('#e4d9c0','Cream'),sw('#9aa5ad','Grey'),sw('#3a3f44','Charcoal'),sw('#6b4a34','Brown'),sw('#2f4a3d','Green')],
 door:[sw('#244a63','Navy'),sw('#9b3d33','Red'),sw('#2f5a44','Forest'),sw('#c9a24a','Mustard'),sw('#7a4a2c','Walnut'),sw('#f4f1ea','White'),sw('#3a3f44','Charcoal')],
 frame:[sw('#f4f1ea','White'),sw('#3a3f44','Charcoal'),sw('#222222','Black'),sw('#6b4a34','Brown'),sw('#8a8f8b','Grey')],
};
export const DEFAULT_LOOK=Object.freeze({wall:{kind:'wood',color:'#d9bf88'},roof:{kind:'metal',color:'#6b7780'},trim:'#f4f1ea',door:'#7a4a2c',windowFrame:'#3a3f44',post:'square',rail:'cable',porchRail:'none'});
// rail is the balcony railing (a guard at a drop); porchRail is the railing along a porch at the ground, none by default
// (user feedback, 2026-10-12: porches came with a fence nobody asked for).
const HEX=/^#[0-9a-f]{6}$/i,KEYS=['wall','roof','trim','door','windowFrame','post','rail','porchRail'];
const ids=list=>list.map(x=>x.id);
const bad=what=>{throw Error('Look: '+what+' is not one of the available choices');};
const colour=(v,what)=>{if(typeof v!=='string'||!HEX.test(v))bad(what);return v.toLowerCase();};
const pick=(v,list,what)=>{if(!ids(list).includes(v))bad(what);return v;};
const only=(o,keys,what)=>{if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!keys.includes(k)))throw Error('Look: '+what+' has unknown or missing parts');return o;};
/** Checks a stored look (any part may be missing: it falls back to the default) and returns it with every part filled in. */
export function validateLook(look){
 only(look,KEYS,'the look');const out=structuredClone(DEFAULT_LOOK);
 if(look.wall!==undefined){only(look.wall,['kind','color'],'the walls');if(look.wall.kind!==undefined)out.wall.kind=pick(look.wall.kind,CLADDING,'wall cladding');if(look.wall.color!==undefined)out.wall.color=colour(look.wall.color,'wall colour');}
 if(look.roof!==undefined){only(look.roof,['kind','color'],'the roof');if(look.roof.kind!==undefined)out.roof.kind=pick(look.roof.kind,ROOFING,'roof material');if(look.roof.color!==undefined)out.roof.color=colour(look.roof.color,'roof colour');}
 for(const k of ['trim','door','windowFrame'])if(look[k]!==undefined)out[k]=colour(look[k],k+' colour');
 if(look.post!==undefined)out.post=pick(look.post,POSTS,'porch post style');
 if(look.rail!==undefined)out.rail=pick(look.rail,RAILS,'railing style');
 if(look.porchRail!==undefined)out.porchRail=pick(look.porchRail,RAILS,'porch railing style');
 return out;
}
/** The look a house shows: its own, or the default for houses saved before looks existed. */
export const lookOf=project=>validateLook(project?.look??{});
/** Palette for a wall kind: wood is stained, everything else is painted. */
export const wallPalette=kind=>PALETTES[CLADDING.find(c=>c.id===kind)?.palette??'paint'];
const inPalette=(list,hex)=>list.some(c=>c.hex===hex);
/**
 * One picked tile or swatch applied to a look ("wall.kind:batten", "roof.color:#3f464a", "post:round").
 * Changing the cladding keeps the colour when the new cladding offers it, otherwise takes the new cladding's first colour.
 */
export function lookWith(look,spec){
 const at=spec.indexOf(':'),key=spec.slice(0,at),value=spec.slice(at+1),next=structuredClone(look);
 if(key==='wall.kind'){pick(value,CLADDING,'wall cladding');next.wall.kind=value;if(!inPalette(wallPalette(value),next.wall.color))next.wall.color=wallPalette(value)[0].hex;}
 else if(key==='wall.color')next.wall.color=colour(value,'wall colour');
 else if(key==='roof.kind')next.roof.kind=pick(value,ROOFING,'roof material');
 else if(key==='roof.color')next.roof.color=colour(value,'roof colour');
 else if(['trim','door','windowFrame'].includes(key))next[key]=colour(value,key+' colour');
 else if(key==='post')next.post=pick(value,POSTS,'porch post style');
 else if(key==='rail')next.rail=pick(value,RAILS,'railing style');
 else if(key==='porchRail')next.porchRail=pick(value,RAILS,'porch railing style');
 else throw Error('Unknown look choice '+spec);
 return validateLook(next);
}
const nameOfColour=hex=>{for(const list of Object.values(PALETTES)){const c=list.find(c=>c.hex===hex.toLowerCase());if(c)return c.name;}return hex;};
/** What a change did, in the words the panel uses (History and the preview). */
export function describeLook(before,after){
 const find=(list,id)=>list.find(x=>x.id===id);
 if(before.wall.kind!==after.wall.kind)return 'Walls → '+find(CLADDING,after.wall.kind).name;
 if(before.wall.color!==after.wall.color)return 'Wall colour → '+nameOfColour(after.wall.color);
 if(before.roof.kind!==after.roof.kind)return 'Roof → '+find(ROOFING,after.roof.kind).name;
 if(before.roof.color!==after.roof.color)return 'Roof colour → '+nameOfColour(after.roof.color);
 if(before.trim!==after.trim)return 'Trim → '+nameOfColour(after.trim);
 if(before.door!==after.door)return 'Doors → '+nameOfColour(after.door);
 if(before.windowFrame!==after.windowFrame)return 'Window frames → '+nameOfColour(after.windowFrame);
 if(before.post!==after.post)return 'Porch posts → '+find(POSTS,after.post).name;
 if(before.rail!==after.rail)return 'Balcony railing → '+find(RAILS,after.rail).name;
 if(before.porchRail!==after.porchRail)return 'Porch railing → '+find(RAILS,after.porchRail).name;
 return 'Changed the look';
}
// Tasteful starting looks for the starter houses. A house without one (a blank start, or a file from before looks) gets DEFAULT_LOOK.
const L=(wall,roof,trim,door,windowFrame,post,rail)=>({wall:{kind:wall[0],color:wall[1]},roof:{kind:roof[0],color:roof[1]},trim,door,windowFrame,post,rail,porchRail:'none'});
export const STARTER_LOOKS={
 cabin:L(['wood','#c58f4f'],['metal','#3f464a'],'#6b4a34','#9b3d33','#3a3f44','square','simple'),
 adu:L(['smooth','#a9b8a0'],['shingle','#6b7780'],'#f4f1ea','#2f5a44','#f4f1ea','tapered','simple'),
 family:L(['batten','#f2eee4'],['shingle','#3f464a'],'#3a3f44','#244a63','#3a3f44','tapered','cable'),
 ranch:L(['stucco','#d9c7a3'],['shingle','#6a5240'],'#f4f1ea','#7a4a2c','#6b4a34','round','simple'),
 carriage:L(['batten','#5f7a8a'],['metal','#8a8f8b'],'#f4f1ea','#f4f1ea','#3a3f44','square','cable'),
};
export const starterLook=id=>STARTER_LOOKS[id]?structuredClone(STARTER_LOOKS[id]):null;
export const lookKey=look=>JSON.stringify(look);
/** The owner's choices in words, for the design package. */
export function lookNames(look){
 const n=(list,id)=>list.find(x=>x.id===id).name;
 return {wall:n(CLADDING,look.wall.kind)+' · '+nameOfColour(look.wall.color),roof:n(ROOFING,look.roof.kind)+' · '+nameOfColour(look.roof.color),trim:nameOfColour(look.trim),door:nameOfColour(look.door),windowFrame:nameOfColour(look.windowFrame),post:n(POSTS,look.post),rail:n(RAILS,look.rail),porchRail:n(RAILS,look.porchRail??'none')};
}
