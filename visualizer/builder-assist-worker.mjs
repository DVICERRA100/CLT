// A dedicated module worker keeps bounded physical analysis off the canvas
// thread. The caller discards any response whose id/signature is no longer
// current; terminating this worker also cancels a superseded analysis.
import {analyzeBuilderProject} from './builder-assist.mjs';

export function handleBuilderAnalysisMessage(message){
  const id=message?.id;
  try{
    if(!message||!Object.hasOwn(message,'id'))throw Error('Analysis request needs an identity.');
    return {id,result:analyzeBuilderProject(message.project,message.catalog,message.joints,{context:message.context})};
  }catch(error){return {id,error:error instanceof Error?error.message:String(error)};}
}

if(typeof globalThis.addEventListener==='function'&&typeof globalThis.postMessage==='function')
  globalThis.addEventListener('message',event=>globalThis.postMessage(handleBuilderAnalysisMessage(event.data)));
