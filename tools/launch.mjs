// Launch only a static loopback host and a separate browser profile.
// Neither component offers an API for uploading or parsing a document.
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync} from 'node:fs';
import {stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {root,localEnv,readJSON,work} from './common.mjs';
import {serve} from './serve.mjs';

const files=await readJSON('web/models.json');
for(const f of files) {
  const path=join(root,'web/models',f.file);
  if(!existsSync(path) || (await stat(path)).size!==f.bytes) {
    throw Error('Missing or incomplete model '+f.file+'. Run the installation in README.md.');
  }
}
for(const f of ['web/vendor/wllama.wasm','web/vendor/pdf/pdf.min.mjs','web/vendor/ort/ort-wasm-simd-threaded.wasm','web/offline-index.js']) {
  if(!existsSync(join(root,f))) throw Error('Missing browser runtime '+f+'. See README.md.');
}
const candidates=[
  process.env.DT_CHROME,
  ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(d=>[join(d,'Google/Chrome/Application/chrome.exe'),join(d,'Microsoft/Edge/Application/msedge.exe')])
];
const chrome=candidates.find(file=>file && existsSync(file));
if(!chrome) throw Error('Chrome or Edge not found. Set DT_CHROME to the browser executable.');
const smoke=process.argv.includes('--headless-check');
const profile=join(work,smoke?'launch-test-profile':'app-profile');
const data=join(profile,'Default');
const output=join(root,'exports');
for(const dir of [data,output,join(work,'tmp')]) mkdirSync(dir,{recursive:true});
const prefs=join(data,'Preferences');
if(!existsSync(prefs)) {
  await writeFile(prefs,JSON.stringify({
    download:{default_directory:output,prompt_for_download:false,directory_upgrade:true},
    savefile:{default_directory:output},browser:{check_default_browser:false},
    credentials_enable_service:false,profile:{password_manager_enabled:false},
    translate:{enabled:false}
  }),{flag:'wx'});
}
const port=Number(process.env.DT_PORT || 18743);
if(!Number.isInteger(port) || port<1024 || port>65535) throw Error('Invalid DT_PORT');
let host;
try {host=await serve(port)}
catch(e) {
  if(e.code==='EADDRINUSE') throw Error('Port '+port+' is in use. Check for an existing DT-OCR window or set DT_PORT to a different local port.');
  throw e;
}
const openURL=host.url+(process.env.DT_OCR_DEVICE==='webgpu' || process.argv.includes('--webgpu')?'?device=webgpu':'');
const args=['--disable-gpu-shader-disk-cache','--user-data-dir='+profile,'--disk-cache-dir='+join(work,'app-cache'),
  '--crash-dumps-dir='+join(work,'tmp'),'--no-first-run','--no-default-browser-check','--disable-background-networking',
  '--disable-background-mode','--disable-breakpad','--disable-crash-reporter','--disable-sync','--disable-component-update',
  '--disable-search-engine-choice-screen','--no-pings','--window-size=1380,920'];
if(smoke) args.push('--headless=new','--disable-gpu','--dump-dom',openURL);
else args.push('--app='+openURL);
console.log('DT-OCR Web 0.2.0  '+openURL+'\nLocal exports  '+output+'\nClose the browser window to quit.');
try {
  const status=await new Promise((ok,fail)=>{
    const browser=spawn(chrome,args,{env:{...localEnv(),CUDA_CACHE_PATH:join(work,'gpu-temp/CUDA'),__GL_SHADER_DISK_CACHE:'0',__GL_SHADER_DISK_CACHE_PATH:join(work,'gpu-temp/GL')},windowsHide:smoke,timeout:smoke?90000:undefined,stdio:smoke?['ignore','pipe','pipe']:'ignore'});
    if(smoke) {
      let html='';
      browser.stdout.on('data',b=>{html+=b});
      browser.stderr.resume();
      browser.once('close',()=>{if(!html.includes('DT-OCR') || !html.includes('home-screen')) fail(Error('Browser did not return the app HTML'))});
    }
    browser.once('error',fail);
    browser.once('close',code=>ok(code));
  });
  if(status!==0) throw Error('Browser exited with code '+status);
  if(smoke) console.log('PASS packaged static host and Chrome');
} finally {host.server.close();host.server.closeAllConnections()}
