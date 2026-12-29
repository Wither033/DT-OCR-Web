// A portable package can be built without copying development profiles or
// user documents. Dependencies are listed separately with their SHA-256 digests.
import {createReadStream,openSync,closeSync,writeSync} from 'node:fs';
import {lstat,mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {runtimeFiles} from './runtime-files.mjs';
import {buildIndex,indexPath} from './index-offline.mjs';
import {Zip,ZipDeflate,ZipPassThrough,strToU8} from 'fflate';
import {root,readJSON} from './common.mjs';

const {version}=await readJSON('package.json');
const output=join(root,'release');
await mkdir(output,{recursive:true});
const prefix='DT-OCR-Web-'+version;
const specs=await readJSON('tools/official-models.json');
const sourceOnly=process.argv.includes('--source-only');
const list=(path,words)=>words.trim().split(/\s+/).map(file=>path+file);
const sources=[
  ...list('','.gitattributes .gitignore LICENSE NOTICE README.md README.zh-CN.md STATUS.md Reuse-DT-OCR.cmd Start-DT-OCR-WebGPU.cmd Start-DT-OCR.cmd Setup-DT-OCR.cmd package.json package-lock.json'),
  ...list('docs/','API.md IMPLEMENTATION.md README.en.md VERIFICATION.md WEBGPU.md PP-DocLayoutV4.yml processor_config.json'),
  ...list('licenses/', 'DT-OCR-1.0.txt DT-OCR-LEGAL.md PP-DocLayoutV4.txt PaddleX.txt OmniDoc-PP-DocLayoutV4.txt llama.cpp.txt wllama.txt ort.txt ort-third-party.txt pdfjs.txt KaTeX.txt KaTeX-fonts-OFL.txt hash-wasm.txt fflate.txt node.txt'),
  ...list('tools/', 'common.mjs convert-requirements.txt index-offline.mjs inspect-gguf.py launch.mjs models.mjs node-runtime.mjs official-models.json pack.mjs public-models.json reuse-runtime.mjs runtime-files.mjs runtime-sha256.txt serve.mjs source-sha256.txt vendor.mjs verify-package.ps1'),
  ...list('tests/','backend.test.mjs gpu-browser.mjs gpu-cache.mjs gpu-cpu-control.mjs gpu-ocr.mjs gpu-trace.mjs gpu-ui.mjs browser-document.mjs chrome.mjs core.test.mjs sample-pages.mjs sample-pdf.py ui.mjs cold-start.mjs'),
  ...list('web/','index.html mark.svg models.json style.css sw.js'),
  ...list('web/src/','app.mjs assets.mjs backend.mjs format.mjs icons.mjs layout-core.mjs layout-worker.mjs layout.mjs pipeline.mjs raster.mjs recognizer.mjs ui.mjs'),
  ...list('web/samples/','chinese.png field-notes.pdf formula.png page-1.png page-2.png table.png'),
  ...list('evidence/', 'model-provenance.json'),
  ...list('evidence/browser-document/','challenge.json challenge.png restart.json restart.png review.png from-ui.zip document.md document.zip page-1.md page-1.json page-2.md page-2.json result.json verification.json'),
  ...list('evidence/webgpu/','preflight.json cache.json cpu-control.json inference.json ui.json backend.png review.png device.log.txt page-1.zip page-1.json page-1.md'),
  ...list('evidence/ui/','chinese.png edit-table.png formula.png formula.tex home.png layout.png mobile-home.png mobile-workspace.png pdf.png preparing.png settings.png table.csv table.json table.md table.png table.zip verification.json')
];
const pinned=await runtimeFiles();
function validateName(path) {
  if(!/^[A-Za-z0-9_./-]+$/.test(path) || path.startsWith('/') || path.split('/').some(p=>!p || p==='.' || p==='..')) throw Error('Unsafe package path '+path);
}
async function pack(tag,paths) {
  const name=prefix+'-'+tag+'.zip';
  const path=join(output,name);
  const tmp=path+'.part';
  if(new Set(paths).size!==paths.length) throw Error('Duplicate package entry');
  const digest=createHash('sha256');
  const inner=[];
  let bytes=0,finished=false;
  const fd=openSync(tmp,'w');
  const archive=new Zip((error,chunk,final)=>{
    if(error) throw error;
    for(let i=0;i<chunk.length;) i+=writeSync(fd,chunk,i,chunk.length-i);
    bytes+=chunk.length;digest.update(chunk);
    if(final)finished=true;
  });
  function add(file) {
    const full=prefix+'/'+file;
    const item=/\.(gguf|onnx|png|pdf|woff2?|zip)$/i.test(file)?new ZipPassThrough(full):new ZipDeflate(full,{level:5});
    item.mtime=new Date(2026,11,29,0,0,0);
    archive.add(item);
    return item;
  }
  try {
    for(const file of paths.sort()) {
      validateName(file);
      const source=join(root,file);
      if(!(await lstat(source)).isFile()) throw Error('Expected regular file '+file);
      const item=add(file);
      const h=createHash('sha256');
      if(pinned.has(file) && !file.startsWith('web/vendor/')) console.log('Packing and checking',file);
      for await(const chunk of createReadStream(source,{highWaterMark:1<<19})) {
        h.update(chunk);
        item.push(chunk,false);
      }
      item.push(new Uint8Array(0),true);
      const value=h.digest('hex');
      if(pinned.has(file) && pinned.get(file)!==value) throw Error('Unverified binary '+file);
      inner.push(value+'  '+file);
    }
    add('SHA256SUMS.txt').push(strToU8(inner.join('\n')+'\n'),true);
    archive.end();
    if(!finished) throw Error('Archive did not finish');
  } finally {closeSync(fd)}
  await rename(tmp,path);
  const hash=digest.digest('hex');
  console.log('Created',name,bytes,'bytes,',paths.length+1,'entries, SHA-256',hash);
  return hash+'  '+name;
}

const hashes=[await pack('source',[...sources])];
if(!sourceOnly) {
  if(JSON.stringify(await readJSON('web/models.json'))!==JSON.stringify(specs)) {
    throw Error('The portable release requires the pinned official conversion');
  }
  const expected=[...sources,...pinned.keys()].filter(f=>f.startsWith('web/') && !f.startsWith('web/models/') && f!=='web/sw.js')
    .map(f=>f.slice(4)).sort();
  const index=await buildIndex();
  if(index.text!==await readFile(indexPath,'utf8') || JSON.stringify(index.files)!==JSON.stringify(expected)){
    throw Error('Unexpected application file or outdated offline index. Check web/ and rebuild.');
  }
  hashes.push(await pack('windows-x64',[...sources,'web/offline-index.js',...pinned.keys()]));
  await writeFile(join(output,'SHA256SUMS.txt'),hashes.join('\n')+'\n');
}
