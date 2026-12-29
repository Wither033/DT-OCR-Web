import {Wllama} from '../vendor/wllama.js';
import {modelBlob} from './assets.mjs';
import {encode} from './raster.mjs';
import {requireAdapter,recordDeviceLog,placement} from './backend.mjs';

// Prompts from ant-research/DT-OCR, src/dtocr/recognition/prompts.py.
// Qwen3.5 chat format needs the instruction BEFORE the image and thinking off.
export const PROMPTS=Object.freeze({
  text:'Extract the text in the image.',
  table:'Parse the table in the image into OTSL.',
  formula:'Identify the formula in the image and represent it using LATEX format.'
});
export const DEFAULT_THREADS=Math.min(4, Math.max(1,(navigator.hardwareConcurrency || 4)-1));
const abort=()=>new DOMException('已停止','AbortError');

export class Recognizer {
  constructor() {
    this.runtime=null;
    this.info=null;
  }
  get ready() {return !!this.info}
  async close() {
    const runtime=this.runtime;
    this.runtime=null;
    this.info=null;
    if(runtime) await runtime.exit();
  }
  async load({backend='cpu',threads=DEFAULT_THREADS,signal,progress=()=>{}}={}) {
    if(this.ready) return this.info;
    if(this.runtime) throw Error('模型正在初始化中');
    if(!globalThis.isSecureContext || !globalThis.crossOriginIsolated) {
      throw Error('当前页面未开启跨源隔离，请使用项目附带的启动程序');
    }
    const gpu=backend==='webgpu';
    if(!gpu && backend!=='cpu') throw Error('未知推理设备');
    let adapter=null;
    if(gpu) {
      try {adapter=await requireAdapter(navigator.gpu)}
      catch(e){throw Error(e.message+'。请在模型与设置中改用 CPU。')}
    }
    const logs=[];
    let initializing=true;
    // Only keep device identification during startup. Never log user input.
    const capture=(...items)=>{
      const message=items.filter(x=>typeof x==='string').join(' ');
      if(initializing)recordDeviceLog(logs,message);
    };
    const runtime=new Wllama({default:new URL('../vendor/wllama.wasm',import.meta.url).href},{
      logger:{debug:capture,log:capture,warn:capture,error:capture}
    });
    runtime.setCompat(null); // no fallback requests to a CDN
    this.runtime=runtime;
    try {
      const language=await modelBlob('language',{signal,progress:n=>progress(n*0.62,'加载语言模型')});
      const vision=await modelBlob('vision',{signal,progress:n=>progress(0.62+n*0.16,'加载视觉编码器')});
      progress(0.8,'初始化浏览器推理引擎');
      signal?.throwIfAborted();
      const nThreads=Math.max(1,Math.min(8,Math.round(threads)));
      await runtime.loadModel([language,vision],{
        n_threads:nThreads,n_gpu_layers:gpu?999:0,mmproj_offload:gpu,offload_kqv:gpu,
        n_ctx:8192,n_batch:512,n_ubatch:256,n_parallel:1,reasoning:false,warmup:false,
        image_min_tokens:64,image_max_tokens:1024,ctx_shift:false
      });
      signal?.throwIfAborted();
      const info=runtime.getLoadedContextInfo();
      if(info.metadata['general.architecture']!=='qwen35'||info.n_layer!==24||info.n_vocab!==248320||!info.has_image_input) {
        throw Error('DT-OCR 模型或视觉投影不匹配，已停止推理');
      }
      initializing=false;
      const device=placement(backend,adapter,logs);
      const actual=device.label;
      this.info={name:info.metadata['general.name'],architecture:'qwen35',vision:true,
        layers:info.n_layer,vocab:info.n_vocab,context:info.n_ctx,backend:actual,device,threads:nThreads,
        llamaCpp:Wllama.getLibllamaVersion(),runtime:'wllama 4.1.0',deviceLog:[...logs]};
      progress(1,actual);
      return this.info;
    } catch(e) {
      await this.close().catch(()=>{});
      if(gpu && !signal?.aborted && e.name!=='AbortError'){
        const reason=String(e.message||e).slice(0,180);
        throw Error('WebGPU 未就绪。'+reason+'。请在模型与设置中改用 CPU。',{cause:e});
      }
      throw e;
    }
  }
  async recognize(canvas,task,{signal,onText=()=>{},maxTokens=4096}={}) {
    if(!this.ready) throw Error('请先加载模型');
    if(task==='title') task='text';
    const prompt=PROMPTS[task];
    if(!prompt) throw Error('未知任务类型 '+task);
    const data=await (await encode(canvas)).arrayBuffer();
    signal?.throwIfAborted();
    const start=performance.now();
    const local=new AbortController();
    const combined=signal?AbortSignal.any([local.signal,signal]):local.signal;
    let text='', finish=null, usage=null, timings=null, guard=false, lastCheck=0;
    try {
      const stream=await this.runtime.createChatCompletion({
        messages:[{role:'user',content:[{type:'text',text:prompt},{type:'image',data}]}],
        stream:true, stream_options:{include_usage:true}, abortSignal:combined, cache_prompt:false,
        chat_template_kwargs:{enable_thinking:false}, temperature:0, top_p:0.8, repeat_penalty:1,
        max_tokens:Math.max(1,Math.min(6800,maxTokens))
      });
      for await(const chunk of stream) {
        if(signal?.aborted) throw abort();
        const choice=chunk.choices?.[0];
        if(choice?.delta?.content) {
          text+=choice.delta.content;
          onText(text);
          if(text.length>=lastCheck+64) {
            lastCheck=text.length;
            // Do not collapse valid repeated table rows. Stop pathological
            // generation and expose the original fragment to the reviewer.
            if(/(.)\1{127}$/us.test(text.slice(-152)) || (task!=='table' && text.length>640 &&
              /(.{16,128})\1{9}$/us.test(text.slice(-1280)))) {
              guard=true;local.abort();break;
            }
          }
        }
        if(choice?.finish_reason) finish=choice.finish_reason;
        if(chunk.usage) usage=chunk.usage;
        if(chunk.timings) timings=chunk.timings;
      }
    } catch(e) {
      if(signal?.aborted) throw abort();
      if(!guard) throw e;
    }
    signal?.throwIfAborted();
    if(guard) finish='repetition';
    const raw=text.trim();
    const issue=!raw?'模型返回空文本':finish==='length'?'达到输出上限，内容可能不完整':
      finish==='repetition'?'检测到重复生成，已停止':finish!=='stop'?'模型未正常结束':'';
    return {raw,finish,issue,usage,timings,elapsedMs:Math.round(performance.now()-start),input:[canvas.width,canvas.height]};
  }
}
