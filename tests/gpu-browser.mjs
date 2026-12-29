// Hardware acceptance only. GPU is never forced on a blocked system.
import {chromium} from 'playwright-core';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {serve} from '../tools/serve.mjs';
import {localEnv} from '../tools/common.mjs';
export const output='evidence/webgpu';
export const save=(file,x)=>writeFile(output+'/'+file,JSON.stringify(x,null,2)+'\n');

export function gpuState() {
  const values=execFileSync('nvidia-smi',['--query-gpu=name,pci.device_id,driver_version,utilization.gpu,memory.used,memory.free,memory.total','--format=csv,noheader,nounits'],{encoding:'utf8',windowsHide:true,timeout:6000}).trim().split('\n');
  const row=values.find(s=>/RTX 4060 Ti/i.test(s));
  if(!row)throw Error('This verification requires the specified RTX 4060 Ti');
  const [name,pciDevice,driver,busy,used,free,total]=row.split(',').map(s=>s.trim());
  return {name,pciDevice,driver,gpuPercent:+busy,usedMiB:+used,freeMiB:+free,totalMiB:+total,at:new Date().toISOString()};
}
export async function gpuBrowser(run,{offline=false,profile='gpu-acceptance',instrument,gpuShortcut=false,port=18749}={}) {
  const before=gpuState();
  console.log('GPU preflight',before);
  if(before.freeMiB<3200 || before.gpuPercent>65) throw Error('Insufficient free graphics resources. Postponing this run.');
  const tmp=resolve('.work/tmp'),dir=resolve('.work/'+profile);
  await mkdir(output,{recursive:true});await mkdir(tmp,{recursive:true});
  const env={...localEnv(),CUDA_CACHE_PATH:resolve('.work/gpu-temp/CUDA'),__GL_SHADER_DISK_CACHE:'0',__GL_SHADER_DISK_CACHE_PATH:resolve('.work/gpu-temp/GL')};
  const {url,server}=await serve(port);
  let ctx,timeout;
  try {
    const executablePath=[process.env.DT_CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(s=>s&&existsSync(s));
    if(!executablePath) throw Error('Set DT_CHROME to the installed 64-bit Chrome executable');
    ctx=await chromium.launchPersistentContext(dir,{
      executablePath,headless:true,downloadsPath:tmp,artifactsDir:tmp,env,
      viewport:{width:1440,height:960},timeout:100000,
      ignoreDefaultArgs:['--disable-gpu','--enable-unsafe-swiftshader'],
      args:['--enable-gpu','--disable-software-rasterizer','--disable-gpu-shader-disk-cache',
        '--disable-background-networking','--disable-sync','--disable-component-update','--disable-breakpad',
        '--disable-crash-reporter','--no-first-run','--disk-cache-dir='+dir+'/cache','--crash-dumps-dir='+tmp,
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
    });
    const foreign=[],errors=[];
    await ctx.route(/^https?:\/\//,r=>{
      const req=r.request();
      if(!req.url().startsWith(url)||req.method()!=='GET'){foreign.push(req.url());return r.abort()}
      return r.continue();
    });
    if(offline) {
      await ctx.setOffline(true);server.closeAllConnections();
      await new Promise(ok=>server.close(ok));
    }
    const cdp=await ctx.browser().newBrowserCDPSession();
    const {gpu}=await cdp.send('SystemInfo.getInfo');
    const devices=[...new Map(gpu.devices.map(({vendorId,deviceId,deviceString,driverVersion})=>[vendorId+'-'+deviceId,{vendorId,deviceId,deviceString,driverVersion}])).values()];
    const page=ctx.pages()[0] || await ctx.newPage();
    if(instrument)await instrument(page);
    page.setDefaultTimeout(150000);
    page.on('dialog',d=>d.accept());
    page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message)});
    page.on('crash',()=>console.error('Browser tab terminated'));
    page.on('console',m=>{if(!m.text().startsWith('GPU_AUDIT ')) console.log('browser',m.type(),m.text().slice(0,530))});
    await page.goto(url+(gpuShortcut?'?device=webgpu':''));
    const state=await page.evaluate(async()=>{
      const a=await navigator.gpu?.requestAdapter();
      if(!a)throw Error('No default WebGPU adapter');
      const {vendor,architecture,device,description,isFallbackAdapter}=a.info;
      return {vendor,architecture,device,description,isFallbackAdapter,
        shaderF16:a.features.has('shader-f16'),subgroups:a.features.has('subgroups'),
        maxBufferSize:a.limits.maxBufferSize,maxStorageBufferBindingSize:a.limits.maxStorageBufferBindingSize,
        online:navigator.onLine,isolated:crossOriginIsolated,serviceWorker:!!navigator.serviceWorker.controller};
    });
    const proof={before,browser:ctx.browser().version(),devices,renderer:gpu.auxAttributes?.glRenderer,
      status:gpu.featureStatus?.webgpu,adapter:state,staticServerClosedBeforeNavigation:!server.listening,foreign,errors};
    if(!state.isolated || state.vendor!=='nvidia' || state.architecture!=='lovelace' || state.isFallbackAdapter!==false ||
      !devices.some(d=>d.vendorId===0x10de && d.deviceId===0x2803 && /RTX 4060 Ti/i.test(d.deviceString))) {
      throw Error('Physical GPU not confirmed '+JSON.stringify(proof));
    }
    if(offline && (state.online || !state.serviceWorker))throw Error('Offline shell missing');
    timeout=setTimeout(()=>{console.error('Acceptance timeout, closing only the dedicated test browser');ctx.close().catch(()=>{})},310000);
    return await run({page,proof,ctx,server,url});
  }finally{clearTimeout(timeout);await ctx?.close();if(server.listening){server.closeAllConnections();server.close()}}
}
