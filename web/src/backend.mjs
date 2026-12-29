// Runtime placement is derived from wllama's native load messages. The browser
// adapter alone is never evidence that any part of the model ran on a GPU.
const clean=s=>String(s??'').replace(/[\u0000-\u001f|]/g,' ').trim().slice(0,128);
const software=/swiftshader|llvmpipe|lavapipe|basic render driver|software (?:adapter|rasterizer)|\bwarp\b/i;
export function adapterDetails(info) {
  if(!info)throw Error('浏览器没有提供 WebGPU 适配器信息');
  const adapter={vendor:clean(info.vendor),architecture:clean(info.architecture),
    device:clean(info.device),description:clean(info.description),isFallbackAdapter:info.isFallbackAdapter};
  if(adapter.isFallbackAdapter!==false || software.test(Object.values(adapter).join(' '))){
    throw Error('无法确认使用硬件显卡，已停止加载 WebGPU');
  }
  return adapter;
}
export async function requireAdapter(gpu) {
  // Use the same default selection as the native ggml backend. Requesting a
  // different adapter on this thread would make a device comparison unreliable.
  const adapter=await gpu?.requestAdapter();
  if(!adapter) throw Error('当前浏览器没有可用的 WebGPU 硬件适配器');
  return adapterDetails(adapter.info);
}
export function recordDeviceLog(logs,message) {
  const re=/adapter_info:|offloaded \d+\/\d+ layers|mtmd_backends: using |using device WebGPU|(?:CPU|WebGPU)\s+(?:model|KV|RS|compute|output) buffer size|resolve_fused_ops:|ggml_webgpu: (?:Failed|Unable)/i;
  for(const raw of message.split(/\r?\n/)){
    const line=raw.trim().slice(0,384);
    if(logs.length<40 && re.test(line) && !logs.includes(line))logs.push(line);
  }
}
export function placement(requested,adapter,logs) {
  const lines=logs.join('\n');
  const layers=lines.match(/offloaded\s+(\d+)\/(\d+) layers to GPU/i);
  const offloaded=layers?Number(layers[1]):null,total=layers?Number(layers[2]):null;
  const vision=/mtmd_backends:\s+using WebGPU(?:\s*: WebGPU)? backend/i.test(lines)?'WebGPU':
    /mtmd_backends:\s+using CPU backend/i.test(lines)?'CPU':'unknown';
  const kvRowsFusion=/Flash Attention over K\/V rows not supported, set to disabled/i.test(lines)?'disabled':
    /Flash Attention over K\/V rows enabled/i.test(lines)?'enabled':'unknown';
  const device={requested,adapter,offloaded,total,vision,kvRowsFusion,layout:'CPU · WASM'};
  if(requested==='cpu')return {...device,language:'CPU',label:'CPU · WASM'};
  if(requested!=='webgpu')throw Error('未知推理设备');
  adapterDetails(adapter);
  const native=logs.find(l=>/ggml_webgpu:\s+adapter_info:/i.test(l))||'';
  if(!native || software.test(native))throw Error('运行时未确认 WebGPU 硬件适配器');
  const nativeField=k=>native.match(new RegExp('\\b'+k+':\\s*([^|]*)','i'))?.[1]?.trim().toLowerCase();
  for(const k of ['vendor','architecture']){
    const v=nativeField(k);
    if(v && adapter[k] && v!==adapter[k].toLowerCase())throw Error('浏览器与推理引擎报告的显卡不同');
  }
  if(!offloaded || !total || offloaded>total || !/WebGPU\s+model buffer size/i.test(lines)){
    throw Error('没有确认语言模型层已加载到 WebGPU');
  }
  if(vision==='unknown')throw Error('无法确认视觉编码器使用的设备');
  const mixed=offloaded<total || vision!=='WebGPU';
  return {...device,language:offloaded===total?'WebGPU':'WebGPU + CPU',
    label:(mixed?'混合 · ':'WebGPU · ')+offloaded+'/'+total+' 层'};
}
export function adapterLabel(adapter) {
  if(!adapter)return 'CPU · WASM';
  if(adapter.description)return adapter.description;
  const names={nvidia:'NVIDIA',amd:'AMD',intel:'Intel',apple:'Apple',qualcomm:'Qualcomm'};
  const vendor=names[adapter.vendor?.toLowerCase()]||adapter.vendor;
  const arch=adapter.architecture?.replace(/^./,s=>s.toUpperCase());
  return [vendor,arch].filter(Boolean).join(' · ')||'WebGPU 硬件适配器';
}
