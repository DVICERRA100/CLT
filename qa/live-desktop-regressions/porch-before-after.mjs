// Before/after screenshots of every starter's porch (Porch step, framed from the front) against two running apps: the
// base commit (STERLING_QA_BASE_URL) and this checkout (STERLING_QA_URL). Saved porches are not converted, so each pair
// must match pixel for pixel. Screenshots go to ./porches/.
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const now=process.env.STERLING_QA_URL??'http://127.0.0.1:4173',base=process.env.STERLING_QA_BASE_URL;
if(!base)throw Error('Set STERLING_QA_BASE_URL to the base commit\'s app');
const output=new URL('./porches/',import.meta.url);fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
async function porch(url,id){
 const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});
 await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000});if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
 await page.locator('#stepRail [data-category="porch"]').click();await page.waitForTimeout(1500);
 const shot=await page.locator('canvas').first().screenshot();await page.close();return shot;
}
let failed=0;
for(const id of ['cabin','family','carriage']){
 const a=await porch(base,id),b=await porch(now,id);
 fs.writeFileSync(new URL(id+'-before.png',output),a);fs.writeFileSync(new URL(id+'-after.png',output),b);
 try{assert.ok(a.equals(b),id+': the porch looks different');console.log('SAME '+id);}catch(e){failed++;console.log('DIFF '+id);}
}
await browser.close();process.exit(failed?1:0);
