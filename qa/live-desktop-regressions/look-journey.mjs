// The Look step in desktop Chrome at 1440x900: every picture tile and swatch visibly changes the 3D house, hover previews
// and puts back, one click is one Undo step, the look survives a reload, and the design package lists the finishes.
// Usage: STERLING_QA_URL=http://127.0.0.1:4184/visualizer/index.html node look-journey.mjs   (screenshots go to ../agent-look/)
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4173/visualizer/index.html',out=new URL('../agent-look/journey/',import.meta.url);fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const builderWords=/\b(ply|psf|sku|TL[357]00S\d*|layup|span table|stock panel|saw cut|strong direction|keep-open|zone-\d+|wall-\d+|room-\d+|null|undefined|NaN)\b/i;
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000}).then(()=>page.waitForTimeout(250));
const clip={x:380,y:130,width:1040,height:700},undo=process.platform==='darwin'?'Meta+z':'Control+z';
async function boot(){const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();page.errors=[];page.on('pageerror',e=>page.errors.push(e.message));await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});return page;}
async function open(page,id){await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');await page.locator('#stepRail [data-category="look"]').click();await page.waitForTimeout(700);}
const grab=page=>page.screenshot({clip});
// How many pixels differ between two screenshots, decoded in the page.
const diff=(page,a,b)=>page.evaluate(async([x,y])=>{const load=s=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src='data:image/png;base64,'+s;}),[A,B]=await Promise.all([load(x),load(y)]),c=document.createElement('canvas');c.width=A.width;c.height=A.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(A,0,0);const da=g.getImageData(0,0,c.width,c.height).data;g.drawImage(B,0,0);const db=g.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<da.length;i+=4)if(Math.abs(da[i]-db[i])+Math.abs(da[i+1]-db[i+1])+Math.abs(da[i+2]-db[i+2])>24)n++;return n;},[a.toString('base64'),b.toString('base64')]);
const pressed=page=>page.locator('.category-body [data-look][aria-pressed=true]').evaluateAll(es=>es.map(e=>e.dataset.look));
// Each choice, in an order where every one differs from the one before it.
const CHOICES=['wall.kind:smooth','wall.color:#a9b8a0','wall.color:#5f7a8a','wall.kind:batten','wall.kind:stucco','wall.kind:wood','wall.color:#8a5a35','roof.kind:shingle','roof.kind:shake','roof.kind:metal','roof.color:#3d5a48','roof.color:#8a4b3c','trim:#3a3f44','trim:#f4f1ea','door:#244a63','door:#c9a24a','windowFrame:#f4f1ea','windowFrame:#222222','post:round','post:tapered','post:square','rail:picket','rail:cable','rail:none','rail:simple'];
const report=[];
for(const id of ['cabin','family','ranch']){
 const page=await boot();await open(page,id);
 const text=await page.locator('#houseBody').innerText();assert.doesNotMatch(text,builderWords,id+': builder words in the Look step: '+text.match(builderWords)?.[0]);
 assert.ok(await page.locator('.category-body [data-look]').count()>=40,id+': tiles and swatches');
 let last=await grab(page);fs.writeFileSync(new URL(id+'-00-start.png',out),last);
 const porch=await page.evaluate(()=>/shows once you add one/.test(document.getElementById('houseBody').innerText))===false;
 for(const [i,spec] of CHOICES.entries()){
  const button=page.locator('[data-look="'+spec+'"]');
  if(await button.getAttribute('aria-pressed')==='true')continue;
  // Hover shows it before it is picked; moving away puts the committed look back.
  await button.hover();await page.waitForTimeout(450);const hovered=await grab(page);
  await page.mouse.move(700,450);await page.waitForTimeout(450);const away=await grab(page);
  await button.click();await settle(page);await page.mouse.move(700,450);await page.waitForTimeout(400);const picked=await grab(page);
  const change=await diff(page,last,picked),hoverGap=await diff(page,hovered,picked),back=await diff(page,last,away);
  const noPorchPart=!porch&&/^(post|rail)/.test(spec),noPosts=/^post/.test(spec)&&id==='ranch';
  if(noPorchPart||noPosts)assert.ok(change<40,id+' '+spec+': a house with nothing to show it changes nothing ('+change+')');
  else assert.ok(change>(/^(door|windowFrame)/.test(spec)?25:120),id+' '+spec+': the 3D house visibly changes ('+change+' px)');
  assert.ok(back<40,id+' '+spec+': moving away puts the house back ('+back+' px)');
  assert.ok(hoverGap<40,id+' '+spec+': hover previewed exactly what the click gave ('+hoverGap+' px)');
  assert.ok((await pressed(page)).includes(spec),id+' '+spec+': tile shows picked');
  if(i%4===0)fs.writeFileSync(new URL(id+'-'+String(i).padStart(2,'0')+'-'+spec.replace(/[^a-z0-9]+/gi,'-')+'.png',out),picked);
  report.push({id,spec,change,hoverGap,back});last=picked;
 }
 // One click, one Undo.
 const before=await pressed(page),was=await grab(page);
 const next=CHOICES.find(s=>!before.includes(s));await page.locator('[data-look="'+next+'"]').click();await settle(page);
 const after=await pressed(page);assert.notDeepEqual(after,before);
 await page.keyboard.press(undo);await settle(page);assert.deepEqual(await pressed(page),before,id+': one Undo reverses one look click');
 await page.mouse.move(700,450);await page.waitForTimeout(450);
 assert.ok(await diff(page,was,await grab(page))<40,id+': Undo redraws the previous look');
 assert.equal(await page.evaluate(()=>document.getElementById('errorBanner').hidden),true);
 // History names it in words.
 await page.locator('#historyButton').click();assert.match(await page.locator('#historyButton').evaluate(()=>document.body.innerText),/(Walls|Roof|Trim|Doors|Window frames|Porch posts|Railing|Wall colour|Roof colour) → /);await page.keyboard.press('Escape');
 // The look survives a reload.
 const chosen=await pressed(page),snap=await grab(page);await page.reload();await page.locator('#loading').waitFor({state:'hidden'});await settle(page);
 if(await page.locator('#startScreen').isVisible())await page.locator('#startScreen [data-action="close-start"]').click().catch(()=>{});
 await page.locator('#stepRail [data-category="look"]').click();await page.waitForTimeout(900);
 assert.deepEqual(await pressed(page),chosen,id+': the look is still there after a reload');
 assert.ok(await diff(page,snap,await grab(page))<250,id+': and so is the picture');
 // The design package lists the finishes, separate from the panels, with no prices.
 await page.locator('#getDesign').click();await page.waitForTimeout(1200);
 const pkg=await page.locator('.package').innerText();assert.match(pkg,/Finishes/);assert.match(pkg,/Outside walls[\s\S]*ft²/);assert.match(pkg,/Roof[\s\S]*ft²/);
 const finishes=pkg.slice(pkg.indexOf('Finishes'),pkg.indexOf('What still needs engineering'));assert.doesNotMatch(finishes,/\$|price|cost|brand|ply|psf/i);
 fs.writeFileSync(new URL(id+'-package-finishes.txt',out),finishes);
 await page.screenshot({path:new URL(id+'-package.png',out).pathname});
 assert.deepEqual(page.errors,[],id+': page errors');await page.context().close();
 console.log('PASS',id,CHOICES.length,'choices');
}
fs.writeFileSync(new URL('report.json',out),JSON.stringify(report,null,1));
await browser.close();
