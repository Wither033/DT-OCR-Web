// Only immutable application resources and verified model binaries are cached.
// Documents, crops, prompts and recognition results never enter CacheStorage.
import {createSHA256} from '../vendor/hash.js';
const base=new URL('../',import.meta.url);
const modelCache='dtocr-verified-models-v1';
const urlFor=m=>new URL('models/'+m.file,base).href;
const keyFor=m=>m.sha256+'-'+m.file;
async function directory(create=false) {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(modelCache,{create});
}
async function storedFile(m) {
  try {
    const folder=await directory();
    const file=await (await folder.getFileHandle(keyFor(m))).getFile();
    return file.size===m.bytes?file:null;
  } catch {return null}
}
let catalog;
export async function models() {
  if(!catalog) {
    const r=await fetch(new URL('models.json',base));
    if(!r.ok) throw Error('缺少模型清单，请重新安装程序文件');
    catalog=await r.json();
  }
  return catalog;
}
export async function cachedState() {
  if(!globalThis.caches || !navigator.serviceWorker?.controller) return false;
  const files=await Promise.all((await models()).map(storedFile));
  return files.every(Boolean);
}
async function verifiedResponse(m,signal,report=()=>{}) {
  let input;
  try {input=await fetch(urlFor(m),{signal,cache:'no-store'})}
  catch(e) {if(signal?.aborted) throw e;throw Error('本地模型不可用，请重新打开启动程序并保存离线副本')}
  if(!input.ok || !input.body) throw Error('缺少 '+m.file+'。请先安装模型文件');
  const hasher=await createSHA256();
  hasher.init();
  let total=0;
  const stream=input.body.pipeThrough(new TransformStream({
    transform(chunk,controller) {
      total+=chunk.byteLength;
      if(total>m.bytes) throw Error('模型长度异常 '+m.file);
      hasher.update(chunk);
      controller.enqueue(chunk);
      report(total);
    },
    flush() {
      if(total!==m.bytes || hasher.digest('hex')!==m.sha256) throw Error('模型校验失败，请重新安装 '+m.file);
    }
  }),{signal});
  return new Response(stream,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(m.bytes),'Cross-Origin-Resource-Policy':'same-origin'}});
}
async function installShell() {
  if(!globalThis.caches || !navigator.serviceWorker) throw Error('此浏览器不允许离线存储，请使用本地启动程序');
  await navigator.serviceWorker.register(new URL('sw.js',base),{scope:base.href,updateViaCache:'none'});
  const timeout=AbortSignal.timeout(90000);
  async function waitFor(promise) {
    return Promise.race([promise,new Promise((_,reject)=>timeout.addEventListener('abort',()=>reject(Error('离线程序安装超时')),{once:true}))]);
  }
  await waitFor(navigator.serviceWorker.ready);
  if(!navigator.serviceWorker.controller) {
    await waitFor(new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true})));
  }
}
export async function saveOffline(report=()=>{},signal) {
  report(0,'保存程序与字体');
  await installShell();
  const folder=await directory(true);
  const all=await models(), sum=all.reduce((s,m)=>s+m.bytes,0);
  let done=0;
  for(const m of all) {
    signal?.throwIfAborted();
    const key=keyFor(m);
    if(!(await storedFile(m))) {
      const handle=await folder.getFileHandle(key,{create:true});
      const r=await verifiedResponse(m,signal,n=>report((done+n)/sum,'校验并保存 '+m.file));
      // A writable stream commits atomically only after the size and SHA-256
      // checks in flush(). No copy through temporary browser blob storage.
      await r.body.pipeTo(await handle.createWritable(),{signal});
    }
    done+=m.bytes;
    report(done/sum,m.file);
  }
  if(!(await cachedState())) throw Error('浏览器未保留全部模型，请检查可用存储空间');
  const current=new Set(all.map(keyFor));
  for await(const key of folder.keys()) if(!current.has(key)) await folder.removeEntry(key);
}
export async function clearOfflineModels() {
  try {
    const folder=await directory();
    for await(const key of folder.keys()) {
      if(/^[a-f0-9]{64}-.+\.(onnx|gguf)$/.test(key)) await folder.removeEntry(key);
    }
  } catch(e) {if(e.name!=='NotFoundError') throw e}
}
export async function modelBlob(key,{signal,progress}={}) {
  const m=(await models()).find(x=>x.key===key);
  if(!m) throw Error('未知模型 '+key);
  const cached=await storedFile(m);
  const blob=cached || await (await verifiedResponse(m,signal,n=>progress?.(n/m.bytes))).blob();
  if(blob.size!==m.bytes) throw Error('模型文件不完整 '+m.file);
  signal?.throwIfAborted();
  progress?.(1);
  return blob;
}
