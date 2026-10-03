// Targeted display-only regression: selected wall readability and trusted touch.
// Uses an isolated context, leaving the retained handover page and storage intact.
import {chromium} from './node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {footprintPreset} from './footprint.mjs';

const endpoint=process.argv[2];if(!endpoint)throw Error('Supply the owned handover CDP endpoint.');
const report={completed:false,errors:[],pageErrors:[],checks:[]},qa=new URL('../qa/rebuild/',import.meta.url);
const write=()=>fs.writeFileSync(new URL('browser-wall-handle-size-validation.json',qa),JSON.stringify(report,null,2)+'\n');
const browser=await chromium.connectOverCDP(endpoint),context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3}),page=await context.newPage();
page.on('pageerror',e=>report.pageErrors.push(e.message));
const fixture=footprintPreset(structuredClone(defaults),'l');
const read=()=>page.evaluate(()=>{const s=window.shellStudy,active=s.wallEdit.active;return {state:s.state,save:active?null:s.save(),csv:active?null:s.csv(),q:s.model.materials,totals:s.model.totals,solidTotals:s.solids.totals,solids:s.solids,view:s.view,walls:s.exteriorWalls,wallEdit:s.wallEdit};});
const equalPhysical=(a,b)=>{for(const k of ['state','save','csv','q','totals','solidTotals','solids'])assert.deepEqual(b[k],a[k],k);};
const check=(name,details={})=>{report.checks.push({name,...details});write();console.log(name);};
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>a.map(v=>v/Math.hypot(...a));
const dimensions=(snapshot,id)=>{const h=snapshot.view.handles.find(h=>h.segmentId===id&&h.visible);assert.ok(h);assert.ok(h.markerDiameterCss>=20-1e-8&&h.markerDiameterCss<=28+1e-8);assert.ok(h.labelSizeCss[0]>=72-1e-8&&h.labelSizeCss[0]<=96+1e-8);assert.ok(h.labelSizeCss[1]>=36-1e-8&&h.labelSizeCss[1]<=48+1e-8);return h;};
try{
 await page.goto('http://127.0.0.1:4173/visualizer/index.html');await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');
 await page.evaluate(state=>window.shellStudy.setState(state),fixture);
 await page.locator('#inspectorOpen').click();
 for(const step of [2,3]){await page.locator('#workflowNext').click();await page.waitForFunction(n=>window.shellStudy.workflow.step===n,step);}
 const wall=(await read()).walls.find(e=>e.index===3);assert.ok(wall);
 await page.locator(`[data-exterior-wall="${wall.id}"]`).click();await page.locator('#editExterior3D').click();await page.locator('#inspectorClose').click();
 await page.addStyleTag({content:'#stage{height:200px!important;min-height:200px!important}#three{height:200px!important;min-height:200px!important}'});
 await page.waitForFunction(()=>Math.abs(window.shellStudy.view.height-200)<1);await page.locator('#resetView').click();
 const before=await read(),h=dimensions(before,wall.id);assert.equal(before.view.height,200);assert.equal(before.view.mode,'edit');assert.equal(before.view.floorMode,'all');
 // The selected point and drag axis are exact physical metadata, not a shifted icon.
 const worldBefore=[...h.world],axisBefore=[...h.axis];
 check('200px mobile canvas has a 20–28px selected marker and a readable 72–96px label',{canvas:[before.view.width,before.view.height],markerDiameterCss:h.markerDiameterCss,labelSizeCss:h.labelSizeCss,segmentId:wall.id,world:h.world,axis:h.axis});
 await page.screenshot({path:new URL('mobile-selected-wall-handle-size.png',qa).pathname,scale:'css'});
 await page.locator('#displayControls > summary').click();
 for(let i=0;i<6;i++)await page.locator('#zoomOut').click();
 const zoomedOut=await read();dimensions(zoomedOut,wall.id);equalPhysical(before,zoomedOut);assert.deepEqual(zoomedOut.view.options,before.view.options);assert.deepEqual(dimensions(zoomedOut,wall.id).world,worldBefore);assert.deepEqual(dimensions(zoomedOut,wall.id).axis,axisBefore);
 await page.locator('#resetView').click();await page.locator('#displayControls > summary').click();
 const touchBefore=await read(),handle=dimensions(touchBefore,wall.id),camera=touchBefore.view.camera,forward=unit(sub(camera.target,camera.position)),right=unit(cross(forward,camera.up)),up=unit(cross(right,forward)),delta=handle.axis.map(v=>v*6);
 const dx=dot(delta,right)*touchBefore.view.width/(camera.right-camera.left)*touchBefore.view.zoom,dy=-dot(delta,up)*touchBefore.view.height/(camera.top-camera.bottom)*touchBefore.view.zoom;
 const cdp=await context.newCDPSession(page),touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{id:1,x,y,radiusX:1,radiusY:1,force:1}]});
 await touch('touchStart',...handle.screen);
 for(let i=1;i<=8;i++){await touch('touchMove',handle.screen[0]+dx*i/8,handle.screen[1]+dy*i/8);await page.waitForTimeout(25);}
 const active=await read();assert.equal(active.wallEdit.active,true);assert.equal(active.wallEdit.valid,true);assert.ok(Math.abs(active.view.wallDrag.offsetIn-6)<.25);assert.notDeepEqual(active.state,touchBefore.state);
 await touch('touchEnd');await page.locator('#undo').click();const restored=await read();equalPhysical(touchBefore,restored);assert.deepEqual(restored.view.options,touchBefore.view.options);
 check('Trusted touch begins at the enlarged marker center, moves six inches on its original plane and Undo restores exact physical/save/CSV quantities',{offsetIn:active.view.wallDrag.offsetIn,axis:handle.axis,center:handle.screen});
 await page.setViewportSize({width:1440,height:1000});await page.waitForFunction(()=>window.shellStudy.view.width>800);
 await page.locator('#resetView').click();
 if(await page.locator('#displayControls').getAttribute('open')===null)await page.locator('#displayControls > summary').click();
 for(let i=0;i<14;i++)await page.locator('#zoomIn').click();
 const desktop=await read();const d=dimensions(desktop,wall.id);equalPhysical(before,desktop);assert.deepEqual(desktop.view.options,before.view.options);
 assert.equal(d.markerDiameterCss,28);assert.equal(d.labelSizeCss[0],96);
 const worldPerCssPixel=(desktop.view.camera.top-desktop.view.camera.bottom)/desktop.view.zoom/desktop.view.height,legacyDiameter=2*Math.max(fixture.length,fixture.width,...fixture.storyHeights)*.012/worldPerCssPixel;
 for(const global of desktop.view.handles.filter(h=>h.kind==='overall_dimension'))assert.ok(Math.abs(global.markerDiameterCss-legacyDiameter)<1e-8,'Global dimension marker retains its original world size');
 check('Desktop zoom caps selected marker and label without enlarging global handles or changing physical state',{canvas:[desktop.view.width,desktop.view.height],markerDiameterCss:d.markerDiameterCss,labelSizeCss:d.labelSizeCss,global:desktop.view.handles.filter(h=>h.kind==='overall_dimension').map(h=>({key:h.key,diameter:h.markerDiameterCss}))});
 assert.deepEqual(report.pageErrors,[]);report.completed=true;
}catch(e){report.errors.push(e.message);report.failure=e.stack;console.error(e.stack);process.exitCode=1;}
finally{write();await context.close();await browser.close();}
console.log(JSON.stringify({completed:report.completed,errors:report.errors,checks:report.checks.length}));
