// Static loopback server only. No inference routes or file uploads.
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {realpath, stat} from 'node:fs/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve, sep, extname} from 'node:path';

const web = await realpath(fileURLToPath(new URL('../web/', import.meta.url)));
const types = {'.html':'text/html; charset=utf-8', '.css':'text/css', '.mjs':'text/javascript', '.js':'text/javascript', '.wasm':'application/wasm', '.json':'application/json', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.pdf':'application/pdf', '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf', '.txt':'text/plain; charset=utf-8'};
export async function serve(port = 0) {
  const server = createServer(async (req,res)=>{
    const stop = (status)=>{res.writeHead(status);res.end()};
    const origin = 'http://127.0.0.1:' + server.address().port;
    if (req.headers.host !== origin.slice(7)) return stop(403);
    if (req.method !== 'GET' && req.method !== 'HEAD') return stop(405);
    if (req.headers['sec-fetch-site']==='cross-site' && req.headers['sec-fetch-mode']!=='navigate') return stop(403);
    try {
      let name = decodeURIComponent(new URL(req.url, origin).pathname);
      if (name==='/') name='/index.html';
      if (name.includes('\\') || name.includes(':') || name.includes('\0') || /(^|\/)\./.test(name) || name.endsWith('.part')) return stop(404);
      const file = await realpath(resolve(web,'.'+name));
      if (!file.startsWith(web+sep)) return stop(404);
      const data = await stat(file);
      if (!data.isFile()) return stop(404);
      res.writeHead(200, {
        'Content-Type':types[extname(file)]||'application/octet-stream',
        'Content-Length':data.size,
        'Cache-Control':'no-store',
        'Cross-Origin-Opener-Policy':'same-origin',
        'Cross-Origin-Embedder-Policy':'require-corp',
        'Cross-Origin-Resource-Policy':'same-origin',
        'Referrer-Policy':'no-referrer',
        'X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'self'; connect-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; font-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
      });
      if (req.method==='HEAD') return res.end();
      const stream=createReadStream(file);
      res.once('close',()=>stream.destroy());
      stream.on('error',()=>res.destroy()).pipe(res);
    } catch {if (!res.headersSent) stop(404);else res.destroy()}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok));
  return {server, url:'http://127.0.0.1:'+server.address().port+'/'};
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {url} = await serve(Number(process.argv[2] || 18743));
  console.log('DT-OCR Web  ·  '+url+'  ·  Ctrl+C to stop');
}
