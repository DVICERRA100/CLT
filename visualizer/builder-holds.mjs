import {applyBuilderCommand} from './builder-model.mjs';

/**
 * What is holding an edit back. When a command fails only because something
 * the person (or an imported file) pinned in place would change, this finds the
 * smallest set of pins to release so the edit goes through, and the commands
 * that release them. The release and the edit are applied as one Undo step.
 */
const KINDS=[['walls','wall','setWall'],['rooms','room','setRoom'],['columns','column','setColumn'],['zones','zone','setZone']];
const runs=(project,commands)=>{try{applyBuilderCommand(project,commands.length===1?commands[0]:{type:'batch',commands});return true;}catch{return false;}};

export function lockedObjects(project,level=null){
 const out=[];
 for(const f of project.architecture.floors){if(level!=null&&f.level!==level)continue;
  for(const [key,kind,type] of KINDS)for(const o of f[key]??[])if(o.locked)out.push({kind,level:f.level,id:o.id,name:o.name??null,source:o.source??null,release:{type,level:f.level,id:o.id,patch:{locked:false}}});}
 return out;
}

/** Null when the command already works, or when releasing pins would not help. */
export function holdsFor(project,command){
 if(!command||runs(project,[command]))return null;
 const level=Number.isFinite(command.level)?command.level:null;
 const candidates=lockedObjects(project,level);if(!candidates.length)return null;
 const works=list=>runs(project,[...list.map(h=>h.release),command]);
 if(!works(candidates))return null;
 // Keep only what has to give way, so nothing unrelated loses its pin.
 let need=[...candidates];
 for(const h of candidates){const fewer=need.filter(x=>x!==h);if(works(fewer))need=fewer;}
 return need.length?need:null;
}

export const releaseAndRun=(holds,command)=>({type:'batch',commands:[...holds.map(h=>h.release),command]});

// Plain words for each pin: what it is, and the button that lets it go.
export function describeHold(hold,project){
 const floor=project.architecture.floors.find(f=>f.level===hold.level),obj=floor?.[hold.kind+'s']?.find(o=>o.id===hold.id);
 if(hold.kind==='room'){const name=obj?.name??'This room';return {what:name+' keeps its size',release:'Let '+name+' resize'};}
 if(hold.kind==='wall')return {what:'Wall locked · its build was set by hand',release:'Unlock'};
 if(hold.kind==='column')return {what:'Column locked in place',release:'Unlock'};
 return {what:(obj?.name??'This open area')+' is locked',release:'Unlock'};
}

const verbs={remove:'delete',moveWall:'move',stretchWall:'resize',splitWall:'split',setOpenBoundary:'change',setWall:'change',moveColumn:'move',setRoom:'change',setZone:'change',setColumn:'change'};
export const holdVerb=command=>verbs[command?.type]??'continue';
