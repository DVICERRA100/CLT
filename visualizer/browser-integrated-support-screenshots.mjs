// Capture reviewed combined-model views in a separate authorized browser page.
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import {integratedSupportState} from './support-view-fixtures.mjs';

const endpoint=process.argv[2];
if(!endpoint)throw Error('Supply an authorized CDP URL.');
const qa=new URL('../qa/rebuild/',import.meta.url);
fs.mkdirSync(qa,{recursive:true});
const browser=await chromium.connectOverCDP(endpoint);
const page=await browser.contexts()[0].newPage();
try{
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(process.argv[3]||'http://127.0.0.1:4173');
 await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');
 for(const roof of ['gable','shed','flat','hip']){
  const state=integratedSupportState({roof,ridge:'length',recessShape:'both',kind:'beam_columns',storyCount:3});
  await page.evaluate(state=>window.shellStudy.setState(state),state);
  await page.locator('#roofVisible').uncheck();
  await page.evaluate(()=>{window.shellStudy.setFloorLevel(null);window.shellStudy.setPreset('iso');});
  await page.screenshot({path:new URL(`integrated-support-${roof}.png`,qa).pathname,fullPage:true});
 }
}finally{await page.close();await browser.close();}
