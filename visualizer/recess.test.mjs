import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults, build} from './model.mjs';
import {buildSolids, validateSolid} from './solid.mjs';
import {emptyRecess, cloneRecess, validateRecess, createRecessDomains, createOccupiedPlanDomains, partitionFloor} from './recess.mjs';

const EPS = 1e-6, catalog = JSON.parse(fs.readFileSync(new URL('../data/panels.json', import.meta.url))).records;
const joints = JSON.parse(fs.readFileSync(new URL('./joints.json', import.meta.url)));
const thickness = {TL300S: 4.125, TL500S: 6.875, TL700S: 9.625};
const near = (a, b) => assert.ok(Math.abs(a - b) < EPS, `${a} != ${b}`);
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => Math.hypot(...a);
const area = polygon => norm(polygon.reduce((a, p, i) => a.map((v, j) => v + cross(p, polygon[(i + 1) % polygon.length])[j]), [0, 0, 0])) / 2;
const spec = patch => ({depth: 36, segment: null, balconyFloor: null, accessRequired: true, ...patch});
function fixture(patch = {}) {
  const state = {...defaults, storyHeights: [96, 108, 120], joint: 'butt', recess: {...emptyRecess}, ...patch};
  const t = thickness[state.wallPly], ft = thickness[state.floorPly];
  const U = state.ridge === 'length' ? state.length : state.width, V = state.ridge === 'length' ? state.width : state.length;
  const world = (u, v, z) => state.ridge === 'length' ? [u, v, z] : [v, u, z];
  const local = point => state.ridge === 'length' ? point : [point[1], point[0], point[2]];
  let baseZ = 0;
  const stories = state.storyHeights.map((height, index) => {
    const clearTopZ = baseZ + height, wallTopZ = clearTopZ + (index < state.storyHeights.length - 1 ? ft : 0);
    const st = {index, indexLabel: index + 1, baseZ, clearHeight: height, clearTopZ, wallTopZ, floorTopZ: index < state.storyHeights.length - 1 ? wallTopZ : null};
    baseZ = wallTopZ; return st;
  });
  const eaveZ = stories.at(-1).clearTopZ, k = state.pitch / 12;
  const roofClips=state.roof==='gable'?[{normal:world(0,-k,1),constant:eaveZ},{normal:world(0,k,1),constant:eaveZ+k*V}]:
    state.roof==='shed'?[{normal:world(0,-k,1),constant:eaveZ}]:state.roof==='flat'?[{normal:[0,0,1],constant:eaveZ}]:
    [{normal:world(0,-k,1),constant:eaveZ},{normal:world(0,k,1),constant:eaveZ+k*V},
      {normal:world(-k,0,1),constant:eaveZ},{normal:world(k,0,1),constant:eaveZ+k*U}];
  const domains = createRecessDomains(state, {wallThickness: t, floorThickness: ft, stories, eaveZ, roofClips});
  return {state, domains, t, ft, U, V, stories, eaveZ, roofClips, world, local};
}
function domainSolids(f, includeEnvelope = false) {
  const descriptors = [...f.domains.wallDomains, ...f.domains.floorDomains, ...f.domains.balconyDomains];
  const pieces = descriptors.map((d, i) => ({...d, id: `D${i}`, solidPolygon: d.rawDomain ?? d.polygon, operations: []}));
  if (includeEnvelope) {
    const base = {...defaults, ...Object.fromEntries(Object.entries(f.state).filter(([key]) => key !== 'recess'))};
    // The default state gains the disabled recess field when core integration lands.
    const original = build(base, catalog, joints);
    pieces.push(...original.pieces.filter(p => p.application === 'roof' || p.regionId.includes('-side-')).map(p => ({...p, id: `E${p.id}`})));
  }
  return buildSolids({pieces, seams: []});
}
function occupied(part, point) {
  return part.faces.every(face => {
    const polygon = face.map(i => part.vertices[i]);
    const center = polygon.reduce((p, q) => p.map((v, i) => v + q[i] / polygon.length), [0, 0, 0]);
    let n = [0, 0, 0];
    for (let i = 0; i < polygon.length; i++) n = n.map((v, j) => v + cross(sub(polygon[i], center), sub(polygon[(i + 1) % polygon.length], center))[j]);
    return dot(n, sub(point, polygon[0])) < -EPS * norm(n);
  });
}
function noSampledCollisions(parts) {
  const bounds = part => [0, 1, 2].map(i => [Math.min(...part.vertices.map(p => p[i])), Math.max(...part.vertices.map(p => p[i]))]);
  const records = parts.map(part => ({part, bounds: bounds(part)}));
  for (let i = 0; i < records.length; i++) for (let j = i + 1; j < records.length; j++) {
    const a = records[i], b = records[j];
    const overlap = a.bounds.map(([lo, hi], axis) => [Math.max(lo, b.bounds[axis][0]), Math.min(hi, b.bounds[axis][1])]);
    if (overlap.some(([lo, hi]) => hi - lo <= EPS)) continue;
    for (const x of [.211, .503, .787]) for (const y of [.211, .503, .787]) for (const z of [.211, .503, .787]) {
      const point = [x, y, z].map((q, axis) => overlap[axis][0] + q * (overlap[axis][1] - overlap[axis][0]));
      assert.ok(!(occupied(a.part, point) && occupied(b.part, point)), `${a.part.id}/${b.part.id}: sampled positive-volume overlap at ${point}`);
    }
  }
}
function disjointDomainBounds(parts) {
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const separated = [0, 1, 2].some(axis => {
      const a = parts[i].vertices.map(p => p[axis]), b = parts[j].vertices.map(p => p[axis]);
      return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) <= EPS;
    });
    assert.ok(separated, `${parts[i].id}/${parts[j].id}: no analytical bounding-plane separation`);
  }
}

test('disabled recess is an explicit no-op for every existing roof kind', () => {
  for (const roof of ['gable', 'shed', 'flat', 'hip']) {
    const f = fixture({roof, pitch: roof === 'flat' ? 0 : 6});
    assert.equal(f.domains.active, false);
    for (const key of ['wallDomains', 'floorDomains', 'balconyDomains', 'ends', 'guardOutlines', 'review']) assert.deepEqual(f.domains[key], []);
  }
});

test('whole end facades move at front, back or both while keeping original side-wall corner ownership', () => {
  for (const recess of [{front: spec(), back: null}, {front: null, back: spec()}, {front: spec(), back: spec({depth: 48})}]) {
    const f = fixture({recess}), {domains: d, t, U, V} = f;
    assert.equal(d.wallDomains.filter(w => w.source.part === 'return_wall').length, 0);
    assert.equal(d.wallDomains.filter(w => w.application === 'gable').length, 2);
    for (const end of ['front', 'back']) {
      const u = recess[end] ? (end === 'front' ? recess[end].depth : U - recess[end].depth) : (end === 'front' ? 0 : U);
      for (const wall of d.wallDomains.filter(w => w.source.end === end)) for (const point of wall.polygon) {
        const [actualU, v] = f.local(point); near(actualU, u); assert.ok(v >= t - EPS && v <= V - t + EPS);
      }
    }
    const depth = (recess.front?.depth ?? 0) + (recess.back?.depth ?? 0);
    near(d.floorAreaRemovedPerLevelIn2, depth * (V - 2 * t));
    near(d.floorAreaPerLevelIn2, (U - 2 * t - depth) * (V - 2 * t));
  }
});

test('partial end wings and return walls own corners exactly once, including side-attached segments', () => {
  for (const segment of [{start: 48, width: 108}, {start: 0, width: 108}, {start: 108, width: 108}]) {
    const f = fixture({recess: {front: spec({segment}), back: null}}), {domains: d, t} = f;
    const returns = d.wallDomains.filter(w => w.source.part === 'return_wall');
    assert.equal(returns.length, (segment.start === 0 || segment.start + segment.width === f.V ? 1 : 2) * f.stories.length);
    const record = d.ends[0], lower = segment.start === 0 ? t : segment.start + t;
    const upper = segment.start + segment.width === f.V ? f.V - t : segment.start + segment.width - t;
    assert.deepEqual(record.clearRecess, [lower, upper]);
    for (const wall of returns) {
      near(Math.abs(f.local(wall.extrusion)[1]), t);
      near(Math.min(...wall.polygon.map(p => f.local(p)[0])), 0);
      near(Math.max(...wall.polygon.map(p => f.local(p)[0])), 36 + t);
    }
    const occupiedWidth = Math.min(segment.start + segment.width, f.V - t) - Math.max(segment.start, t);
    near(d.floorAreaRemovedPerLevelIn2, 36 * occupiedWidth);
    const solids = domainSolids(f, true); assert.ok(solids.parts.every(p => validateSolid(p).valid));
    noSampledCollisions(solids.parts);
  }
});

test('both partial setbacks may occupy separate segments, and intersecting or zero-clearance depths are rejected', () => {
  const valid = fixture({recess: {front: spec({depth: 200, segment: {start: 18, width: 72}}), back: spec({depth: 200, segment: {start: 126, width: 72}})}});
  assert.equal(valid.domains.ends.length, 2);
  noSampledCollisions(domainSolids(valid, true).parts);
  for (const recess of [
    {front: spec({depth: 180}), back: spec({depth: 180})},
    {front: spec({depth: 176}), back: spec({depth: 176})},
    {front: spec({depth: 200, segment: {start: 18, width: 108}}), back: spec({depth: 200, segment: {start: 90, width: 108}})},
  ]) assert.throws(() => fixture({recess}), /intersect|clearance/);
});

test('invalid segment dimensions, incomplete shape and access flags fail; every roof supports valid active recesses', () => {
  for (const patch of [{depth: 0}, {depth: -1}, {depth: Infinity}, {depth: 352},
    {segment: {start: -1, width: 48}}, {segment: {start: 180, width: 48}}, {segment: {start: 48, width: 0}},
    {segment: {start: 48, width: 8.25}}, {segment: {start: 2, width: 48}}, {segment: {start: 160, width: 54}},
    {segment: {start: NaN, width: 48}}, {segment: {start: 48, width: '72'}}, {segment: {start: 48, width: 72, extra: true}},
    {accessRequired: false}, {balconyFloor: 1}, {balconyFloor: 4}, {balconyFloor: 2.5}, {extra: 1}])
    assert.throws(() => fixture({recess: {front: spec(patch), back: null}}), JSON.stringify(patch));
  const missing = spec(); delete missing.accessRequired;
  assert.throws(() => fixture({recess: {front: missing, back: null}}));
  assert.throws(() => fixture({recess: {front: null}}));
  for (const roof of ['gable','shed','flat','hip']) assert.equal(fixture({roof,pitch:roof==='flat'?0:6,recess:{front:spec(),back:null}}).domains.active,true);
});

test('single story produces no slab or balcony; selected upper floors map to the slab below only', () => {
  const one = fixture({storyHeights: [108], recess: {front: spec(), back: null}});
  assert.equal(one.domains.floorDomains.length, 0); assert.equal(one.domains.balconyDomains.length, 0);
  assert.throws(() => fixture({storyHeights: [108], recess: {front: spec({balconyFloor: 2}), back: null}}), /existing upper floor/);
  for (const floor of [2, 3, 4]) {
    const f = fixture({storyHeights: [96, 108, 120, 132], recess: {front: spec({balconyFloor: floor}), back: null}});
    assert.equal(f.domains.balconyDomains.length, 1);
    const deck = f.domains.balconyDomains[0]; assert.equal(deck.storyIndex, floor - 2); assert.equal(deck.floorNumber, floor);
    for (const point of deck.polygon) near(point[2], f.stories[floor - 2].floorTopZ);
    near(area(deck.polygon), 36 * (f.V - 2 * f.t));
    near(f.domains.floorDomains.reduce((n, d) => n + area(d.polygon), 0), 3 * f.domains.floorAreaPerLevelIn2);
    near(f.domains.balconyAreaIn2, 36 * (f.V - 2 * f.t));
    assert.equal(f.domains.guardOutlines.length, 1); assert.equal(f.domains.guardOutlines[0].heightIn, null);
    assert.equal(f.domains.guardOutlines[0].volumeIn3, null); assert.equal(f.domains.guardOutlines[0].hardwareCount, null);
    assert.equal(f.domains.ends[0].accessOpeningGenerated, false);
    noSampledCollisions(domainSolids(f, true).parts);
  }
});

test('whole/partial front/back/both balcony solids are manifold in both roof axes and zero overhangs', () => {
  for (const ridge of ['length', 'width']) for (const floorAxis of ['length', 'width']) for (const both of [false, true]) for (const partial of [false, true]) {
    const segment = partial ? {start: 48, width: 108} : null;
    const f = fixture({ridge, floorAxis, eaveOverhang: 0, rakeOverhang: 0,
      recess: {front: spec({segment, balconyFloor: 2}), back: both ? spec({depth: 48, segment, balconyFloor: 3}) : null}});
    const solids = domainSolids(f, true);
    assert.ok(solids.parts.every(part => validateSolid(part).valid));
    disjointDomainBounds(domainSolids(f).parts);
    noSampledCollisions(solids.parts);
    for (const wall of f.domains.wallDomains.filter(w => w.storyIndex === f.stories.length - 1)) {
      assert.equal(wall.clipPlanes.length, 2);
      const solid = solids.parts.find(part => part.pieceId === `D${f.domains.wallDomains.indexOf(wall)}`);
      for (const point of solid.vertices) for (const plane of f.roofClips) assert.ok(dot(plane.normal, point) <= plane.constant + EPS);
    }
    assert.equal(f.domains.wallDomains.some(d => d.application === 'roof' || d.regionId.includes('-side-')), false);
    for (const deck of f.domains.balconyDomains) assert.equal(deck.strongAxis, floorAxis);
  }
});

test('back-only balcony mirrors front placement and restores only its selected exterior strip', () => {
  for (const ridge of ['length', 'width']) for (const segment of [null, {start: 48, width: 108}]) {
    const front = fixture({ridge, recess: {front: spec({segment, balconyFloor: 2}), back: null}});
    const back = fixture({ridge, recess: {front: null, back: spec({segment, balconyFloor: 2})}});
    const d = back.domains.balconyDomains[0];
    near(d.localBounds.u0, back.U - 36); near(d.localBounds.u1, back.U);
    near(back.domains.balconyAreaIn2, front.domains.balconyAreaIn2);
    near(back.domains.floorAreaPerLevelIn2, front.domains.floorAreaPerLevelIn2);
    disjointDomainBounds(domainSolids(back).parts);
    assert.equal(back.domains.guardOutlines[0].points.every(p => Math.abs(back.local(p)[0] - back.U) < EPS), true);
  }
});

test('partial return blanks contain the ridge peak when the roof crosses their thickness', () => {
  for (const ridge of ['length', 'width']) for (const wallPly of ['TL300S', 'TL500S', 'TL700S']) for (const tag of ['low', 'high']) {
    const t = thickness[wallPly], V = ridge === 'length' ? defaults.width : defaults.length;
    const segment = {start: tag === 'low' ? V/2-t/2 : V/2+t/2-40, width: 40};
    const f = fixture({ridge, wallPly, storyHeights: [108], recess: {front: spec({segment}), back: null}});
    const wall = f.domains.wallDomains.find(d => d.regionId === `story-1-return-front-${tag}`);
    near(Math.max(...wall.rawDomain.map(p => p[2])), f.eaveZ + f.state.pitch/12 * V/2);
    const solid = domainSolids(f).parts.find(p => p.id === `D${f.domains.wallDomains.indexOf(wall)}`);
    for (const offset of [-t*.37, 0, t*.37]) {
      const v = V/2 + offset, z = f.eaveZ + f.state.pitch/12 * Math.min(v, V-v);
      assert.equal(occupied(solid, f.world(18, v, z-1e-4)), true, `${ridge}/${wallPly}/${tag}: return misses roof underside across its thickness`);
    }
  }
});

test('recess domain boundaries and stock directions remain independent of chosen source joint profiles', () => {
  const patch = {recess: {front: spec({segment: {start: 48, width: 108}, balconyFloor: 2}), back: spec({balconyFloor: 3})}};
  const reference = fixture({...patch, joint: 'butt'}).domains;
  for (const joint of ['butt', 'half_lap', 'recessed_spline']) for (const splinePanelGap of [0, .125, .25]) for (const splineThickness of [null, .75]) {
    const current = fixture({...patch, joint, splinePanelGap, splineThickness}).domains;
    assert.deepEqual(current, reference);
  }
});

test('floor partitions have disjoint area and maximal connected strong-axis spans', () => {
  const U = 360, V = 216, t = 4.125;
  const removals = [{u0: t, u1: 40.125, v0: 48, v1: 156}, {u0: 307.875, u1: U - t, v0: 72, v1: 180}];
  for (const strongAlongU of [true, false]) {
    const rectangles = partitionFloor(U, V, t, removals, strongAlongU);
    near(rectangles.reduce((n, r) => n + (r.u1 - r.u0) * (r.v1 - r.v0), 0), (U - 2*t)*(V - 2*t) - 84*108);
    for (let i = 0; i < rectangles.length; i++) for (let j = i + 1; j < rectangles.length; j++) {
      const a = rectangles[i], b = rectangles[j];
      assert.ok(Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) <= EPS || Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) <= EPS);
    }
    for (const r of rectangles) {
      const widthMiddle = strongAlongU ? (r.v0 + r.v1)/2 : (r.u0 + r.u1)/2;
      const start = strongAlongU ? r.u0 : r.v0, end = strongAlongU ? r.u1 : r.v1;
      const cuts = removals.filter(cut => strongAlongU ? widthMiddle > cut.v0 && widthMiddle < cut.v1 : widthMiddle > cut.u0 && widthMiddle < cut.u1);
      const same = (a, b) => Math.abs(a - b) < EPS;
      const boundary = value => same(value, t) || same(value, (strongAlongU ? U : V) - t) || cuts.some(cut => same(value, strongAlongU ? cut.u0 : cut.v0) || same(value, strongAlongU ? cut.u1 : cut.v1));
      assert.ok(boundary(start) && boundary(end), 'span ended at an invented cross-span partition');
    }
  }
});

test('geometry, sources and clone remain deterministic without mutating state or supplied clips', () => {
  const patch = {recess: {front: spec({segment: {start: 48, width: 108}, balconyFloor: 2}), back: spec({balconyFloor: 3})}};
  const f = fixture(patch), before = JSON.stringify([f.state, f.roofClips]);
  const again = createRecessDomains(f.state, {wallThickness: f.t, floorThickness: f.ft, stories: f.stories, eaveZ: f.eaveZ, roofClips: f.roofClips});
  assert.deepEqual(again, f.domains); assert.equal(JSON.stringify([f.state, f.roofClips]), before);
  const copy = cloneRecess(f.state.recess); copy.front.segment.start = 60;
  assert.equal(f.state.recess.front.segment.start, 48);
  assert.equal(f.domains.structuralApproval, false);
  assert.ok(f.domains.review.some(s => s.includes('Weather-exposed CLT')));
  assert.ok(f.domains.review.some(s => s.includes('No door or window')));
  assert.ok([...f.domains.wallDomains, ...f.domains.floorDomains, ...f.domains.balconyDomains].every(d => d.source.kind === 'conceptual_geometry'));
});
