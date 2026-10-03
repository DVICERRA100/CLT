import {createViewer,viewerPieceVisible,viewerOwnerFloorNumber} from './viewer.mjs';
import {applyBuilderCommand,getFloor,getFloorSupports,builderSupportLevel,snapBuilderPoint} from './builder-model.mjs';
import {enclosureEdges,pushEnclosureWall,effectiveEnclosure} from './footprint.mjs';
import {formatArchitectural} from './units.mjs';
import {conciseBuilderFeedback} from './builder-feedback.mjs';
import {ShapeUtils,Vector2} from './vendor/three.module.js';

const SVG='http://www.w3.org/2000/svg';
const COLORS={wall:'#28776f',exterior:'#826941',room:'#609480',column:'#754f91',zone:'#b17429',selected:'#e1743f',invalid:'#bb4545'};
const clone=value=>structuredClone(value);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const round=n=>Math.round(n*10000)/10000;
export function builderRectangle(a,b){return [[Math.min(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.max(a[1],b[1])],[Math.min(a[0],b[0]),Math.max(a[1],b[1])]];}
export function builderPointInPolygon(point,polygon){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
export function builderSegmentDistance(point,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],denom=dx*dx+dy*dy,t=denom?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/denom)):0;return {distance:distance(point,[a[0]+t*dx,a[1]+t*dy]),t};}
export function builderPolygonArea(polygon){return Math.abs(polygon.reduce((sum,a,i)=>{const b=polygon[(i+1)%polygon.length];return sum+a[0]*b[1]-a[1]*b[0];},0))/2;}
export function builderCanvasSnapPoint(project,level,input,options={}){
  const result=snapBuilderPoint(project,level,input,options);if(options.enabled===false||options.altKey)return result;
  const grid=options.grid??12;
  // Nearby actual alignment and nominal panel-module guides retain priority.
  // The enabled grid still constrains an axis outside their screen tolerance.
  for(let q=0;q<2;q++){const axis=q===0?'x':'y';if(!result.guides.some(g=>g.axis===axis)){result.point[q]=Math.round(input[q]/grid)*grid;result.guides.push({axis,value:result.point[q],kind:'grid',objectId:null});}}
  return result;
}

export function builderInspectionOptions(inspection,level,lowerContext=false){
  if(!['floor','house'].includes(inspection))throw Error('Choose floor or house inspection.');
  return inspection==='house'?{floorMode:'all',floorLevel:null,lowerContext,roofVisible:true}:{floorMode:'builder',floorLevel:level,lowerContext,roofVisible:false};
}
export function builderPhysicalSelection(project,physical,activeLevel=1){
  if(!physical?.id)return null;
  if(physical.architecturalId)for(const floor of project.architecture.floors){
    const object=[...floor.walls,...floor.columns,...floor.rooms,...floor.zones].find(o=>o.id===physical.architecturalId);
    if(object)return {kind:object.source==='exterior'?'exterior':physical.architecturalKind??(object.a?'wall':object.point?'column':floor.zones.includes(object)?'zone':'room'),id:object.id,level:floor.level};
  }
  const support=project.shell.supportLayout?.assemblies?.find(a=>a.id===(physical.supportAssemblyId??physical.assemblyId));
  if(support)return {kind:'support',id:support.id,level:builderSupportLevel(project,support)};
  const ownerLevel=physical.floorLevel??viewerOwnerFloorNumber(physical)??(['roof','gable'].includes(physical.application)?project.architecture.floors.length:activeLevel);
  return {kind:'part',id:physical.id,level:Math.max(1,Math.min(project.architecture.floors.length,ownerLevel))};
}
const itemIds=item=>[item.id,item.pieceId,item.architecturalId,item.supportAssemblyId,item.assemblyId,...(item.architecturalIds??[])].filter(Boolean);
const participantIds=item=>(item.participantIds??item.participants??[]).map(p=>typeof p==='string'?p:p.pieceId??p.panelId??p.id).filter(Boolean);
function physicalParts(built,id){return (built?.solids?.parts??[]).filter(p=>itemIds(p).includes(id));}
function geometryPoints(item){return item?.vertices??item?.points??item?.polygon??item?.footprintPolygon??[];}
function centerPoints(points){return [0,1,2].map(i=>(Math.min(...points.map(p=>p[i]??0))+Math.max(...points.map(p=>p[i]??0)))/2);}
function objectLocation(project,built,id){
  for(const floor of project.architecture.floors){
    const z=built?.model?.stories?.[floor.level-1]?.wallTopZ??project.shell.storyHeights.slice(0,floor.level).reduce((a,b)=>a+b,0),base=built?.model?.stories?.[floor.level-1]?.baseZ??project.shell.storyHeights.slice(0,floor.level-1).reduce((a,b)=>a+b,0);
    const object=[...floor.walls,...floor.columns,...floor.rooms,...floor.zones].find(o=>o.id===id);
    if(object){
      const kind=object.source==='exterior'?'exterior':floor.walls.includes(object)?'wall':floor.columns.includes(object)?'column':floor.zones.includes(object)?'zone':'room';
      const points=object.a?[[...object.a,z],[...object.b,z]]:object.point?[[...object.point,z]]:object.polygon.map(p=>[...p,base+.7]);
      return {objectId:id,selection:{kind,id,level:floor.level},point:centerPoints(points),points,objectLabel:object.name??`${kind==='exterior'?'Exterior wall':kind==='zone'?'Keep-open zone':kind[0].toUpperCase()+kind.slice(1)} ${id}`};
    }
  }
  const support=project.shell.supportLayout?.assemblies?.find(a=>a.id===id),parts=physicalParts(built,id);
  let item=parts[0]??(built?.solids?.outlines??[]).find(p=>p.id===id)??(built?.model?.seams??[]).find(p=>p.id===id),points=parts.flatMap(geometryPoints);
  if(!points.length)points=geometryPoints(item);
  if(!points.length&&support){
    const owner=builderSupportLevel(project,support),z=built?.model?.stories?.[owner-1]?.wallTopZ??project.shell.storyHeights.slice(0,owner).reduce((a,b)=>a+b,0);
    points=support.axis==='length'?[[support.start,support.position,z],[support.end,support.position,z]]:[[support.position,support.start,z],[support.position,support.end,z]];
  }
  if(!points.length)return null;
  if(!item&&support)item={id,application:'support',supportAssemblyId:id};
  if(!item)return null;
  const physical={...item,id,supportAssemblyId:support?.id??item.supportAssemblyId};
  if(item.application===undefined&&built?.model?.seams?.some(s=>s.id===id)){physical.application='joint';const owner=built.model.pieces?.find(p=>participantIds(item).includes(p.id));physical.floorLevel=owner?.floorLevel??viewerOwnerFloorNumber(owner)??(owner?.application==='roof'?project.architecture.floors.length:null);}
  return {objectId:id,selection:builderPhysicalSelection(project,physical),point:centerPoints(points),points,objectLabel:`${support?'Support assembly':physical.application==='joint'?'Joint':(physical.application??'Physical part').replaceAll('_',' ')} ${id}`};
}
export function builderFindingIsSpatial(finding,built={}){
  if(!finding||finding.scope==='global'||finding.spatial===false)return false;
  if(['builder-engineering','builder-framing'].includes(finding.id)||String(finding.id??'').startsWith('builder-engineering-floor-'))return false;
  // A complete modeled bearing line is context for global engineering review.
  // An actual partial transfer or required geometric conflict remains local.
  if(finding.severity!=='required'&&String(finding.id??'').startsWith('bearing-')&&finding.objectIds?.length&&finding.objectIds.every(id=>built.relationships?.some(r=>r.architecturalId===id&&r.contactStatus==='geometric_bearing_line_only')))return false;
  return true;
}
export function builderSpatialTargets(project,built,findings,{affectedIds=[]}={}){
  const targets=new Map(),affected=new Set(affectedIds);
  for(const finding of findings??[]){
    if(!builderFindingIsSpatial(finding,built))continue;
    for(const id of finding.objectIds??[]){
    if(typeof id!=='string')continue;
    const target=objectLocation(project,built,id);if(!target)continue;
    if(!targets.has(id))targets.set(id,{...target,label:finding.title??'Unresolved construction concern',severity:finding.severity??'unverified',findingIds:[],affected:affected.has(id)});
    const current=targets.get(id);if(!current.findingIds.includes(finding.id))current.findingIds.push(finding.id);if(finding.severity==='required')current.severity='required';
    }
  }
  return [...targets.values()];
}
export function builderGhostParts(baseline,candidate,{changedIds=[],options={}}={}){
  const ids=new Set(changedIds),original=new Map((baseline?.solids?.parts??[]).map(p=>[p.pieceId??p.id,p])),owners=new Map((candidate?.model?.pieces??[]).map(p=>[p.id,p]));
  return (candidate?.solids?.parts??[]).filter(part=>viewerPieceVisible(owners.get(part.pieceId??part.id)??part,options)&&(ids.size?itemIds(part).some(id=>ids.has(id)):JSON.stringify(part.vertices)!==JSON.stringify(original.get(part.pieceId??part.id)?.vertices)));
}
export function builderGhostAnnotations(baseline,candidate,options={}){
  return builderGhostParts(baseline,candidate,options).map(part=>({...part,color:'#76ae9a',opacity:.12,depthTest:false,edgeColor:'#2f8069',edgeOpacity:.9,pickable:true,proposal:true}));
}
export function builderProposalTargets(project,baseline,candidate,options={}){
  if(!candidate)return [];
  const groups=new Map();
  for(const part of builderGhostParts(baseline,candidate,options)){
    const id=part.architecturalId,target=id&&objectLocation(project,baseline,id);
    if(!target||!['wall','exterior'].includes(target.selection.kind))continue;
    if(!groups.has(id))groups.set(id,{...target,parts:[]});groups.get(id).parts.push(part);
  }
  return [...groups.values()].sort((a,b)=>a.objectId.localeCompare(b.objectId)).flatMap(target=>{
    const points=target.parts.flatMap(geometryPoints).filter(p=>p.length>=3&&p.every(Number.isFinite));if(!points.length)return [];
    const min=[0,1,2].map(i=>Math.min(...points.map(p=>p[i]))),max=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))),point=[(min[0]+max[0])/2,(min[1]+max[1])/2,max[2]],axis=max[0]-min[0]>=max[1]-min[1]?0:1,a=[...point],b=[...point];a[axis]=min[axis];b[axis]=max[axis];
    const {parts,...location}=target;
    return [{...location,point,points:[a,b],partIds:[...new Set(parts.map(p=>p.pieceId??p.id))],label:'Proposed'}];
  });
}
export function builderProposalLabelRect({viewport,anchor,obstacles=[]}){
  const width=Math.min(74,viewport.width),height=Math.min(22,viewport.height),clamp=(x,y)=>({left:Math.max(viewport.left,Math.min(viewport.left+viewport.width-width,x-width/2)),top:Math.max(viewport.top,Math.min(viewport.top+viewport.height-height,y-height/2)),width,height}),candidates=[[0,-44],[70,0],[0,44],[-70,0],[70,-44],[-70,-44],[70,44],[-70,44]].map(([x,y])=>clamp(anchor[0]+x,anchor[1]+y));
  return candidates.find(rect=>obstacles.every(o=>rect.left+rect.width+4<=o.left||rect.left>=o.left+o.width+4||rect.top+rect.height+4<=o.top||rect.top>=o.top+o.height+4))??candidates[0];
}

// Connected screen-space overlaps share one control, while every underlying
// object, finding and exact physical location remains in the group. A selected
// target keeps its own control so its concern and drag handle stay reachable.
export function builderGroupFindingMarkers(markers,{viewport,selectedId=null,handles=[],radius=18,gap=4}={}){
  const bounds={left:viewport?.left??0,top:viewport?.top??0,width:Math.max(1,viewport?.width??1),height:Math.max(1,viewport?.height??1)},r=Math.min(radius,bounds.width/2,bounds.height/2),ordered=[...markers].sort((a,b)=>a.objectId<b.objectId?-1:a.objectId>b.objectId?1:0),remaining=new Set(ordered),groups=[];
  const clampPoint=point=>[Math.max(bounds.left+r,Math.min(bounds.left+bounds.width-r,point[0])),Math.max(bounds.top+r,Math.min(bounds.top+bounds.height-r,point[1]))];
  for(const first of ordered){
    if(!remaining.has(first))continue;remaining.delete(first);const members=[first];
    if(first.objectId!==selectedId)for(let i=0;i<members.length;i++)for(const next of ordered)if(remaining.has(next)&&next.objectId!==selectedId&&distance(members[i].screen,next.screen)<r*2+gap){remaining.delete(next);members.push(next);}
    members.sort((a,b)=>a.objectId<b.objectId?-1:a.objectId>b.objectId?1:0);
    groups.push({id:members.map(m=>m.objectId).join('|'),count:members.length,markers:members,findingIds:[...new Set(members.flatMap(m=>m.findingIds??[]))].sort(),severity:members.some(m=>m.severity==='required')?'required':'unverified',selected:members.some(m=>m.objectId===selectedId),screen:members.reduce((sum,m)=>sum.map((v,i)=>v+m.screen[i]/members.length),[0,0]),radius:r});
  }
  groups.sort((a,b)=>Number(b.selected)-Number(a.selected)||Number(b.severity==='required')-Number(a.severity==='required')||(a.id<b.id?-1:a.id>b.id?1:0));
  const placed=[];
  for(const group of groups){
    const fits=point=>placed.every(other=>distance(point,other.screen)>=r+other.radius+gap)&&handles.every(handle=>distance(point,handle.screen)>=r+(handle.radius??20)+gap);
    const preferred=clampPoint(group.screen);let screen=fits(preferred)?preferred:null;
    if(!screen){
      const candidates=[];
      for(let step=r*2+gap;step<=Math.max(bounds.width,bounds.height)*1.5;step+=r*2+gap)for(const [dx,dy]of [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]])candidates.push(clampPoint([preferred[0]+dx*step,preferred[1]+dy*step]));
      for(let y=bounds.top+r;y<=bounds.top+bounds.height-r;y+=r*2+gap)for(let x=bounds.left+r;x<=bounds.left+bounds.width-r;x+=r*2+gap)candidates.push([x,y]);
      screen=candidates.find(fits);
    }
    if(screen){placed.push({...group,screen});continue;}
    // A very small region cannot hold arbitrarily many independent controls.
    // Combine residual groups rather than losing any concern or overlapping.
    const recipient=[...placed].filter(g=>!g.selected).sort((a,b)=>distance(preferred,a.screen)-distance(preferred,b.screen)||a.id.localeCompare(b.id))[0];
    if(recipient){recipient.markers=[...recipient.markers,...group.markers].sort((a,b)=>a.objectId<b.objectId?-1:1);recipient.id=recipient.markers.map(m=>m.objectId).join('|');recipient.count=recipient.markers.length;recipient.findingIds=[...new Set([...recipient.findingIds,...group.findingIds])].sort();if(group.severity==='required')recipient.severity='required';}
    else placed.push({...group,screen:preferred});
  }
  return placed;
}
export function builderFindingPopoverRect({viewport,anchor,width=300,height=240}){
  const margin=Math.min(6,viewport.width/4,viewport.height/4),w=Math.max(1,Math.min(width,viewport.width-margin*2)),h=Math.max(1,Math.min(height,viewport.height-margin*2)),left=Math.max(viewport.left+margin,Math.min(viewport.left+viewport.width-margin-w,anchor[0]-w/2)),below=anchor[1]+28,above=anchor[1]-h-28;
  return {left,top:below+h<=viewport.top+viewport.height-margin?below:above>=viewport.top+margin?above:viewport.top+margin,width:w,height:h};
}

// Commands are generated in world inches, never from a camera or CSS coordinate.
// Orthogonal architecture stays orthogonal during both free and snapped gestures.
export function builderGestureCommand(project,level,gesture,point){
  const p=point.map(round),a=gesture.start.map(round);
  if(gesture.kind==='room'||gesture.kind==='zone')return {type:gesture.kind==='room'?'addRoom':'addZone',level,a:[...a],b:p};
  if(gesture.kind==='wall'){
    const b=Math.abs(p[0]-a[0])>=Math.abs(p[1]-a[1])?[p[0],a[1]]:[a[0],p[1]];
    return {type:'addWall',level,a:[...a],b};
  }
  if(gesture.kind==='column')return {type:'addColumn',level,point:p};
  const object=gesture.object;
  if(gesture.kind==='moveSupport')return {type:'moveSupport',level,id:object.id,delta:p.map((v,i)=>round(v-a[i]))};
  if(gesture.kind==='moveColumn')return {type:'moveColumn',level,id:object.id,point:p.map((v,i)=>round(v-a[i]+object.point[i]))};
  if(gesture.kind==='stretchWall'){
    const fixed=object[gesture.end==='a'?'b':'a'],horizontal=Math.abs(object.a[0]-object.b[0])>=Math.abs(object.a[1]-object.b[1]);
    return {type:'stretchWall',level,id:object.id,end:gesture.end,point:horizontal?[p[0],fixed[1]]:[fixed[0],p[1]]};
  }
  if(gesture.kind==='moveWall'||gesture.kind==='moveExterior'){
    const horizontal=Math.abs(object.a[0]-object.b[0])>=Math.abs(object.a[1]-object.b[1]);
    const delta=horizontal?[0,round(p[1]-a[1])]:[round(p[0]-a[0]),0];
    if(gesture.kind==='moveExterior'){
      const edge=enclosureEdges(project.shell).find(e=>e.id===(object.exteriorId??object.id));
      if(!edge)throw Error('This exterior boundary no longer exists. Select it again.');
      return {type:'moveExterior',id:edge.id,offsetIn:round(delta[0]*edge.inwardNormal[0]+delta[1]*edge.inwardNormal[1])};
    }
    return {type:'moveWall',level,id:object.id,delta};
  }
  return null;
}

export function builderPreviewCommand(project,command){
  try{
    if(!command)return {valid:false,message:'Drag to define the geometry.'};
    if(command.type==='moveExterior')applyBuilderCommand(project,{type:'setShell',shell:pushEnclosureWall(project.shell,command.id,command.offsetIn)});
    else applyBuilderCommand(project,command);
    return {valid:true,message:''};
  }catch(error){return {valid:false,message:error.message};}
}

function polygonAnnotation(points,z,color,opacity=.10){
  const triangles=ShapeUtils.triangulateShape(points.map(p=>new Vector2(...p)),[]);
  return {vertices:points.map(p=>[...p,z]),triangles,color,opacity,depthTest:false};
}
const dimension=n=>formatArchitectural(Math.round(n*16)/16);

export async function createBuilderCanvas(canvas,{onSelect,onFinding,onCommand,onPreview,onError,onViewChange}={}){
  if(!canvas?.parentElement)throw Error('Builder canvas needs a mounted canvas element.');
  let viewer=null,project=null,built=null,level=1,lowerContext=false,inspection='floor',tool='select',selection=null;
  let snap={enabled:true,grid:12},gesture=null,preview=null,comparison=null,comparisonActive=false,suggestion=null,changedIds=[],suggestionChangedIds=[],findings=[],affectedIds=[],frame=0,disposed=false,firstProject=true;
  let screenObjects=[],screenHandles=[],screenFindings=[],screenFindingGroups=[],screenProposalTargets=[],proposalTargets=[],openFindingGroup=null,findingPopover=null,popoverContentKey='',ghostPartIds=[],hoverGuides=[],hoverPoint=null,lastViewKey='';
  const cleanup=[],parent=canvas.parentElement;
  if(getComputedStyle(parent).position==='static')parent.style.position='relative';
  const overlay=document.createElementNS(SVG,'svg');overlay.classList.add('builder-canvas-overlay');
  Object.assign(overlay.style,{position:'absolute',pointerEvents:'none',overflow:'hidden',zIndex:'2'});overlay.setAttribute('aria-hidden','true');parent.append(overlay);
  const findingLayer=document.createElement('div');findingLayer.className='builder-finding-markers';Object.assign(findingLayer.style,{position:'absolute',pointerEvents:'none',overflow:'hidden',zIndex:'3'});parent.append(findingLayer);const findingButtons=new Map(),proposalLabels=new Map();
  const listen=(target,type,handler,options)=>{target.addEventListener(type,handler,options);cleanup.push(()=>target.removeEventListener(type,handler,options));};
  function closeFindingPopover({restoreFocus=false}={}){
    const key=openFindingGroup;openFindingGroup=null;findingPopover?.remove();findingPopover=null;popoverContentKey='';
    findingButtons.get(key)?.setAttribute('aria-expanded','false');if(restoreFocus)findingButtons.get(key)?.focus({preventScroll:true});
  }
  function renderFindingPopover(viewport,canvasRect){
    if(!openFindingGroup)return;
    const group=screenFindingGroups.find(g=>g.id===openFindingGroup);if(!group){closeFindingPopover();return;}
    if(!findingPopover){findingPopover=document.createElement('div');findingPopover.className='builder-finding-popover';findingPopover.id='builder-finding-locations';findingPopover.setAttribute('role','dialog');findingPopover.setAttribute('aria-modal','false');findingPopover.tabIndex=-1;Object.assign(findingPopover.style,{position:'absolute',pointerEvents:'auto',zIndex:'5',display:'flex',flexDirection:'column',boxSizing:'border-box',border:'1px solid #b99357',borderRadius:'10px',background:'#fffdf4',color:'#294139',boxShadow:'0 4px 18px #0003',overflow:'hidden',font:'12px system-ui'});findingLayer.append(findingPopover);}
    findingPopover.setAttribute('aria-label',`${group.count} affected concern locations`);
    const contentKey=JSON.stringify(group.markers.map(m=>[m.objectId,m.label,m.findingIds]));
    if(contentKey!==popoverContentKey){
      findingPopover.replaceChildren();popoverContentKey=contentKey;
      const header=document.createElement('div');Object.assign(header.style,{display:'flex',alignItems:'center',justifyContent:'space-between',paddingLeft:'10px',flex:'0 0 44px'});
      const title=document.createElement('strong');title.textContent=`${group.count} affected locations`;header.append(title);
      const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close concern locations');Object.assign(close.style,{width:'44px',height:'44px',padding:'0',border:'0',background:'transparent',fontSize:'22px',color:'inherit',cursor:'pointer',flexShrink:'0'});close.addEventListener('click',()=>closeFindingPopover({restoreFocus:true}));header.append(close);findingPopover.append(header);
      const list=document.createElement('div');list.setAttribute('role','group');list.setAttribute('aria-label','Choose an affected object');Object.assign(list.style,{overflowY:'auto',overscrollBehavior:'contain',minHeight:'0',flex:'1',padding:'0 6px 6px'});
      for(const target of group.markers){
        const item=document.createElement('button');item.type='button';item.dataset.objectId=target.objectId;item.dataset.findingIds=target.findingIds.join(' ');item.setAttribute('aria-label',target.name);Object.assign(item.style,{display:'block',width:'100%',minHeight:'48px',padding:'7px 8px',textAlign:'left',border:'1px solid #e2dfd0',borderRadius:'5px',marginBottom:'4px',background:'#fff',color:'inherit',cursor:'pointer',lineHeight:'1.3'});
        const location=document.createElement('strong');location.textContent=`${target.objectLabel} · Floor ${target.selection.level}`;location.style.display='block';item.append(location);const concern=document.createElement('span');concern.textContent=target.findingIds.length>1?`${target.label} · ${target.findingIds.length} concerns`:target.label;Object.assign(concern.style,{display:'block',fontSize:'11px',marginTop:'3px',color:'#765720'});item.append(concern);
        item.addEventListener('click',()=>{closeFindingPopover();focusFinding(target);});list.append(item);
      }
      findingPopover.append(list);
    }
    const placement=builderFindingPopoverRect({viewport,anchor:[group.screen[0]-canvasRect.left,group.screen[1]-canvasRect.top],height:44+group.count*64+6});
    Object.assign(findingPopover.style,{left:`${placement.left}px`,top:`${placement.top}px`,width:`${placement.width}px`,height:`${placement.height}px`});
  }
  function showFindingGroup(id){
    if(openFindingGroup===id){closeFindingPopover({restoreFocus:true});return;}
    closeFindingPopover();openFindingGroup=id;drawOverlay();findingPopover?.querySelector('button[data-object-id]')?.focus({preventScroll:true});
  }
  listen(document,'pointerdown',event=>{if(openFindingGroup&&!findingPopover?.contains(event.target)&&![...findingButtons.values()].some(button=>button.contains(event.target)))closeFindingPopover();},{capture:true});
  listen(document,'keydown',event=>{if(openFindingGroup&&event.key==='Escape'){closeFindingPopover({restoreFocus:true});event.preventDefault();event.stopImmediatePropagation();}},{capture:true});
  const scheduleOverlay=()=>{if(!frame&&!disposed)frame=requestAnimationFrame(()=>{frame=0;drawOverlay();});};
  const floor=()=>project?getFloor(project,level):null;
  const baseZ=(atLevel=level)=>built?.model?.stories?.[atLevel-1]?.baseZ??project?.shell?.storyHeights?.slice(0,atLevel-1).reduce((a,b)=>a+b,0)??0;
  const wallZ=()=>built?.model?.stories?.[level-1]?.wallTopZ??baseZ()+(project?.shell?.storyHeights?.[level-1]??108);
  const planeZ=()=>baseZ()+.6;
  function worldToScreen(point,atLevel=level){return viewer?.projectPoint([point[0],point[1],point[2]??baseZ(atLevel)+.6]).slice(0,2)??null;}
  function screenToWorld(clientX,clientY,atLevel=level){return viewer?.pointOnPlane(clientX,clientY,baseZ(atLevel)+.6)?.slice(0,2)??null;}
  const atHeight=(point,z)=>viewer.projectPoint([point[0],point[1],z]).slice(0,2);
  const findObject=(id,atLevel=selection?.level??level)=>{const f=project&&getFloor(project,atLevel);return f&&[...f.walls,...f.rooms,...f.columns,...f.zones,...getFloorSupports(project,atLevel)].find(o=>o.id===id);};
  const selectionFor=(kind,object)=>({kind:kind==='wall'&&object.source==='exterior'?'exterior':kind,id:object.id,level});
  function emitPreview(next){preview=next;onPreview?.(next);rebuildAnnotations();scheduleOverlay();}
  function error(error){onError?.(error instanceof Error?error:new Error(String(error)));}
  function stopEvent(event){event.preventDefault();event.stopImmediatePropagation();}
  function snapped(point,event,anchor=null){
    const view=viewer.captureDisplayState(),tolerance=Math.max(2,Math.min(8,view.frustumHeight/view.zoom/Math.max(canvas.clientHeight,1)*8));
    // New placement always reaches the enabled grid. Existing-object gestures
    // retain their source-relative alignment and translation snap behavior.
    const place=!gesture||['room','zone','wall','column'].includes(gesture.kind),snapPoint=place?builderCanvasSnapPoint:snapBuilderPoint;
    const result=snapPoint(project,gesture?.level??level,point,{...snap,altKey:Boolean(event.altKey),tolerance});
    if(anchor&&snap.enabled&&!event.altKey){for(let i=0;i<2;i++)if(Math.abs(result.point[i]-anchor[i])<=tolerance)result.point[i]=anchor[i];}
    return result;
  }
  function annotationsForProject(){
    if(!project||inspection==='house')return [];
    const f=floor(),items=[];
    for(const room of f.rooms)items.push(polygonAnnotation(room.polygon,planeZ(),COLORS.room,selection?.id===room.id ? .18:.06));
    for(const zone of f.zones)items.push(polygonAnnotation(zone.polygon,planeZ()+.1,COLORS.zone,.16));
    if(snap.enabled){
      const boundary=effectiveEnclosure(project.shell),xs=boundary.map(p=>p[0]),ys=boundary.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),grid=Math.max(1,snap.grid);
      // Draw the actual editable-floor grid; cap density for large plans.
      const step=grid*Math.max(1,Math.ceil(Math.max(maxX-minX,maxY-minY)/grid/64));
      for(let x=Math.ceil(minX/step)*step;x<=maxX;x+=step)items.push({points:[[x,minY,planeZ()],[x,maxY,planeZ()]],color:'#7b998d',opacity:.12,depthTest:false});
      for(let y=Math.ceil(minY/step)*step;y<=maxY;y+=step)items.push({points:[[minX,y,planeZ()],[maxX,y,planeZ()]],color:'#7b998d',opacity:.12,depthTest:false});
    }
    return items;
  }
  function rebuildAnnotations(){
    if(!viewer||!project)return;
    const items=annotationsForProject();
    if(preview?.points?.length){
      const color=preview.valid?COLORS.selected:COLORS.invalid;
      if(preview.points.length>2)items.push(polygonAnnotation(preview.points,planeZ()+.5,color,.22));
      if(preview.points.length===2){const [a,b]=preview.points;
        items.push({vertices:[[...a,planeZ()],[...b,planeZ()],[...b,wallZ()],[...a,wallZ()]],triangles:[[0,1,2],[0,2,3]],color,opacity:.20,depthTest:false});}
    }
    if(preview?.parts)for(const part of preview.parts)items.push({...part,color:preview.valid?COLORS.selected:COLORS.invalid,opacity:.35,depthTest:false});
    const ghost=comparisonActive?comparison:suggestion,ghostIds=comparisonActive?changedIds:suggestionChangedIds;
    ghostPartIds=[];proposalTargets=builderProposalTargets(project,built,ghost,{changedIds:ghostIds,options:builderInspectionOptions(inspection,level,lowerContext)});
    if(ghost){
      for(const part of builderGhostAnnotations(built,ghost,{changedIds:ghostIds,options:builderInspectionOptions(inspection,level,lowerContext)})){
        items.push(part);
        ghostPartIds.push(part.pieceId??part.id);
      }
    }
    for(const target of builderSpatialTargets(project,built,findings,{affectedIds})){
      if(inspection==='floor'&&target.selection.level!==level&&!(lowerContext&&target.selection.level<level))continue;
      if(target.points.length>=2)items.push({points:target.points,closed:target.selection.kind==='room'||target.selection.kind==='zone',color:target.severity==='required'?COLORS.invalid:'#b17429',opacity:.85,depthTest:false});
    }
    viewer.setAnnotations(items);
  }
  function svg(tag,attrs={},text=null){const n=document.createElementNS(SVG,tag);for(const [key,value]of Object.entries(attrs))n.setAttribute(key,String(value));if(text!==null)n.textContent=text;overlay.append(n);return n;}
  function drawOverlay(){
    if(!viewer||!project||disposed)return;
    const rect=canvas.getBoundingClientRect(),host=parent.getBoundingClientRect();
    const position={left:`${rect.left-host.left}px`,top:`${rect.top-host.top}px`,width:`${rect.width}px`,height:`${rect.height}px`};Object.assign(overlay.style,position);Object.assign(findingLayer.style,position);
    overlay.setAttribute('viewBox',`0 0 ${Math.max(1,rect.width)} ${Math.max(1,rect.height)}`);overlay.replaceChildren();screenObjects=[];screenHandles=[];screenFindings=[];screenFindingGroups=[];screenProposalTargets=[];
    const local=p=>[p[0]-rect.left,p[1]-rect.top];
    const path=(points,attrs={},closed=false)=>svg(closed?'polygon':'polyline',{points:points.map(p=>local(p).join(',')).join(' '),fill:'none','stroke-linejoin':'round','stroke-linecap':'round',...attrs});
    function label(point,text,color='#345248',background='#fffff4'){
      const p=local(point),width=Math.min(rect.width-16,Math.max(54,text.length*6.5+16)),x=Math.max(8,Math.min(rect.width-width-8,p[0]-width/2)),y=Math.max(8,Math.min(rect.height-31,p[1]-14));
      svg('rect',{x,y,width,height:25,rx:6,fill:background,stroke:color,'stroke-opacity':.2});
      svg('text',{x:x+width/2,y:y+16,'text-anchor':'middle','font-size':11,'font-family':'system-ui,sans-serif','font-weight':600,fill:color},text);
    }
    const f=inspection==='floor'?floor():{walls:[],columns:[],rooms:[],zones:[]};
    for(const [kind,objects]of [['room',f.rooms],['zone',f.zones]])for(const object of objects){
      const points=object.polygon.map(p=>atHeight(p,planeZ())),selected=selection?.id===object.id;
      path(points,{stroke:selected?COLORS.selected:COLORS[kind],'stroke-width':selected?3:1.2,'stroke-opacity':selected?.95:.65,'stroke-dasharray':kind==='zone'?'7 5':'none',fill:selected?COLORS.selected:'none','fill-opacity':.05},true);
      const center=object.polygon.reduce((s,p)=>[s[0]+p[0]/object.polygon.length,s[1]+p[1]/object.polygon.length],[0,0]);
      const screen=atHeight(center,planeZ());
      label(screen,`${object.name|| (kind==='room'?'Room':'Keep open')} · ${Math.round(builderPolygonArea(object.polygon)/144)} ft²`,COLORS[kind]);
      screenObjects.push({kind,id:object.id,level,points,center:screen});
    }
    for(const wall of f.walls){
      const selected=selection?.id===wall.id,kind=wall.source==='exterior'?'exterior':'wall',a=atHeight(wall.a,wallZ()),b=atHeight(wall.b,wallZ()),bottom=[atHeight(wall.a,planeZ()),atHeight(wall.b,planeZ())],highlight=(comparisonActive?changedIds:suggestionChangedIds).includes(wall.id);
      const color=selected?COLORS.selected:highlight?'#2f8069':COLORS[kind];
      path([a,b],{stroke:color,'stroke-width':selected?4:kind==='wall'?2:1.25,'stroke-opacity':selected?1:.6});
      if(selected){
        path([a,b,bottom[1],bottom[0]],{stroke:color,'stroke-width':1,fill:color,'fill-opacity':.08},true);
        label([(a[0]+b[0])/2,(a[1]+b[1])/2-18],`${dimension(distance(wall.a,wall.b))} · ${wall.construction.replaceAll('_',' / ')}`,color);
        if(kind!=='exterior')for(const [end,p]of [['a',a],['b',b]]){
          const l=local(p);svg('circle',{cx:l[0],cy:l[1],r:9,fill:'#fff9ed',stroke:color,'stroke-width':3});
          screenHandles.push({kind:'endpoint',id:wall.id,end,level,screen:p,world:[...wall[end],wallZ()],radius:18});
        }
        const center=[(a[0]+b[0])/2,(a[1]+b[1])/2],l=local(center);
        svg('rect',{x:l[0]-6,y:l[1]-6,width:12,height:12,rx:3,fill:color,stroke:'#fff8eb','stroke-width':2});
        screenHandles.push({kind:'body',id:wall.id,level,screen:center,world:[(wall.a[0]+wall.b[0])/2,(wall.a[1]+wall.b[1])/2,wallZ()],radius:16});
      }
      screenObjects.push({kind,id:wall.id,level,a,b,bottom,center:[(a[0]+b[0])/2,(a[1]+b[1])/2]});
    }
    for(const column of f.columns){
      const selected=selection?.id===column.id,screen=atHeight(column.point,wallZ()),p=local(screen),color=selected?COLORS.selected:COLORS.column;
      svg('circle',{cx:p[0],cy:p[1],r:selected?9:5,fill:color,stroke:'#fff9ed','stroke-width':2});
      if(selected){label([screen[0],screen[1]-25],`Column · ${dimension(column.width)} × ${dimension(column.depth)}`,color);screenHandles.push({kind:'column',id:column.id,level,screen,world:[...column.point,wallZ()],radius:20});}
      screenObjects.push({kind:'column',id:column.id,level,center:screen,point:screen});
    }
    for(const support of inspection==='house'?project.shell.supportLayout.assemblies:getFloorSupports(project,level)){
      const target=objectLocation(project,built,support.id);if(!target)continue;
      const screen=viewer.projectPoint(target.point).slice(0,2);screenObjects.push({kind:'support',id:support.id,level:target.selection.level,center:screen,points:target.points.map(p=>viewer.projectPoint(p).slice(0,2))});
      if(selection?.id===support.id){const p=local(screen);svg('circle',{cx:p[0],cy:p[1],r:9,fill:COLORS.selected,stroke:'#fff9ed','stroke-width':2});label([screen[0],screen[1]-28],`Support · ${support.id}`,COLORS.selected);screenHandles.push({kind:'support',id:support.id,level:target.selection.level,screen,world:target.point,radius:20});}
    }
    const markerRadius=rect.width>=760?12:18;
    for(const target of builderSpatialTargets(project,built,findings,{affectedIds})){
      if(inspection==='floor'&&target.selection.level!==level&&!(lowerContext&&target.selection.level<level))continue;
      const projected=viewer.projectPoint(target.point),anchorScreen=projected.slice(0,2),anchor=local(anchorScreen);if(projected[2]<-1||projected[2]>1||anchor[0]<0||anchor[0]>rect.width||anchor[1]<0||anchor[1]>rect.height)continue;
      // Keep concern controls clear of the object's drag handle. The short
      // leader always terminates at the actual projected geometry location.
      const p=[Math.max(markerRadius,Math.min(rect.width-markerRadius,anchor[0]+30)),Math.max(markerRadius,Math.min(rect.height-markerRadius,anchor[1]-30))],screen=[p[0]+rect.left,p[1]+rect.top];
      const name=`Review ${target.label} · ${target.objectLabel} · Floor ${target.selection.level}`;
      screenFindings.push({...target,screen,anchorScreen,name,radius:markerRadius});
    }
    const measured=viewer.captureDisplayState().usableViewport,usableLeft=Math.max(0,Math.min(rect.width-1,measured?.left??0)),usableTop=Math.max(0,Math.min(rect.height-1,measured?.top??0)),usable={left:usableLeft,top:usableTop,width:Math.max(1,Math.min(rect.width-usableLeft,measured?.width??rect.width)),height:Math.max(1,Math.min(rect.height-usableTop,measured?.height??rect.height))};
    screenFindingGroups=builderGroupFindingMarkers(screenFindings,{viewport:{...usable,left:usable.left+rect.left,top:usable.top+rect.top},selectedId:selection?.id,handles:screenHandles,radius:markerRadius});
    const liveMarkers=new Set();
    for(const group of screenFindingGroups){
      liveMarkers.add(group.id);const target=group.markers[0],p=local(group.screen),anchor=group.markers.reduce((sum,m)=>sum.map((v,i)=>v+m.anchorScreen[i]/group.count),[0,0]);
      path([anchor,group.screen],{stroke:group.severity==='required'?COLORS.invalid:'#a96d19','stroke-width':1.5,'stroke-opacity':.8});
      let button=findingButtons.get(group.id);
      if(!button){button=document.createElement('button');button.type='button';Object.assign(button.style,{position:'absolute',pointerEvents:'auto',borderRadius:'50%',border:'1px solid #fff8e8',boxSizing:'border-box',color:'#fff',boxShadow:'0 1px 3px #0002',padding:'0',cursor:'pointer'});button.addEventListener('pointerdown',event=>event.stopPropagation());button.addEventListener('click',()=>{if(button._group.count>1)showFindingGroup(button._group.id);else focusFinding(button._group.markers[0]);});findingButtons.set(group.id,button);findingLayer.append(button);}
      button._group=group;button.className=`builder-finding-marker${group.count>1?' builder-finding-group':''}`;button.textContent=group.count>1?String(group.count):group.severity==='required'?'!':'?';
      const name=group.count>1?`Review ${group.count} affected locations · ${group.findingIds.length} unresolved ${group.findingIds.length===1?'concern':'concerns'} · choose an object`:target.name;button.setAttribute('aria-label',name);button.title=name;button.dataset.count=String(group.count);button.dataset.objectIds=JSON.stringify(group.markers.map(m=>m.objectId));button.dataset.findingIds=group.findingIds.join(' ');
      if(group.count===1){button.dataset.objectId=target.objectId;button.removeAttribute('aria-haspopup');button.removeAttribute('aria-controls');button.removeAttribute('aria-expanded');}
      else{delete button.dataset.objectId;button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','builder-finding-locations');button.setAttribute('aria-expanded',String(group.id===openFindingGroup));}
      Object.assign(button.style,{background:group.severity==='required'?COLORS.invalid:'#a38448',font:`600 ${group.radius<=12?13:17}px system-ui`,width:`${group.radius*2}px`,height:`${group.radius*2}px`,left:`${p[0]-group.radius}px`,top:`${p[1]-group.radius}px`});
    }
    for(const [id,button]of findingButtons)if(!liveMarkers.has(id)){button.remove();findingButtons.delete(id);}
    const proposalObstacles=[...overlay.querySelectorAll('rect')].map(n=>({left:Number(n.getAttribute('x')),top:Number(n.getAttribute('y')),width:Number(n.getAttribute('width')),height:Number(n.getAttribute('height'))}));
    for(const control of [...screenHandles,...screenFindingGroups]){const p=local(control.screen),radius=control.radius??18;proposalObstacles.push({left:p[0]-radius,top:p[1]-radius,width:radius*2,height:radius*2});}
    const liveProposals=new Set();
    for(const target of proposalTargets){
      const projected=viewer.projectPoint(target.point),anchorScreen=projected.slice(0,2),anchor=local(anchorScreen);if(projected[2]<-1||projected[2]>1||anchor[0]<0||anchor[0]>rect.width||anchor[1]<0||anchor[1]>rect.height)continue;
      const placement=builderProposalLabelRect({viewport:usable,anchor,obstacles:proposalObstacles}),center=[placement.left+placement.width/2+rect.left,placement.top+placement.height/2+rect.top];proposalObstacles.push(placement);
      path(target.points.map(p=>viewer.projectPoint(p).slice(0,2)),{stroke:'#197b9e','stroke-width':2,'stroke-dasharray':'6 4','stroke-opacity':.9});path([anchorScreen,center],{stroke:'#197b9e','stroke-width':1,'stroke-dasharray':'3 3','stroke-opacity':.8});
      let label=proposalLabels.get(target.objectId);if(!label){label=document.createElement('button');label.type='button';label.className='builder-proposal-label';label.textContent='Proposed';Object.assign(label.style,{position:'absolute',pointerEvents:'auto',display:'flex',alignItems:'center',justifyContent:'center',boxSizing:'border-box',padding:'0',border:'1px solid #197b9e',borderRadius:'5px',background:'#f2fbfd',color:'#15617c',font:'650 11px system-ui',boxShadow:'0 1px 2px #0001',cursor:'pointer'});label.addEventListener('pointerdown',event=>event.stopPropagation());label.addEventListener('click',()=>choose(label._target.selection));proposalLabels.set(target.objectId,label);findingLayer.append(label);}
      label._target=target;label.dataset.objectId=target.objectId;label.dataset.partIds=JSON.stringify(target.partIds);label.dataset.level=String(target.selection.level);label.setAttribute('aria-label',`Select proposed construction · ${target.objectLabel} · Floor ${target.selection.level}`);Object.assign(label.style,{left:`${placement.left}px`,top:`${placement.top}px`,width:`${placement.width}px`,height:`${placement.height}px`});liveProposals.add(target.objectId);screenProposalTargets.push({...target,anchorScreen,labelRect:placement});
    }
    for(const [id,label]of proposalLabels)if(!liveProposals.has(id)){label.remove();proposalLabels.delete(id);}
    renderFindingPopover(usable,rect);
    const guides=preview?.guides??hoverGuides,anchor=preview?.snapPoint??hoverPoint;
    if(anchor&&guides.length){
      const point=atHeight(anchor,planeZ()),p=local(point);
      svg('circle',{cx:p[0],cy:p[1],r:5,fill:'#ffffff',stroke:'#3d8b9d','stroke-width':2});
      for(const guide of guides){
        const axis=guide.axis==='x'||guide.axis===0?0:guide.axis==='y'||guide.axis===1?1:null;
        if(axis===null)continue;
        const val=guide.value??guide.coordinate??anchor[axis],points=axis===0?[[val,0],[val,project.shell.width]]:[[0,val],[project.shell.length,val]];
        path(points.map(p=>atHeight(p,planeZ())),{stroke:'#3d8b9d','stroke-width':1,'stroke-dasharray':'3 5','stroke-opacity':.8});
      }
    }
    if(preview?.points?.length){
      const color=preview.valid?COLORS.selected:COLORS.invalid,points=preview.points.map(p=>atHeight(p,planeZ()+1));
      path(points,{stroke:color,'stroke-width':3,'stroke-dasharray':preview.valid?'none':'7 4',fill:points.length>2?color:'none','fill-opacity':.1},points.length>2);
      const center=points.reduce((s,p)=>[s[0]+p[0]/points.length,s[1]+p[1]/points.length],[0,0]);
      const rawText=preview.message||preview.dimensions?.text||'',text=preview.valid===false?conciseBuilderFeedback(rawText,project):rawText;if(text)label([center[0],center[1]+28],text,color,preview.valid?'#fff7e9':'#fff0ef');
      if(points.length===4&&preview.dimensions){
        label([(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2-15],dimension(preview.dimensions.width),color);
        label([(points[1][0]+points[2][0])/2+30,(points[1][1]+points[2][1])/2],dimension(preview.dimensions.depth),color);
      }
    }
  }
  function setSelection(next){selection=next?clone(next):null;updateViewerSelection();rebuildAnnotations();scheduleOverlay();}
  function updateViewerSelection(){
    if(!viewer||!built)return;
    const object=selection?findObject(selection.id):null;
    const pieces=[...built.model.pieces,...(built.model.supports?.members??[])].filter(p=>p.architecturalId===selection?.id);
    viewer.setOptions({selectedId:selection?.kind==='part'?selection.id:pieces[0]?.id??null,selectedSupportAssemblyId:selection?.kind==='support'?selection.id:pieces.find(p=>p.supportAssemblyId)?.supportAssemblyId??null,selectedExteriorSegmentId:object?.source==='exterior'?object.exteriorId:null});
  }
  function choose(next){setSelection(next);onSelect?.(next?clone(next):null);}
  function pickAt(clientX,clientY){
    if(!project)return null;drawOverlay();const point=[clientX,clientY],f=floor();
    const marker=screenFindingGroups.find(m=>distance(point,m.screen)<=m.radius);if(marker)return marker.count>1?{kind:'findingGroup',id:marker.id,level,marker:true}:{...marker.markers[0].selection,marker:marker.markers[0]};
    const handle=screenHandles.find(h=>distance(point,h.screen)<=h.radius);if(handle)return {...selection,handle};
    const physical=viewer.pickDetailsAt(clientX,clientY),physicalSelection=builderPhysicalSelection(project,physical,level);
    if(physicalSelection?.kind==='support'||physicalSelection?.kind==='column')return physicalSelection;
    const proposed=viewer.pickAnnotationDetailsAt(clientX,clientY),proposedSelection=builderPhysicalSelection(project,proposed,level);
    if(proposedSelection&&objectLocation(project,built,proposedSelection.id))return proposedSelection;
    if(inspection==='house')return physicalSelection;
    const column=screenObjects.filter(o=>o.kind==='column').find(o=>distance(point,o.center)<=16);if(column)return {kind:'column',id:column.id,level};
    const near=screenObjects.filter(o=>o.kind==='wall'||o.kind==='exterior').map(o=>({...o,distance:builderSegmentDistance(point,o.a,o.b).distance})).sort((a,b)=>a.distance-b.distance)[0];
    if(near?.distance<=10)return {kind:near.kind,id:near.id,level};
    if(physical?.architecturalId&&physicalSelection)return physicalSelection;
    if(physical?.exteriorSegmentId){const wall=f.walls.find(w=>w.exteriorId===physical.exteriorSegmentId);if(wall)return selectionFor('wall',wall);}
    const world=screenToWorld(clientX,clientY);if(!world)return null;
    for(const [kind,objects]of [['zone',f.zones],['room',f.rooms]]){const object=objects.find(o=>builderPointInPolygon(world,o.polygon));if(object)return selectionFor(kind,object);}
    return physicalSelection;
  }
  function start(event){
    if(!viewer||!project||event.button!==0||tool==='orbit'||event.ctrlKey||event.metaKey)return;
    if(gesture){stopEvent(event);return;}
    canvas.focus({preventScroll:true});
    const picked=tool==='select'?pickAt(event.clientX,event.clientY):null;
    let kind=tool,object=null,end=null,z=planeZ(),startPoint;
    if(tool==='select'){
      if(picked?.kind==='findingGroup'){showFindingGroup(picked.id);stopEvent(event);return;}
      choose(picked?{kind:picked.kind,id:picked.id,level:picked.level}:null);
      if(!picked){stopEvent(event);return;}
      if(picked.marker){focusFinding(picked.marker);stopEvent(event);return;}
      if(picked.kind==='room'||picked.kind==='zone'||picked.kind==='part'){stopEvent(event);return;}
      object=clone(findObject(picked.id,picked.level));
      kind=picked.kind==='support'?'moveSupport':picked.kind==='column'?'moveColumn':picked.kind==='exterior'?'moveExterior':picked.handle?.kind==='endpoint'?'stretchWall':'moveWall';
      end=picked.handle?.end;
      z=picked.handle?.world?.[2]??(kind==='moveSupport'?objectLocation(project,built,picked.id)?.point[2]:null)??built.model.stories?.[picked.level-1]?.wallTopZ??wallZ();
    }
    startPoint=viewer.pointOnPlane(event.clientX,event.clientY,z)?.slice(0,2);
    if(!startPoint){emitPreview({kind,valid:false,message:'Choose Top or an angled view to draw and drag on this floor.',points:[],dimensions:{}});stopEvent(event);return;}
    if(['room','wall','column','zone'].includes(kind)){const result=snapped(startPoint,event);startPoint=result.point;}
    gesture={kind,object,end,z,level:picked?.level??level,start:startPoint,pointerId:event.pointerId,startScreen:[event.clientX,event.clientY],moved:false,command:null};
    viewer.setNavigationEnabled(false);canvas.setPointerCapture(event.pointerId);stopEvent(event);
    if(kind==='column')updateGesture(event);else emitPreview(null);
  }
  function commandPreview(command,result){
    const g=gesture;let points=[],dimensions={};
    if(['room','zone'].includes(g.kind)){points=builderRectangle(command.a,command.b);const width=Math.abs(command.a[0]-command.b[0]),depth=Math.abs(command.a[1]-command.b[1]);dimensions={width,depth,areaFt2:width*depth/144,text:`${(width*depth/144).toFixed(1)} ft²`};}
    else if(g.kind==='wall'){points=[command.a,command.b];dimensions={length:distance(...points),text:dimension(distance(...points))};}
    else if(g.kind==='column'||g.kind==='moveColumn'){const p=command.point,w=g.object?.width??6,d=g.object?.depth??6;points=builderRectangle([p[0]-w/2,p[1]-d/2],[p[0]+w/2,p[1]+d/2]);dimensions={width:w,depth:d,text:`${dimension(p[0])}, ${dimension(p[1])}`};}
    else if(g.kind==='moveSupport'){
      const along=g.object.axis==='length',a=along?[g.object.start,g.object.position]:[g.object.position,g.object.start],b=along?[g.object.end,g.object.position]:[g.object.position,g.object.end];
      points=[a,b].map(p=>p.map((v,i)=>v+command.delta[i]));dimensions={text:`Move ${dimension(command.delta[0])} in x · ${dimension(command.delta[1])} in y`};
      return {kind:g.kind,...result,command:clone(command),points,dimensions,parts:physicalParts(built,g.object.id).map(p=>({...p,vertices:p.vertices.map(v=>[v[0]+command.delta[0],v[1]+command.delta[1],v[2]])}))};
    }
    else{
      let a=[...g.object.a],b=[...g.object.b];
      if(g.kind==='stretchWall'){if(g.end==='a')a=command.point;else b=command.point;}
      else{
        let delta=command.delta;
        if(g.kind==='moveExterior'){const e=enclosureEdges(project.shell).find(e=>e.id===command.id);delta=e.inwardNormal.map(v=>v*command.offsetIn);}
        a=a.map((v,i)=>v+delta[i]);b=b.map((v,i)=>v+delta[i]);
      }
      points=[a,b];dimensions={length:distance(a,b),text:g.kind==='stretchWall'?dimension(distance(a,b)):`Move ${dimension(command.offsetIn??Math.hypot(...command.delta))}`};
    }
    return {kind:g.kind,...result,command:clone(command),points,dimensions};
  }
  function updateGesture(event){
    if(!gesture||event.pointerId!==gesture.pointerId)return;
    const g=gesture,p=viewer.pointOnPlane(event.clientX,event.clientY,g.z)?.slice(0,2);if(!p)return;
    g.moved||=distance([event.clientX,event.clientY],g.startScreen)>4;
    // For translations snap the object anchor, so grabbing midway between grid
    // lines does not introduce an arbitrary offset in a moved wall or column.
    const anchor=g.kind==='moveColumn'?g.object.point:g.kind==='moveSupport'?(g.object.axis==='length'?[g.object.start,g.object.position]:[g.object.position,g.object.start]):['moveWall','moveExterior'].includes(g.kind)?g.object.a:null;
    const translated=anchor?p.map((v,i)=>v-g.start[i]+anchor[i]):p;
    const result=snapped(translated,event,['room','zone','wall'].includes(g.kind)?g.start:null);
    const endpoint=anchor?result.point.map((v,i)=>v+g.start[i]-anchor[i]):result.point;
    try{
      const command=builderGestureCommand(project,g.level,g,endpoint);g.command=command;
      emitPreview({...commandPreview(command,builderPreviewCommand(project,command)),guides:result.guides??[],snapPoint:result.point,altOverride:Boolean(event.altKey)});
    }catch(e){emitPreview({kind:g.kind,valid:false,message:e.message,points:[],dimensions:{}});}
    stopEvent(event);
  }
  function move(event){
    if(gesture){updateGesture(event);return;}
    if(!viewer||!project||!['room','wall','zone','column'].includes(tool))return;
    const p=screenToWorld(event.clientX,event.clientY);if(!p)return;
    const result=snapped(p,event);hoverPoint=result.point;hoverGuides=result.guides??[];scheduleOverlay();
  }
  function cancel(){
    if(!gesture){emitPreview(null);return;}
    const id=gesture.pointerId;gesture=null;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);viewer.setNavigationEnabled(true);emitPreview(null);
  }
  function finish(event){
    if(!gesture||event.pointerId!==gesture.pointerId)return;
    updateGesture(event);const g=gesture,p=preview;
    gesture=null;if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);viewer.setNavigationEnabled(true);stopEvent(event);
    if(!g.moved&&g.kind!=='column'){emitPreview(null);return;}
    if(!p?.valid){if(p?.message)error(new Error(p.message));return;}
    try{
      const result=onCommand?.(clone(g.command));
      if(result&&typeof result.then==='function')result.then(value=>{if(value!==false)emitPreview(null);}).catch(error);
      else if(result!==false)emitPreview(null);
    }catch(e){error(e);emitPreview({...p,valid:false,message:e.message});}
  }
  function keydown(event){
    if(event.key==='Escape'){const drawing=Boolean(gesture||preview);cancel();if(drawing)stopEvent(event);return;}
    if(event.key==='Home'){setPreset('iso');stopEvent(event);return;}
    if(event.key.toLowerCase()==='t'&&!event.ctrlKey&&!event.metaKey){setPreset('top');stopEvent(event);return;}
    if((event.key==='Delete'||event.key==='Backspace')&&selection&&!['exterior','part'].includes(selection.kind)){
      try{onCommand?.({type:selection.kind==='support'?'removeSupport':'remove',level:selection.level,id:selection.id});}catch(e){error(e);}stopEvent(event);
    }
  }
  // Register before OrbitControls and the legacy viewer's capture listeners.
  listen(canvas,'pointerdown',start,{capture:true});listen(canvas,'pointermove',move,{capture:true});listen(canvas,'pointerup',finish,{capture:true});
  listen(canvas,'pointercancel',event=>{if(gesture){cancel();stopEvent(event);}},{capture:true});
  listen(canvas,'lostpointercapture',()=>{if(gesture)cancel();});listen(canvas,'keydown',keydown,{capture:true});
  listen(canvas,'pointerleave',()=>{if(!gesture){hoverPoint=null;hoverGuides=[];scheduleOverlay();}});
  function columnDropPreview(event){
    const point=screenToWorld(event.clientX,event.clientY);if(!point)return {kind:'column',valid:false,message:'Choose Top or an angled view to place a column.',points:[],dimensions:{}};
    const result=snapped(point,event),command=builderGestureCommand(project,level,{kind:'column',start:result.point},result.point),check=builderPreviewCommand(project,command);
    return {kind:'column',...check,command,points:builderRectangle(command.point.map(v=>v-3),command.point.map(v=>v+3)),dimensions:{width:6,depth:6,text:'Column · 6 in × 6 in'},guides:result.guides??[],snapPoint:command.point,altOverride:Boolean(event.altKey)};
  }
  listen(canvas,'dragover',event=>{
    if(project&&event.dataTransfer?.types.includes('application/x-sterling-tool')){event.preventDefault();const next=columnDropPreview(event);event.dataTransfer.dropEffect='copy';emitPreview(next);}
  });
  listen(canvas,'dragleave',()=>{if(!gesture)emitPreview(null);});
  listen(canvas,'drop',event=>{
    let kind=event.dataTransfer?.getData('application/x-sterling-tool')||event.dataTransfer?.getData('text/plain');
    try{if(kind?.startsWith('{'))kind=JSON.parse(kind).kind;}catch{return;}
    if(kind!=='column'||!project)return;event.preventDefault();
    const next=columnDropPreview(event);emitPreview(next);
    if(!next.valid){error(new Error(next.message));return;}
    try{const result=onCommand?.(clone(next.command));if(result&&typeof result.then==='function')result.then(value=>{if(value!==false)emitPreview(null);}).catch(error);else if(result!==false)emitPreview(null);}catch(e){emitPreview({...next,valid:false,message:e.message});error(e);}
  });
  viewer=await createViewer(canvas,{onError:error,onViewChange:()=>{scheduleOverlay();if(viewer){const state=viewer.captureDisplayState(),key=JSON.stringify([state.camera,state.zoom,state.preset]);if(key!==lastViewKey){lastViewKey=key;onViewChange?.({preset:state.preset,zoom:state.zoom,camera:state.camera,level});}}}});
  canvas.setAttribute('aria-label','House builder canvas. Select and drag walls or columns. Draw rooms, walls and keep-open zones with the palette. Right drag pans, wheel zooms. Escape cancels; Home gives isometric; T gives Top.');
  function setProject(nextProject,nextBuilt){
    if(gesture)cancel();
    closeFindingPopover();
    const state=!firstProject?viewer.captureDisplayState():null;
    project=nextProject;built=nextBuilt;level=Math.min(Math.max(1,level),project.architecture.floors.length);
    viewer.setDisplayModel(built.model,built.solids,{viewState:state});
    viewer.setOptions({...builderInspectionOptions(inspection,level,lowerContext),seams:true});
    if(firstProject){viewer.setPreset('iso',{direction:[-1.2,-1.5,2]});firstProject=false;}
    if(selection&&!objectLocation(project,built,selection.id))selection=null;
    updateViewerSelection();rebuildAnnotations();scheduleOverlay();
  }
  function setFloor(nextLevel,{lowerContext:context=lowerContext}={}){
    if(!Number.isInteger(nextLevel)||nextLevel<1||project&&!project.architecture.floors.some(f=>f.level===nextLevel))throw Error('Choose an occupied floor in this house.');
    closeFindingPopover();cancel();level=nextLevel;lowerContext=Boolean(context);selection=null;
    viewer.setOptions(builderInspectionOptions(inspection,level,lowerContext));updateViewerSelection();rebuildAnnotations();scheduleOverlay();
  }
  function setInspection(next){
    const options=builderInspectionOptions(next,level,lowerContext);closeFindingPopover();cancel();inspection=next;
    viewer.setOptions(options,{fit:false});
    if(selection&&inspection==='floor'&&selection.level!==level)selection=null;
    updateViewerSelection();rebuildAnnotations();scheduleOverlay();
  }
  function setTool(next){if(!['select','room','wall','column','zone','orbit'].includes(next))throw Error('Unknown builder tool.');cancel();tool=next;canvas.style.cursor=next==='select'?'default':next==='orbit'?'grab':'crosshair';scheduleOverlay();}
  function setSnap(next){snap={...snap,...next};if(!Number.isFinite(snap.grid)||snap.grid<=0)throw Error('Snap grid must be a positive number of inches.');rebuildAnnotations();scheduleOverlay();}
  function setPreset(name){cancel();viewer.setPreset(name,name==='iso'?{direction:[-1.2,-1.5,2]}:{});scheduleOverlay();}
  function setComparison(next,{changedIds:ids=[],active=next!==null}={}){comparison=next;comparisonActive=Boolean(active);changedIds=[...ids];rebuildAnnotations();scheduleOverlay();}
  function setSuggestion(next,{changedIds:ids=[]}={}){suggestion=next;suggestionChangedIds=[...ids];rebuildAnnotations();scheduleOverlay();}
  function setFindings(next,{affectedIds:ids=[]}={}){findings=clone(Array.isArray(next)?next:[]);affectedIds=[...ids];rebuildAnnotations();scheduleOverlay();}
  function setUsableViewport(rect,options={}){viewer.setUsableViewport(rect,options);scheduleOverlay();}
  function focusSelection(next=selection){
    if(!next||!project)return false;
    const target=objectLocation(project,built,next.id);if(!target)return false;
    if(target.selection.level!==level)setFloor(target.selection.level);
    choose(target.selection);viewer.focusPoint(target.point);scheduleOverlay();return true;
  }
  function focusFinding(target){
    if(!target?.selection||!focusSelection(target.selection))return false;
    try{onFinding?.(clone({objectId:target.objectId,findingIds:[...target.findingIds],selection}));}catch(e){error(e);}
    return true;
  }
  function getSelectionDetails(next=selection){
    if(!next||!built)return null;
    const parts=physicalParts(built,next.id),part=parts[0]??null,piece=built.model.pieces.find(p=>p.id===next.id||p.id===part?.pieceId)??built.model.supports?.members?.find(p=>p.id===next.id||p.id===part?.pieceId)??null,outline=built.solids.outlines?.find(o=>o.id===next.id)??null,seam=built.model.seams?.find(s=>s.id===next.id)??null;
    const ids=new Set([next.id,...parts.flatMap(p=>[p.id,p.pieceId].filter(Boolean)),...(seam?participantIds(seam):[])]),seams=(built.model.seams??[]).filter(s=>s.id===next.id||participantIds(s).some(id=>ids.has(id))),connections=(built.model.connections??[]).filter(c=>itemIds(c).some(id=>ids.has(id))||participantIds(c).some(id=>ids.has(id)));
    return clone({selection:next,part,piece,parts,outline,seam,seams,connections});
  }
  function fit(){viewer.fit();scheduleOverlay();}
  function getState(){drawOverlay();return {...viewer.getState(),level,lowerContext,inspection,tool,selection:clone(selection),snap:{...snap},preview:clone(preview),gesture:gesture?{kind:gesture.kind,moved:gesture.moved,command:clone(gesture.command)}:null,architecturalObjects:clone(screenObjects),handles:clone(screenHandles),findings:clone(screenFindings),findingMarkers:clone(screenFindings),findingGroups:clone(screenFindingGroups),findingPopover:openFindingGroup?{groupId:openFindingGroup}:null,proposedTargets:clone(screenProposalTargets),ghostPartIds:[...ghostPartIds],suggestion:suggestion?{changedIds:[...suggestionChangedIds],ghost:!comparisonActive,proposed:true}:null,comparison:comparisonActive?{changedIds:[...changedIds],ghost:Boolean(comparison)}:null,editingPlaneZ:planeZ()};}
  function dispose(){disposed=true;if(frame)cancelAnimationFrame(frame);cleanup.forEach(fn=>fn());overlay.remove();findingLayer.remove();viewer.dispose();}
  return {setProject,setFloor,setInspection,setTool,setSelection,setSnap,setPreset,setComparison,setSuggestion,setFindings,setUsableViewport,focusSelection,getSelectionDetails,getState,fit,dispose,worldToScreen,screenToWorld,pickAt,zoom:factor=>viewer.zoom(factor)};
}
