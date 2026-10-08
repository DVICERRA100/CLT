// Why saved porches stay in shell.recess: for every starter's porch, built as it is saved and as the nearest floor-outline
// equivalent (porch-outlines.mjs, a balcony open to the sky), what differs. A conversion on load would change every one
// of these houses, so none is converted (floors-fingerprint.mjs shows they still build byte-identically).
//   node qa/live-desktop-regressions/porch-outline-probe.mjs
import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(new URL('../..',import.meta.url).pathname),V=root+'/visualizer/';
const {starters,starterProject}=await import(V+'builder-starters.mjs');
const {buildBuilderProject}=await import(V+'builder-build.mjs');
const {changeShell}=await import(V+'builder-resize.mjs');
const {withOutlineSetback}=await import(V+'porch-outlines.mjs');
const catalog=JSON.parse(fs.readFileSync(root+'/data/panels.json')).records,joints=JSON.parse(fs.readFileSync(V+'joints.json'));
const summary=p=>{const m=buildBuilderProject(p,catalog,joints).model,roof=m.pieces.filter(x=>x.application==='roof'),xs=roof.flatMap(x=>x.polygon.map(q=>q[0]));
  return {pieces:m.pieces.length,stock:m.totals?.stockCount??null,roofX:[Math.round(Math.min(...xs)),Math.round(Math.max(...xs))],railings:m.guardOutlines.length,
    upperWalls:m.pieces.filter(x=>x.application==='wall'&&x.storyIndex>0).length,decks:m.pieces.filter(x=>x.application==='balcony').length};};
const lines=[];
for(const s of starters){const p=starterProject(s.id);
  for(const end of ['front','back']){const r=p.shell.recess[end];if(!r)continue;
    const cases=[['as saved',p]];
    if(p.shell.storyHeights.length>1){const sh=structuredClone(p.shell);sh.recess[end]={...r,startFloor:2,balconyFloor:2};cases.push(['balcony under the roof',changeShell(p,sh).project]);}
    for(const [label,q] of cases){
      const saved=summary(q);let sky;
      if(q.shell.storyHeights.length<2)sky='not representable: floor outlines start at floor 2 and the ground floor is the drawn outline, so an open porch under the roof has no floor-outline form';
      else{const sh=structuredClone(q.shell);sh.supportLayout.assemblies=sh.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'));const spec={depth:r.depth,segment:r.segment,startFloor:2};sh.recess[end]=null;
        try{sky=summary(changeShell(q,withOutlineSetback(sh,end,spec)).project);}catch(e){sky='refused: '+e.message;}}
      lines.push(`${s.id} ${end} porch (${label}): saved ${JSON.stringify(saved)}\n   as floor outlines ${typeof sky==='string'?sky:JSON.stringify(sky)}`);
    }}}
console.log(lines.join('\n'));
