// The browser the desktop journeys drive. Desktop Chrome by default; STERLING_QA_BROWSER=webkit runs the same journeys
// in Playwright's WebKit (the engine behind Safari on the Mac), STERLING_QA_WEBKIT overriding where it is installed.
// WebKit refuses some ports outright (4190 is one: "Not allowed to use restricted network port"); serve on 4191 or 4173.
import os from 'node:os';
import {chromium,webkit} from '../../visualizer/node_modules/playwright-core/index.mjs';

export const engine=process.env.STERLING_QA_BROWSER==='webkit'?'webkit':'chrome';
export function launchBrowser({chromeArgs=[]}={}){
 if(engine==='webkit')return webkit.launch({headless:true,executablePath:process.env.STERLING_QA_WEBKIT??os.homedir()+'/Library/Caches/ms-playwright/webkit-2336/pw_run.sh'});
 return chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:chromeArgs});
}
