import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// PORT lets several checkouts run side by side; the default is unchanged.
const port=Number(process.env.PORT)||4173;
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.pdf':'application/pdf','.ico':'image/x-icon'};
http.createServer((req,res)=>{
  let p;
  try {const pathname=req.url.split('?')[0];p=path.resolve(root,'.'+decodeURIComponent(pathname==='/'?'/visualizer/index.html':pathname));}
  catch {res.writeHead(400).end();return;}
  if(!p.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(p,(err,b)=>{
    if(err){res.writeHead(404).end('Not found');return;}
    res.setHeader('Content-Type',mime[path.extname(p)]||'application/octet-stream');
    res.setHeader('Cache-Control','no-store');
    res.end(b);
  });
}).listen(port,'127.0.0.1',()=>console.log('Shell workbench: http://127.0.0.1:'+port));
