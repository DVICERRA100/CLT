import {applyBuilderCommand,builderSignature,validateBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {isBuilderProposalCurrent,validateBuilderAlternative,compareBuilderProjects} from './builder-assist.mjs';
import * as assistance from './builder-assist.mjs';
import {pushEnclosureWall} from './footprint.mjs';

// Build before committing. A rejected command can never advance history or
// replace the last valid physical model. Display state belongs to the canvas.
const canonical=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
let sessionSequence=0;
function geometryKey(project){
 const {shell,architecture}=structuredClone(project);delete shell.floorAxis;delete shell.supportLayout.loads;delete shell.supportLayout.manualTargetBayIn;delete architecture.nextId;
 for(const z of shell.supportLayout.keepOpenZones)delete z.minHeadroomIn;
 for(const f of architecture.floors){for(const r of f.rooms){delete r.name;delete r.minAreaFt2;delete r.locked;}for(const w of f.walls)delete w.locked;for(const c of f.columns)delete c.locked;for(const z of f.zones){delete z.name;delete z.minHeadroomIn;delete z.locked;}}
 return canonical({shell,architecture});
}
export function createBuilderSession(initial,catalog,joints){
 let project=structuredClone(initial),built=buildBuilderProject(project,catalog,joints);
 const past=[],future=[],sessionId=globalThis.crypto?.randomUUID?.()??`session-${++sessionSequence}`;
 let revision=0,transactionSequence=0,mergeTarget=null;
 function getState(){return {project,built,canUndo:past.length>0,canRedo:future.length>0,revision,autoCorrectionTransaction:mergeTarget?structuredClone(mergeTarget.token):null};}
 function advance(){revision++;mergeTarget=null;}
 function commit(next,{allowAutomatic=false}={}){
  validateBuilderProject(next);
  const beforeSignature=builderSignature(project),signature=builderSignature(next);
  if(signature===beforeSignature){advance();return getState();}
  const nextBuilt=buildBuilderProject(next,catalog,joints);
  const eligible=allowAutomatic&&next.shell.floorAxis===project.shell.floorAxis&&geometryKey(next)!==geometryKey(project);
  past.push(project);if(past.length>80)past.shift();future.length=0;
  project=structuredClone(next);built=nextBuilt;advance();
  if(eligible)mergeTarget={token:{id:`${sessionId}-edit-${++transactionSequence}`,revision,signature,beforeSignature},historyDepth:past.length};
  return getState();
 }
 function replace(next){return commit(next);}
 function command(c){return commit(applyBuilderCommand(project,c.type==='moveExterior'?
  {type:'setShell',shell:pushEnclosureWall(project.shell,c.id,c.offsetIn)}:c),{allowAutomatic:true});}
 function travel(from,to){if(!from.length){advance();return getState();}const next=from.at(-1),nextBuilt=buildBuilderProject(next,catalog,joints);from.pop();to.push(project);project=next;built=nextBuilt;advance();return getState();}
 function applyProposal(proposal){
  if(!isBuilderProposalCurrent(project,proposal))throw Error('The house changed after this comparison. Review a fresh alternative.');
  validateBuilderAlternative(project,proposal.project);return replace(proposal.project);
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
 return {getState,command,configure,replace,undo:()=>travel(past,future),redo:()=>travel(future,past),applyProposal,applyAutoCorrection};
}
