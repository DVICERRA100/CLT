// Fresh isolated Chrome per regression. Never attaches to a user's browser.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const scripts=process.argv.slice(2);
const names=scripts.length?scripts:[
  'browser-v2-check','browser-extension-check','browser-recess-check',
  'browser-visibility-check','browser-support-check','browser-support-view-check',
  'browser-integrated-support-check','browser-integrated-support-view-check',
];
if(names.some(n=>!/^[a-z0-9-]+$/.test(n)))throw Error('Use local harness names without extensions.');
const chrome=process.env.STERLING_QA_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const qa=new URL('../qa/rebuild/',import.meta.url);
const report={completed:false,release:'sterling-house-study-v2.7',localOrigin:'http://127.0.0.1:4173',results:[],errors:[]};
const ledger=new URL('browser-footprint-regression-processes.txt',qa);
await fs.writeFile(ledger,'Fresh isolated Chrome processes; each profile is temporary and owned by this runner.\n');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
for(const name of names){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'sterling-footprint-regression-'));
  const proc=spawn(chrome,['--headless=new','--remote-debugging-port=0','--remote-allow-origins=*',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--use-angle=swiftshader','--enable-unsafe-swiftshader','about:blank'],{stdio:'ignore'});
  let endpoint;
  try{
    for(let i=0;i<200;i++){
      try{const active=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).trim().split('\n');endpoint=`ws://127.0.0.1:${active[0]}${active[1]}`;break;}catch{}
      if(proc.exitCode!==null)throw Error(`Owned Chrome exited ${proc.exitCode}`);
      await delay(100);
    }
    if(!endpoint)throw Error('Owned Chrome CDP endpoint did not become ready.');
    console.log(`Running ${name} in fresh isolated Chrome`);
    const log=new URL(`${name}-footprint-regression.txt`,qa);
    const result=await new Promise(resolve=>{
      const child=spawn(process.execPath,[`${name}.mjs`,endpoint],{cwd:new URL('.',import.meta.url),stdio:['ignore','pipe','pipe']});
      const chunks=[];child.stdout.on('data',c=>chunks.push(c));child.stderr.on('data',c=>chunks.push(c));
      child.on('error',error=>resolve({exitCode:1,output:String(error)}));
      child.on('close',exitCode=>resolve({exitCode,output:Buffer.concat(chunks).toString()}));
    });
    await fs.writeFile(log,result.output);
    const row={name,exitCode:result.exitCode,log:path.relative(new URL('..',import.meta.url).pathname,log.pathname)};
    report.results.push(row);await fs.appendFile(ledger,JSON.stringify(row)+'\n');
    console.log(`${name}: exit ${result.exitCode}`);
    if(result.exitCode!==0)report.errors.push(`${name} failed; inspect ${row.log}`);
  }catch(error){report.errors.push(`${name}: ${error.message}`);report.results.push({name,exitCode:1,error:error.message});}
  finally{proc.kill('SIGTERM');await delay(200);await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}
report.completed=report.results.length===names.length;
report.verifiedAtUTC=new Date().toISOString();report.processLedger='qa/rebuild/browser-footprint-regression-processes.txt';report.allLegacyProcesses=report.results.length;
await fs.writeFile(new URL('browser-regression-run.json',qa),JSON.stringify(report,null,2)+'\n');
if(report.errors.length){console.error(report.errors.join('\n'));process.exitCode=1;}
