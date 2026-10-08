/** Bounded, review-only architectural/material comparisons. No engineering solver. */
import {resizeHouse} from './builder-resize.mjs';
import {validateBuilderProject,applyBuilderCommand,builderSignature,polygonAreaFt2} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {effectiveEnclosure,occupiedRectangles,footprintAreaIn2,enclosureEdges} from './footprint.mjs';
import {generateDimensionProposals} from './efficiency.mjs';
import {openWithBeam} from './builder-wall-beams.mjs';

const EPS=1e-6,MAX_BUILDS=12,MAX_PROPOSALS=3;
const clone=value=>structuredClone(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const sum=values=>values.reduce((total,value)=>total+(finite(value)?value:0),0);
const max=values=>values.length?Math.max(...values):0;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const canonical=value=>JSON.stringify(value&&typeof value==='object'&&!Array.isArray(value)?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,JSON.parse(canonical(value[key]))])):
  Array.isArray(value)?value.map(item=>JSON.parse(canonical(item))):value??null);
// IDs are compact; attention fingerprints retain the exact canonical data and
// therefore do not depend on hash collisions for dismissal or staleness.
function hash(value){const text=typeof value==='string'?value:canonical(value);let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
const equal=(a,b)=>canonical(a)===canonical(b);
const listObjects=project=>project.architecture.floors.flatMap(floor=>['rooms','walls','columns','zones'].flatMap(kind=>floor[kind].map(object=>({level:floor.level,kind,object}))));
const objectMap=project=>new Map(listObjects(project).map(entry=>[entry.object.id,entry]));
const area=project=>polygonAreaFt2(effectiveEnclosure(project.shell));
const structural={status:'NOT_EVALUATED',loadChainComplete:false,spanScreeningActive:false,structuralApproval:false};
const ATTENTION_FORMAT='sterling-house-builder-attention-v1';
const MAX_ATTENTION_ENTRIES=128,MAX_ATTENTION_KEY=262144,MAX_ATTENTION_SIZE=1048576;
const emptyAttention=()=>({format:ATTENTION_FORMAT,dismissed:[],snoozed:[]});
const attentionIdentity=(id,key)=>JSON.stringify([id,key]);

/** Persist exact dependency fingerprints, never truncated strings or hashes.
 * Bounds protect local recovery from unbounded history and malformed imports.
 */
export function validateRecommendationState(state){
  const fail=()=>{throw Error('Invalid recommendation attention state.');};
  const fields=(value,names)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));
  if(!fields(state,['format','dismissed','snoozed'])||state.format!==ATTENTION_FORMAT||!Array.isArray(state.dismissed)||!Array.isArray(state.snoozed)||state.dismissed.length+state.snoozed.length>MAX_ATTENTION_ENTRIES)fail();
  const identities=new Set(),result=emptyAttention();
  for(const kind of ['dismissed','snoozed'])for(let index=0;index<state[kind].length;index++){
    const item=state[kind][index];
    if(!fields(item,kind==='dismissed'?['id','key']:['id','key','until'])||typeof item.id!=='string'||!item.id.length||item.id.length>200||/[\u0000-\u001f\u007f]/.test(item.id)||typeof item.key!=='string'||!item.key.length||item.key.length>MAX_ATTENTION_KEY)fail();
    const identity=attentionIdentity(item.id,item.key);if(identities.has(identity))fail();
    let fingerprint;try{fingerprint=JSON.parse(item.key);}catch{fail();}
    if(!fingerprint||typeof fingerprint!=='object'||Array.isArray(fingerprint))fail();
    const pending=[[fingerprint,0]];let nodes=0;
    while(pending.length){const [value,depth]=pending.pop();if(depth>24||++nodes>65536)fail();if(value&&typeof value==='object')for(const child of Object.values(value))pending.push([child,depth+1]);}
    if(canonical(fingerprint)!==item.key)fail();
    if(kind==='snoozed'&&(!finite(item.until)||item.until<0||item.until>Number.MAX_SAFE_INTEGER))fail();
    result[kind].push(kind==='dismissed'?{id:item.id,key:item.key}:{id:item.id,key:item.key,until:item.until});identities.add(identity);
  }
  if(JSON.stringify(result).length>MAX_ATTENTION_SIZE)fail();
  return result;
}

/** Enforce baseline intent before spending any work on stock/material scoring.
 * The model validator enforces physical keep-open wall strips and column
 * footprints. Baseline checks also prevent a candidate from deleting a lock,
 * zone, room minimum, or requirement to make itself pass validation.
 */
export function validateBuilderAlternative(baseline,candidate){
  validateBuilderProject(baseline);validateBuilderProject(candidate);
  const before=objectMap(baseline),after=objectMap(candidate);
  if(baseline.requirements.lockFootprint&&!equal(effectiveEnclosure(baseline.shell),effectiveEnclosure(candidate.shell)))
    throw Error('The footprint is locked; this alternative cannot move its boundary.');
  for(const [axis,requirement,legacy] of [['length','lockLength','fixedLength'],['width','lockWidth','fixedWidth']]){
    const locked=baseline.requirements[requirement]??baseline.legacyMetadata?.intent?.[legacy]??false;
    if(locked&&(Math.abs(baseline.shell[axis]-candidate.shell[axis])>EPS||candidate.requirements[requirement]===false))
      throw Error(`The ${axis} is locked; preserve the imported dimension constraint.`);
  }
  const legacyArea=baseline.requirements.minLegacyFootprintAreaFt2??((baseline.legacyMetadata?.intent?.minFootprintAreaIn2??0)/144);
  if(footprintAreaIn2(candidate.shell)/144+EPS<legacyArea||(candidate.requirements.minLegacyFootprintAreaFt2??legacyArea)<legacyArea)
    throw Error('The alternative would violate the preserved legacy minimum footprint area.');
  if(area(candidate)+EPS<baseline.requirements.minAreaFt2)
    throw Error('The alternative would violate the minimum house area.');
  if(candidate.requirements.minAreaFt2<baseline.requirements.minAreaFt2||baseline.requirements.lockFootprint&&!candidate.requirements.lockFootprint)
    throw Error('An alternative cannot relax the current house requirements.');
  for(const zone of baseline.shell.supportLayout.keepOpenZones){
    if(!equal(zone,candidate.shell.supportLayout.keepOpenZones.find(item=>item.id===zone.id)??null))
      throw Error(`Preserve legacy keep-open zone ${zone.id} in the alternative.`);
  }
  for(const [id,{level,kind,object}] of before){
    const next=after.get(id);
    if((object.locked||kind==='zones')&&(!next||next.level!==level||next.kind!==kind||!equal(object,next.object)))
      throw Error(`${object.name||id} is locked or a keep-open constraint; preserve it in the alternative.`);
    if(kind==='rooms'){
      if(!next||next.kind!=='rooms'||next.level!==level)throw Error(`Preserve room ${object.name||id} in the alternative.`);
      if(next.object.minAreaFt2<object.minAreaFt2||polygonAreaFt2(next.object.polygon)+EPS<object.minAreaFt2)
        throw Error(`The alternative would violate the minimum area of ${object.name||id}.`);
    }
    if(kind==='walls'&&(object.roomIds??[]).some(roomId=>before.get(roomId)?.object.locked)&&(!next||!equal(object,next.object)))
      throw Error(`Boundary ${id} belongs to a locked room; preserve it in the alternative.`);
  }
  return candidate;
}

function metrics(built){
  const {project,model,quantities:q}=built,pieces=model.pieces??[],floorPieces=pieces.filter(piece=>piece.application==='floor');
  const parts=built.solids?.parts??[],timberParts=parts.filter(part=>['glulam','generic_timber'].includes(part.material));
  const bays=[...(model.supports?.bays??[]),...(model.supports?.roofBays??[])].filter((bay,index,all)=>all.findIndex(other=>other.id===bay.id)===index);
  const complete=q.clt?.takeoffComplete??((model.bad??[]).length===0);
  return {
    lengthIn:project.shell.length,widthIn:project.shell.width,footprintAreaFt2:area(project),
    roomAreaFt2:sum(project.architecture.floors.flatMap(floor=>floor.rooms.map(room=>polygonAreaFt2(room.polygon)))),
    panelCount:q.clt?.pieceCount??pieces.length,stockCount:complete?(q.clt?.stockCount??model.stocks.length):null,
    cutCount:q.clt?.cutCount??sum(pieces.map(piece=>(piece.operations??[]).length)),
    cutLengthIn:sum(pieces.map(piece=>piece.cutLength)),floorPanelCount:floorPieces.length,
    floorCutLengthIn:sum(floorPieces.map(piece=>piece.cutLength)),maxFloorPanelCutLengthIn:max(floorPieces.map(piece=>piece.cutLength).filter(finite)),
    floorSeamCount:(model.seams??[]).filter(seam=>seam.application==='floor'||pieces.some(piece=>piece.application==='floor'&&[seam.pieceA,seam.pieceB,seam.a,seam.b].includes(piece.id))).length,
    // Floor bays a support actually made: a floor no support divides keeps its own domain id and counts as none, so a
    // beam that changes no panel claims no bay.
    bayCount:bays.filter(bay=>bay.supportedFloor!=='roof'&&bay.id!==(bay.baseDomainId??bay.id)).length,
    purchasedCltVolumeIn3:complete?(q.purchasedCltVolumeIn3??q.clt?.purchasedVolumeIn3??sum(model.stocks.map(stock=>stock.width*stock.length*stock.thickness))):null,
    installedCltVolumeIn3:q.clt?.physicalVolumeIn3??q.demandedCltVolumeIn3??sum(parts.filter(part=>part.material==='clt').map(part=>part.volumeIn3)),
    framedAreaFt2:q.framing?.partitionAreaFt2??q.framedPartitionAreaFt2??0,
    beamCount:q.timber?.beamCount??q.beamCount??timberParts.filter(part=>part.application==='beam').length,
    postCount:q.timber?.postCount??q.postCount??timberParts.filter(part=>['column','post'].includes(part.application)).length,
    supportMemberVolumeIn3:q.timber?.volumeIn3??q.timberVolumeIn3??q.supportMemberVolumeIn3??sum(timberParts.map(part=>part.volumeIn3)),
    unassignedCount:(model.bad??[]).length,completeStockFit:complete,
  };
}
function physicalMap(built){
  const records=[...(built.model.pieces??[]),...(built.model.supports?.members??[]),...(built.solids?.parts??[]).filter(part=>part.material!=='clt'&&part.material!=='plywood')];
  return new Map(records.map(record=>[record.id,{id:record.id,architecturalId:record.architecturalId??null,
    application:record.application,polygon:record.polygon??record.footprintPolygon??record.vertices??null,
    extrusion:record.extrusion??null,cutLength:record.cutLength??null,cutWidth:record.cutWidth??null,
    volumeIn3:record.volumeIn3??null,construction:record.construction??null}]));
}
function compareBuilt(baseline,candidate){
  const before=metrics(baseline),after=metrics(candidate),deltas={};
  for(const key of Object.keys(before))if(key!=='completeStockFit')deltas[key]=finite(before[key])&&finite(after[key])?after[key]-before[key]:null;
  const oldObjects=objectMap(baseline.project),newObjects=objectMap(candidate.project),oldParts=physicalMap(baseline),newParts=physicalMap(candidate),changed=new Set();
  for(const id of new Set([...oldObjects.keys(),...newObjects.keys()]))if(!equal(oldObjects.get(id)??null,newObjects.get(id)??null))changed.add(id);
  for(const id of new Set([...oldParts.keys(),...newParts.keys()]))if(!equal(oldParts.get(id)??null,newParts.get(id)??null)){
    changed.add(id);const architecturalId=newParts.get(id)?.architecturalId??oldParts.get(id)?.architecturalId;if(architecturalId)changed.add(architecturalId);
  }
  return {baseline,candidate,deltas:{...deltas,before,after,structuralStatus:'NOT_EVALUATED',
    cutLengthBasis:'sum of rectangular CLT blank lengths, not saw travel',areaBasis:'gross occupied enclosure before wall inset'},changedIds:[...changed].sort(cmp)};
}

export function compareBuilderProjects(baseline,candidate,catalog,joints){
  validateBuilderAlternative(baseline,candidate);
  return compareBuilt(buildBuilderProject(baseline,catalog,joints),buildBuilderProject(candidate,catalog,joints));
}

function analysisContext(value){
  if(value===undefined||value===null)return {level:null,objectIds:[]};
  if(typeof value!=='object'||Array.isArray(value)||value.level!==undefined&&value.level!==null&&(!Number.isSafeInteger(value.level)||value.level<1)||!Array.isArray(value.objectIds)||value.objectIds.length>2048||
    value.objectIds.some(id=>typeof id!=='string'||!id.length||id.length>200||/[\u0000-\u001f\u007f]/.test(id)))throw Error('Analysis context needs a floor and bounded object identities.');
  return {level:value.level??null,objectIds:[...new Set(value.objectIds)]};
}
function wallGroups(project,context={level:null,objectIds:[]}){
  const groups=[];
  const focus=new Set(context.objectIds);
  for(const floor of project.architecture.floors){
    const buckets=new Map();
    for(const wall of floor.walls.filter(wall=>wall.source!=='exterior')){
      const axis=Math.abs(wall.a[1]-wall.b[1])<EPS?0:1,cross=1-axis,position=wall.a[cross],key=`${axis}:${position}`;
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push({wall,axis,position,start:Math.min(wall.a[axis],wall.b[axis]),end:Math.max(wall.a[axis],wall.b[axis])});
    }
    for(const lines of buckets.values()){
      lines.sort((a,b)=>a.start-b.start||cmp(a.wall.id,b.wall.id));let group;
      for(const line of lines){
        if(!group||line.start>group.end+EPS){group={level:floor.level,axis:line.axis,position:line.position,start:line.start,end:line.end,walls:[]};groups.push(group);}
        group.end=Math.max(group.end,line.end);group.walls.push(line.wall);
      }
    }
  }
  const t={TL300S:4.125,TL500S:6.875,TL700S:9.625}[project.shell.wallPly],rects=occupiedRectangles(project.shell,{wallInsetIn:t});
  for(const group of groups){
    group.wallIds=group.walls.map(wall=>wall.id).sort(cmp);group.floorAxis=group.axis===0?'width':'length';
    group.focused=(context.level===null||context.level===group.level)&&group.walls.some(wall=>focus.has(wall.id)||wall.roomIds.some(id=>focus.has(id)));
    const domain=rects.filter(rect=>group.axis===0?group.position>rect.y0+EPS&&group.position<rect.y1-EPS:group.position>rect.x0+EPS&&group.position<rect.x1-EPS);
    group.transverse=domain.some(rect=>group.start<=(group.axis===0?rect.x0:rect.y0)+EPS&&group.end>=(group.axis===0?rect.x1:rect.y1)-EPS);
    group.eligible=group.walls.every(wall=>!wall.locked&&!wall.roomIds.some(id=>project.architecture.floors.find(floor=>floor.level===group.level).rooms.find(room=>room.id===id)?.locked));
  }
  return groups.filter(group=>group.eligible).sort((a,b)=>Number(b.focused)-Number(a.focused)||Number(b.transverse)-Number(a.transverse)||Number(b.level<project.architecture.floors.length)-Number(a.level<project.architecture.floors.length)||(b.end-b.start)-(a.end-a.start)||a.level-b.level||a.axis-b.axis||a.position-b.position);
}

function attentionKey(project,descriptor){
  // Panel-direction dependencies include supports on the floor below; the
  // descriptor's displayed levels identify panels, not the complete load-path context.
  const floors=descriptor.kind==='boundary'?descriptor.levels??project.architecture.floors.map(floor=>floor.level):project.architecture.floors.map(floor=>floor.level);
  const selected=new Set(descriptor.wallIds??[]);
  const dependencies=project.architecture.floors.filter(floor=>floors.includes(floor.level)).map(floor=>{
    let walls=floor.walls,rooms=floor.rooms,columns=floor.columns,zones=floor.zones;
    if(descriptor.kind==='boundary'){
      walls=walls.filter(wall=>selected.has(wall.id));const roomIds=new Set(walls.flatMap(wall=>wall.roomIds));
      rooms=rooms.filter(room=>roomIds.has(room.id));
      const points=walls.flatMap(wall=>[wall.a,wall.b]);
      const bounds={x0:Math.min(...points.map(point=>point[0]))-6,x1:Math.max(...points.map(point=>point[0]))+6,
        y0:Math.min(...points.map(point=>point[1]))-6,y1:Math.max(...points.map(point=>point[1]))+6};
      const touches=points=>Math.max(...points.map(point=>point[0]))>=bounds.x0&&Math.min(...points.map(point=>point[0]))<=bounds.x1&&
        Math.max(...points.map(point=>point[1]))>=bounds.y0&&Math.min(...points.map(point=>point[1]))<=bounds.y1;
      columns=columns.filter(column=>touches([[column.point[0]-column.width/2,column.point[1]-column.depth/2],[column.point[0]+column.width/2,column.point[1]+column.depth/2]]));
      zones=zones.filter(zone=>touches(zone.polygon));
    }
    return {level:floor.level,rooms:rooms.map(({name,...room})=>room),walls,columns,zones:zones.map(({name,...zone})=>zone)};
  });
  return canonical({kind:descriptor.kind,wallIds:descriptor.wallIds??[],construction:descriptor.construction??null,
    targetShell:descriptor.targetShell??null,shell:project.shell,requirements:project.requirements,
    // Remote architecture and display-only names do not make a dismissed
    // physical boundary alternative nag. Its apply signature still changes.
    floors:dependencies});
}
const signed=(value,digits=0)=>value===null?'not comparable':`${value>0?'+':''}${value.toFixed(digits)}`;
const dimension=value=>Number(value.toFixed(6)).toString();
const short=(value,limit=180)=>value.length<=limit?value:`${value.slice(0,limit-1).replace(/\s+\S*$/,'')}…`;
function feetInches(value){
  const ticks=Math.round(Math.abs(value)*64),feet=Math.floor(ticks/768),remaining=ticks%768,inches=Math.floor(remaining/64);
  let numerator=remaining%64,denominator=64;while(numerator&&numerator%2===0){numerator/=2;denominator/=2;}
  const fraction=numerator?`${numerator}/${denominator}`:'',inchText=[inches||(!feet&&!fraction)?String(inches):'',fraction].filter(Boolean).join(' ');
  return `${value<0?'−':''}${Math.abs(ticks/64-Math.abs(value))>EPS?'≈':''}${feet?`${feet}′`:''}${feet&&inchText?' ':''}${inchText?`${inchText}″`:''}`;
}
function humanMessage(message){
  return String(message).replace('This boundary is real construction geometry but has no complete applicable transverse bearing line; panel spans are unchanged and load transfer remains unresolved.',
    'This wall does not form a continuous support line across the floor. This wall alone does not shorten floor panel cuts; load transfer still needs design.')
    .replace('The full line participates in geometric panel bays with real end seams. Beam/post sections, bearing lengths, loads, joints, alignment below and foundations have not been evaluated.',
      'This continuous support line divides the modeled floor panels at seams. Loads, beam and post sizes, bearing, joints, support below and foundations still need design.')
    .replace(/\bNOT_EVALUATED\b/g,'Not yet evaluated');
}
function roomImpact(before,after){
  const prior=before.architecture.floors.flatMap(floor=>floor.rooms),next=after.architecture.floors.flatMap(floor=>floor.rooms);
  if(!prior.length)return 'No rooms have been drawn.';
  const changed=prior.filter(room=>!equal(room.polygon,next.find(candidate=>candidate.id===room.id)?.polygon)).length;
  const oldArea=sum(prior.map(room=>polygonAreaFt2(room.polygon))),newArea=sum(next.map(room=>polygonAreaFt2(room.polygon)));
  return changed?`${changed} room ${changed===1?'outline changes':'outlines change'}; total room area ${oldArea.toFixed(2)} → ${newArea.toFixed(2)} ft².`:
    `All ${prior.length} room ${prior.length===1?'outline stays':'outlines stay'} unchanged (${newArea.toFixed(2)} ft² total).`;
}
function measuredBenefit(d){
  const results=[];
  if(d.stockCount!==null&&d.stockCount<0)results.push(`CLT stock ${d.before.stockCount} → ${d.after.stockCount} panels`);
  if(d.purchasedCltVolumeIn3!==null&&d.purchasedCltVolumeIn3< -EPS)results.push(`purchased volume falls by ${(-d.purchasedCltVolumeIn3/1728).toFixed(2)} ft³`);
  if(d.maxFloorPanelCutLengthIn< -EPS)results.push(`longest floor cut ${dimension(d.before.maxFloorPanelCutLengthIn)} → ${dimension(d.after.maxFloorPanelCutLengthIn)} in`);
  if(d.bayCount>0)results.push(`modeled floor bays ${d.before.bayCount} → ${d.after.bayCount}`);
  if(!results.length&&d.framedAreaFt2< -EPS)results.push(`replaces ${(-d.framedAreaFt2).toFixed(2)} ft² of modeled framing`);
  if(!results.length&&d.framedAreaFt2>EPS)results.push(`uses ${d.framedAreaFt2.toFixed(2)} ft² more modeled framing`);
  return results.length?`Measured result: ${results.join('; ')}.`:'No stock savings or shorter floor cuts are measured.';
}
function boundaryLocation(project,descriptor){
  const floor=project.architecture.floors.find(floor=>(descriptor.levels??[]).includes(floor.level));
  const walls=floor.walls.filter(wall=>descriptor.wallIds.includes(wall.id)),points=walls.flatMap(wall=>[wall.a,wall.b]);
  const a=[Math.min(...points.map(point=>point[0])),Math.min(...points.map(point=>point[1]))],b=[Math.max(...points.map(point=>point[0])),Math.max(...points.map(point=>point[1]))];
  const names=[...new Set(walls.flatMap(wall=>wall.roomIds).map(id=>floor.rooms.find(room=>room.id===id)?.name).filter(Boolean))];
  const adjacent=names.length?` beside ${names.slice(0,3).join(' and ')}${names.length>3?` and ${names.length-3} other rooms`:''}`:'';
  return `Floor ${floor.level} boundary${adjacent}, from (${a.map(dimension).join(', ')}) to (${b.map(dimension).join(', ')}) in`;
}
function movingExterior(project,candidate){
  const previous=new Map(enclosureEdges(project.shell).map(edge=>[edge.id,edge]));
  const shifts=enclosureEdges(candidate.shell).flatMap(edge=>{
    const old=previous.get(edge.id);if(!old||old.axis!==edge.axis||Math.abs(edge.position-old.position)<EPS)return [];
    const index=edge.axis==='length'?1:0,delta=edge.position-old.position;
    return [`exterior edge at ${index===0?'X':'Y'} = ${dimension(old.position)} in moves ${delta*old.inwardNormal[index]>0?'inward':'outward'} ${dimension(Math.abs(delta))} in to ${dimension(edge.position)} in`];
  });
  return shifts.length?`${shifts.join('; ')}.`:'Exterior edge lengths change with the new overall dimensions; inspect the overlay for each affected edge.';
}
function concisePresentation(descriptor,d,project,candidate){
  const b=d.before,a=d.after;
  const sourceFit=d.unassignedCount<0,sourcePurchase=d.stockCount!==null&&d.stockCount<0||d.purchasedCltVolumeIn3!==null&&d.purchasedCltVolumeIn3< -EPS;
  const shorterFloorCuts=d.maxFloorPanelCutLengthIn< -EPS;
  const significance=sourceFit?'stock_fit':sourcePurchase?'stock_purchase':shorterFloorCuts?'floor_layout':'construction_choice';
  const benefit=d.unassignedCount<0?`${-d.unassignedCount} panels now fit stock`:
    d.stockCount!==null&&d.stockCount<0?`${-d.stockCount} fewer stock panels`:
    d.purchasedCltVolumeIn3!==null&&d.purchasedCltVolumeIn3< -EPS?`${(-d.purchasedCltVolumeIn3/1728).toFixed(2)} ft³ less purchased CLT`:
    d.maxFloorPanelCutLengthIn< -EPS?`Longest floor blank ${feetInches(b.maxFloorPanelCutLengthIn)} → ${feetInches(a.maxFloorPanelCutLengthIn)}`:
    d.framedAreaFt2< -EPS?`${(-d.framedAreaFt2).toFixed(0)} ft² less modeled framing`:'Construction choice; no stock savings';
  const costs=[];if(d.beamCount>0)costs.push(`+${d.beamCount} beams`);if(d.postCount>0)costs.push(`+${d.postCount} posts`);
  if(d.cutCount>0)costs.push(`+${d.cutCount} cuts`);if(d.floorCutLengthIn>EPS)costs.push(`${feetInches(d.floorCutLengthIn)} more total floor blank length`);
  const rooms=project.architecture.floors.flatMap(floor=>floor.rooms),nextRooms=candidate.architecture.floors.flatMap(floor=>floor.rooms);
  const changedRooms=rooms.filter(room=>!equal(room.polygon,nextRooms.find(item=>item.id===room.id)?.polygon)).length;
  costs.push(changedRooms?`${changedRooms} room outlines change`:'Room outlines unchanged');
  let location,title,actionLabel,summary,roomIntent='none',opensRoom=false;
  if(descriptor.kind==='boundary'){
    const floor=project.architecture.floors.find(floor=>descriptor.levels.includes(floor.level)),walls=floor.walls.filter(wall=>descriptor.wallIds.includes(wall.id));
    const alongX=Math.abs(walls[0].a[1]-walls[0].b[1])<EPS,index=alongX?1:0;
    const names=[...new Set(walls.flatMap(wall=>wall.roomIds).map(id=>floor.rooms.find(room=>room.id===id)?.name).filter(Boolean))];
    roomIntent=names.length?(walls.every(wall=>wall.open)?'open':'enclosed'):'none';
    opensRoom=roomIntent==='enclosed'&&descriptor.construction==='beam_posts';
    if(opensRoom)costs.unshift('Opens a modeled room edge');
    location=short(`Floor ${floor.level}${names.length?` · ${names.map(name=>short(name,24)).join(' / ')}`:''} · ${alongX?'Y':'X'} ${feetInches(walls[0].a[index])}`,110);
    title=descriptor.construction==='beam_posts'?'Open edge with beams + posts':'CLT room boundary';
    actionLabel=descriptor.construction==='beam_posts'?'Use beams + posts':'Use CLT wall';
    const cuts=d.bayCount<=0&&d.maxFloorPanelCutLengthIn>= -EPS?' · floor cuts unchanged':'';
    summary=`${location}: ${benefit}${cuts}.`;
  }else if(descriptor.kind==='orientation'){
    location=`Floor panels · ${(descriptor.levels??[]).map(level=>`Floor ${level}`).join(', ')}`;title='Turn floor panels';actionLabel='Turn panels';
    summary=`Span the ${descriptor.axis}: ${benefit}.`;
  }else{
    location='Exterior footprint';title='Nearby stock-fitting footprint';actionLabel='Use footprint';
    summary=`${feetInches(b.lengthIn)} × ${feetInches(b.widthIn)} → ${feetInches(a.lengthIn)} × ${feetInches(a.widthIn)}: ${benefit}.`;
    if(Math.abs(d.footprintAreaFt2)>EPS)costs.unshift(`${Math.abs(d.footprintAreaFt2).toFixed(1)} ft² ${d.footprintAreaFt2<0?'less':'more'} occupied area`);
  }
  return {title:short(title,80),summary:short(summary,220),actionLabel,location,benefit:short(benefit,140),tradeoff:short(costs.join(' · '),220),automatic:false,
    significance,liveEligible:descriptor.kind!=='dimensions'&&significance!=='construction_choice',contextMatch:false,roomIntent,opensRoom};
}
function describeProposal(descriptor,comparison,project,catalog){
  const d=comparison.deltas,b=d.before,a=d.after,candidate=comparison.candidate.project;
  const construction=descriptor.construction==='beam_posts'?'Beam and posts':'CLT boundary';
  const title=descriptor.kind==='boundary'?`${construction} · Floor ${descriptor.levels[0]} · panels spanning ${descriptor.axis}`:
    descriptor.kind==='orientation'?`Compare panels spanning the ${descriptor.axis}`:`Compare ${dimension(a.lengthIn)} × ${dimension(a.widthIn)} in footprint`;
  const members=d.beamCount||d.postCount?`Beams ${b.beamCount} → ${a.beamCount}; posts ${b.postCount} → ${a.postCount}.`:'';
  const noCutBenefit=descriptor.kind==='boundary'&&d.bayCount<=0&&d.maxFloorPanelCutLengthIn>= -EPS?
    'No additional floor bays or shorter floor cuts are measured.':'';
  const spatialChange=descriptor.kind==='boundary'?`${descriptor.construction==='beam_posts'?'Compare an open edge with a beam and posts at':'Compare a CLT wall at'} the ${boundaryLocation(project,descriptor)}; floor panels span the ${descriptor.axis}.`:
    descriptor.kind==='orientation'?`Turn floor panels from the ${project.shell.floorAxis} to the ${descriptor.axis} direction in the current house.`:
    `Length ${dimension(b.lengthIn)} → ${dimension(a.lengthIn)} in; width ${dimension(b.widthIn)} → ${dimension(a.widthIn)} in. The ${movingExterior(project,candidate)}`;
  const reason=[spatialChange,measuredBenefit(d),members,noCutBenefit,roomImpact(project,candidate)].filter(Boolean).join(' ');
  const stockNote=d.stockCount===null?'One design has unassigned CLT demand; complete purchase savings are unavailable.':
    `CLT stock ${b.stockCount} → ${a.stockCount} panels; purchased volume ${signed(d.purchasedCltVolumeIn3/1728,2)} ft³.`;
  const evidence=[stockNote,`Floor blanks ${b.floorPanelCount} → ${a.floorPanelCount}; longest floor blank ${b.maxFloorPanelCutLengthIn.toFixed(2)} → ${a.maxFloorPanelCutLengthIn.toFixed(2)} in; modeled floor bays ${b.bayCount} → ${a.bayCount}.`,
    `Beam members ${b.beamCount} → ${a.beamCount}; posts ${b.postCount} → ${a.postCount}; timber volume ${signed(d.supportMemberVolumeIn3/1728,2)} ft³.`,
    `Occupied footprint ${b.footprintAreaFt2.toFixed(2)} → ${a.footprintAreaFt2.toFixed(2)} ft². ${roomImpact(project,candidate)}`,
    'Both sides use the same builder construction adapter, sourced CLT catalog, joint rules, closed solids and conservative stock packing.'];
  const tradeoffs=[`Framed partition area ${signed(d.framedAreaFt2,2)} ft²; installed CLT ${signed(d.installedCltVolumeIn3/1728,2)} ft³.`,
    'Changed boundaries keep their spatial identity; beam/post and CLT construction changes require explicit acceptance.',
    'Structural design has not been evaluated. Modeled panel bays and contacts do not verify bearing, load transfer, member strength, connections or foundations.',
    'Timber sections are concept assumptions. Timber procurement, hardware, fabrication approval and prices are unresolved.'];
  if(noCutBenefit)tradeoffs.unshift('Choose this boundary for its construction and room-edge tradeoff; no additional modeled floor bay or cut-length benefit is claimed.');
  if(descriptor.kind==='dimensions')tradeoffs.unshift(`The occupied footprint changes by ${signed(d.footprintAreaFt2,2)} ft². ${movingExterior(project,candidate)} Existing room minimums and locks still apply.`);
  for(const finding of comparison.candidate.findings??[]){
    if((finding.objectIds??[]).some(id=>(descriptor.wallIds??[]).includes(id))&&finding.severity!=='optional'&&finding.message)
      tradeoffs.push(humanMessage(finding.message));
  }
  const affectedIds=descriptor.kind==='boundary'?[...descriptor.wallIds]:descriptor.kind==='orientation'?project.architecture.floors.filter(floor=>floor.level>1).map(floor=>floor.id):
    listObjects(project).filter(entry=>comparison.changedIds.includes(entry.object.id)).map(entry=>entry.object.id);
  const identityDescriptor=descriptor.kind==='orientation'?{kind:'orientation',axis:descriptor.axis}:descriptor;
  return {id:`assist-${descriptor.kind}-${hash(identityDescriptor)}`,signature:builderSignature(project),title,reason,evidence:[...new Set(evidence)],tradeoffs:[...new Set(tradeoffs)],affectedIds,
    descriptor:clone(descriptor),presentation:concisePresentation(descriptor,d,project,candidate),
    ...(descriptor.kind==='orientation'?{autoSafety:builderAutoCorrectionSafety(comparison)}:{}),
    project:clone(comparison.candidate.project),changedIds:comparison.changedIds,deltas:d,
    attentionKey:attentionKey(project,descriptor),structural:clone(structural),structuralStatus:'NOT_EVALUATED',structuralApproval:false,requiresApply:true,
    provenance:[{kind:'catalog',recordIds:catalog.filter(record=>[project.shell.wallPly,project.shell.floorPly,project.shell.roofPly].includes(record.layup)).map(record=>record.id)},
      {source_id:'spec',pdf_page:18,locator:'Preliminary guidance; engineer of record required'},
      {kind:'method',id:'bounded-builder-comparison',description:'At most 12 actual builds; no global optimum or capacity ranking'}]};
}

function findingsFor(project,built){
  const findings=(built.findings??[]).map((finding,index)=>({
    ...clone(finding),id:finding.id??`build-finding-${hash(finding)}-${index}`,
    severity:['required','optional','unverified'].includes(finding.severity)?finding.severity:'unverified',
    title:humanMessage(finding.title??'Construction review'),message:humanMessage(finding.message??finding.reason??String(finding)),
    objectIds:[...new Set(finding.objectIds??(finding.architecturalId?[finding.architecturalId]:[]))],provenance:clone(finding.provenance??[]),
  }));
  if((built.model.bad??[]).length&&!findings.some(finding=>finding.id==='builder-stock'))findings.push({id:'builder-clt-stock-fit',severity:'required',title:'Some CLT blanks do not fit available stock',
    message:`${built.model.bad.length} CLT blanks remain unassigned. Complete purchasing and waste totals are unavailable.`,
    objectIds:built.model.bad.map(piece=>typeof piece==='string'?piece:piece.architecturalId??piece.id),provenance:[{kind:'catalog',description:'Current sourced CLT stock dimensions and fixed grain direction'}]});
  if(!findings.some(finding=>finding.id==='builder-engineering'))findings.push({id:'builder-engineering',severity:'unverified',title:'Engineering design remains unverified',
    message:'Stock fit and modeled contacts do not verify loads, capacity, bearing, connections, transfers or foundations. A complete load path has not been established.',
    objectIds:[],provenance:[{source_id:'spec',pdf_page:18,locator:'Preliminary guidance; engineer of record required'}],structural:clone(structural)});
  const engineering=findings.find(finding=>finding.id==='builder-engineering');
  engineering.provenance=[...new Map([...engineering.provenance,{source_id:'spec',pdf_page:14,locator:'Span guidance does not establish the complete support boundary model'},
    {source_id:'spec',pdf_page:18,locator:'Preliminary guidance; engineer of record required'}].map(source=>[canonical(source),source])).values()];
  for(const relationship of unresolvedRelationships(built)){
    if(findings.some(finding=>finding.objectIds.some(id=>relationship.objectIds.includes(id))))continue;
    findings.push({id:`builder-${relationship.id}`,severity:'unverified',title:'Support transfer needs design',message:'This support location has no resolved transfer to the next support or foundation. Loads, member sizes and connections need design.',
      objectIds:relationship.objectIds,provenance:[],structural:clone(structural)});
  }
  return [...new Map(findings.map(finding=>[finding.id,finding])).values()].map(finding=>{
    const global=['builder-engineering','builder-framing'].includes(finding.id)||finding.id.startsWith('builder-engineering-floor-');
    const informational=completeBearingInformation(finding,built);
    const scope=global?'global':informational?'informational':'local',actionable=!global&&!informational&&finding.objectIds.length>0;
    const summary=finding.id==='builder-engineering'?'Engineering design remains unverified.':finding.id==='builder-framing'?'Framing uses assumed sections; procurement remains unknown.':
      informational?'Modeled support line; capacity is unverified.':finding.severity==='required'?short(finding.title,100):'Design needed here: support transfer is unresolved.';
    return {...finding,scope,spatial:actionable,actionable,presentation:{summary,actionLabel:actionable?'Review location':'View details'}};
  });
}

function unresolvedRelationships(built){
  return (built.relationships??[]).filter(relationship=>['partial_or_unmapped_transfer_unresolved','column_transfer_unresolved','support_transfer_unresolved'].includes(relationship.contactStatus))
    .map(({id,objectIds,architecturalId,supportAssemblyId,contactStatus})=>({id,objectIds:objectIds??[architecturalId??supportAssemblyId].filter(Boolean),contactStatus}));
}
function completeBearingInformation(finding,built){
  const ids=finding.objectIds??[],line=(id,support)=>(built.relationships??[]).some(relationship=>relationship.objectIds?.includes(id)&&relationship.contactStatus==='geometric_bearing_line_only'&&(!support||relationship.kind==='support'&&relationship.eligibleForPanelBays));
  // A wall or a beam whose line carries panel bays is a modeled support line: information, not a problem to locate.
  if(finding.title==='Candidate bearing line affects panel bays')return ids.length>0&&ids.every(id=>line(id,false));
  return finding.title==='Retained support needs engineering review'&&ids.length>0&&ids.every(id=>line(id,true));
}

/** Fresh build evidence can be recomputed independently at transaction commit.
 * Removed concerns are allowed; a changed/new unresolved concern is not.
 */
export function builderAutoCorrectionSafety(comparison){
  const fingerprints=built=>[...(built.findings??[]).filter(finding=>finding.severity!=='optional'&&!completeBearingInformation(finding,built)).map(canonical),...unresolvedRelationships(built).map(canonical)].sort(cmp);
  return {baselineSignature:builderSignature(comparison.baseline.project),candidateSignature:builderSignature(comparison.candidate.project),
    conflictsBefore:(comparison.baseline.model.supports?.conflicts??[]).map(canonical).sort(cmp),conflictsAfter:(comparison.candidate.model.supports?.conflicts??[]).map(canonical).sort(cmp),
    findingsBefore:fingerprints(comparison.baseline),findingsAfter:fingerprints(comparison.candidate)};
}

/** Select only an axis change proved by current actual builds. This function
 * never rewrites a project, attention state, history or source records.
 * The committing session independently recomputes evidence before applying.
 */
export function selectBuilderAutoCorrection(project,analysis){
  let signature;try{signature=builderSignature(project);}catch{return null;}
  if(analysis?.signature!==signature)return null;
  const candidates=[analysis.autoCorrection,...(Array.isArray(analysis.proposals)?analysis.proposals:[])].filter(Boolean);
  for(const proposal of candidates){
    try{
      const descriptor=proposal.descriptor,safety=proposal.autoSafety,d=proposal.deltas,b=d?.before,a=d?.after;
      if(proposal.signature!==signature||descriptor?.kind!=='orientation'||!['length','width'].includes(descriptor.axis)||descriptor.axis===project.shell.floorAxis||proposal.project?.shell.floorAxis!==descriptor.axis||!safety||!b||!a)continue;
      const expected=clone(project);expected.shell.floorAxis=descriptor.axis;
      const candidateSignature=builderSignature(proposal.project);
      if(candidateSignature!==builderSignature(expected)||safety.baselineSignature!==signature||safety.candidateSignature!==candidateSignature)continue;
      validateBuilderAlternative(project,proposal.project);
      const guard=['unassignedCount','maxFloorPanelCutLengthIn','beamCount','postCount','supportMemberVolumeIn3'];
      const cuts=['cutCount','floorCutLengthIn','maxFloorPanelCutLengthIn'];
      if([...new Set([...guard,...cuts])].some(key=>!finite(b[key])||!finite(a[key])||b[key]<0||a[key]<0||!finite(d[key])||Math.abs(d[key]-(a[key]-b[key]))>EPS))continue;
      if(guard.some(key=>a[key]>b[key]+EPS))continue;
      const procurement=['stockCount','purchasedCltVolumeIn3'];
      if(procurement.some(key=>!(b[key]===null||finite(b[key])&&b[key]>=0)||!(a[key]===null||finite(a[key])&&a[key]>=0)||finite(b[key])&&(!finite(a[key])||a[key]>b[key]+EPS)||
        (finite(b[key])&&finite(a[key])?(!finite(d[key])||Math.abs(d[key]-(a[key]-b[key]))>EPS):d[key]!==null)))continue;
      const sourceImprovement=a.unassignedCount<b.unassignedCount-EPS||procurement.some(key=>finite(a[key])&&finite(b[key])&&a[key]<b[key]-EPS);
      const cutImprovement=cuts.some(key=>a[key]<b[key]-EPS);
      if(!sourceImprovement&&(!cutImprovement||cuts.some(key=>a[key]>b[key]+EPS)))continue;
      const collections=[['conflictsBefore','conflictsAfter'],['findingsBefore','findingsAfter']];
      if(collections.some(([before,after])=>!Array.isArray(safety[before])||!Array.isArray(safety[after])||safety[before].some(item=>typeof item!=='string')||safety[after].some(item=>typeof item!=='string')||safety[after].some(item=>!safety[before].includes(item))))continue;
      if(proposal.structuralStatus!==undefined&&proposal.structuralStatus!=='NOT_EVALUATED'||proposal.structural?.status!==undefined&&proposal.structural.status!=='NOT_EVALUATED'||proposal.structuralApproval!==false||proposal.structural?.loadChainComplete!==false||proposal.structural?.spanScreeningActive!==false)continue;
      const selected=clone(proposal);selected.structuralStatus='NOT_EVALUATED';selected.structural={...selected.structural,status:'NOT_EVALUATED'};selected.presentation={...selected.presentation,automatic:true};return selected;
    }catch{/* Incomplete, malformed or stale analysis can never be an automatic correction. */}
  }
  return null;
}

/** Analyze a bounded set. Every proposal retains the complete architecture;
 * nothing is accepted, deleted or persisted by this pure synchronous function.
 */
export function analyzeBuilderProject(project,catalog,joints,{baselineBuild,context:requestedContext}={}){
  validateBuilderProject(project);const signature=builderSignature(project),context=analysisContext(requestedContext);
  if(baselineBuild&&builderSignature(baselineBuild.project)!==signature)throw Error('The supplied baseline build is stale; rebuild the current project before analysis.');
  const baseline=baselineBuild??buildBuilderProject(project,catalog,joints),findings=findingsFor(project,baseline),proposals=[],seen=new Set([signature]);
  const search={maxBuilds:MAX_BUILDS,builds:1,rejectedConstraints:0,rejectedConstruction:0,generated:0,structuralStatus:'NOT_EVALUATED',globalOptimum:false};
  const groups=wallGroups(project,context),focusedWallIds=new Set(groups.filter(group=>group.focused).flatMap(group=>group.wallIds));
  const focused=proposal=>proposal.descriptor.kind==='boundary'&&proposal.descriptor.wallIds.some(id=>focusedWallIds.has(id));
  const consider=(make,descriptor)=>{
    if(search.builds>=MAX_BUILDS)return;search.generated++;
    let candidate;
    try{candidate=make();validateBuilderAlternative(project,candidate);}catch{search.rejectedConstraints++;return;}
    const candidateSignature=builderSignature(candidate);if(seen.has(candidateSignature))return;seen.add(candidateSignature);
    let built;try{search.builds++;built=buildBuilderProject(candidate,catalog,joints);}catch{search.rejectedConstruction++;return;}
    const oldConflicts=new Set((baseline.model.supports?.conflicts??[]).map(canonical));
    if((built.model.supports?.conflicts??[]).some(conflict=>!oldConflicts.has(canonical(conflict)))){search.rejectedConstraints++;return;}
    const comparison=compareBuilt(baseline,built),d=comparison.deltas;
    if(d.after.unassignedCount>d.before.unassignedCount)return;
    const meaningful=['stockCount','installedCltVolumeIn3','framedAreaFt2','beamCount','postCount','maxFloorPanelCutLengthIn','floorPanelCount','bayCount'].some(key=>finite(d[key])&&Math.abs(d[key])>EPS);
    if(!meaningful)return;
    // Dimension-only/orientation-only changes must improve a measured quantity;
    // boundary alternatives can expose a genuine material/room tradeoff.
    const improvements=[d.stockCount,d.purchasedCltVolumeIn3,d.unassignedCount,...(descriptor.kind==='orientation'?[d.maxFloorPanelCutLengthIn,d.cutCount,d.floorCutLengthIn]:[])];
    if(descriptor.kind!=='boundary'&&!improvements.some(value=>finite(value)&&value< -EPS))return;
    const proposal=describeProposal(descriptor,comparison,project,catalog);proposal.presentation.contextMatch=focused(proposal);proposals.push(proposal);
  };
  // Reserve this independent build before architectural alternatives consume
  // the bounded search or their ranking fills the three spatial proposal slots.
  if(project.architecture.floors.length>1){
    const axis=project.shell.floorAxis==='length'?'width':'length';
    consider(()=>applyBuilderCommand(project,{type:'setShell',shell:{...clone(project.shell),floorAxis:axis}}),
      {kind:'orientation',axis,levels:project.architecture.floors.filter(floor=>floor.level>1).map(floor=>floor.level)});
  }
  // Cross complete room boundary groups with material choices and the transverse
  // panel direction. No new line is drawn across a room to win a stock score. A beam is the owner's
  // "Open, beam above": the walls open and one beam on posts takes their place (builder-wall-beams.mjs).
  for(const group of groups.slice(0,2))for(const construction of ['beam_posts','clt']){
    // An incomplete room edge cannot create a transverse panel bay. Keep the
    // current stock-fitting direction while exposing its material choice.
    const axis=group.transverse?group.floorAxis:project.shell.floorAxis;
    const descriptor={kind:'boundary',wallIds:group.wallIds,levels:[group.level],construction,axis};
    consider(()=>{
      let next=project;
      if(next.shell.floorAxis!==axis)next=applyBuilderCommand(next,{type:'setShell',shell:{...clone(next.shell),floorAxis:axis}});
      if(construction==='beam_posts')return openWithBeam(next,group.level,group.wallIds);
      for(const id of group.wallIds)next=applyBuilderCommand(next,{type:'setWall',level:group.level,id,patch:{construction,bearing:'candidate',segments:[]}});
      return next;
    },descriptor);
  }
  if(!project.requirements.lockFootprint&&search.builds<MAX_BUILDS){
    // Threshold generation is geometric only; each accepted candidate is then
    // rebuilt in full, with all original rooms and support objects still present.
    let dimensions=[];
    const lockLength=project.requirements.lockLength??project.legacyMetadata?.intent?.fixedLength??false;
    const lockWidth=project.requirements.lockWidth??project.legacyMetadata?.intent?.fixedWidth??false;
    try{dimensions=generateDimensionProposals(project.shell,catalog,joints,{maxDeltaIn:12,maxAreaChangePct:5},baseline.model).candidates.filter(dimension=>
      (!lockLength||Math.abs(dimension.state.length-project.shell.length)<EPS)&&
      (!lockWidth||Math.abs(dimension.state.width-project.shell.width)<EPS));}catch{/* No reliable stock threshold available. */}
    // Size ideas resize the whole house so rooms follow, the same way the person resizes it.
    for(const dimension of dimensions.slice(0,4))consider(()=>resizeHouse(project,{length:dimension.state.length,width:dimension.state.width}),
      {kind:'dimensions',targetShell:{length:dimension.state.length,width:dimension.state.width},basis:dimension.basis});
  }
  proposals.sort((a,b)=>{
    const ac=a.deltas.after,bc=b.deltas.after;
    const enclosedClt=proposal=>proposal.descriptor.construction==='clt'&&proposal.presentation.roomIntent==='enclosed';
    return Number(focused(b))-Number(focused(a))||Number(b.presentation.liveEligible)-Number(a.presentation.liveEligible)||Number(enclosedClt(b))-Number(enclosedClt(a))||ac.unassignedCount-bc.unassignedCount||
      Number(b.deltas.bayCount>0)-Number(a.deltas.bayCount>0)||
      (ac.purchasedCltVolumeIn3??Infinity)-(bc.purchasedCltVolumeIn3??Infinity)||
      ac.supportMemberVolumeIn3-bc.supportMemberVolumeIn3||cmp(a.id,b.id);
  });
  const autoCorrection=selectBuilderAutoCorrection(project,{signature,proposals});
  return {signature,context,findings,proposals:proposals.slice(0,MAX_PROPOSALS),autoCorrection,search,structural:clone(structural)};
}

export function isBuilderProposalCurrent(project,proposal){return Boolean(proposal&&proposal.signature===builderSignature(project));}

/** Popup attention is separate from current unresolved review evidence.
 * Dismissal is keyed by relevant physical intent, not the whole project
 * signature. New full signatures still invalidate every previously held apply.
 */
export function createRecommendationSession({state,clock=Date.now}={}){
  if(typeof clock!=='function')throw Error('Recommendation clock must be a function.');
  const restored=state===undefined?emptyAttention():validateRecommendationState(state);
  let current={signature:null,findings:[],proposals:[]};
  const dismissed=new Map(restored.dismissed.map(item=>[attentionIdentity(item.id,item.key),item])),snoozed=new Map(restored.snoozed.map(item=>[attentionIdentity(item.id,item.key),item]));
  const key=proposal=>proposal.attentionKey??canonical({id:proposal.id,title:proposal.title,reason:proposal.reason,evidence:proposal.evidence,tradeoffs:proposal.tradeoffs,changedIds:proposal.changedIds,deltas:proposal.deltas});
  const find=id=>current.proposals.find(proposal=>proposal.id===id);
  const now=()=>{const time=clock();if(!finite(time)||time<0||time>Number.MAX_SAFE_INTEGER)throw Error('Recommendation clock must return valid epoch milliseconds.');return time;};
  const snapshot=(d=dismissed,s=snoozed)=>({format:ATTENTION_FORMAT,dismissed:[...d.values()],snoozed:[...s.values()]});
  function expire(){const time=now();for(const [id,pause] of snoozed)if(pause.until<=time)snoozed.delete(id);return time;}
  function remember(id,fingerprint,until){
    // Build and validate before changing attention, just as physical edits are atomic.
    const identity=attentionIdentity(id,fingerprint),d=new Map(dismissed),s=new Map(snoozed);d.delete(identity);s.delete(identity);
    if(until===undefined)d.set(identity,{id,key:fingerprint});else s.set(identity,{id,key:fingerprint,until});
    while(d.size+s.size>1&&(d.size+s.size>MAX_ATTENTION_ENTRIES||JSON.stringify(snapshot(d,s)).length>MAX_ATTENTION_SIZE)){
      const older=d.size&&d.keys().next().value!==identity?d:s;
      older.delete(older.keys().next().value);
    }
    validateRecommendationState(snapshot(d,s));dismissed.clear();snoozed.clear();for(const entry of d)dismissed.set(...entry);for(const entry of s)snoozed.set(...entry);
  }
  function update(result){
    if(!result||typeof result.signature!=='string'||!Array.isArray(result.findings)||!Array.isArray(result.proposals))throw Error('Provide a complete builder analysis.');
    if(result.proposals.some(proposal=>proposal.signature!==result.signature))throw Error('Stale proposals do not belong to this analysis.');
    current=clone(result);return visible();
  }
  function dismiss(id){const proposal=find(id);if(!proposal)return false;expire();remember(id,key(proposal));return true;}
  function snooze(id,durationMs=300000){
    if(!finite(durationMs)||durationMs<0)throw Error('Snooze duration must be a nonnegative number of milliseconds.');
    const proposal=find(id);if(!proposal)return false;const time=expire();remember(id,key(proposal),time+durationMs);return true;
  }
  function visible(){const time=expire();return clone(current.proposals.filter(proposal=>{
    const identity=attentionIdentity(proposal.id,key(proposal)),pause=snoozed.get(identity);
    return !dismissed.has(identity)&&!(pause&&pause.until>time);
  }));}
  function review(){return clone({signature:current.signature,findings:current.findings,proposals:current.proposals});}
  function exportState(){expire();return validateRecommendationState(snapshot());}
  function nextWakeAt(){const time=expire(),deadlines=current.proposals.flatMap(proposal=>{const identity=attentionIdentity(proposal.id,key(proposal)),pause=snoozed.get(identity);return pause&&pause.until>time&&!dismissed.has(identity)?[pause.until]:[];});return deadlines.length?Math.min(...deadlines):null;}
  return {update,dismiss,snooze,visible,review,exportState,nextWakeAt};
}
