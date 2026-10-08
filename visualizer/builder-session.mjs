import {applyBuilderCommand,builderSignature,validateBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {isBuilderProposalCurrent,validateBuilderAlternative,compareBuilderProjects} from './builder-assist.mjs';
import * as assistance from './builder-assist.mjs';
import {pushEnclosureWall,pushFloorOutlineWall} from './footprint.mjs';
import {refitOwnerBeams} from './builder-beams.mjs';
import {fitOpenings} from './builder-headers.mjs';

// Build before committing. A rejected command can never advance history or
// replace the last valid physical model. Display state belongs to the canvas.
const canonical=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
let sessionSequence=0;
function geometryKey(project){
 const {shell,architecture}=structuredClone(project),construction=project.construction??null;delete shell.floorAxis;delete shell.supportLayout.manualTargetBayIn;delete architecture.nextId;
 for(const z of shell.supportLayout.keepOpenZones)delete z.minHeadroomIn;
 for(const f of architecture.floors){for(const r of f.rooms){delete r.name;delete r.minAreaFt2;delete r.locked;}for(const w of f.walls)delete w.locked;for(const c of f.columns)delete c.locked;for(const z of f.zones){delete z.name;delete z.minHeadroomIn;delete z.locked;}}
 return canonical({shell,architecture,construction});
}
// Everything the person designed, with construction choices removed.
function designKey(project){
 const p=structuredClone(project),s=p.shell;
 for(const key of ['floorAxis','floorPly','roofPly','wallPly','pitch','eaveOverhang','rakeOverhang'])delete s[key];
 if(s.roof==='flat')delete s.ridge;
 s.supportLayout.assemblies=s.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'));
 for(const f of p.architecture.floors)for(const w of f.walls){delete w.construction;delete w.bearing;delete w.segments;}
 return p;
}
// Compared at a thousandth of an inch: rebuilding the same walls may differ in the last floating-point digit.
const designFingerprint=project=>JSON.stringify(JSON.parse(canonical(designKey(project))),(_k,v)=>typeof v==='number'?Math.round(v*1000)/1000:v);
export function createBuilderSession(initial,catalog,joints){
 let project=structuredClone(initial),built=buildBuilderProject(project,catalog,joints);
 const past=[],future=[],sessionId=globalThis.crypto?.randomUUID?.()??`session-${++sessionSequence}`;
 let revision=0,transactionSequence=0,mergeTarget=null;
function getState(){return {beamNotes:[...beamNotes],project,built,canUndo:past.length>0,canRedo:future.length>0,historyDepth:past.length,futureDepth:future.length,revision,autoCorrectionTransaction:mergeTarget?structuredClone(mergeTarget.token):null};}
 function advance(){revision++;mergeTarget=null;}
 // The owner's beams adapt to every design edit the way walls do (builder-beams.mjs); what changed is reported in words.
 let beamNotes=[];
 // asSaved: a house opened from a file or a saved alternative is taken exactly as saved; its beams adapt from the next edit.
 function commit(next,{allowAutomatic=false,asSaved=false}={}){
  beamNotes=[];if(!asSaved)try{const r=refitOwnerBeams(project,next);next=r.project;beamNotes=r.notes;}catch{}
  // An opening too wide for any header the wall above it leaves room for is narrowed by the least that works, in the same edit.
  try{const r=fitOpenings(next);next=r.project;beamNotes.push(...r.notes);}catch{}
  validateBuilderProject(next);
  const beforeSignature=builderSignature(project),signature=builderSignature(next);
  if(signature===beforeSignature){
   // A look is display only (builder-look.mjs): nothing to rebuild, but changing it is its own Undo step.
   if(JSON.stringify(next.look??null)===JSON.stringify(project.look??null)){advance();return getState();}
   past.push(project);if(past.length>80)past.shift();future.length=0;project=structuredClone(next);advance();return getState();
  }
  const nextBuilt=buildBuilderProject(next,catalog,joints);
  const eligible=allowAutomatic&&geometryKey(next)!==geometryKey(project);
  past.push(project);if(past.length>80)past.shift();future.length=0;
  project=structuredClone(next);built=nextBuilt;advance();
  if(eligible)mergeTarget={token:{id:`${sessionId}-edit-${++transactionSequence}`,revision,signature,beforeSignature},historyDepth:past.length};
  return getState();
 }
 function replace(next,{allowAutomatic=false,asSaved=false}={}){return commit(next,{allowAutomatic,asSaved});}
 function command(c){return commit(applyBuilderCommand(project,c.type==='moveExterior'?
  {type:'setShell',shell:c.level>1?pushFloorOutlineWall(project.shell,c.level,c.id,c.offsetIn):pushEnclosureWall(project.shell,c.id,c.offsetIn)}:c),{allowAutomatic:true});}
 function travel(from,to){if(!from.length){advance();return getState();}const next=from.at(-1),nextBuilt=buildBuilderProject(next,catalog,joints);from.pop();to.push(project);project=next;built=nextBuilt;advance();return getState();}
 function applyProposal(proposal){
  if(!isBuilderProposalCurrent(project,proposal))throw Error('The house changed after this comparison. Review a fresh alternative.');
  validateBuilderAlternative(project,proposal.project);return replace(proposal.project,{allowAutomatic:true});
 }
 function applyAutoCorrection(proposal,{expectedSignature,mergeWithPrevious}={}){
  const signature=builderSignature(project);
  if(expectedSignature!==signature||!isBuilderProposalCurrent(project,proposal))throw Error('The house changed after this automatic layout result. Use a fresh result.');
  if(!mergeWithPrevious||typeof mergeWithPrevious!=='object'||Array.isArray(mergeWithPrevious))throw Error('An initiating edit transaction token is required for an automatic correction.');
  if(!mergeTarget||canonical(mergeWithPrevious)!==canonical(mergeTarget.token)||mergeTarget.token.revision!==revision||mergeTarget.token.signature!==signature||mergeTarget.historyDepth!==past.length||!past.length||future.length||builderSignature(past.at(-1))!==mergeTarget.token.beforeSignature)throw Error('The initiating edit transaction is stale or its history changed.');
  const axis=proposal.project?.shell?.floorAxis;
  if(proposal.descriptor?.kind!=='orientation'||proposal.descriptor.axis!==axis||!['length','width'].includes(axis)||axis===project.shell.floorAxis)throw Error('Automatic corrections may only change the floor-panel direction.');
  // Reconstruct from the current source objects: proposal metadata cannot
  // rename, reorder or quietly replace any room, member, source or requirement.
  const corrected=structuredClone(project);corrected.shell.floorAxis=axis;
  if(builderSignature(corrected)!==builderSignature(proposal.project))throw Error('Automatic orientation must preserve the exact house except for floorAxis.');
  const comparison=compareBuilderProjects(project,corrected,catalog,joints);
  const fresh={...structuredClone(proposal),project:corrected,deltas:comparison.deltas,autoSafety:assistance.builderAutoCorrectionSafety(comparison)};
  if(!assistance.selectBuilderAutoCorrection(project,{signature,proposals:[fresh]}))throw Error('This panel direction is not a verified improving material correction.');
  // Keep the initiating baseline in past without adding another history entry.
  // Redo records the complete corrected state; navigation disarms the token.
  project=corrected;built=comparison.candidate;advance();return getState();
 }
 // Automatic construction (builder-autobuild) may change only how the house is
 // built — panel layups and directions, which walls carry load, solver-owned
 // supports — plus the smallest pitch/overhang repair it reports. It folds into
 // the initiating edit's history entry so one Undo reverses both.
 function applyAutoBuild(solved,{expectedSignature,mergeWithPrevious}={}){
  const signature=builderSignature(project);
  if(expectedSignature!==signature)throw Error('The house changed after this automatic construction result. Use a fresh result.');
  if(!mergeTarget||canonical(mergeWithPrevious)!==canonical(mergeTarget.token)||mergeTarget.token.revision!==revision||mergeTarget.token.signature!==signature||mergeTarget.historyDepth!==past.length||!past.length||future.length)throw Error('The initiating edit transaction is stale or its history changed.');
  validateBuilderProject(solved);
  if(builderSignature(solved)===signature){return getState();}
  if(designFingerprint(solved)!==designFingerprint(project))throw Error('Automatic construction may not change rooms, walls, open areas or the house shape.');
  const solvedBuilt=buildBuilderProject(solved,catalog,joints);
  project=structuredClone(solved);built=solvedBuilt;advance();return getState();
 }
 function configure(shell,patch){
  const before=project.requirements,target={...before,...patch},transition={...target};
  // A form can grow the house and raise its minimum, or set a dimension and
  // lock it, together. Preserve old constraints unless explicitly relaxed;
  // enable stricter/new constraints only after the proposed geometry exists.
  for(const key of ['minAreaFt2','minLegacyFootprintAreaFt2'])
   if(target[key]!==undefined)transition[key]=Math.min(before[key]??0,target[key]);
  for(const key of ['lockFootprint','lockLength','lockWidth'])
   if(target[key]!==undefined)transition[key]=Boolean(before[key]&&target[key]);
  let next=applyBuilderCommand(project,{type:'setRequirements',patch:transition});
  next=applyBuilderCommand(next,{type:'setShell',shell});
  next=applyBuilderCommand(next,{type:'setRequirements',patch:target});
  return commit(next,{allowAutomatic:true});
 }
 return {getState,command,configure,replace,undo:()=>travel(past,future),redo:()=>travel(future,past),applyProposal,applyAutoCorrection,applyAutoBuild};
}
