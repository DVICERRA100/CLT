// Desktop journey for the approximate cost, in headless Chrome at 1440 x 900 against a running server:
//   STERLING_QA_URL=http://127.0.0.1:4185 node browser-pricing-check.mjs
// Starter -> the card's one line moves with a resize -> the note -> a slider preview shows its change -> the package table -> builder view.
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4173',out=new URL('../qa/agent-pricing/',import.meta.url);fs.mkdirSync(out,{recursive:true});
const shot=(page,name,opts={})=>page.screenshot({path:new URL(name,out).pathname,...opts});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const settle=()=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000}).then(()=>page.waitForTimeout(200));
const builderWords=/\b(ply|psf|sku|TL[357]00S\d*|layup|span table|stock panel|saw cut|strong direction|keep-open|zone-\d+|wall-\d+|room-\d+|null|undefined|NaN)\b/i;
const homeSurfaces=['#stepRail','#houseBody','#summaryCard','#objectMenu','#toast','#errorBanner','#viewBar','#modeBar','#noticePill','#toolDock'];
const range=text=>{const m=text.match(/about \$([\d,]+) to \$([\d,]+)/);assert.ok(m,'a price line: '+text);return [m[1],m[2]].map(v=>Number(v.replace(/,/g,'')));};
async function scan(label){
  const text=await page.evaluate(({surfaces})=>surfaces.map(s=>[...document.querySelectorAll(s)].filter(e=>!e.hidden&&e.offsetParent!==null).map(e=>e.innerText).join(' ')).join(' | '),{surfaces:homeSurfaces});
  assert.equal(text.match(builderWords),null,label+': builder vocabulary on the design screen: '+text.match(builderWords)?.[0]);return text;
}
const results={};
try{
  await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});
  await page.locator('[data-starter="cabin"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle();
  if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
  // 1. The card: one quiet line, labelled approximate.
  const card=page.locator('#summaryCard');await card.locator('.price-line').waitFor();
  const text=await card.innerText();assert.match(text,/about \$[\d,]+ to \$[\d,]+/);assert.match(text,/approximate/);await scan('cabin card');
  results.cabin=range(await card.locator('.price-line').innerText());await shot(page,'01-cabin-card.png');
  // 2. The note.
  await card.locator('.price-note>summary').click();
  const note=await card.locator('.price-note-body').innerText();
  assert.match(note,/Approximate, from public online prices read on/);assert.match(note,/Not a quote/);assert.match(note,/Counted:/);assert.match(note,/Not counted:/);
  await scan('cabin note');await shot(page,'02-cabin-note-open.png');
  await card.locator('.price-sources>summary').click();
  const links=await card.locator('.price-sources a').evaluateAll(a=>a.map(x=>x.href));assert.ok(links.length>=10&&links.every(h=>h.startsWith('https://')),links.length+' source links');
  await card.locator('.price-note-body').evaluate(e=>{e.scrollTop=e.scrollHeight;});await shot(page,'03-cabin-sources-open.png');
  await card.locator('.price-note>summary').click();
  // 3. Resize: the range follows the house.
  await page.locator('#stepRail [data-category="size"]').click();
  for(const [key,value] of [['length',"34'"],['length',"20'"]]){
    await page.locator('[data-edit="'+key+'"]').click();await page.keyboard.type(value);await page.keyboard.press('Enter');await settle();
    results[key+value]=range(await card.locator('.price-line').innerText());await scan('resize '+key+' '+value);
  }
  assert.ok(results["length34'"][0]>results.cabin[0],'a longer cabin costs more: '+JSON.stringify(results));
  assert.ok(results["length20'"][1]<results.cabin[1],'a shorter cabin costs less: '+JSON.stringify(results));
  await shot(page,'04-cabin-shorter.png');
  // 4. A slider preview shows its change beside the range, like the panel count. Hold the thumb mid-drag, then let go.
  const track=await page.locator('[data-slider="length"]').boundingBox();await page.mouse.move(track.x+track.width*0.25,track.y+track.height/2);await page.mouse.down();
  await page.mouse.move(track.x+track.width*0.55,track.y+track.height/2,{steps:8});
  await page.waitForFunction(()=>document.querySelector('#summaryCard .price-line .stat-delta'),null,{timeout:20000}).catch(()=>{});
  results.previewDelta=await card.locator('.price-line .stat-delta').allInnerTexts();results.previewLine=range(await card.locator('.price-line').innerText());
  results.previewPanels=await card.locator('.panels-stat').innerText();await shot(page,'05-slider-preview-delta.png');
  assert.ok(results.previewDelta.length===1&&/^[+−]\$[\d,]+$/.test(results.previewDelta[0]),'a change shown beside the range: '+JSON.stringify(results.previewDelta));
  await page.mouse.up();await settle();
  // 5. Other starters carry a plausible range.
  for(const id of ['adu','family','ranch','carriage','blank']){
    await page.locator('#fileMenu').click();await page.locator('[data-action="open-start"]').click();await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle();
    if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
    results[id]=range(await card.locator('.price-line').innerText());await scan(id);
  }
  await shot(page,'06-carriage-card.png');
  await page.locator('#fileMenu').click();await page.locator('[data-action="open-start"]').click();await page.locator('[data-starter="family"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle();
  if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
  await page.locator('#stepRail [data-category="size"]').click();await shot(page,'06b-family-card.png');
  // 5b. Finishes: the family's look (board and batten, shingles, tapered posts; no porch railing) is a "Finishes" row on the
  // card, and picking another look moves it and the total.
  const finishRow=()=>card.locator('.price-breakdown [data-category="finishes"]');
  await finishRow().waitFor();const amount=async()=>range('about '+(await finishRow().locator('.pb-amount').innerText()));
  results.familyFinishes=await amount();results.familyTotal=range(await card.locator('.price-line').innerText());
  assert.match(await finishRow().innerText(),/^Finishes\s+\$[\d,]+ to \$[\d,]+/);
  await card.evaluate(e=>e.scrollIntoView({block:'start'}));await shot(page,'10-family-card-finishes.png');
  await page.locator('#stepRail [data-category="look"]').click();
  await page.locator('[data-look="roof.kind:shake"]').click();await settle();await finishRow().waitFor();
  results.shakeFinishes=await amount();results.shakeTotal=range(await card.locator('.price-line').innerText());
  assert.ok(results.shakeFinishes[0]>results.familyFinishes[0]&&results.shakeTotal[1]>results.familyTotal[1],'wood shakes cost more than shingles: '+JSON.stringify([results.familyFinishes,results.shakeFinishes]));
  await page.locator('[data-look="wall.kind:stucco"]').click();await settle();await finishRow().waitFor();
  assert.match(await finishRow().innerText(),/stucco not priced/);results.stuccoFinishes=await amount();
  assert.ok(results.stuccoFinishes[1]<results.shakeFinishes[1],'stucco has no price, so it leaves the total: '+JSON.stringify(results.stuccoFinishes));
  await card.evaluate(e=>e.scrollIntoView({block:'start'}));await shot(page,'11-family-stucco-shakes-card.png');
  await scan('family look changes');
  // Back to the family's own look for the package and builder view.
  for(let i=0;i<2;i++){await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');await settle();}
  results.undoneFinishes=await amount();assert.deepEqual(results.undoneFinishes,results.familyFinishes,'Undo brings the finishes price back');
  // 6. The design package: line-by-line table, the sentence, the sources.
  await page.locator('#getDesign').click();await page.locator('#designPackage .price-package').waitFor();
  const pkg=await page.locator('#designPackage .price-package').innerText();
  assert.match(pkg,/Approximate, from public online prices retrieved [A-Z][a-z]+ \d+, 2026; not a quote/);assert.match(pkg,/Total, materials counted here/);assert.match(pkg,/Not counted in this estimate/);
  assert.doesNotMatch(pkg,/\b(null|undefined|NaN)\b/);
  const rows=await page.locator('#designPackage .price-package tbody tr').count();assert.ok(rows>=4,'rows: '+rows);
  await page.locator('#designPackage .price-package h2').evaluate(e=>{e.scrollIntoView({block:'start'});document.getElementById('designPackage').scrollBy(0,-100);});await page.waitForTimeout(150);await shot(page,'07-package-estimate.png');
  const pkgBox=await page.locator('#designPackage .price-package').boundingBox();
  await page.screenshot({path:new URL('08-package-estimate-full.png',out).pathname,fullPage:false});
  assert.match(await page.locator('#designPackage').innerText(),/The cost above is approximate, from public online prices, and is not a quote/);
  // The package's Finishes row and its parts.
  const fin=page.locator('#designPackage .price-by-part tr.cat-row',{hasText:'Finishes'});assert.equal(await fin.count(),1);
  assert.match(await fin.innerText(),/Finishes\s+[\d,]+ ft² of board and batten[^\n]*\$[\d,]+\s+\$[\d,]+\s+\$[\d,]+/);
  const subs=await page.locator('#designPackage .price-by-part tr.cat-sub td:first-child').allInnerTexts();
  for(const part of ['Board and batten panels','Battens','Asphalt shingles','Trim boards','Fascia boards','Tapered porch columns'])assert.ok(subs.includes(part),part+' under Finishes: '+subs.join(', '));
  await fin.evaluate(e=>{e.scrollIntoView({block:'start'});document.getElementById('designPackage').scrollBy(0,-160);});await page.waitForTimeout(150);await shot(page,'12-package-finishes.png');
  await page.locator('[data-action="close-package"]').first().click();
  // 7. Builder view: the full breakdown.
  await page.locator('#fileMenu').click();await page.locator('[data-action="toggle-builder"]').click();await page.keyboard.press('Escape');
  await page.locator('#stepRail [data-category="build"]').click();await page.locator('[data-build-tab="parts"]').click();
  await page.locator('.price-builder').waitFor();
  const bv=await page.locator('.price-builder').innerText();assert.match(bv,/Cost estimate/);assert.match(bv,/low confidence/);assert.match(bv,/Not counted/);
  await page.locator('.price-builder').scrollIntoViewIfNeeded();await shot(page,'09-builder-view-estimate.png');
  assert.deepEqual(errors,[],'page errors: '+errors.join('; '));
  console.log('PASS pricing journey',JSON.stringify(results));
}catch(e){console.log('FAIL',e.message);await shot(page,'failure.png').catch(()=>{});process.exitCode=1;}
finally{await browser.close();}
