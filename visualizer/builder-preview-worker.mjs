// Live slider and tile previews build off the canvas thread, so the slider and camera stay smooth while the house is
// rebuilt. The app keeps at most one request in flight and sends only the newest value after each answer, so a slow
// build never queues up stale sizes. The kernel cache in solid.mjs lives here, across a whole drag.
import {applySliderPatch,withSupportsFrom} from './builder-sliders.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {refitOwnerBeams} from './builder-beams.mjs';

let catalog=null,joints=null;
export function handlePreviewMessage(message){
  const {id,type,epoch}=message??{};
  try{
    if(type==='init'){catalog=message.catalog;joints=message.joints;return {id,type};}
    if(type==='preview'){
      if(!catalog)throw Error('Preview worker is not ready');
      // The owner's beams keep up with the drag, as they do when the change is made.
      const {base,patch,seamModes}=message,moved=refitOwnerBeams(base,applySliderPatch(base,patch).project).project,options={seamModes,preview:true};
      // As in the app: the posts and beams placed last stay with the house while it previews.
      let shown=withSupportsFrom(base,moved),built;
      try{built=buildBuilderProject(shown,catalog,joints,options);}catch{shown=moved;built=buildBuilderProject(shown,catalog,joints,options);}
      return {id,type,epoch,patch,project:moved,shown,built};
    }
    throw Error('Unknown request');
  }catch(error){return {id,type,epoch,patch:message?.patch,error:error instanceof Error?error.message:String(error)};}
}
if(typeof globalThis.addEventListener==='function'&&typeof globalThis.postMessage==='function')
  globalThis.addEventListener('message',event=>globalThis.postMessage(handlePreviewMessage(event.data)));
