// Architectural recipe metadata and local recovery, independent of the physical engine.
import {defaultEfficiencyIntent,validateEfficiencyIntent} from './efficiency-intent.mjs';

export const defaultIntent=Object.freeze({...defaultEfficiencyIntent,supportPreference:'balanced'});
export const defaultWorkflow=Object.freeze({step:1,briefConfirmed:false,shapeConfirmed:false,layoutAcceptedSignature:null,
  supportAcceptedSignatures:Object.freeze({'2':null,'3':null,'4':null,roof:null})});
const FORMAT='sterling-shell-local-project-v1';
const INTENT_KEYS=['fixedLength','fixedWidth','minFootprintAreaIn2','desiredFootprintAreaIn2','maxDimensionChangeIn','supportPreference'];
const WORKFLOW_KEYS=['step','briefConfirmed','shapeConfirmed','layoutAcceptedSignature','supportAcceptedSignatures'];
const copy=value=>JSON.parse(JSON.stringify(value));
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
function migrateLegacyFootprintWorkflow(workflow,project){
  if(project.state?.footprint!==null)return workflow;
  const expected=JSON.stringify(canonical({state:project.state,intent:project.intent}));
  const migrate=value=>{
    if(typeof value!=='string')return value;
    try{
      const previous=JSON.parse(value);
      if(!previous||typeof previous!=='object'||Array.isArray(previous)||
        Object.keys(previous).length!==2||!Object.hasOwn(previous,'state')||!Object.hasOwn(previous,'intent')||
        !previous.state||typeof previous.state!=='object'||Array.isArray(previous.state)||
        Object.hasOwn(previous.state,'footprint'))return value;
      const normalized={state:{...previous.state,footprint:null},intent:previous.intent};
      return JSON.stringify(canonical(normalized))===expected?
        JSON.stringify({state:project.state,intent:project.intent}):value;
    }catch{return value;}
  };
  return {...workflow,layoutAcceptedSignature:migrate(workflow.layoutAcceptedSignature),
    supportAcceptedSignatures:Object.fromEntries(Object.entries(workflow.supportAcceptedSignatures)
      .map(([key,value])=>[key,migrate(value)]))};
}
function exact(value,keys,label){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key))||keys.some(key=>!Object.hasOwn(value,key)))
    throw Error(`${label}: unsupported or missing fields`);
}
function cleanText(value,label,max){
  if(typeof value!=='string'||value.length<1||value.length>max||value.trim()!==value||/[\u0000-\u001f\u007f]/.test(value))
    throw Error(`${label}: enter 1–${max} characters without leading/trailing spaces or control characters`);
  return value;
}
export function validateIntent(value){
  exact(value,INTENT_KEYS,'House intent');
  if(!['balanced','open_rooms'].includes(value.supportPreference))throw Error('House intent: choose balanced or open_rooms support preference');
  return {...validateEfficiencyIntent(value),supportPreference:value.supportPreference};
}
export function validateDesignMetadata(value){
  exact(value,['name','id','parentId'],'Design metadata');
  const name=cleanText(value.name,'Design name',120),id=cleanText(value.id,'Design ID',128);
  const parentId=value.parentId===null?null:cleanText(value.parentId,'Parent design ID',128);
  if(parentId===id)throw Error('Design metadata: a variant cannot be its own parent');
  return {name,id,parentId};
}
export function validateProjectMetadata(envelope){
  const metadata={};
  if(Object.hasOwn(envelope,'intent'))metadata.intent=validateIntent(envelope.intent);
  if(Object.hasOwn(envelope,'design'))metadata.design=validateDesignMetadata(envelope.design);
  return metadata;
}
function signature(value,label){
  if(value!==null&&(typeof value!=='string'||!value.length||value.length>1_000_000))throw Error(`${label}: provide a bounded signature or null`);
  return value;
}
export function validateWorkflow(value){
  exact(value,WORKFLOW_KEYS,'Local workflow');
  if(!Number.isInteger(value.step)||value.step<1||value.step>5)throw Error('Local workflow: step must be 1–5');
  if(typeof value.briefConfirmed!=='boolean'||typeof value.shapeConfirmed!=='boolean')throw Error('Local workflow: confirmation values must be booleans');
  exact(value.supportAcceptedSignatures,['2','3','4','roof'],'Support acceptance signatures');
  return {step:value.step,briefConfirmed:value.briefConfirmed,shapeConfirmed:value.shapeConfirmed,
    layoutAcceptedSignature:signature(value.layoutAcceptedSignature,'Layout acceptance'),
    supportAcceptedSignatures:Object.fromEntries(['2','3','4','roof'].map(key=>[key,signature(value.supportAcceptedSignatures[key],'Support acceptance')]))};
}
export function createDesign(name,{createId,parentId=null}={}){
  const id=createId?createId():globalThis.crypto?.randomUUID?.();
  return validateDesignMetadata({name,id,parentId});
}
export function serializeProject(project,{savePhysical}={}){
  if(typeof savePhysical!=='function')throw Error('Project export requires a physical serializer');
  exact(project,['state','intent','design'],'Project');
  const intent=validateIntent(project.intent),design=project.design===null?null:validateDesignMetadata(project.design);
  const physical=JSON.parse(savePhysical(project.state));
  // File metadata extends the portable v2 envelope; physical serialization stays authoritative.
  if(!physical||typeof physical!=='object'||Array.isArray(physical)||physical.format!=='sterling-shell-v2')throw Error('Project export requires a canonical v2 physical design');
  return JSON.stringify({...physical,intent,...(design?{design}:{})},null,2);
}
export function readProject(text,{loadPhysical,onMigration}={}){
  if(typeof loadPhysical!=='function')throw Error('Project import requires a physical reader');
  const envelope=JSON.parse(text);
  if(!envelope||typeof envelope!=='object'||Array.isArray(envelope))throw Error('Project import: expected a design object');
  const metadata=validateProjectMetadata(envelope);
  const state=loadPhysical(text,{onMigration});
  return {state,intent:metadata.intent??{...defaultIntent},design:metadata.design??null};
}

/** Storage has the localStorage getItem/setItem interface. All design changes are explicit inputs. */
export function createProjectStore({storage,savePhysical,loadPhysical,validatePhysical,clock=Date.now,createId,key='sterling-shell-project-v1',maxDesigns=12}={}){
  if(typeof savePhysical!=='function'||typeof loadPhysical!=='function')throw Error('Project storage requires physical serializer and reader');
  if(typeof clock!=='function'||!Number.isInteger(maxDesigns)||maxDesigns<2||maxDesigns>12)throw Error('Project storage: use a clock and a 2–12 design limit');
  cleanText(key,'Local storage key',128);
  const backupKey=`${key}:last-valid`;
  let snapshot=null,loaded=false,lastStatus={status:'empty',message:'No saved local draft yet.',source:null};
  const checkPhysical=state=>{if(validatePhysical?.(state)===false)throw Error('The physical design is not valid for local saving.');};
  const publicDesigns=()=>snapshot?snapshot.designs.map(record=>({design:copy(readProject(record.document,{loadPhysical}).design),savedAt:record.savedAt})):[];
  const result=(extra={})=>({status:lastStatus.status,message:lastStatus.message,source:lastStatus.source,
    project:snapshot?readProject(snapshot.current.document,{loadPhysical}):null,
    workflow:snapshot?copy(snapshot.current.workflow):null,savedAt:snapshot?.current.savedAt??null,designs:publicDesigns(),...extra});
  function record(project,workflow,savedAt){
    checkPhysical(project.state);
    const document=serializeProject(project,{savePhysical});
    // The same injected reader validates imported and locally saved documents.
    readProject(document,{loadPhysical});
    return {document,workflow:validateWorkflow(workflow),savedAt};
  }
  function validateRecord(value){
    exact(value,['document','workflow','savedAt'],'Local design record');
    if(typeof value.document!=='string'||!Number.isFinite(value.savedAt)||value.savedAt<0)throw Error('Local design record: invalid document or saved time');
    const project=readProject(value.document,{loadPhysical});
    checkPhysical(project.state);
    return {...value,workflow:migrateLegacyFootprintWorkflow(validateWorkflow(value.workflow),project)};
  }
  function decode(text){
    const value=JSON.parse(text);
    exact(value,['format','current','designs'],'Local project');
    if(value.format!==FORMAT||!Array.isArray(value.designs)||value.designs.length>maxDesigns)throw Error('Local project: unsupported format or too many named designs');
    const current=validateRecord(value.current),designs=value.designs.map(validateRecord),ids=new Set();
    for(const item of designs){
      const design=readProject(item.document,{loadPhysical}).design;
      if(!design||ids.has(design.id))throw Error('Local project: named designs need distinct valid identities');
      ids.add(design.id);
    }
    return {format:FORMAT,current,designs};
  }
  function recover(){
    loaded=true;
    let primary,backup;
    try{
      if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function')throw Error('Browser storage is unavailable');
      primary=storage.getItem(key);
    }catch(error){
      lastStatus={status:'unavailable',source:snapshot?'memory':null,message:'Local saving is unavailable. Download the design to keep a portable copy.'};
      return result({reason:error.message});
    }
    if(primary!==null){
      try{snapshot=decode(primary);lastStatus={status:'saved',source:'primary',message:'Recovered the saved local draft.'};return result();}catch{}
    }
    try{backup=storage.getItem(backupKey);}catch(error){
      lastStatus={status:'unavailable',source:snapshot?'memory':null,message:'Local recovery is unavailable. Import a downloaded design or download your current working design.'};
      return result({reason:error.message});
    }
    if(backup!==null){
      try{
        snapshot=decode(backup);
        lastStatus={status:'corrupt',source:'backup',message:'The latest local draft could not be read. Recovered the last valid backup; review it before continuing.'};
        return result();
      }catch{}
    }
    lastStatus=primary===null&&backup===null?{status:'empty',source:null,message:'No saved local draft yet.'}:
      {status:'corrupt',source:snapshot?'memory':null,message:'The local draft and backup could not be read. Import a downloaded design or explicitly start a new one.'};
    return result();
  }
  function transact(makeNext){
    if(!loaded)recover();
    let next;
    try{
      const savedAt=clock();
      if(typeof savedAt!=='number'||!Number.isFinite(savedAt)||savedAt<0)throw Error('Local saving: invalid clock value');
      next=makeNext(snapshot?copy(snapshot):null,savedAt);
      next=decode(JSON.stringify(next));
    }catch(error){return result({ok:false,status:'invalid',message:error.message});}
    try{
      if(!storage||typeof storage.setItem!=='function')throw Error('Browser storage is unavailable');
      // Never overwrite the previous valid backup with unvalidated or partial input.
      storage.setItem(backupKey,JSON.stringify(snapshot??next));
      // Current draft and all named snapshots commit together in one atomic storage value.
      storage.setItem(key,JSON.stringify(next));
    }catch(error){
      lastStatus={status:'unavailable',source:snapshot?'memory':null,message:'Local saving failed. Your current design is still available to download; the previous valid local recipe was kept.'};
      return result({ok:false,reason:error.message});
    }
    snapshot=next;lastStatus={status:'saved',source:'primary',message:'Saved locally in this browser.'};
    return result({ok:true});
  }
  function namedProject(project,name){
    const design=project.design?validateDesignMetadata({...project.design,name}):createDesign(name,{createId});
    return {...project,design};
  }
  function upsert(designs,newRecord){
    const id=readProject(newRecord.document,{loadPhysical}).design.id;
    const index=designs.findIndex(item=>readProject(item.document,{loadPhysical}).design.id===id);
    if(index<0){if(designs.length>=maxDesigns)throw Error(`Local design limit reached (${maxDesigns}). Download a recipe before replacing a saved design.`);designs.push(newRecord);}
    else designs[index]=newRecord;
    return designs;
  }
  return {
    recover,
    status:()=>result(),
    saveDraft(project,{workflow=defaultWorkflow}={}){
      return transact((old,savedAt)=>({format:FORMAT,current:record(project,workflow,savedAt),designs:old?.designs??[]}));
    },
    saveNamed(project,name=project.design?.name,{workflow=defaultWorkflow}={}){
      return transact((old,savedAt)=>{
        const current=record(namedProject(project,name),workflow,savedAt);
        return {format:FORMAT,current,designs:upsert(old?.designs??[],current)};
      });
    },
    createVariant(project,name,{workflow=defaultWorkflow}={}){
      return transact((old,savedAt)=>{
        const original=namedProject(project,project.design?.name??'Original house design');
        if(name===original.design.name)throw Error('Give the variant a different name so both recipes remain identifiable.');
        const variant={...original,design:createDesign(name,{createId,parentId:original.design.id})};
        const designs=old?.designs??[];
        if(designs.some(item=>readProject(item.document,{loadPhysical}).design.id===variant.design.id)||variant.design.id===original.design.id)
          throw Error('Variant identity must be distinct from every saved design.');
        const originalRecord=record(original,workflow,savedAt),current=record(variant,workflow,savedAt);
        upsert(designs,originalRecord);upsert(designs,current);
        return {format:FORMAT,current,designs};
      });
    },
    listDesigns(){if(!loaded)recover();return publicDesigns();},
    restoreDesign(id){
      if(!loaded)recover();
      const item=snapshot?.designs.find(candidate=>readProject(candidate.document,{loadPhysical}).design.id===id);
      if(!item)return {ok:false,status:lastStatus.status,message:'That named design is not available locally.'};
      return {ok:true,project:readProject(item.document,{loadPhysical}),workflow:copy(item.workflow),savedAt:item.savedAt};
    },
  };
}
