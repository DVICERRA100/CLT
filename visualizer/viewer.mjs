import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {enclosureEdges,resizeFootprint,effectiveEnclosure} from './footprint.mjs';
import {lookTexture,lookRoughness,lookGeometry} from './viewer-look.mjs';

const COLORS = {wall:0xd9bf88, bearing_wall:0xe0cc9f, gable:0xd9bf88, roof:0x82918b, floor:0xbfa16b, balcony:0x73a69d, spline:0xd38853};
const TIMBER_COLORS = {glulam:0x9b6a45, generic_timber:0x9aa76a};
const SUPPORT_APPLICATIONS = new Set(['bearing_wall', 'beam', 'column']);
export function viewerPresetDirection(name) {
  const fixed={iso:[-1.25,-1.6,1.1],top:[0,-.003,1],bottom:[0,-.003,-1],front:[0,-1,.00001],back:[0,1,.00001],left:[-1,0,.00001],right:[1,0,.00001],end:[1,0,.00001]};
  if(fixed[name])return [...fixed[name]];
  const tokens=String(name).toLowerCase().split(/[-_ ]/),axes={left:[-1,0,0],right:[1,0,0],front:[0,-1,0],back:[0,1,0],top:[0,0,1],bottom:[0,0,-1]};
  if(tokens.length<2||tokens.length>3||tokens.some(t=>!axes[t]))return null;
  const direction=[0,0,0],used=new Set();
  for(const token of tokens){const a=axes[token],index=a.findIndex(Boolean);if(used.has(index))return null;used.add(index);direction[index]=a[index];}
  if(direction[2]===0)direction[2]=.00001;
  return direction;
}
export const supportStoryVisibilityNote = 'Supports under Floor N occupy Floor N−1; roof supports occupy the top Floor N. Whole building and Through Floor views use that occupied floor; Only Floor slab views exclude supports. Roof visibility changes roof panels and their joints while supports remain inspectable.';

// A slab belongs to its upper occupied floor; supports below it belong to the
// lower occupied floor. These pure rules also drive the browser diagnostics.
export function viewerOwnerFloorNumber(piece) {
  if (SUPPORT_APPLICATIONS.has(piece?.application) && Number.isInteger(piece.ownerStoryIndex)) return piece.ownerStoryIndex + 1;
  if (!Number.isInteger(piece?.storyIndex)) return null;
  if (['wall','gable'].includes(piece.application) || SUPPORT_APPLICATIONS.has(piece.application) || piece.application === 'keep_open') return piece.storyIndex + 1;
  if (['floor','balcony','guard'].includes(piece.application)) return piece.storyIndex + 2;
  return null;
}
export function viewerPieceVisible(piece, {floorMode = 'all', floorLevel = null, roofVisible = true, lowerContext = false, planBeams = true} = {}) {
  // Builder floor numbers are occupied floors (1-based), independent of camera.
  // Existing slab-only/through modes keep their original indexing and behavior.
  if (floorMode === 'builder') {
    if (['roof','gable'].includes(piece.application)) return false;
    // The exterior look decorates the 3D house; a floor plan stays clean.
    if (!planBeams && piece.lookLayer) return false;
    // A plan draws overhead beams as dashed lines over the floor, not as solids that read like walls.
    if (!planBeams && piece.application === 'beam') return false;
    const floor = piece.floorLevel ?? viewerOwnerFloorNumber(piece);
    return floor !== null && (floor === floorLevel || lowerContext && floor < floorLevel);
  }
  if (piece.application === 'roof') return floorMode === 'all' && roofVisible;
  if (floorMode === 'all') return true;
  if (floorMode === 'only') return ['floor','balcony'].includes(piece.application) && piece.storyIndex === floorLevel;
  const floor = viewerOwnerFloorNumber(piece);
  return floor !== null && floor <= floorLevel + 2;
}
export function viewerPartSelected(part, selectedId, selectedSupportAssemblyId = null, highlightedSupportAssemblyIds = [], selectedExteriorSegmentId = null) {
  const selectedPart = selectedId !== null && selectedId !== undefined && [part.pieceId,part.id].includes(selectedId);
  const selectedAssembly = selectedSupportAssemblyId !== null && selectedSupportAssemblyId !== undefined && [part.supportAssemblyId,part.assemblyId].includes(selectedSupportAssemblyId);
  return selectedPart || selectedAssembly || highlightedSupportAssemblyIds.some(id=>[part.supportAssemblyId,part.assemblyId].includes(id)) || (selectedExteriorSegmentId!==null&&part.exteriorSegmentId===selectedExteriorSegmentId);
}
export function viewerSelectionDetails(userData) {
  if (!userData?.ownerId) return null;
  const item = userData.part || userData.outline || {};
  return {id:userData.ownerId,architecturalId:item.architecturalId??null,architecturalKind:item.architecturalKind??null,floorLevel:item.floorLevel??viewerOwnerFloorNumber(item),kind:item.application === 'keep_open' ? 'support_zone' : SUPPORT_APPLICATIONS.has(item.application) ? 'support_part' : item.application==='joint'?'joint':userData.outline ? 'outline' : 'piece',application:item.application ?? null,supportAssemblyId:item.supportAssemblyId??null,assemblyId:item.supportAssemblyId ?? item.assemblyId ?? null,targetKind:item.targetKind ?? (item.supportedFloor === 'roof' ? 'roof' : item.supportedFloor != null ? 'floor' : null),supportedFloor:item.supportedFloor ?? null,ownerStoryIndex:item.ownerStoryIndex ?? item.storyIndex ?? null,surfaceId:item.surfaceId ?? null,baseDomainId:item.baseDomainId ?? null,roofFaceId:item.roofFaceId ?? null,roofSegmentIndex:item.roofSegmentIndex ?? null,segmentId:item.segmentId ?? null,faceId:item.faceId ?? null,exteriorSegmentId:item.exteriorSegmentId??null,exteriorSegmentIndex:item.exteriorSegmentIndex??null,exteriorSegmentLengthIn:item.exteriorSegmentLengthIn??null,exteriorSegmentStart:item.exteriorSegmentStart??null,exteriorSegmentEnd:item.exteriorSegmentEnd??null,exteriorSegmentAxis:item.exteriorSegmentAxis??null,exteriorSegmentPosition:item.exteriorSegmentPosition??null,exteriorSegmentPerpendicularAxis:item.exteriorSegmentPerpendicularAxis??null,exteriorSegmentInwardNormal:item.exteriorSegmentInwardNormal??null,exteriorSegmentOutwardNormal:item.exteriorSegmentOutwardNormal??null,editableFootprintWallId:item.editableFootprintWallId??null,sourceWallId:item.sourceWallId??null,recessEnd:item.recessEnd??null,recessPart:item.recessPart??null,recessField:item.recessField??null};
}

// Fit projected physical bounds into the unobscured CSS-pixel region. The
// offset moves only camera/target; source vertices and quantities never change.
export function viewerViewportFit({width,height,usableViewport=null,halfWidth,halfHeight,padding=1.23}) {
  const w=Math.max(1,width),h=Math.max(1,height),left=Math.max(0,Math.min(w-1,usableViewport?.left??0)),top=Math.max(0,Math.min(h-1,usableViewport?.top??0));
  const viewport={left,top,width:Math.max(1,Math.min(w-left,usableViewport?.width??w)),height:Math.max(1,Math.min(h-top,usableViewport?.height??h))};
  const frustumHeight=Math.max(halfHeight*2*h/viewport.height,halfWidth*2*h/viewport.width,48)*padding,worldPerPixel=frustumHeight/h;
  return {viewport,frustumHeight,targetOffset:[-(viewport.left+viewport.width/2-w/2)*worldPerPixel,(viewport.top+viewport.height/2-h/2)*worldPerPixel]};
}
export function viewerMaterialColor(part, {selectedId = null, selectedSupportAssemblyId = null, highlightedSupportAssemblyIds = [], selectedExteriorSegmentId = null, infeasible = false, cap = false} = {}) {
  if (viewerPartSelected(part, selectedId, selectedSupportAssemblyId, highlightedSupportAssemblyIds, selectedExteriorSegmentId)) return 0xe5a571;
  if (infeasible) return 0xd5806c;
  // The owner's exterior look (builder-look-parts.mjs) names its own colour; a pattern tints it.
  if (part.lookColor !== undefined) return part.lookColor;
  if (part.material === 'drywall' || part.finish === 'painted') return cap ? 0xd6d0c2 : 0xeeeae1;
  if (part.material === 'steel') return 0x4f555b;
  // Timber sections retain their material identity on a cut face too. A low roof over an open top reads as roof.
  if (!cap && part.application === 'balcony' && part.regionId?.startsWith('low-roof')) return COLORS.roof;
  return TIMBER_COLORS[part.material] ?? (cap ? 0xd9ae6f : COLORS[part.application] ?? COLORS.wall);
}

export function viewerWallHandleSpecs(model,{exterior=true,interior=true}={}) {
 if(!model?.state)return [];
 const s=model.state,stories=model.stories??[],specs=[];
 if(exterior)enclosureEdges(s).forEach((edge,index)=>{
  const normal=edge.inwardNormal,perpendicularAxis=Math.abs(normal[0])>.5?'x':'y',coordinate=perpendicularAxis==='x'?0:1;
  specs.push({key:`exterior:${edge.id}:${index}`,kind:'exterior_wall',segmentId:edge.id,index:edge.index??index,length:edge.length,position:edge.position??edge.start[coordinate],perpendicularAxis,
   axis:[normal[0],normal[1],0],p:[(edge.start[0]+edge.end[0])/2,(edge.start[1]+edge.end[1])/2,(stories[0]?.baseZ??0)+(s.storyHeights?.[0]??108)/2],label:`Wall ${index+1}`});
 });
 if(interior)(s.supportLayout?.assemblies??[]).filter(a=>a.kind==='bearing_wall').forEach((assembly,index)=>{
  const owner=assembly.supportedFloor==='roof'?s.storyHeights.length-1:assembly.supportedFloor-2,story=stories[owner],alongX=assembly.axis==='length',along=(assembly.start+assembly.end)/2;
  specs.push({key:`interior:${assembly.id}`,kind:'interior_wall',assemblyId:assembly.id,position:assembly.position,perpendicularAxis:alongX?'y':'x',axis:alongX?[0,1,0]:[1,0,0],
   p:alongX?[along,assembly.position,(story?.baseZ??0)+(s.storyHeights[owner]??108)/2]:[assembly.position,along,(story?.baseZ??0)+(s.storyHeights[owner]??108)/2],
   label:`Support ${index+1}`,application:'bearing_wall',storyIndex:owner,ownerStoryIndex:owner,supportedFloor:assembly.supportedFloor});
 });
 return specs;
}

// Canonical footprints rebase to zero when a low-coordinate wall moves. Keep
// that coordinate change in the camera while a gesture follows the cursor.
export function viewerWallGestureRebase(spec,payload,state) {
 if(spec?.kind!=='exterior_wall'||!state||!Number.isFinite(payload?.offsetIn))return [0,0,0];
 const edge=enclosureEdges(state).find(e=>e.id===spec.segmentId);
 if(!edge)return [0,0,0];
 const coordinate=spec.perpendicularAxis==='x'?0:1,rebase=[0,0,0];
 rebase[coordinate]=spec.position+payload.offsetIn*spec.axis[coordinate]-edge.position;
 return rebase;
}

export function viewerSelectedWallHandleSize({baseRadius,frustumHeight,zoom,canvasHeight}) {
 const worldPerCssPixel=frustumHeight/zoom/Math.max(1,canvasHeight);
 const markerRadiusCss=Math.max(10,Math.min(14,baseRadius/worldPerCssPixel));
 const labelWidthCss=Math.max(72,Math.min(96,baseRadius*4.6/worldPerCssPixel));
 return {worldPerCssPixel,markerRadiusCss,labelWidthCss,labelHeightCss:labelWidthCss/2,
  markerRadius:markerRadiusCss*worldPerCssPixel,labelWidth:labelWidthCss*worldPerCssPixel,labelHeight:labelWidthCss/2*worldPerCssPixel};
}

export function viewerExteriorSegmentMetadata(part,state) {
 if(part.application!=='wall'||!state)return {};
 const vertices=part.vertices??[...(part.polygon??[]),...(part.polygon??[]).map(p=>p.map((v,i)=>v+(part.extrusion?.[i]??0)))];
 const t={TL300S:4.125,TL500S:6.875,TL700S:9.625}[state.wallPly],edges=enclosureEdges(state);
 let edge=part.exteriorSegmentId?edges.find(e=>e.id===part.exteriorSegmentId&&e.index===part.exteriorSegmentIndex)??edges.find(e=>e.id===part.exteriorSegmentId):null;
 // Legacy returns retain their original corner ownership and do not carry the
 // custom segment fields. Their physical region identity supplies exact lineage
 // even where the old return prism extends beyond the composed boundary edge.
 const legacyReturn=!state.footprint&&/^story-\d+-return-(front|back)-(low|high)$/.exec(part.regionId??'');
 if(!edge&&legacyReturn)edge=edges.find(e=>e.recessEnd===legacyReturn[1]&&e.recessPart==='return'&&e.recessField===(legacyReturn[2]==='low'?'segment.start':'segment.width'));
 if(!edge&&vertices.length&&t){
  edge=edges.find(e=>{
   const tangent=e.end.map((v,i)=>(v-e.start[i])/e.length),distances=vertices.map(p=>(p[0]-e.start[0])*e.inwardNormal[0]+(p[1]-e.start[1])*e.inwardNormal[1]),stations=vertices.map(p=>(p[0]-e.start[0])*tangent[0]+(p[1]-e.start[1])*tangent[1]);
   return Math.abs(Math.min(...distances))<1e-6&&Math.max(...distances)<=t+1e-6&&Math.min(...stations)>=-1e-6&&Math.max(...stations)<=e.length+1e-6&&Math.max(...stations)-Math.min(...stations)>1e-6;
  });
 }
 if(!edge)return {};
 return {exteriorSegmentId:edge.id,exteriorSegmentIndex:edge.index??edges.indexOf(edge),exteriorSegmentLengthIn:edge.length,exteriorSegmentStart:[...edge.start],exteriorSegmentEnd:[...edge.end],exteriorSegmentAxis:edge.axis,exteriorSegmentPosition:edge.position,exteriorSegmentPerpendicularAxis:edge.perpendicularAxis,exteriorSegmentInwardNormal:[...edge.inwardNormal],exteriorSegmentOutwardNormal:edge.outwardNormal?[...edge.outwardNormal]:edge.inwardNormal.map(v=>-v),editableFootprintWallId:edge.editableFootprintWallId??null,sourceWallId:edge.sourceWallId??null,recessEnd:edge.recessEnd??null,recessPart:edge.recessPart??null,recessField:edge.recessField??null,...Object.fromEntries(Object.entries(part).filter(([key])=>key.startsWith('exteriorSegment')||['editableFootprintWallId','sourceWallId','recessEnd','recessPart','recessField'].includes(key)))};
}
export function viewerSupportOverlays(model) {
  return (model?.supports?.keepOpenZones || []).map(zone => {
    const z = zone.baseZ ?? model.stories?.[zone.storyIndex ?? zone.story - 1]?.baseZ ?? 0;
    const points = zone.polygon?.map(p => [...p]) || [[zone.x,zone.y,z],[zone.x+zone.width,zone.y,z],[zone.x+zone.width,zone.y+zone.depth,z],[zone.x,zone.y+zone.depth,z]];
    return {...zone,application:'keep_open',storyIndex:zone.storyIndex ?? zone.story - 1,points,outlineOnly:true,closed:true,volumeIn3:null,hardwareCount:null,status:'conceptual'};
  });
}
export function viewerSupportDisplayOffset(part, parts, bounds) {
  if (!SUPPORT_APPLICATIONS.has(part.application)) return null;
  const assemblyId = part.supportAssemblyId || part.assemblyId;
  const assembly = assemblyId ? parts.filter(p => (p.supportAssemblyId || p.assemblyId) === assemblyId && SUPPORT_APPLICATIONS.has(p.application)) : [part];
  const points = assembly.flatMap(p => p.vertices || []);
  if (!points.length || !bounds) return [0,0,0];
  const center = bounds.min.map((v,i) => (v + bounds.max[i]) / 2);
  const assemblyCenter = [0,1,2].map(i => (Math.min(...points.map(p => p[i])) + Math.max(...points.map(p => p[i]))) / 2);
  // All pieces of one support assembly move together in the exploded display.
  return assemblyCenter.map((v,i) => (v-center[i]) * (i === 2 ? .03 : .2));
}
const vector = a => new THREE.Vector3(...a);
// Identity of a part's displayed shape: the same piece with the same vertices and triangles keeps its mesh.
export function viewerGeometryKey(part) {
  let key = (part.pieceId || part.id) + '|' + part.application + '|' + (part.material ?? '') + '|' + (part.lookTexture ?? '') + '|';
  for (const v of part.vertices) key += v[0].toFixed(3) + ',' + v[1].toFixed(3) + ',' + v[2].toFixed(3) + ';';
  return key + '|' + part.triangles.map(t => t.join(',')).join(';');
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

function disposeGroup(group) {
  group.traverse(object => {
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material?.userData?.shared) continue;
      material?.map?.dispose();
      material?.dispose();
    }
  });
  group.clear();
}

function indexedGeometry(part) {
  if (part.lookTexture && part.lookTile) return lookGeometry(part, part.lookTile);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.vertices.flat(), 3));
  geometry.setIndex(part.triangles.flat());
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Intersect the same indexed solid with an x plane. The cap is display geometry;
// it neither changes quantities nor substitutes an unmachined panel envelope.
export function sectionCap(part, planeX) {
  const epsilon = 1e-6;
  const minX = Math.min(...part.vertices.map(p => p[0])), maxX = Math.max(...part.vertices.map(p => p[0]));
  if (planeX <= minX + epsilon || planeX >= maxX - epsilon) return null;
  // Neighbor-cell welding avoids splitting a contour when roundoff straddles
  // an exact half-micron rounding boundary on two adjacent triangles.
  const welded = new Map(), buckets = new Map();
  function sectionKey(p) {
    const y = Math.floor(p[1] / epsilon), z = Math.floor(p[2] / epsilon);
    for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const key of buckets.get(`${y + dy},${z + dz}`) || []) {
        const q = welded.get(key);
        if (Math.hypot(p[1] - q[1], p[2] - q[2]) <= epsilon) return key;
      }
    }
    const key = `v${welded.size}`, cell = `${y},${z}`;
    welded.set(key, p);
    if (!buckets.has(cell)) buckets.set(cell, []);
    buckets.get(cell).push(key);
    return key;
  }
  const segments = new Map();
  for (const triangle of part.triangles) {
    const points = triangle.map(i => part.vertices[i]);
    const intersections = new Map();
    for (let i = 0; i < 3; i++) {
      const a = points[i], b = points[(i + 1) % 3];
      const da = a[0] - planeX, db = b[0] - planeX;
      if (Math.abs(da) <= epsilon) {
        const p = [planeX, a[1], a[2]], key = sectionKey(p);
        intersections.set(key, welded.get(key));
      }
      if (da * db < -epsilon * epsilon) {
        const t = da / (da - db);
        const p = [planeX, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        const key = sectionKey(p); intersections.set(key, welded.get(key));
      }
    }
    const found = [...intersections.values()];
    if (found.length !== 2 || sectionKey(found[0]) === sectionKey(found[1])) continue;
    const keys = found.map(sectionKey).sort();
    const key = keys.join('|');
    // A coplanar/shared triangle edge occurs twice and is not a cut boundary.
    if (segments.has(key)) segments.delete(key); else segments.set(key, found);
  }
  const neighbors = new Map(), points = new Map();
  for (const segment of segments.values()) {
    const [a, b] = segment.map(sectionKey);
    points.set(a, segment[0]); points.set(b, segment[1]);
    if (!neighbors.has(a)) neighbors.set(a, new Set());
    if (!neighbors.has(b)) neighbors.set(b, new Set());
    neighbors.get(a).add(b); neighbors.get(b).add(a);
  }
  const loops = [];
  while (neighbors.size) {
    const start = neighbors.keys().next().value;
    let current = start, previous = null, loop = [], closed = false;
    for (let guard = 0; guard <= points.size + 1; guard++) {
      loop.push(points.get(current));
      const next = [...(neighbors.get(current) || [])].find(key => key !== previous);
      if (!next) break;
      neighbors.get(current)?.delete(next); neighbors.get(next)?.delete(current);
      if (!neighbors.get(current)?.size) neighbors.delete(current);
      if (!neighbors.get(next)?.size) neighbors.delete(next);
      previous = current; current = next;
      if (current === start) { closed = true; break; }
    }
    // Remove a dangling contour safely rather than loop forever on bad input.
    if (!closed) for (const p of loop) neighbors.delete(sectionKey(p));
    if (closed && loop.length >= 3) loops.push(loop.map(p => new THREE.Vector2(p[1], p[2])));
  }
  const contains = (p, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  const sorted = loops.map(loop => ({loop, area:Math.abs(THREE.ShapeUtils.area(loop))}))
    .filter(x => x.area > epsilon).sort((a, b) => b.area - a.area);
  const rings = [];
  for (const item of sorted) {
    const containers = rings.filter(r => contains(item.loop[0], r.loop));
    item.depth = containers.length;
    if (item.depth % 2) {
      const parent = containers.filter(r => r.depth === item.depth - 1).at(-1);
      parent?.holes.push(item.loop);
    }
    item.holes = []; rings.push(item);
  }
  const positions = [];
  for (const ring of rings.filter(r => r.depth % 2 === 0)) {
    const contour = [...ring.loop], holes = ring.holes.map(h => [...h]);
    const all = [...contour, ...holes.flat()];
    for (const triangle of THREE.ShapeUtils.triangulateShape(contour, holes)) {
      const p = triangle.map(i => all[i]);
      if ((p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x) < 0) [p[1], p[2]] = [p[2], p[1]];
      p.forEach(a => positions.push(planeX, a.x, a.y));
    }
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

let frontTextureCache = null;
function frontTexture() {
  if (frontTextureCache) return frontTextureCache;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2f5a44'; ctx.beginPath(); ctx.roundRect(8, 24, 240, 80, 40); ctx.fill();
  ctx.fillStyle = '#f8f6df'; ctx.font = '700 46px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('FRONT', 128, 66);
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
  return frontTextureCache = texture;
}
function labelTexture(text) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fbfaf4'; ctx.beginPath(); ctx.roundRect(2, 2, 124, 60, 16); ctx.fill();
  ctx.strokeStyle = '#be663d'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#633e2a'; ctx.font = '600 27px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.min(27,106/Math.max(1,text.length*.6))}px system-ui`;ctx.fillText(text, 64, 33);
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export async function createViewer(canvas, {onSelect, onDimensionChange, onExteriorWallChange, onInteriorWallChange, onError, onViewChange} = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:false, powerPreference:'high-performance'});
  } catch (error) {
    onError?.(new Error('This browser could not start the 3D viewer. Numeric editing and takeoff remain available.', {cause:error}));
    throw error;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.localClippingEnabled = true;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#edf0e9');
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10000);
  camera.up.set(0, 0, 1); camera.position.set(-500, -600, 450);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false; controls.screenSpacePanning = true;
  controls.minZoom = .08; controls.maxZoom = 24;
  controls.minPolarAngle = .003; controls.maxPolarAngle = Math.PI - .003;
  controls.zoomSpeed = .85; controls.rotateSpeed = .7; controls.panSpeed = .8; controls.zoomToCursor = true;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x988773, 2.1); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff6e8, 2.8); key.position.set(-350, -500, 900); scene.add(key);
  const fill = new THREE.DirectionalLight(0xc6d7df, 1.3); fill.position.set(500, 250, 500); scene.add(fill);
  const partsGroup = new THREE.Group(), capsGroup = new THREE.Group(), seamsGroup = new THREE.Group();
  const handlesGroup = new THREE.Group(), groundGroup = new THREE.Group(), annotationGroup = new THREE.Group();
  const decorGroup = new THREE.Group();
  scene.add(partsGroup, capsGroup, seamsGroup, handlesGroup, groundGroup, annotationGroup, decorGroup);
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  // Horizontal plan cut: keeps geometry below options.planCut so interior rooms read like a floor plan.
  const planPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  const planCutActive = () => Number.isFinite(options.planCut);
  const clipPlanes = (cap = false) => [...(!cap && options.section !== false ? [sectionPlane] : []), ...(planCutActive() ? [planPlane] : [])];
  const belowPlanCut = hit => !planCutActive() || hit.point.z <= options.planCut + 1e-3;
  let model = null, solidResult = null, partItems = [], selectable = [], outlines = [], handles = [], annotationSelectable = [];
  let options = {decorations:true, showProblems:true, seams:true, splines:true, roofVisible:true, floorMode:'all', exploded:false, section:false, planCut:null, selectedId:null, selectedSupportAssemblyId:null,selectedKeepOpenZoneId:null,selectedExteriorSegmentId:null,highlightedSupportAssemblyIds:[], floorLevel:null};
  let mode = 'orbit', preset = 'iso', width = 1, height = 1, frustumHeight = 500, usableViewport = null;
  let fitBounds = new THREE.Box3(), physicalBounds = new THREE.Box3(), disposed = false;
  let visiblePhysicalBounds = new THREE.Box3(), visiblePieceIds = new Set(), visibleSeamIds = new Set(), visibleSplineIds = new Set();
  let pointerDown = null, handleDrag = null, updateFrame = 0, pendingPatch = null;
  let pendingWallChange = null;
  let suppressSelectionCallbacks = 0;
  const cleanup = [];
  canvas.style.touchAction = 'none';
  if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
  if (!canvas.hasAttribute('aria-label')) canvas.setAttribute('aria-label', '3D shell model. Drag to orbit, right drag to pan, wheel to zoom. Arrow keys move the camera; F fits the model.');

  // Declared before render(): the viewer renders during start-up, before the functions that use these.
  let batchDepth = 0, batchDisplay = false, batchFit = false, batchRender = false;
  const sharedMaterials = new Map();
  function render() {
    if (batchDepth) { batchRender = true; return; }
    if (disposed) return;
    camera.updateMatrixWorld();
    updateHandleDisplaySizes();
    renderer.render(scene, camera);
    onViewChange?.({preset,zoom:camera.zoom});
  }
  controls.addEventListener('change', () => { preset = 'custom'; render(); });

  function updateProjection() {
    const aspect = width / height;
    camera.left = -frustumHeight * aspect / 2; camera.right = frustumHeight * aspect / 2;
    camera.top = frustumHeight / 2; camera.bottom = -frustumHeight / 2;
    camera.updateProjectionMatrix();
  }
  function resize() {
    if (disposed) return;
    const rect = canvas.getBoundingClientRect(); width = Math.max(1, rect.width); height = Math.max(1, rect.height);
    renderer.setSize(width, height, false);
    if (model && !fitBounds.isEmpty()) {
      const zoom = camera.zoom; fit(); camera.zoom = zoom; updateProjection();
    } else updateProjection();
    render();
  }
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(canvas);

  // Scenery, handle, line and cap materials are shared and kept for the viewer's life. Disposing the last material of a
  // shader variant makes WebGL recompile it on the next frame, which was most of a live preview's redraw.
  function shared(Type, params) {
    const planes = params.clippingPlanes;
    const key = Type.name + JSON.stringify(params, (k, v) => k === 'clippingPlanes' ? undefined : k === 'map' ? (v?.uuid ?? null) : v) + (planes?.length ?? 0);
    let material = sharedMaterials.get(key);
    if (!material) { material = new Type(params); material.userData.shared = true; sharedMaterials.set(key, material); }
    if (planes) material.clippingPlanes = planes;
    return material;
  }
  function partColor(part, cap = false) {
    // Homeowner views never tint parts red: construction is solved in the background.
    const infeasible = options.showProblems !== false && model?.bad?.includes(part.pieceId);
    return viewerMaterialColor(part, {selectedId:options.selectedId,selectedSupportAssemblyId:options.selectedSupportAssemblyId,highlightedSupportAssemblyIds:options.highlightedSupportAssemblyIds,selectedExteriorSegmentId:options.selectedExteriorSegmentId, infeasible, cap});
  }
  function capMaterial(part) {
    return shared(THREE.MeshStandardMaterial, {color:partColor(part, true), roughness:.86, metalness:0, flatShading:true, side:THREE.FrontSide, polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1, clippingPlanes:clipPlanes(true)});
  }
  function materialFor(part, cap = false) {
    return new THREE.MeshStandardMaterial({
      color:partColor(part, cap),
      roughness:part.lookTexture ? lookRoughness(part.lookTexture) : .86, metalness:0, flatShading:true, side:THREE.FrontSide,
      polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1,
      clippingPlanes:clipPlanes(cap),
      ...(!cap && part.lookTexture ? {map:lookTexture(part.lookTexture)} : {})
    });
  }
  function applySelection() {
    // Colours change in place: a new material per part on every update made each redraw slow.
    for (const item of partItems) {
      item.mesh.material.color.set(partColor(item.part));
      item.edge.material.color.set(viewerPartSelected(item.part, options.selectedId, options.selectedSupportAssemblyId, options.highlightedSupportAssemblyIds, options.selectedExteriorSegmentId) ? 0x914c25 : 0x546257);
    }
    for (const cap of capsGroup.children) {
      if (!cap.isMesh) continue;
      cap.material = capMaterial(cap.userData.part);
    }
  }
  function displayOffset(part) {
    if (!options.exploded || physicalBounds.isEmpty()) return new THREE.Vector3();
    const supportOffset = viewerSupportDisplayOffset(part, solidResult.parts, {min:physicalBounds.min.toArray(),max:physicalBounds.max.toArray()});
    if (supportOffset) return vector(supportOffset);
    const center = physicalBounds.getCenter(new THREE.Vector3()), size = physicalBounds.getSize(new THREE.Vector3());
    const centroid = part.vertices.reduce((v, p) => v.add(vector(p)), new THREE.Vector3()).divideScalar(part.vertices.length);
    if (part.application === 'spline') {
      const parents = part.participantIds?.map(id => solidResult.parts.find(p => p.pieceId === id)).filter(Boolean) || [];
      if (parents.length) return parents.reduce((v, p) => v.add(displayOffset(p)), new THREE.Vector3()).divideScalar(parents.length);
    }
    const delta = centroid.clone().sub(center), max = Math.max(size.x, size.y, size.z, 48);
    if (part.application === 'roof') return delta.multiplyScalar(.12).add(new THREE.Vector3(0, 0, max * .16));
    if (part.application === 'floor' || part.application === 'balcony') return new THREE.Vector3(0, 0, (centroid.z - center.z) * .18 + max * .055);
    if (part.application === 'gable') return new THREE.Vector3(delta.x * .2, delta.y * .2, max * .07);
    return new THREE.Vector3(delta.x * .2, delta.y * .2, (centroid.z - center.z) * .03);
  }
  function outlineOffset(outline) {
    const parents = outline.participantIds?.map(id => partItems.find(item => item.part.pieceId === id)).filter(Boolean) || [];
    return parents.length ? parents.reduce((v, item) => v.add(item.group.position), new THREE.Vector3()).divideScalar(parents.length) : new THREE.Vector3();
  }
  const participantIds = item => (item.participantIds || item.participants || []).map(p => typeof p === 'string' ? p : p.pieceId || p.panelId || p.id).filter(Boolean);
  function storyCount() {
    const count = model?.state?.storyHeights?.length || model?.stories?.length;
    if (Number.isInteger(count) && count > 0) return count;
    return Math.max(1, ...(model?.pieces || []).filter(p => ['wall','gable'].includes(p.application)).map(p => (p.storyIndex ?? 0) + 1));
  }
  function normalizeFloorLevel({clampToModel = false} = {}) {
    if (!['all','only','through','builder'].includes(options.floorMode)) options.floorMode = 'all';
    if (options.floorMode === 'all') { options.floorLevel = null; return; }
    const count = model ? storyCount() : null;
    if (options.floorMode === 'builder') {
      options.floorLevel = Math.max(1,Math.min(count??Infinity,Number.isInteger(options.floorLevel)?options.floorLevel:1));
      return;
    }
    if (options.floorMode === 'through') {
      options.floorLevel = Number.isInteger(options.floorLevel) ? Math.max(-1, options.floorLevel) : -1;
      if (count !== null) options.floorLevel = Math.min(options.floorLevel, count - 2);
      return;
    }
    if (!Number.isInteger(options.floorLevel) || options.floorLevel < 0 || count === 1) {
      options.floorMode = 'all'; options.floorLevel = null; return;
    }
    if (count !== null && options.floorLevel > count - 2) {
      if (clampToModel) options.floorLevel = count - 2;
      else { options.floorMode = 'all'; options.floorLevel = null; return; }
    }
    if (model && !model.pieces.some(p => ['floor','balcony'].includes(p.application) && p.storyIndex === options.floorLevel)) {
      options.floorMode = 'all'; options.floorLevel = null;
    }
  }
  const ownerFloorNumber = viewerOwnerFloorNumber;
  const pieceVisible = piece => viewerPieceVisible(piece, options);
  const viewerOutlines = () => [...(solidResult?.outlines || []), ...viewerSupportOverlays(model)];
  function relatedVisible(item) {
    const ids = participantIds(item);
    if (ids.length) return ids.every(id => visiblePieceIds.has(id));
    if (visibleSplineIds.has(item.id) || visibleSeamIds.has(item.jointId)) return true;
    if (item.application === 'keep_open') return pieceVisible(item);
    if (item.application === 'guard') {
      if(options.floorMode==='builder')return pieceVisible(item);
      if (options.floorMode === 'all') return true;
      if (options.floorMode === 'only') return item.storyIndex === options.floorLevel;
      const floor = ownerFloorNumber(item);
      return floor !== null && floor <= options.floorLevel + 2;
    }
    return options.floorMode === 'all' && options.roofVisible;
  }
  function outlineVisible(outline) {
    return (options.splines || outline.application !== 'spline') && relatedVisible(outline);
  }
  function updateVisibility() {
    visiblePieceIds = new Set([...(model?.pieces || []), ...(model?.supports?.members || [])].filter(pieceVisible).map(p => p.id));
    visibleSeamIds = new Set(); visibleSplineIds = new Set();
    for (const seam of model?.seams || []) {
      const ids = participantIds(seam);
      if (ids.length && ids.every(id => visiblePieceIds.has(id))) {
        visibleSeamIds.add(seam.id); if (seam.splineSpec) visibleSplineIds.add(seam.splineSpec.id);
      }
    }
    visiblePhysicalBounds.makeEmpty();
    for (const item of partItems) {
      item.visible = item.part.application === 'spline' ? options.splines && relatedVisible(item.part) : pieceVisible(item.piece || item.part);
      item.group.visible = item.visible;
      if (item.visible) visiblePhysicalBounds.union(item.mesh.geometry.boundingBox);
    }
    for (const outline of viewerOutlines()) if (outline.application !== 'keep_open' && outlineVisible(outline)) {
      for (const p of outline.points || outline.polygon || []) visiblePhysicalBounds.expandByPoint(vector(p));
    }
    groundGroup.visible = options.floorMode !== 'only';
    decorGroup.visible = options.decorations !== false && options.floorMode === 'all';
    updateHandleVisibility();
    canvas.style.cursor = mode === 'edit' && options.floorMode !== 'only' ? 'crosshair' : 'grab';
  }
  function rebuildCaps() {
    disposeGroup(capsGroup);
    // Decoration from the exterior look (railings, trim) is never picked; cladding and roofing pick their panel.
    selectable = partItems.filter(item => item.visible && !item.part.noPick).map(item => item.mesh);
    // Inside faces of plan-cut solids are what the user sees as the cut fill, so they pick the same part.
    if (planCutActive()) selectable.push(...partItems.filter(item => item.visible && item.back && !item.part.noPick).map(item => item.back));
    if (options.section === false) return;
    for (const item of partItems) {
      if (!item.visible || item.part.lookLayer) continue;
      const localX = sectionPlane.constant - item.group.position.x;
      const geometry = sectionCap(item.part, localX);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, capMaterial(item.part));
      mesh.position.copy(item.group.position); mesh.userData = {ownerId:item.part.pieceId || item.part.id, part:item.part, cap:true};
      capsGroup.add(mesh); selectable.push(mesh);
      if (options.seams) {
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 15), shared(THREE.LineBasicMaterial, {color:0x8e7047, depthTest:true}));
        edge.position.copy(mesh.position); capsGroup.add(edge);
      }
    }
  }
  function rebuildSeams() {
    disposeGroup(seamsGroup); outlines = [];
    const clippingPlanes = clipPlanes();
    if (options.seams) for (const seam of model?.seams || []) {
      if (!visibleSeamIds.has(seam.id)) continue;
      const points = seam.points || [];
      if (points.length < 2) continue;
      const geometry = new THREE.BufferGeometry().setFromPoints(points.map(vector));
      const line = new THREE.Line(geometry, shared(THREE.LineBasicMaterial, {color:options.selectedId===seam.id?0xe1743f:0x687468, depthTest:true, depthWrite:false, clippingPlanes}));
      if (options.exploded) line.position.copy(outlineOffset({participantIds:seam.participants?.map(p => typeof p === 'string' ? p : p.pieceId || p.id)}));
      const owner=model.pieces.find(piece=>participantIds(seam).includes(piece.id));
      line.userData = {seamId:seam.id,ownerId:seam.id,part:{...seam,application:'joint',floorLevel:owner?.floorLevel??viewerOwnerFloorNumber(owner)??(owner?.application==='roof'?storyCount():null)}}; seamsGroup.add(line);
    }
    for (const outline of viewerOutlines()) {
      if (!outlineVisible(outline)) continue;
      const points = outline.points || outline.polygon;
      if (!points?.length) continue;
      const geometry = new THREE.BufferGeometry().setFromPoints(points.map(vector));
      const OutlineLine = outline.application === 'guard' || outline.closed === false || points.length < 3 ? THREE.Line : THREE.LineLoop;
      const line = new OutlineLine(geometry, shared(THREE.LineDashedMaterial, {color:outline.id === (outline.application === 'keep_open' ? options.selectedKeepOpenZoneId : options.selectedId) ? 0x914c25 : outline.application === 'keep_open' ? 0x438d9c : outline.application === 'guard' ? 0x6c4d75 : 0xb56535, dashSize:4, gapSize:2.5, depthTest:true, depthWrite:false, clippingPlanes}));
      line.computeLineDistances(); line.position.copy(outlineOffset(outline));
      line.userData = {ownerId:outline.id, outline, unresolved:outline.application !== 'keep_open', displayOnly:outline.application === 'keep_open'}; seamsGroup.add(line); outlines.push(line);
    }
  }
  // batch(fn): the display update (and any fit) that fn triggers runs once, after fn, instead of after every step.
  // A live preview sets the model, view options and selection in one go; each used to redraw the whole scene.
  function batch(fn) {
    if (!model) { fn(); return; }
    batchDepth++;
    try { fn(); }
    finally {
      batchDepth--;
      if (!batchDepth) {
        const display = batchDisplay, refit = batchFit, draw = batchRender; batchDisplay = batchFit = batchRender = false;
        if (display) updateDisplay(); if (refit) fit(); if (draw && !display && !refit) render();
      }
    }
  }
  function updateDisplay() {
    if (batchDepth) { batchDisplay = true; return; }
    updateVisibility();
    fitBounds.makeEmpty();
    for (const item of partItems) {
      item.group.position.copy(displayOffset(item.part));
      // Re-checking a material's shader is only needed when its number of clipping planes changes.
      const planes = clipPlanes();
      for (const material of [item.mesh.material, item.edge.material]) {
        if ((material.clippingPlanes?.length ?? 0) !== planes.length) material.needsUpdate = true;
        material.clippingPlanes = planes;
      }
      item.edge.visible = options.seams;
      // Back faces exposed by the plan cut render as a flat solid fill, reading as cut wall material.
      // Thin display-only layers (drywall faces) get no cut fill: their own back face would show through them.
      if (planCutActive() && !item.back && !item.part.displayOnly) { item.back = new THREE.Mesh(item.mesh.geometry, new THREE.MeshBasicMaterial({color:0x8f7550, side:THREE.BackSide, clippingPlanes:[planPlane]})); item.back.userData = {...item.mesh.userData, planCutFill:true}; item.group.add(item.back); }
      if (item.back) item.back.visible = planCutActive();
      if (item.visible) fitBounds.union(item.mesh.geometry.boundingBox.clone().translate(item.group.position));
    }
    planPlane.constant = planCutActive() ? options.planCut : 0;
    const sectionFraction = options.section === true ? .5 : clamp(Number(options.section), 0, 1);
    sectionPlane.constant = visiblePhysicalBounds.isEmpty() ? 0 : visiblePhysicalBounds.min.x + visiblePhysicalBounds.getSize(new THREE.Vector3()).x * sectionFraction;
    rebuildCaps(); rebuildSeams();
    const visibleItems = partItems.filter(item => item.visible);
    const visibleIds = new Set([...visibleItems.map(item => item.part.pieceId || item.part.id),...visibleSeamIds, ...outlines.filter(line => !line.userData.displayOnly).map(line => line.userData.ownerId)]);
    const visibleAssemblyIds = new Set(visibleItems.flatMap(item => [item.part.supportAssemblyId,item.part.assemblyId].filter(Boolean)));
    const partSelectionCleared = options.selectedId !== null && !visibleIds.has(options.selectedId);
    const assemblySelectionCleared = options.selectedSupportAssemblyId !== null && !visibleAssemblyIds.has(options.selectedSupportAssemblyId);
    const visibleZoneIds = new Set(outlines.filter(line => line.userData.displayOnly).map(line => line.userData.ownerId));
    const zoneSelectionCleared = options.selectedKeepOpenZoneId !== null && !visibleZoneIds.has(options.selectedKeepOpenZoneId);
    const visibleExteriorIds=new Set(visibleItems.map(item=>item.part.exteriorSegmentId).filter(Boolean));
    const exteriorSelectionCleared=options.selectedExteriorSegmentId!==null&&!visibleExteriorIds.has(options.selectedExteriorSegmentId);
    const selectionCleared = partSelectionCleared || assemblySelectionCleared || zoneSelectionCleared || exteriorSelectionCleared;
    if (partSelectionCleared) options.selectedId = null;
    if (assemblySelectionCleared) options.selectedSupportAssemblyId = null;
    if (zoneSelectionCleared) options.selectedKeepOpenZoneId = null;
    if (exteriorSelectionCleared) options.selectedExteriorSegmentId = null;
    applySelection();
    updateHandleVisibility();
    for (const line of outlines) for (const p of line.userData.outline.points || line.userData.outline.polygon || []) fitBounds.expandByPoint(vector(p).add(line.position));
    scene.updateMatrixWorld(true); render();
    if (selectionCleared && !suppressSelectionCallbacks) onSelect?.(null);
  }
  function rebuildGround() {
    disposeGroup(groundGroup);
    if (physicalBounds.isEmpty()) return;
    const size = physicalBounds.getSize(new THREE.Vector3()), center = physicalBounds.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.y, 96) * 1.6, groundZ = Math.min(0, physicalBounds.min.z) - .75;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(span, span), shared(THREE.MeshStandardMaterial, {color:0xdde4d7, roughness:1, side:THREE.DoubleSide}));
    ground.position.set(center.x, center.y, groundZ); groundGroup.add(ground);
    const grid = new THREE.GridHelper(span, Math.max(8, Math.min(32, Math.round(span / 48))), 0xb7c3b3, 0xc9d3c4);
    grid.rotation.x = Math.PI / 2; grid.position.set(center.x, center.y, groundZ + .05);
    grid.material.transparent = true; grid.material.opacity = .48; groundGroup.add(grid);
    rebuildDecorations(groundZ);
  }
  // House-reading cues for the whole-house view: a path and label at the front, and a band at each upper floor line.
  function rebuildDecorations(groundZ) {
    disposeGroup(decorGroup);
    const s = model?.state; if (!s) return;
    let outline; try { outline = effectiveEnclosure(s); } catch { return; }
    const u = s.ridge === 'width' ? 1 : 0, v = 1 - u, vMax = v === 0 ? s.length : s.width;
    const at = (uu, vv, z) => { const p = [0, 0, z]; p[u] = uu; p[v] = vv; return new THREE.Vector3(...p); };
    const walkLength = Math.max(72, Math.min(144, vMax * .5)), walkWidth = 40, mid = vMax / 2;
    const path = new THREE.BufferGeometry().setFromPoints([at(-walkLength, mid - walkWidth / 2, groundZ + .2), at(0, mid - walkWidth / 2, groundZ + .2), at(0, mid + walkWidth / 2, groundZ + .2), at(-walkLength, mid + walkWidth / 2, groundZ + .2)]);
    path.setIndex([0, 1, 2, 0, 2, 3]); path.computeVertexNormals();
    const walk = new THREE.Mesh(path, shared(THREE.MeshStandardMaterial, {color:0xd8cfbd, roughness:1, side:THREE.DoubleSide}));
    walk.userData.decoration = 'front-path'; decorGroup.add(walk);
    const label = new THREE.Sprite(shared(THREE.SpriteMaterial, {map:frontTexture(), depthTest:false, transparent:true}));
    const scale = Math.max(36, Math.min(64, vMax * .16)); label.scale.set(scale, scale / 2, 1);
    label.position.copy(at(-walkLength - scale * .45, mid, groundZ + 2)); label.userData.decoration = 'front-label'; label.renderOrder = 5; decorGroup.add(label);
    const ring = outline.map(p => new THREE.Vector2(p[0], p[1]));
    for (const story of (model.stories || []).filter(st => Number.isFinite(st.floorTopZ) && Number.isFinite(st.clearTopZ))) {
      const level = story.index + 2, zs = [story.clearTopZ, story.floorTopZ];
      const z0 = Math.min(...zs), z1 = Math.max(...zs) + .01, positions = [];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], d = b.clone().sub(a), n = new THREE.Vector2(d.y, -d.x).normalize().multiplyScalar(.6);
        const a2 = a.clone().add(n), b2 = b.clone().add(n);
        positions.push(a2.x, a2.y, z0, b2.x, b2.y, z0, b2.x, b2.y, z1, a2.x, a2.y, z0, b2.x, b2.y, z1, a2.x, a2.y, z1);
      }
      const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.computeVertexNormals();
      const band = new THREE.Mesh(geometry, shared(THREE.MeshStandardMaterial, {color:0x7c6a52, roughness:.9, side:THREE.DoubleSide, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1}));
      band.userData.decoration = 'floor-band'; band.userData.level = level; decorGroup.add(band);
    }
    decorGroup.visible = options.decorations !== false && options.floorMode === 'all';
  }
  // A still image of the current view, for the design package.
  function capture({width:w = 1200, height:h = 800, fit:refit = false, type = 'image/png', quality} = {}) {
    const previous = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio(), oldViewport = usableViewport;
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); const oldWidth = width, oldHeight = height; width = w; height = h;
    // A refit frames the model for the picture's own size, ignoring the on-screen panels.
    if (refit) { usableViewport = null; fit(); } else updateProjection();
    renderer.render(scene, camera); const url = renderer.domElement.toDataURL(type, quality);
    usableViewport = oldViewport; renderer.setPixelRatio(ratio); renderer.setSize(previous.x, previous.y, false); width = oldWidth; height = oldHeight; updateProjection(); render();
    return url;
  }
  function rebuildHandles() {
    disposeGroup(handlesGroup); handles = [];
    if (!model) return;
    const s = model.state, eave = model.eaveZ ?? s.height ?? s.storyHeights?.reduce((a, b) => a + b, 0) ?? 108;
    const radius = Math.max(s.length, s.width, eave) * .012;
    const specs = [
      {key:'length', axis:[1, 0, 0], p:[s.length, s.width / 2, 0], label:'L'},
      {key:'width', axis:[0, 1, 0], p:[s.length / 2, s.width, 0], label:'W'},
      {key:'height', axis:[0, 0, 1], p:[0, 0, eave], label:'H'}
    ];
    specs.push(...viewerWallHandleSpecs(model,{exterior:Boolean(onExteriorWallChange),interior:Boolean(onInteriorWallChange)}));
    for (const spec of specs) {
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), shared(THREE.MeshBasicMaterial, {color:spec.kind==='interior_wall'?0x81976a:spec.kind==='exterior_wall'?0x569b9a:0xc86b42, depthTest:false, depthWrite:false}));
      sphere.position.copy(vector(spec.p)); sphere.renderOrder = 30; sphere.userData = spec;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:labelTexture(spec.label), depthTest:false, depthWrite:false}));
      sprite.position.copy(sphere.position).add(new THREE.Vector3(0, 0, radius * 2.7)); sprite.scale.set(radius * 4.6, radius * 2.3, 1); sprite.renderOrder = 31;
      handlesGroup.add(sphere, sprite); handles.push({...spec, object:sphere,sprite,baseRadius:radius});
    }
    updateHandleVisibility();
  }
  function updateHandleVisibility() {
    handlesGroup.visible=mode==='edit'&&options.floorMode!=='only';
    for(const handle of handles){
      let visible=options.floorMode==='all'||(handle.kind==='interior_wall'&&viewerPieceVisible(handle,options));
      if(handle.kind==='exterior_wall'&&options.selectedExteriorSegmentId)visible&&=handle.segmentId===options.selectedExteriorSegmentId;
      if(handle.kind==='interior_wall'&&options.selectedSupportAssemblyId)visible&&=handle.assemblyId===options.selectedSupportAssemblyId;
      handle.object.visible=visible;handle.sprite.visible=visible;
    }
  }
  function updateHandleDisplaySizes() {
    const screenUp=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
    for(const handle of handles){
      const selected=handle.kind==='exterior_wall'&&handle.segmentId===options.selectedExteriorSegmentId;
      if(selected){
        const size=viewerSelectedWallHandleSize({baseRadius:handle.baseRadius,frustumHeight,zoom:camera.zoom,canvasHeight:height});
        handle.object.scale.setScalar(size.markerRadius/handle.baseRadius);handle.sprite.scale.set(size.labelWidth,size.labelHeight,1);
        handle.sprite.position.copy(handle.object.position).addScaledVector(screenUp,size.markerRadius+size.labelHeight/2+5*size.worldPerCssPixel);
      }else{
        handle.object.scale.setScalar(1);handle.sprite.scale.set(handle.baseRadius*4.6,handle.baseRadius*2.3,1);
        handle.sprite.position.copy(handle.object.position).add(new THREE.Vector3(0,0,handle.baseRadius*2.7));
      }
    }
  }
  function fit() {
    if (batchDepth) { batchFit = true; return; }
    if (fitBounds.isEmpty()) return;
    const center = fitBounds.getCenter(new THREE.Vector3()), radius = Math.max(fitBounds.getSize(new THREE.Vector3()).length() / 2, 24);
    let direction = camera.position.clone().sub(controls.target).normalize();
    if (!direction.lengthSq()) direction.set(-1.2, -1.5, 1).normalize();
    controls.target.copy(center); camera.position.copy(center).addScaledVector(direction, radius * 3.2);
    camera.near = Math.max(.05, radius / 10000); camera.far = radius * 12 + 100;
    camera.zoom = 1; camera.lookAt(center); camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    let halfW = 0, halfH = 0;
    for (const x of [fitBounds.min.x, fitBounds.max.x]) for (const y of [fitBounds.min.y, fitBounds.max.y]) for (const z of [fitBounds.min.z, fitBounds.max.z]) {
      const offset = new THREE.Vector3(x, y, z).sub(center);
      halfW = Math.max(halfW, Math.abs(offset.dot(right))); halfH = Math.max(halfH, Math.abs(offset.dot(up)));
    }
    const fit=viewerViewportFit({width,height,usableViewport,halfWidth:halfW,halfHeight:halfH});
    frustumHeight = fit.frustumHeight;
    const shift=right.multiplyScalar(fit.targetOffset[0]).addScaledVector(up,fit.targetOffset[1]);
    controls.target.add(shift);camera.position.add(shift);camera.lookAt(controls.target);
    const currentPreset = preset;
    updateProjection(); controls.update(); preset = currentPreset; render();
  }
  function setPreset(value,{direction:customDirection}={}) {
    const direction = customDirection??viewerPresetDirection(value);
    if (!direction) return;
    const target = fitBounds.isEmpty() ? controls.target.clone() : fitBounds.getCenter(new THREE.Vector3());
    camera.position.copy(target).add(vector(direction).normalize().multiplyScalar(1000)); controls.target.copy(target);
    camera.lookAt(target); controls.update(); fit(); preset = value; render();
  }
  // Fusion 360 navigation: middle-drag pans, Shift + middle-drag orbits (OrbitControls swaps PAN to
  // ROTATE while Shift is held), the wheel zooms toward the cursor and a double middle-click fits.
  // Left-drag only moves the camera with the Orbit or Pan tool; in Select it is left for picking.
  function setMode(value) {
    if (!['orbit', 'pan', 'edit', 'select'].includes(value)) return;
    mode = value;
    controls.mouseButtons.LEFT = value === 'pan' ? THREE.MOUSE.PAN : value === 'select' ? null : THREE.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    controls.mouseButtons.RIGHT = null;
    controls.touches.ONE = value === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    updateHandleVisibility();canvas.style.cursor = value === 'pan' ? 'grab' : value === 'edit' && options.floorMode !== 'only' ? 'crosshair' : 'grab'; render();
  }
  function setModel(nextModel, nextSolids) {
    if (!nextModel || !Array.isArray(nextSolids?.parts)) throw new Error('Viewer needs a model and closed solid parts.');
    if(handleDrag?.spec.kind==='exterior_wall'){
      const rebase=vector(viewerWallGestureRebase(handleDrag.spec,handleDrag.lastChange,nextModel.state));
      const shift=rebase.clone().sub(handleDrag.displayRebase);
      camera.position.sub(shift);controls.target.sub(shift);handleDrag.displayRebase.copy(rebase);
      camera.updateMatrixWorld();controls.update();
    }
    const first = !model, previousFloor = options.floorLevel, previousFloorMode = options.floorMode; model = nextModel; solidResult = nextSolids; normalizeFloorLevel({clampToModel:true});
    // Parts whose geometry is unchanged keep their mesh, outline and material; only new shapes are built.
    // While a slider drags most of the house is unchanged, so this is what keeps a redraw cheap.
    const previous = new Map();
    for (const item of partItems) { const list = previous.get(item.geometryKey) ?? []; list.push(item); previous.set(item.geometryKey, list); }
    partsGroup.clear(); disposeGroup(capsGroup); partItems = []; selectable = []; physicalBounds.makeEmpty();
    for (const rawPart of nextSolids.parts) {
      const parent=model.pieces.find(piece=>piece.id===(rawPart.pieceId||rawPart.id));
      const exteriorData=rawPart.application==='wall'?Object.fromEntries(Object.entries(parent??{}).filter(([key])=>key.startsWith('exteriorSegment')||['editableFootprintWallId','sourceWallId','recessEnd','recessPart','recessField'].includes(key))):{};
      const displayPart={...rawPart,...exteriorData};
      const part=rawPart.application==='wall'?{...displayPart,...viewerExteriorSegmentMetadata(displayPart,model.state)}:rawPart;
      if (!part.vertices?.length || !part.triangles?.length) continue;
      const geometryKey = viewerGeometryKey(part), piece = parent || (model.supports?.members || []).find(p => p.id === (part.pieceId || part.id));
      const kept = previous.get(geometryKey)?.pop();
      if (kept) {
        kept.part = part; kept.piece = piece; kept.mesh.userData = {ownerId:part.pieceId || part.id, part};
        if (kept.back) kept.back.userData = {...kept.mesh.userData, planCutFill:true};
        partsGroup.add(kept.group); partItems.push(kept); physicalBounds.union(kept.mesh.geometry.boundingBox); continue;
      }
      const geometry = indexedGeometry(part), mesh = new THREE.Mesh(geometry, materialFor(part));
      mesh.userData = {ownerId:part.pieceId || part.id, part};
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 16), new THREE.LineBasicMaterial({color:0x546257, depthTest:true, depthWrite:false}));
      const group = new THREE.Group(); group.add(mesh, edge); partsGroup.add(group); partItems.push({part, group, mesh, edge, piece, geometryKey});
      physicalBounds.union(geometry.boundingBox);
    }
    for (const list of previous.values()) for (const item of list) { item.mesh.geometry.dispose(); item.mesh.material.dispose(); item.edge.geometry.dispose(); item.edge.material.dispose(); item.back?.material.dispose(); }
    for (const outline of nextSolids.outlines || []) for (const p of outline.points || outline.polygon || []) physicalBounds.expandByPoint(vector(p));
    rebuildGround(); rebuildHandles(); updateDisplay();
    if (first) setPreset('iso');
    else if (previousFloor !== options.floorLevel || previousFloorMode !== options.floorMode) fit();
  }
  function setOptions(patch,{fit:fitView=true}={}) {
    const previous = {...options};
    const next = {...patch};
    if(Object.hasOwn(next,'highlightedSupportAssemblyIds'))next.highlightedSupportAssemblyIds=Array.isArray(next.highlightedSupportAssemblyIds)?[...next.highlightedSupportAssemblyIds]:[];
    // Preserve the original API: a floorLevel-only patch is a slab-only view.
    if (Object.hasOwn(next, 'floorLevel') && !Object.hasOwn(next, 'floorMode')) next.floorMode = next.floorLevel === null ? 'all' : 'only';
    options = {...options, ...next}; normalizeFloorLevel();
    const floorChanged = previous.floorLevel !== options.floorLevel || previous.floorMode !== options.floorMode;
    if (floorChanged && handleDrag) cancelHandleDrag();
    if (options.section !== false && options.section !== true && !Number.isFinite(Number(options.section))) options.section = false;
    if (!Number.isFinite(options.planCut)) options.planCut = null;
    if (model) {
      updateDisplay();
      if (fitView&&(floorChanged || previous.roofVisible !== options.roofVisible || previous.splines !== options.splines)) fit();
    }
  }
  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    camera.zoom = clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix(); render();
  }
  function setUsableViewport(rect,{fit:fitView=true}={}) {
    if(rect!==null&&(!rect||!['left','top','width','height'].every(key=>Number.isFinite(rect[key]))||rect.width<=0||rect.height<=0))throw Error('Usable canvas viewport needs finite CSS-pixel bounds with positive width and height.');
    const next=rect===null?null:{left:rect.left,top:rect.top,width:rect.width,height:rect.height};
    if(JSON.stringify(next)===JSON.stringify(usableViewport))return;
    usableViewport=next;if(fitView)fit();else render();
  }
  function focusPoint(point) {
    if(!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite))throw Error('Focus needs an actual three-dimensional object location.');
    camera.updateMatrixWorld();
    const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0),up=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1),fit=viewerViewportFit({width,height,usableViewport,halfWidth:0,halfHeight:0});
    const worldPerPixel=frustumHeight/camera.zoom/height,region=fit.viewport;
    const target=vector(point).addScaledVector(right,-(region.left+region.width/2-width/2)*worldPerPixel).addScaledVector(up,(region.top+region.height/2-height/2)*worldPerPixel);
    const shift=target.sub(controls.target),currentPreset=preset;controls.target.add(shift);camera.position.add(shift);controls.update();preset=currentPreset;render();
  }
  function captureDisplayState() {
    return {options:structuredClone(options),mode,preset,frustumHeight,zoom:camera.zoom,usableViewport:structuredClone(usableViewport),
      camera:{position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray(),near:camera.near,far:camera.far}};
  }
  function restoreDisplayState(snapshot) {
    if(!snapshot?.options||!snapshot?.camera)throw new Error('Restore needs a captured viewer display state.');
    suppressSelectionCallbacks++;
    try {
      setOptions(structuredClone(snapshot.options));setMode(snapshot.mode);
      if(Object.hasOwn(snapshot,'usableViewport'))usableViewport=structuredClone(snapshot.usableViewport);
      frustumHeight=snapshot.frustumHeight;camera.zoom=snapshot.zoom;
      camera.position.fromArray(snapshot.camera.position);controls.target.fromArray(snapshot.camera.target);camera.up.fromArray(snapshot.camera.up);
      camera.near=snapshot.camera.near;camera.far=snapshot.camera.far;camera.lookAt(controls.target);updateProjection();controls.update();
      // OrbitControls synchronizes its spherical state with tiny round-off.
      // A display-only swap retains the exact captured camera coordinates.
      camera.position.fromArray(snapshot.camera.position);controls.target.fromArray(snapshot.camera.target);camera.up.fromArray(snapshot.camera.up);camera.lookAt(controls.target);camera.updateMatrixWorld();preset=snapshot.preset;render();
    } finally {suppressSelectionCallbacks--;}
  }
  // Candidate geometry is display-only. Suppress selection callbacks during the
  // atomic swap so disappearing candidate IDs cannot edit app selection/history.
  function setDisplayModel(nextModel,nextSolids,{viewState,options:patch,fit:fitCandidate=false}={}) {
    suppressSelectionCallbacks++;
    try {setModel(nextModel,nextSolids);if(viewState)restoreDisplayState(viewState);if(patch)setOptions(patch);if(fitCandidate)fit();}
    finally {suppressSelectionCallbacks--;}
  }
  // The app records coordinate rebases separately from ordinary view settings.
  // Undo/Redo can reverse that origin change without resetting user preferences.
  function compensateCoordinateRebase(delta) {
    if(!Array.isArray(delta)||delta.length<2||delta.length>3||!delta.every(Number.isFinite))throw Error('Coordinate rebase needs two or three finite offsets.');
    const shift=vector([delta[0],delta[1],delta[2]??0]),previousPreset=preset;
    camera.position.sub(shift);controls.target.sub(shift);camera.updateMatrixWorld();controls.update();preset=previousPreset;render();
  }
  function prepareRay(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((clientX - rect.left) / Math.max(rect.width, 1) * 2 - 1, -(clientY - rect.top) / Math.max(rect.height, 1) * 2 + 1);
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(); raycaster.setFromCamera(pointer, camera);
    // Constant screen-space tolerance for unresolved outline selection.
    raycaster.params.Line.threshold = frustumHeight / camera.zoom / height * 4;
  }
  function pickDetailsAt(clientX, clientY) {
    if (!model) return null;
    const rect = canvas.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    prepareRay(clientX, clientY);
    const hits = raycaster.intersectObjects([...selectable, ...outlines,...seamsGroup.children.filter(line=>line.userData.seamId)], false);
    const nearest = hits.find(hit => (options.section === false || hit.object.userData.cap || sectionPlane.distanceToPoint(hit.point) >= -1e-5) && belowPlanCut(hit));
    return viewerSelectionDetails(nearest?.object.userData);
  }
  function pickAt(clientX, clientY) { return pickDetailsAt(clientX,clientY)?.id ?? null; }
  function pickAnnotationDetailsAt(clientX,clientY) {
    if(!model||!annotationSelectable.length)return null;
    const rect=canvas.getBoundingClientRect();if(clientX<rect.left||clientX>rect.right||clientY<rect.top||clientY>rect.bottom)return null;
    prepareRay(clientX,clientY);
    const nearest=raycaster.intersectObjects(annotationSelectable,false)[0];if(!nearest)return null;
    const obstacle=raycaster.intersectObjects(selectable,false).find(hit=>(options.section===false||hit.object.userData.cap||sectionPlane.distanceToPoint(hit.point)>=-1e-5)&&belowPlanCut(hit));
    if(obstacle&&obstacle.distance<nearest.distance-1e-5)return null;
    return {...viewerSelectionDetails(nearest.object.userData),proposal:nearest.object.userData.proposal===true};
  }
  // Small additive bridge for the architectural builder. Physical geometry and
  // source quantities are never changed by these display-only annotations.
  function projectPoint(point) {
    camera.updateMatrixWorld();const p=vector(point).project(camera),rect=canvas.getBoundingClientRect();
    return [rect.left+(p.x+1)*rect.width/2,rect.top+(1-p.y)*rect.height/2,p.z];
  }
  function pointOnPlane(clientX,clientY,z=0) {
    prepareRay(clientX,clientY);
    if(Math.abs(raycaster.ray.direction.z)<.015)return null;
    const hit=raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-z),new THREE.Vector3());
    return hit?.toArray()??null;
  }
  function setNavigationEnabled(enabled) {controls.enabled=Boolean(enabled);}
  function setAnnotations(items=[]) {
    disposeGroup(annotationGroup);annotationSelectable=[];
    for(const item of items){
      if(item.vertices?.length&&item.triangles?.length){
        const mesh=new THREE.Mesh(indexedGeometry(item),shared(THREE.MeshBasicMaterial,{color:item.color??0xd58d46,transparent:true,opacity:item.opacity??.18,depthWrite:false,depthTest:item.depthTest!==false,side:THREE.DoubleSide}));
        mesh.renderOrder=20;mesh.userData={ownerId:item.pieceId??item.id,part:item,proposal:item.proposal===true};annotationGroup.add(mesh);
        if(item.pickable===true)annotationSelectable.push(mesh);
        if(item.edgeColor!==undefined){
          const edge=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry,15),shared(THREE.LineBasicMaterial,{color:item.edgeColor,transparent:true,opacity:item.edgeOpacity??.8,depthTest:item.depthTest!==false,depthWrite:false}));
          edge.renderOrder=21;edge.userData={annotationEdge:true,proposal:item.proposal===true};annotationGroup.add(edge);
        }
      }
      if(item.points?.length>=2){
        const geometry=new THREE.BufferGeometry().setFromPoints(item.points.map(vector));
        const Line=item.closed?THREE.LineLoop:THREE.Line;
        const line=new Line(geometry,shared(THREE.LineBasicMaterial,{color:item.color??0x2e8779,transparent:true,opacity:item.opacity??.7,depthTest:item.depthTest!==false,depthWrite:false}));
        annotationGroup.add(line);
      }
    }
    render();
  }
  function flushDimension() {
    updateFrame = 0;
    if (pendingPatch) { const patch = pendingPatch; pendingPatch = null; onDimensionChange?.(patch); }
    if(pendingWallChange){const pending=pendingWallChange;pendingWallChange=null;notifyWallChange(pending.spec,pending.payload,'input');}
  }
  function wallChange(spec,offsetIn=0) {
    if(spec.kind==='exterior_wall'){const coordinate=spec.perpendicularAxis==='x'?0:1;return {segmentId:spec.segmentId,position:spec.position+offsetIn*spec.axis[coordinate],offsetIn};}
    return {assemblyId:spec.assemblyId,position:spec.position+offsetIn};
  }
  function notifyWallChange(spec,payload,phase) {
    try{return (spec.kind==='exterior_wall'?onExteriorWallChange:onInteriorWallChange)?.(payload,{phase});}
    catch(error){onError?.(error);return false;}
  }
  function cancelHandleDrag() {
    if (!handleDrag) return false;
    if (updateFrame) cancelAnimationFrame(updateFrame);
    updateFrame = 0; pendingPatch = null;pendingWallChange=null;
    const {spec, startState, pointerId,startViewState} = handleDrag;
    const rollback = spec.key === 'height' && startState.storyHeights.length ? {storyHeights:[...startState.storyHeights]} : startState.footprint?structuredClone(startState):{[spec.key]:startState[spec.key]};
    handleDrag = null; pointerDown = null; controls.enabled = true;
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    if(spec.kind==='exterior_wall'||spec.kind==='interior_wall')notifyWallChange(spec,wallChange(spec),'cancel');else onDimensionChange?.(rollback);
    if(startViewState&&spec.kind==='exterior_wall'){
      frustumHeight=startViewState.frustumHeight;camera.zoom=startViewState.zoom;
      camera.position.fromArray(startViewState.camera.position);controls.target.fromArray(startViewState.camera.target);camera.up.fromArray(startViewState.camera.up);
      camera.near=startViewState.camera.near;camera.far=startViewState.camera.far;camera.lookAt(controls.target);updateProjection();controls.update();preset=startViewState.preset;
    }
    render();
    return true;
  }
  function pointerStart(event) {
    if (!model) return;
    if (handleDrag) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    pointerDown = {x:event.clientX, y:event.clientY, id:event.pointerId, moved:false};
    canvas.focus({preventScroll:true});
    if (mode !== 'edit' || !handlesGroup.visible || event.button !== 0) return;
    prepareRay(event.clientX, event.clientY);
    const hit = raycaster.intersectObjects(handles.filter(h=>h.object.visible).map(h => h.object), false)[0];
    if (!hit) return;
    const spec = hit.object.userData, axis = vector(spec.axis), anchor = vector(spec.p);
    const view = camera.getWorldDirection(new THREE.Vector3());
    let normal = view.clone().addScaledVector(axis, -view.dot(axis));
    if (normal.lengthSq() < 1e-8) normal = new THREE.Vector3(0, 1, 0).addScaledVector(axis, -axis.y);
    if (normal.lengthSq() < 1e-8) normal.set(1, 0, 0);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal.normalize(), anchor);
    const point = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!point) return;
    handleDrag = {spec, axis, plane, startPoint:point, pointerId:event.pointerId, startState:structuredClone(model.state),lastChange:wallChange(spec),displayRebase:new THREE.Vector3(),startViewState:captureDisplayState()};
    controls.enabled = false; canvas.setPointerCapture(event.pointerId); event.preventDefault(); event.stopImmediatePropagation();
    if(spec.kind==='exterior_wall'||spec.kind==='interior_wall')if(notifyWallChange(spec,handleDrag.lastChange,'start')===false)cancelHandleDrag();
  }
  function pointerMove(event) {
    if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 4) pointerDown.moved = true;
    if (!handleDrag) return;
    if (event.pointerId !== handleDrag.pointerId) return;
    prepareRay(event.clientX, event.clientY);
    const point = raycaster.ray.intersectPlane(handleDrag.plane, new THREE.Vector3());
    if (!point) return;
    const delta = point.add(handleDrag.displayRebase).sub(handleDrag.startPoint).dot(handleDrag.axis), state = handleDrag.startState;
    const round = n => Math.round(n * 100) / 100;
    if(handleDrag.spec.kind==='exterior_wall'||handleDrag.spec.kind==='interior_wall'){
      const payload=wallChange(handleDrag.spec,round(delta));handleDrag.lastChange=payload;pendingWallChange={spec:handleDrag.spec,payload};
    }else if (handleDrag.spec.key === 'height' && state.storyHeights.length) {
      const storyHeights = [...state.storyHeights], i = storyHeights.length - 1;
      storyHeights[i] = round(clamp(storyHeights[i] + delta, 24, 300)); pendingPatch = {storyHeights};
    } else {
      const key = handleDrag.spec.key,value=round(clamp(state[key] + delta, key === 'height' ? 24 : 48, key === 'height' ? 300 : 1200));
      try{pendingPatch=state.footprint?resizeFootprint(state,{[key]:value}):{[key]:value};}catch(error){pendingPatch=null;onError?.(error);}
    }
    if (!updateFrame) updateFrame = requestAnimationFrame(flushDimension);
    event.preventDefault(); event.stopImmediatePropagation();
  }
  function pointerEnd(event) {
    if (handleDrag) {
      if (event.pointerId !== handleDrag.pointerId) return;
      if (updateFrame) cancelAnimationFrame(updateFrame);flushDimension();const finished=handleDrag;handleDrag = null; controls.enabled = true;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      event.preventDefault(); event.stopImmediatePropagation();
      if(finished&&(finished.spec.kind==='exterior_wall'||finished.spec.kind==='interior_wall'))notifyWallChange(finished.spec,finished.lastChange,'end');
    } else if (pointerDown && pointerDown.id === event.pointerId && !pointerDown.moved && event.button === 0) {
      const selection = pickDetailsAt(event.clientX, event.clientY);
      options.selectedId = selection?.kind === 'support_zone' ? null : selection?.id ?? null;
      options.selectedKeepOpenZoneId = selection?.kind === 'support_zone' ? selection.id : null;
      options.selectedExteriorSegmentId=selection?.exteriorSegmentId??null;
      options.selectedSupportAssemblyId = null; updateDisplay(); onSelect?.(selection?.id ?? null, selection);
    }
    pointerDown = null;
  }
  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key.toLowerCase() === 'f') { fit(); event.preventDefault(); return; }
    if (event.key === '+' || event.key === '=') { zoom(1.15); event.preventDefault(); return; }
    if (event.key === '-') { zoom(1 / 1.15); event.preventDefault(); return; }
    if (event.key === 'Escape') {
      if (cancelHandleDrag()) { event.preventDefault(); event.stopPropagation(); return; }
      options.selectedId = null; options.selectedSupportAssemblyId = null; options.selectedKeepOpenZoneId = null;options.selectedExteriorSegmentId=null;updateDisplay();onSelect?.(null);return;
    }
    const presets = {'1':'iso', '2':'top', '3':'front', '4':'end'};
    if (presets[event.key]) { setPreset(presets[event.key]); event.preventDefault(); return; }
    const directions = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,1], ArrowDown:[0,-1]};
    const d = directions[event.key]; if (!d) return;
    if (event.shiftKey || mode === 'pan') {
      camera.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const delta = right.multiplyScalar(d[0]).addScaledVector(up, d[1]).multiplyScalar(frustumHeight / camera.zoom * .04);
      camera.position.add(delta); controls.target.add(delta);
    } else {
      const offset = camera.position.clone().sub(controls.target);
      if (d[0]) offset.applyAxisAngle(new THREE.Vector3(0,0,1), -d[0] * .08);
      if (d[1]) {
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        offset.applyAxisAngle(right, d[1] * .06);
      }
      camera.position.copy(controls.target).add(offset);
    }
    controls.update(); preset = 'custom'; render(); event.preventDefault();
  }
  function listen(target, name, listener, options) {
    target.addEventListener(name, listener, options); cleanup.push(() => target.removeEventListener(name, listener, options));
  }
  listen(canvas, 'pointerdown', pointerStart, {capture:true});
  listen(canvas, 'pointermove', pointerMove, {capture:true});
  listen(canvas, 'pointerup', pointerEnd, {capture:true});
  listen(canvas, 'pointercancel', event => {
    if (cancelHandleDrag()) { event.preventDefault(); event.stopImmediatePropagation(); }
    else { pointerDown = null; controls.enabled = true; }
  }, {capture:true});
  listen(canvas, 'keydown', keydown);
  // Double middle-click fits the model, as in Fusion 360; a middle press never starts browser autoscroll.
  let lastMiddle = null;
  listen(canvas, 'pointerdown', event => {
    if (event.button !== 1) return;
    event.preventDefault();
    const now = performance.now(), near = lastMiddle && Math.hypot(event.clientX - lastMiddle.x, event.clientY - lastMiddle.y) < 8;
    if (near && now - lastMiddle.t < 400) { lastMiddle = null; fit(); return; }
    lastMiddle = {t:now, x:event.clientX, y:event.clientY};
  }, {capture:true});
  listen(canvas, 'mousedown', event => { if (event.button === 1) event.preventDefault(); });
  // Trackpads have no middle button: two-finger drag pans and Shift + two-finger drag orbits (Fusion's
  // Mac trackpad gestures). Pinch arrives as a ctrl-wheel and a mouse wheel scrolls whole lines, so both zoom.
  listen(canvas, 'wheel', event => {
    if (!controls.enabled || event.ctrlKey || event.metaKey) return;
    const trackpad = event.deltaMode === 0 && (event.deltaX !== 0 || !Number.isInteger(event.deltaY) || Math.abs(event.deltaY) < 16);
    if (!trackpad) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.shiftKey) {
      // Shift turns vertical scrolling into horizontal on some systems; treat either axis as an orbit.
      const dx = event.deltaX, dy = event.shiftKey && !event.deltaY ? 0 : event.deltaY, h = canvas.clientHeight || 1;
      controls._rotateLeft(2 * Math.PI * dx / h * controls.rotateSpeed);
      controls._rotateUp(2 * Math.PI * dy / h * controls.rotateSpeed);
    } else controls._pan(-event.deltaX, -event.deltaY);
    preset = 'custom'; controls.update();
  }, {capture:true, passive:false});
  listen(canvas, 'webglcontextlost', event => { event.preventDefault(); onError?.(new Error('The 3D graphics context was interrupted. Reload the page to restore the viewer.')); });
  function getState() {
    camera.updateMatrixWorld();
    const offset = camera.position.clone().sub(controls.target), length = offset.length();
    const rect = canvas.getBoundingClientRect();
    return {
      engine:'three', revision:THREE.REVISION, mode, preset, zoom:camera.zoom,
      yaw:Math.atan2(offset.y, offset.x), elev:length ? Math.asin(offset.z / length) : 0,
      camera:{position:camera.position.toArray(), target:controls.target.toArray(), up:camera.up.toArray(), near:camera.near, far:camera.far, left:camera.left, right:camera.right, top:camera.top, bottom:camera.bottom},
      width, height,usableViewport:viewerViewportFit({width,height,usableViewport,halfWidth:0,halfHeight:0}).viewport, options:structuredClone(options), selectedId:options.selectedId,selectedSupportAssemblyId:options.selectedSupportAssemblyId,selectedKeepOpenZoneId:options.selectedKeepOpenZoneId,selectedExteriorSegmentId:options.selectedExteriorSegmentId, floorMode:options.floorMode, floorLevel:options.floorLevel, visibleFloorLevel:options.floorLevel, occupiedFloorNumber:options.floorMode === 'all' ? null : options.floorMode==='builder'?options.floorLevel:options.floorLevel + 2, effectiveRoofVisible:options.floorMode === 'all' && options.roofVisible,
      bounds:fitBounds.isEmpty() ? null : {min:fitBounds.min.toArray(), max:fitBounds.max.toArray()},
      section:options.section === false ? null : {axis:'x', constant:sectionPlane.constant, retained:'x <= constant'},
      parts:partItems.length, visiblePartCount:partItems.filter(item => item.visible).length,
      visiblePartIds:partItems.filter(item => item.visible).map(item => item.part.pieceId || item.part.id),
      visibleParts:partItems.filter(item => item.visible).map(item => {
        const parent = item.piece || model?.pieces.find(p => participantIds(item.part).includes(p.id));
        return {id:item.part.id,pieceId:item.part.pieceId,application:item.part.application,material:item.part.material,assemblyId:parent?.supportAssemblyId ?? parent?.assemblyId ?? item.part.supportAssemblyId ?? item.part.assemblyId ?? null,supportedFloor:parent?.supportedFloor ?? item.part.supportedFloor ?? null,targetKind:parent?.targetKind ?? item.part.targetKind ?? (item.part.supportedFloor === 'roof' ? 'roof' : item.part.supportedFloor != null ? 'floor' : null),ownerStoryIndex:parent?.ownerStoryIndex ?? item.part.ownerStoryIndex ?? parent?.storyIndex ?? item.part.storyIndex ?? null,surfaceId:parent?.surfaceId ?? item.part.surfaceId ?? null,baseDomainId:parent?.baseDomainId ?? item.part.baseDomainId ?? null,roofFaceId:parent?.roofFaceId ?? item.part.roofFaceId ?? null,roofSegmentIndex:parent?.roofSegmentIndex ?? item.part.roofSegmentIndex ?? null,segmentId:parent?.segmentId ?? item.part.segmentId ?? null,faceId:parent?.faceId ?? item.part.faceId ?? null,storyIndex:parent?.storyIndex ?? item.part.storyIndex ?? null,ownerFloorNumber:ownerFloorNumber(parent || item.part),exteriorSegmentId:item.part.exteriorSegmentId??null,exteriorSegmentIndex:item.part.exteriorSegmentIndex??null,exteriorSegmentLengthIn:item.part.exteriorSegmentLengthIn??null,exteriorSegmentStart:item.part.exteriorSegmentStart??null,exteriorSegmentEnd:item.part.exteriorSegmentEnd??null,exteriorSegmentInwardNormal:item.part.exteriorSegmentInwardNormal??null,editableFootprintWallId:item.part.editableFootprintWallId??null,sourceWallId:item.part.sourceWallId??null,recessEnd:item.part.recessEnd??null,recessPart:item.part.recessPart??null,recessField:item.part.recessField??null,color:item.mesh.material.color.getHex(),displayOffset:item.group.position.toArray()};
      }),
      pickableObjects:selectable.length, selectableTriangles:partItems.filter(item => item.visible).reduce((n, item) => n + item.part.triangles.length, 0) + capsGroup.children.filter(c => c.isMesh).reduce((n, c) => n + c.geometry.attributes.position.count / 3, 0), unresolvedOutlines:outlines.filter(line => line.userData.unresolved).length,displayOnlyOutlines:outlines.filter(line => line.userData.displayOnly).length,
      visibleSupportIds:partItems.filter(item => item.visible && SUPPORT_APPLICATIONS.has(item.part.application)).map(item => item.part.pieceId || item.part.id),
      annotations:{meshCount:annotationGroup.children.filter(item=>item.isMesh).length,proposalEdgeCount:annotationGroup.children.filter(item=>item.userData.annotationEdge&&item.userData.proposal).length,proposals:annotationGroup.children.filter(item=>item.isMesh&&item.userData.proposal).map(item=>({id:item.userData.ownerId,color:item.userData.part.color,opacity:item.userData.part.opacity,edgeColor:item.userData.part.edgeColor,edgeOpacity:item.userData.part.edgeOpacity}))},
      supportStoryVisibilityNote,
      caps:capsGroup.children.filter(cap => cap.isMesh).map(cap => ({id:cap.userData.ownerId,application:cap.userData.part.application,material:cap.userData.part.material,supportedFloor:cap.userData.part.supportedFloor ?? null,targetKind:cap.userData.part.targetKind ?? null,ownerStoryIndex:cap.userData.part.ownerStoryIndex ?? cap.userData.part.storyIndex ?? null,roofFaceId:cap.userData.part.roofFaceId ?? null,exteriorSegmentId:cap.userData.part.exteriorSegmentId??null,exteriorSegmentLengthIn:cap.userData.part.exteriorSegmentLengthIn??null,triangles:cap.geometry.attributes.position.count / 3,displayOffset:cap.position.toArray()})),
      visibleSeamIds:seamsGroup.children.filter(line => line.userData.seamId).map(line => line.userData.seamId),
      visibleOutlineIds:outlines.map(line => line.userData.ownerId),
      visibleOutlines:outlines.map(line => ({id:line.userData.ownerId,application:line.userData.outline.application,ownerFloorNumber:ownerFloorNumber(line.userData.outline),displayOnly:line.userData.displayOnly ?? false,storyIndex:line.userData.outline.storyIndex ?? null,outlineOnly:line.userData.outline.outlineOnly ?? false,heightIn:line.userData.outline.heightIn ?? null,volumeIn3:line.userData.outline.volumeIn3 ?? null,hardwareCount:line.userData.outline.hardwareCount ?? null,closed:line.isLineLoop === true,pointCount:(line.userData.outline.points || line.userData.outline.polygon || []).length,displayOffset:line.position.toArray()})),
      handles:handles.map(h => {const p = h.object.position.clone().project(camera),worldPerCssPixel=frustumHeight/camera.zoom/height; return {key:h.key,kind:h.kind??'overall_dimension',segmentId:h.segmentId??null,assemblyId:h.assemblyId??null,index:h.index??null,length:h.length??null,position:h.position??null,perpendicularAxis:h.perpendicularAxis??null,axis:[...h.axis],world:h.object.position.toArray(),screen:[rect.left+(p.x+1)*width/2,rect.top+(1-p.y)*height/2],markerDiameterCss:2*h.baseRadius*h.object.scale.x/worldPerCssPixel,labelSizeCss:[h.sprite.scale.x/worldPerCssPixel,h.sprite.scale.y/worldPerCssPixel],visible:handlesGroup.visible&&h.object.visible};}),
      wallDrag:handleDrag&&['exterior_wall','interior_wall'].includes(handleDrag.spec.kind)?{kind:handleDrag.spec.kind,...handleDrag.lastChange,displayRebase:handleDrag.displayRebase.toArray()}:null,
      renderInfo:{calls:renderer.info.render.calls, triangles:renderer.info.render.triangles}
    };
  }
  function dispose() {
    disposed = true; if (updateFrame) cancelAnimationFrame(updateFrame);
    resizeObserver.disconnect(); cleanup.forEach(fn => fn()); controls.dispose();
    for (const group of [partsGroup,capsGroup,seamsGroup,handlesGroup,groundGroup,annotationGroup,decorGroup]) disposeGroup(group);
    for (const material of sharedMaterials.values()) material.dispose();
    renderer.dispose();
  }
  resize(); setMode('orbit');
  return {batch,capture,setModel,setDisplayModel,captureDisplayState,restoreDisplayState,compensateCoordinateRebase, fit, setPreset, setMode, setOptions,setUsableViewport,focusPoint, zoom, getState, pickAt, pickDetailsAt,pickAnnotationDetailsAt,projectPoint,pointOnPlane,setNavigationEnabled,setAnnotations, dispose};
}
