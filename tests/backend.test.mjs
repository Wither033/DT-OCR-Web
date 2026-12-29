import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,strFromU8} from 'fflate';
import {adapterDetails,adapterLabel,requireAdapter,recordDeviceLog,placement} from '../web/src/backend.mjs';
import {wasmHash} from './gpu-trace.mjs';

const proof=async(file,format='utf8')=>readFile(new URL('../evidence/webgpu/'+file,import.meta.url),format);
const json=async name=>JSON.parse(await proof(name+'.json'));
const gpu=await json('inference'),cpu=await json('cpu-control'),ui=await json('ui'),cache=await json('cache');
const native=(await proof('device.log.txt')).trim().split(/\r?\n/);
const info=gpu.setup.info.device.adapter;
const models=JSON.parse(await readFile(new URL('../tools/official-models.json',import.meta.url),'utf8'));

test('GPU opt-in rejects missing, ambiguous and known software adapters',async()=>{
  await assert.rejects(requireAdapter(undefined),/WebGPU/);
  await assert.rejects(requireAdapter({requestAdapter:async()=>null}),/适配器/);
  assert.throws(()=>adapterDetails({vendor:'nvidia'}));
  assert.throws(()=>adapterDetails({...info,isFallbackAdapter:true}));
  for(const description of ['SwiftShader','Microsoft Basic Render Driver','WARP','llvmpipe','lavapipe']){
    assert.throws(()=>adapterDetails({...info,description}));
  }
  assert.deepEqual(await requireAdapter({requestAdapter:async()=>({info})}),info);
  assert.equal(adapterLabel(info),'NVIDIA · Lovelace');
});
test('native device logs are required for both the decoder and visual encoder',()=>{
  const asGpu=logs=>placement('webgpu',info,logs);
  assert.deepEqual(asGpu(native),gpu.setup.info.device);
  for(const text of ['adapter_info','offloaded','model buffer size','mtmd_backends']){
    assert.throws(()=>asGpu(native.filter(l=>!l.includes(text))));
  }
  for(const [key,replacement] of [['25/25','0/25'],['25/25','26/25'],['nvidia','intel'],['lovelace','SwiftShader'],['lovelace','ampere']]){
    assert.throws(()=>asGpu(native.map(l=>l.replace(key,replacement))));
  }
  assert.throws(()=>placement('automatic',info,native));
  assert.deepEqual(placement('cpu',null,cpu.control.info.deviceLog),cpu.control.info.device);
});
test('partial offload or CPU vision gets a mixed label and the K/V fusion notice is separate',()=>{
  const partial=placement('webgpu',info,native.map(l=>l.replace('25/25','7/25')));
  assert.equal(partial.offloaded,7);
  assert.equal(partial.label,'混合 · 7/25 层');
  const vision=placement('webgpu',info,native.map(l=>l.replace('using WebGPU: WebGPU backend','using CPU backend')));
  assert.equal(vision.vision,'CPU');
  assert.match(vision.label,/混合/);
  assert.equal(placement('webgpu',info,native).kvRowsFusion,'disabled');
});
test('the startup log filters unrelated messages and limits retained lines',()=>{
  const output=[];
  recordDeviceLog(output,'ignored\n'+native.join('\r\n')+'\n'+native[0]+'\nuser prompt');
  assert.deepEqual(output,native);
  for(let n=0;n<50;n++)recordDeviceLog(output,'adapter_info: '+n+' '.repeat(600)+'end');
  assert.equal(output.length,40);
  assert(output.every(s=>s.length<=384));
});
test('cached official conversion used in three disconnected browser processes',()=>{
  assert.equal(cache.cache.cached,true);
  for(const list of [cache.cache.models,gpu.setup.models,cpu.control.models])assert.deepEqual(list,models);
  for(const run of [gpu,cpu,ui]){
    assert(run.staticServerClosedBeforeNavigation && !run.adapter.online && run.adapter.serviceWorker && run.adapter.isolated);
    assert.deepEqual(run.foreign,[]);assert.deepEqual(run.errors,[]);
    assert.equal(run.adapter.isFallbackAdapter,false);
    assert(run.devices.some(d=>d.vendorId===0x10de && d.deviceId===0x2803 && /RTX 4060 Ti/i.test(d.deviceString)));
    assert.equal(run.before.pciDevice.toUpperCase(),'0X280310DE');
  }
  assert.deepEqual(gpu.after.devices,[info]);
  assert.equal(gpu.wasmSha256,wasmHash);
  assert.equal(cpu.wasmSha256,wasmHash);
});
test('recorded per-image GPU commands and model graphs exclude initialization',()=>{
  const totals={CPU:0,WebGPU:0,dispatch:0,submit:0};
  assert.deepEqual(gpu.after.hooks.map(h=>h.type).sort(),['CPU','WebGPU']);
  assert.deepEqual(gpu.after.errors,[]);
  assert.equal(gpu.cases.length,3);
  for(const {during,finish} of gpu.cases){
    assert.equal(finish,'stop');
    for(const device of ['CPU','WebGPU'])totals[device]+=during.backendGraphCalls[device];
    for(const type of ['dispatch','submit'])totals[type]+=during.commands[type];
    assert(during.commands.dispatch>0 && during.commands.submit>0 && during.backendGraphCalls.WebGPU>0);
    assert.equal(during.backendGraphCalls.CPU,0);
    assert.deepEqual(during.nodes.CPU,{});
    for(const op of ['IM2COL','MUL_MAT','FLASH_ATTN_EXT','SSM_CONV','GATED_DELTA_NET'])assert(during.nodes.WebGPU[op]>0,op);
    for(const pattern of [/im2col/,/mul_mat.*f16/,/mul_mat.*q8_0/,/gated_delta_net/,/flash_attn/]){
      assert(Object.keys(during.gpuPipelines).some(name=>pattern.test(name)),pattern.source);
    }
  }
  for(const k of ['dispatch','submit']){
    assert.equal(totals[k],gpu.after.commands[k]-gpu.loaded.commands[k]);
    assert.equal(gpu.duringOcr.commands[k],totals[k]);
  }
  for(const k of ['CPU','WebGPU']){
    assert.equal(totals[k],gpu.after.graphs[k]-gpu.loaded.graphs[k]);
    assert.equal(gpu.duringOcr.backendGraphCalls[k],totals[k]);
  }
  assert.equal(gpu.cases[0].raw,'离线测试 24680');
  assert.match(gpu.cases[1].raw.replace(/\s/g,''),/x\^\{2\}\+y\^\{2\}=z\^\{2\}/);
  assert.deepEqual(gpu.cases[2].table,[['Item','Qty'],['Tea','12'],['Rice','7']]);
});
test('CPU control reached the CPU graph observer with the same image and no GPU submission',()=>{
  const {raw,file,before,after}=cpu.control;
  assert.equal(raw,gpu.cases[0].raw);assert.equal(file,gpu.cases[0].file);
  assert(after.graphs.CPU>before.graphs.CPU);
  assert.equal(after.graphs.WebGPU,0);assert.equal(after.commands.submit,0);
  assert.deepEqual(after.errors,[]);
  for(const op of ['IM2COL','GATED_DELTA_NET','MUL_MAT'])assert(after.nodes.CPU[op]>(before.nodes.CPU[op]||0));
});
test('uninstrumented UI export contains the original offline GPU page, table and TeX',async()=>{
  assert.equal(ui.instrumented,false);assert.equal(ui.manualCpuSwitchPreservedResults,true);
  const files=unzipSync(await proof('page-1.zip',null));
  assert.deepEqual(Object.keys(files),ui.pageResult.files);
  const output=JSON.parse(strFromU8(files['result.json']));
  assert.deepEqual(output,await json('page-1'));assert.deepEqual(output.engine,ui.engine);
  assert.deepEqual(output.engine.device,gpu.setup.info.device);
  assert.deepEqual(output.models,models);
  assert.deepEqual(output.engine.deviceLog,native);
  assert.equal(output.pages.length,1);
  const r=output.pages[0].regions;
  assert.equal(r.length,8);assert.equal(r.filter(o=>o.finish==='stop').length,6);
  assert.equal(r[0].raw,'近岸水质观测记录');
  const md=strFromU8(files['document.md']);
  assert.equal(md,await proof('page-1.md'));
  for(const token of ['rowspan="2"','colspan="2"','北湾','18.5','南港','19.2','\\frac'])assert(md.includes(token));
  assert.equal(r.find(o=>o.table).table.cells.length,10);
  assert(strFromU8(files[Object.keys(files).find(k=>k.endsWith('.tex'))]).includes(ui.pageResult.formula));
});

test('the pinned WASM symbol table names both observed ggml compute entry points',async t=>{
  const path=new URL('../web/vendor/wllama.wasm',import.meta.url);
  let wasm;
  try{wasm=await readFile(path)}catch(e){
    if(e.code==='ENOENT'){t.skip('Install the browser runtime first');return}
    throw e;
  }
  const {createHash}=await import('node:crypto');
  assert.equal(createHash('sha256').update(wasm).digest('hex'),wasmHash);
  const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(wasm),'name');
  const bytes=new Uint8Array(section),names=new Map();
  let p=0;
  function u32(){
    let n=0;
    for(let i=0;i<5 && p<bytes.length;i++){
      const b=bytes[p++];n|=(b&127)<<(7*i);
      if(!(b&128))return n>>>0;
    }
    throw Error('Invalid name section');
  }
  while(p<bytes.length){
    const id=bytes[p++],size=u32(),end=p+size;
    assert(end<=bytes.length);
    if(id===1){
      const count=u32();
      for(let j=0;j<count;j++){
        const index=u32(),length=u32();
        names.set(index,Buffer.from(bytes.subarray(p,p+length)).toString());
        p+=length;
      }
      assert.equal(p,end);
    }
    p=end;
  }
  for(const hook of gpu.after.hooks){
    assert.equal(names.get(hook.functionIndex),'ggml_backend_'+hook.type.toLowerCase()+'_graph_compute');
  }
  assert.deepEqual(cpu.control.after.hooks,gpu.after.hooks);
});
test('offline upgrade and released runtime share a fixed list of dependency files',async()=>{
  const {runtimeFiles}=await import('../tools/runtime-files.mjs');
  const files=await runtimeFiles();
  assert.equal(files.size,279);assert.equal(files.get('web/vendor/wllama.wasm'),wasmHash);
  assert.equal([...files.keys()].filter(k=>k.startsWith('web/vendor/')).length,275);
  for(const m of models)assert.equal(files.get('web/models/'+m.file),m.sha256);
  for(const k of files.keys())assert.match(k,/^(?:runtime\/node\.exe|web\/(?:models|vendor)\/[A-Za-z0-9_./-]+)$/);
});
