// Use either the pinned public GGUF pair, or convert the original checkpoint.
// This only installs files. No Python process is used at application runtime.
import {existsSync,mkdirSync} from 'node:fs';
import {copyFile,readFile,stat,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {root,work,win,readJSON,hash,verify,download,modelURL,run} from './common.mjs';

const mode=process.argv[2] || 'verify';
const dest=join(root,'web/models');
const manifest=join(root,'web/models.json');
const publicFiles=await readJSON('tools/public-models.json');
const official=await readJSON('tools/official-models.json');
const llamaRef='08c00f2becc85024ef5cb4d705e402bf9a65b0a0';
const converterDigest='e5dba5c3333fcb8cf34e0f2412b71e1995c8ce00c380826edd31f2e0b10ea83a';
const pyEnv=join(work,'venv');
const python=join(pyEnv,win?'Scripts/python.exe':'bin/python');
const convertRoot=join(work,'converter');
const source=join(work,'source/DT-OCR-1.0');

async function check(files) {
  for(const m of files) {
    await verify(join(dest,m.file),m.sha256,m.bytes);
    console.log('OK',m.file,m.bytes,m.sha256);
  }
}
async function fetchSource() {
  const hashes=await readFile(join(root,'tools/source-sha256.txt'),'utf8');
  const revision=official[0].revision;
  for(const line of hashes.trim().split(/\r?\n/)) {
    const [digest,file]=line.split(/\s+/);
    if(!/^[a-f0-9]{64}$/.test(digest) || !/^[A-Za-z0-9_.-]+$/.test(file)) throw Error('Invalid source manifest');
    await download('https://huggingface.co/inclusionAI/DT-OCR-1.0/resolve/'+revision+'/'+file,join(source,file),digest);
  }
}
async function bootstrapConverter() {
  const archive=join(work,'llama.tar.gz');
  await download('https://codeload.github.com/ggml-org/llama.cpp/tar.gz/'+llamaRef,archive,converterDigest);
  mkdirSync(convertRoot,{recursive:true});
  run(win?'tar.exe':'tar',['-xzf',archive,'-C',convertRoot,'--strip-components','1',
    ...['convert_hf_to_gguf.py','gguf-py','conversion','requirements','LICENSE'].map(f=>'llama.cpp-'+llamaRef+'/'+f)]);
  if(!existsSync(python)) run('uv',['--no-config','venv','--python','3.14',pyEnv],{python:true});
  const args=['--no-config','pip','install','--python',python];
  run('uv',[...args,'--no-deps','--index-url','https://download.pytorch.org/whl/cpu','torch==2.11.0+cpu'],{python:true});
  run('uv',[...args,'--default-index','https://pypi.org/simple','-r',join(root,'tools/convert-requirements.txt')],{python:true});
}
async function install(mode) {
  const files=structuredClone(mode==='public'?publicFiles:official);
  const rebuild=mode==='convert' && process.argv.includes('--rebuild-check');
  const existing=files.filter(m=>existsSync(join(dest,m.file)));
  if(existing.length && !rebuild && !process.argv.includes('--replace')) {
    const matches=(await Promise.all(existing.map(async m=>(await stat(join(dest,m.file))).size===m.bytes))).every(Boolean);
    if(!matches) throw Error('A different model is already installed. Use --replace only to switch this installation.');
    if(existing.length===files.length) {
      await check(files);
      await writeFile(manifest,JSON.stringify(files,null,2)+'\n');
      console.log('All requested models are already installed.');
      await import('./index-offline.mjs');
      return;
    }
  }
  mkdirSync(dest,{recursive:true});
  const stage=join(work,'install-'+mode);
  mkdirSync(stage,{recursive:true});
  if(mode==='convert') {
    await fetchSource();
    await bootstrapConverter();
  }
  for(const m of files) {
    const path=join(dest,m.file), staged=join(stage,m.file);
    if(existsSync(path) && (!rebuild || m.key==='layout') && !process.argv.includes('--replace')) {await verify(path,m.sha256,m.bytes);continue}
    if(mode==='convert' && m.key!=='layout') {
      const flags=m.key==='vision'?['--outtype','f16','--mmproj']:['--outtype','q8_0','--no-mtp'];
      run(python,['-B',join(convertRoot,'convert_hf_to_gguf.py'),source,'--outfile',staged,...flags],{python:true});
      const bytes=(await stat(staged)).size;
      if(bytes!==m.bytes) throw Error('Unexpected GGUF size. Refusing to install '+m.file);
      const digest=await hash(staged);
      if(digest!==m.sha256) {
        if(!process.argv.includes('--accept-local-build')) throw Error('Local GGUF digest differs. Inspect the build, then use --accept-local-build only for a verified toolchain. '+digest);
        console.warn('Recording local build digest for',m.file,digest);
        m.sha256=digest;
      }
    } else await download(modelURL(m),staged,m.sha256,m.bytes);
  }
  if(rebuild) {
    console.log('Rebuilt both GGUF files from the pinned official checkpoint. Original installation untouched.');
    for(const m of files) console.log('OK',m.file,m.bytes,m.sha256);
    return;
  }
  for(const m of files) {
    const path=join(dest,m.file), staged=join(stage,m.file);
    if(existsSync(path) && !process.argv.includes('--replace')) continue;
    if(existsSync(path)) {
      const backup=join(work,'previous-models');
      mkdirSync(backup,{recursive:true});
      const previous=join(backup,(await hash(path))+'-'+m.file);
      if(!existsSync(previous)) await copyFile(path,previous);
    }
    await rename(staged,path);
  }
  await check(files);
  await writeFile(manifest,JSON.stringify(files,null,2)+'\n');
  await import('./index-offline.mjs');
}
if(mode==='verify') await check(await readJSON('web/models.json'));
else if(mode==='public' || mode==='convert') await install(mode);
else if(mode==='source') await fetchSource();
else throw Error('Use node tools/models.mjs verify | public | convert | source');
