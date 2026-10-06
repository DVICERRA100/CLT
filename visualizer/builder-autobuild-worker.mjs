// Construction solving and slider sweeps run off the canvas thread. The caller
// discards replies whose id or signature is no longer current.
import {autoBuild,sweep,sweepSliderKey} from './builder-autobuild.mjs';
import {builderSignature} from './builder-model.mjs';

export function handleAutoBuildMessage(message){
  const {id,type,project,catalog,joints,spanTables}=message??{};
  try{
    if(type==='solve'){
      const r=autoBuild(project,catalog,joints,spanTables,{changed:message.changed??[]});
      return {id,type,result:{inputSignature:builderSignature(project),project:r.project,signature:r.signature,buildable:r.buildable,problems:r.problems,decisions:r.decisions,adjustments:r.adjustments??[],unresolved:r.unresolved??null,fixes:r.fixes??[],search:r.search,stockCount:r.built.quantities.clt.takeoffComplete?r.built.quantities.clt.stockCount:null}};
    }
    if(type==='sweep')return {id,type,key:message.key,signature:builderSignature(project),points:sweep(project,catalog,joints,spanTables,{key:message.key,values:message.values})};
    if(type==='slider'){const r=sweepSliderKey(project,catalog,joints,spanTables,message.key,{mode:message.mode??'full'});return {id,type,key:message.key,mode:r.mode,signature:builderSignature(project),points:r.points,evaluated:r.evaluated,complete:r.complete,near:r.near,step:r.step};}
    throw Error('Unknown request');
  }catch(error){return {id,type,error:error instanceof Error?error.message:String(error)};}
}
if(typeof globalThis.addEventListener==='function'&&typeof globalThis.postMessage==='function')
  globalThis.addEventListener('message',event=>globalThis.postMessage(handleAutoBuildMessage(event.data)));
