// Local recovery and named variants preserve complete, validated builder projects.
import {validateBuilderProject,serializeBuilderProject,parseBuilderProject} from './builder-model.mjs';
import {validateRecommendationState} from './builder-assist.mjs';
const copy=value=>JSON.parse(JSON.stringify(value));
const FORMAT='sterling-house-builder-storage-v3';
export function createBuilderStore({storage=globalThis.localStorage,key='sterling-house-builder-v3',clock=Date.now}={}) {
  if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function')throw Error('Local saving is unavailable. Export a design file to keep your work.');
  const backupKey=`${key}:last-valid`;
  let record={format:FORMAT,nextId:1,draft:null,variants:[]},loaded=false;
  function read(value) {
    const r=JSON.parse(value);
    if(r?.format!==FORMAT||!Number.isSafeInteger(r.nextId)||r.nextId<1||!Array.isArray(r.variants)||r.variants.length>100)throw Error('The saved project has an unsupported format.');
    const ids=new Set();
    if(r.draft!==null){if(typeof r.draft?.document!=='string'||!Number.isFinite(r.draft.savedAt))throw Error('Invalid saved draft.');parseBuilderProject(r.draft.document);}
    for(const item of r.variants){
      if(typeof item.id!=='string'||ids.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.length>120||!Number.isFinite(item.savedAt)||typeof item.document!=='string')throw Error('Invalid saved alternative.');
      parseBuilderProject(item.document);ids.add(item.id);
    }
    // Bad popup preferences must never discard a valid draft or alternative.
    if(Object.hasOwn(r,'attention')){try{r.attention=validateRecommendationState(r.attention);}catch{delete r.attention;}}
    return r;
  }
  function load() {
    let main,backup,mainError;
    try{main=storage.getItem(key);backup=storage.getItem(backupKey);}catch(error){return {status:'unavailable',message:'Local recovery is unavailable. Export a design file to keep your work.',project:null,variants:[],error:error.message};}
    if(main){try{record=read(main);loaded=true;return result('restored','Your last valid draft is restored.');}catch(error){mainError=error;}}
    if(backup){try{record=read(backup);loaded=true;return result('recovered','Recovered the previous valid draft; the latest local record was unreadable.');}catch(error){mainError=mainError||error;}}
    loaded=true;
    return result(mainError?'invalid':'empty',mainError?'Saved data could not be restored. It remains in browser storage; import a saved design to continue.':'No local draft yet.');
  }
  function result(status,message){return {status,message,project:record.draft?parseBuilderProject(record.draft.document):null,savedAt:record.draft?.savedAt??null,variants:listVariants(),...(record.attention?{attention:copy(record.attention)}:{})};}
  function ensureLoaded(){if(!loaded)load();}
  function commit(next) {
    // Validate before either storage write, and keep the previous complete record recoverable.
    const serialized=JSON.stringify(next);read(serialized);
    const previous=JSON.stringify(record);
    try{storage.setItem(backupKey,previous);storage.setItem(key,serialized);}catch(error){throw Error(`Could not save locally. Your current model is still open; export it before leaving. ${error.message}`);}
    record=next;loaded=true;
    return {status:'saved',savedAt:record.draft?.savedAt??clock(),variants:listVariants()};
  }
  function saveDraft(project){ensureLoaded();validateBuilderProject(project);return commit({...copy(record),draft:{document:serializeBuilderProject(project),savedAt:clock()}});}
  function saveAttention(state){ensureLoaded();const attention=validateRecommendationState(state);return commit({...copy(record),attention});}
  function saveVariant(name,project) {
    ensureLoaded();const trimmed=typeof name==='string'?name.trim():'';
    if(!trimmed||trimmed.length>120||/[\u0000-\u001f\u007f]/.test(trimmed))throw Error('Name the alternative using 1–120 readable characters.');
    if(record.variants.length>=100)throw Error('You have 100 saved alternatives. Export or remove an older alternative before saving another.');
    validateBuilderProject(project);
    const next=copy(record),item={id:`variant-${next.nextId++}`,name:trimmed,savedAt:clock(),document:serializeBuilderProject(project)};
    next.variants.push(item);commit(next);return {id:item.id,name:item.name,savedAt:item.savedAt};
  }
  function listVariants(){return record.variants.map(({id,name,savedAt})=>({id,name,savedAt}));}
  function restoreVariant(id){ensureLoaded();const item=record.variants.find(item=>item.id===id);if(!item)throw Error('That saved alternative is no longer available.');return parseBuilderProject(item.document);}
  function removeVariant(id){ensureLoaded();if(!record.variants.some(item=>item.id===id))throw Error('That saved alternative is no longer available.');return commit({...copy(record),variants:record.variants.filter(item=>item.id!==id)});}
  return {load,saveDraft,saveAttention,saveVariant,listVariants,restoreVariant,removeVariant};
}
