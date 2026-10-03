import {defaults,cloneState} from './model.mjs';
export function integratedSupportState({roof='gable',ridge='length',recessShape='partial',kind='beam_columns',storyCount=3,chain=true,missingPosts=false,transfer=false}={}) {
  const state=cloneState(defaults);Object.assign(state,{roof,pitch:roof==='flat'?0:6,ridge,floorAxis:ridge,storyHeights:Array.from({length:storyCount},(_,i)=>108-i*12),joint:'butt',wallPly:'TL300S',floorPly:'TL500S'});
  const U=ridge==='length'?state.length:state.width,V=ridge==='length'?state.width:state.length,t=4.125,frontDepth=recessShape==='whole'?24:36;
  const spec=(depth,segment=null)=>({depth,segment,balconyFloor:storyCount>1?storyCount:null,accessRequired:true});
  state.recess={front:spec(frontDepth,recessShape==='whole'?null:{start:V/4,width:V/2}),back:recessShape==='both'?spec(24):null};
  const axis=ridge==='length'?'width':'length',position=U/2;
  const makeAssembly=supportedFloor=>{
    const id=supportedFloor==='roof'?'roof-support':`floor-support-${supportedFloor}`,at=supportedFloor===2&&transfer?position+18:position;
    return {id,supportedFloor,kind,axis,position:at,start:t,end:V-t,...(kind==='bearing_wall'?{layup:'TL300S'}:{beam:{material:'glulam',width:8,depth:16},columns:supportedFloor==='roof'&&missingPosts?[]:[{id:`${id}-post-a`,at:t+24,material:'generic_timber',width:6,depth:6},{id:`${id}-post-b`,at:V-t-24,material:'generic_timber',width:6,depth:6}]})};
  };
  const zoneUV=[frontDepth+t+12,t+12],zoneXY=ridge==='length'?zoneUV:[zoneUV[1],zoneUV[0]];
  state.supportLayout={...state.supportLayout,assemblies:[...(chain?Array.from({length:storyCount-1},(_,i)=>makeAssembly(i+2)):[]),makeAssembly('roof')],keepOpenZones:[{id:'top-open-zone',story:storyCount,x:zoneXY[0],y:zoneXY[1],width:18,depth:18,minHeadroomIn:null}],loads:{...state.supportLayout.loads,livePsf:40,superimposedDeadPsf:10,snowPsf:25}};
  return state;
}
