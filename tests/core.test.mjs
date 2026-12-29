import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseOTSL,toOTSL,csv,latex,markdown,markdownBlock,structured,bundle,warning} from '../web/src/format.mjs';
import {layoutInput,decodeLayout,readingOrder} from '../web/src/layout-core.mjs';
import {paddedBox,correction,manualRegion} from '../web/src/raster.mjs';
import {serve} from '../tools/serve.mjs';
import {unzipSync,strFromU8} from 'fflate';

test('OTSL handles row, column and 2D spans without losing cell text',()=>{
  const t=parseOTSL('<fcel>A<lcel><fcel>B<nl><ucel><xcel><fcel>C<nl>');
  assert.deepEqual(parseOTSL(toOTSL(t)).cells,t.cells);
  t.cells[0].text='replacement';
  assert.equal(parseOTSL(toOTSL(t)).cells[0].text,'replacement');
  t.cells[0].text='A';
  assert.equal(t.rows,2);assert.equal(t.columns,3);
  assert.deepEqual(t.values,[['A','','B'],['','','C']]);
  assert.equal(t.cells[0].rowspan,2);assert.equal(t.cells[0].colspan,2);
  assert.match(t.html,/rowspan="2" colspan="2"/);
});
test('OTSL is escaped and spreadsheet formulas cannot run on opening CSV',()=>{
  const t=parseOTSL('<fcel><img src=x onerror=run()><fcel>=1+1<nl><fcel>-0.95<fcel>a,"b"<nl>');
  assert(!t.html.includes('<img'));assert(t.html.includes('&lt;img'));
  const c=csv(t);
  assert(c.includes('"\u0027=1+1"'));assert(c.includes('"-0.95"'));assert(c.includes('"a,""b"""'));
});
test('malformed tables are preserved, not silently turned into empty data',()=>{
  assert.equal(parseOTSL('not a table'),null);
  assert.equal(parseOTSL('<fcel>A<nl><lcel>lost'),null);
  assert.equal(parseOTSL('<fcel>A<lcel><nl><ucel><fcel>B<nl>'),null);
  const r={task:'table',result:{raw:'<bad> data'}};
  assert(warning(r));assert.equal(markdownBlock(r,1,0),'<pre>&lt;bad&gt; data</pre>');
  assert.equal(parseOTSL('<fcel>a<nl><fcel>b<fcel>c').columns,2);
});
test('LaTeX export strips one pair of delimiters only',()=>{
  for(const s of ['\\[a^2\\]','$$a^2$$','\\(a^2\\)','$a^2$','a^2'])assert.equal(latex(s),'a^2');
  assert.equal(latex('a $ b'),'a $ b');
});
test('page order and metadata preserve original versus edited content',async()=>{
  const a={...manualRegion([0,0,2,2],'text'),result:{raw:'原始'},edited:'校对 <img> ![x](https://example.invalid)'};
  const p=[{number:3,width:5,height:5,regions:[a,{task:'skip',result:{raw:'hidden'}}]},
    {number:4,width:5,height:5,regions:[{task:'formula',result:{raw:'\\[a^2\\]'}},{task:'image',image:new Blob(['pixels'])}]}];
  assert.match(markdown(p),/校对 &lt;img&gt;/);assert(!markdown(p).includes('hidden'));
  assert.match(markdown(p),/\n\n---\n\n\$\$\na\^2\n\$\$/);
  const info=structured(p,'fixture',null,[]);
  assert.equal(info.pages[0].regions[0].raw,'原始');
  assert.equal(info.pages[0].regions[0].edited,a.edited);
  const files=unzipSync(new Uint8Array(await (await bundle(p,info)).arrayBuffer()));
  assert.equal(strFromU8(files['formulas/page-004-block-001.tex']),'a^2\n');
  assert.equal(strFromU8(files['images/page-004-block-002.png']),'pixels');
  assert(strFromU8(files['document.md']).includes('images/page-004-block-002.png'));
});
test('successor cycles are broken at the weakest link and queries deduplicated',()=>{
  const r=[0,4,3,-4,0,3,-3,-3,0],s=[0,4,0,0,0,5,0.5,0,0];
  assert.deepEqual(readingOrder([2,1,0,0],r,s,3),[0,1,2]);
  assert.deepEqual(readingOrder([2,1,0],r,Array(9).fill(-1),3),[0,1,2]);
  assert.deepEqual(readingOrder([],[],[],3),[]);
});
test('layout maps queries back to original pixels, suppresses duplicate regions',()=>{
  const det=[21,.96,5,5,78,5,78,50,5,50,22,.75,5,5,78,5,78,50,5,50,22,.26,6,10,32,10,32,30,6,30];
  const {regions}=decodeLayout([det,[3],[4,4,7],new Float32Array(90000),new Float32Array(90000),[0,1,0,0,0]],100,80);
  assert.equal(regions.length,1);assert.equal(regions[0].task,'table');
  assert.deepEqual(regions[0].box,[5,5,79,51]);
});
test('bicubic layout input is RGB CHW normalised, independent of alpha',()=>{
  const result=layoutInput([255,0,128,120],1,1,2);
  assert.deepEqual([...result.slice(0,8)],[1,1,1,1,0,0,0,0]);
  assert(Math.abs(result[8]-128/255)<1e-6);
});
test('table expansion respects adjacent blocks and image edges',()=>{
  const r={box:[10,10,30,30],task:'table',source:'PP-DocLayoutV4'};
  assert.deepEqual(paddedBox(r,[{box:[34,10,60,42]}],100,34),[10,10,32,34]);
  assert.deepEqual(paddedBox(r,[r],100,100),[10,10,34,35]);
});
test('warp gate and round trip with shear and perspective',()=>{
  assert.equal(correction(100,80,[10,.8,0,0,0]),null);
  assert.equal(correction(100,80,[.01,.99,0,0,0]),null);
  assert.equal(correction(100,80,[-90,.99,0,0,0]).quarter,-1);
  const t=correction(1930,2410,[91,.99,3.25,.12,-.24]);
  for(const p of [[0,0],[900,540],[1200,2350]]) {
    const a=t.unmap(...t.map(...p));
    assert(Math.hypot(a[0]-p[0],a[1]-p[1])<1e-8);
  }
});
test('static host enforces isolation, supports WASM and rejects writes',async()=>{
  const {server,url}=await serve();
  try {
    const response=await fetch(url);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cross-origin-opener-policy'),'same-origin');
    assert.equal(response.headers.get('cross-origin-embedder-policy'),'require-corp');
    assert.match(response.headers.get('content-security-policy'),/connect-src 'self' blob:/);
    await response.text();
    const wasm=await fetch(url+'vendor/wllama.wasm',{method:'HEAD'});
    assert.equal(wasm.headers.get('content-type'),'application/wasm');
    for(const name of ['%2e%2e%2Ftools%2Fserve.mjs','%2e%2e%5cSTATUS.md','.work/tmp','upload','models/weight.gguf.part']) {
      assert.equal((await fetch(url+name)).status,404);
    }
    assert.equal((await fetch(url,{method:'POST',body:'synthetic'})).status,405);
  } finally {server.close();server.closeAllConnections()}
});
test('saved recognition outputs form a complete, self-consistent example ZIP',async t=>{
  const dir=new URL('../evidence/browser-document/',import.meta.url);
  let archive;
  try {archive=await readFile(new URL('document.zip',dir))}
  catch {t.skip('Run npm run test:document for browser evidence');return}
  const files=unzipSync(archive);
  const result=JSON.parse(strFromU8(files['result.json']));
  assert.equal(result.pages.length,2);
  assert.equal(result.pages.flatMap(p=>p.regions).filter(r=>r.finish==='stop').length,13);
  assert.match(strFromU8(files['document.md']),/colspan="2"/);
  assert.match(strFromU8(files['document.md']),/rowspan="2"/);
  assert.equal(Object.keys(files).filter(f=>f.endsWith('.tex')).length,2);
  assert.equal(Object.keys(files).filter(f=>f.endsWith('.csv')).length,1);
});

test('the offline index covers application files and never the model directory',async()=>{
  const {createHash}=await import('node:crypto');
  const web=new URL('../web/',import.meta.url);
  const source=await readFile(new URL('offline-index.js',web),'utf8');
  const build=JSON.parse(source.match(/self\.DT_BUILD=("[0-9a-f]+")/)[1]);
  const files=JSON.parse(source.match(/self\.DT_FILES=(\[[\s\S]*\]);/)[1]);
  assert.equal(new Set(files).size,files.length);
  for(const name of ['src/recognizer.mjs','src/backend.mjs','src/layout-worker.mjs','src/format.mjs','index.html','models.json',
    'vendor/wllama.wasm','vendor/pdf/pdf.worker.min.mjs','vendor/ort/ort-wasm-simd-threaded.wasm','samples/field-notes.pdf']) {
    assert(files.includes(name),name);
  }
  const hash=createHash('sha256');
  for(const name of files) {
    assert(!name.startsWith('models/') && !name.includes('..') && !/^(?:https?:|\/)/.test(name));
    hash.update(name).update(await readFile(new URL(name,web)));
  }
  assert.equal(hash.digest('hex').slice(0,16),build,'Regenerate the offline index after editing web files');
});
test('table edits preserve coordinates and guard against structural markup',()=>{
  const t=parseOTSL('<fcel>站点<fcel>监测值<lcel><nl><ucel><fcel>A<fcel>B<nl><fcel>甲<fcel>5<fcel>7<nl>');
  const coordinates=t.cells.map(({text,...rest})=>rest);
  t.cells[2].text='新值 15';
  const updated=parseOTSL(toOTSL(t));
  assert.deepEqual(updated.cells.map(({text,...rest})=>rest),coordinates);
  assert.equal(updated.values[1][1],'新值 15');
  t.cells[0].text='bad<nl>';
  assert.throws(()=>toOTSL(t),/OTSL/);
});
test('a recorded disconnected browser run matches its random image and the pinned model',async t=>{
  const dir=new URL('../evidence/browser-document/',import.meta.url);
  let proof;
  try { proof=JSON.parse(await readFile(new URL('verification.json',dir),'utf8')) }
  catch(e){if(e.code==='ENOENT'){t.skip('Browser evidence is not installed');return} throw e}
  const challenge=JSON.parse(await readFile(new URL('challenge.json',dir),'utf8'));
  assert.equal(challenge.online,false);assert.equal(challenge.response.finish,'stop');
  assert.equal(challenge.response.raw.replace(/\D/g,''),challenge.digits);
  assert(proof.staticServerClosed && !proof.online && proof.cached && proof.hasServiceWorker && proof.isolated);
  assert(proof.engine.vision && proof.engine.architecture==='qwen35');
  assert.equal(proof.externalRequests,0);assert.deepEqual(proof.errors,[]);
  assert.equal(proof.recognized+proof.skipped,proof.regions);
  const raw=JSON.parse(await readFile(new URL('result.json',dir),'utf8'));
  assert.deepEqual(raw.models,proof.models);
  assert.equal(raw.pages.length,proof.pageCount);
  assert.deepEqual(proof.models.map(m=>m.key),['language','vision','layout']);
  assert(['inclusionAI/DT-OCR-1.0','bartowski/DT-OCR-1.0-GGUF'].includes(proof.models[0].repo));
  assert.equal(proof.models[0].repo,proof.models[1].repo);
});
