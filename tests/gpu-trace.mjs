// QA only. Observe the pinned wllama worker, leaving the original model data,
// graph execution and native queue submissions unchanged. Never used by the UI.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

export const wasmHash='4479bbad00e1d88b434c846313ceac3e47b4fb96107e691546e78ea3d99f62f5';
// ggml/include/ggml.h at 08c00f2becc85024ef5cb4d705e402bf9a65b0a0
const ops=["NONE","DUP","ADD","ADD_ID","ACC","SUB","MUL","DIV","SQR","SQRT","LOG","SIN","COS","SUM","SUM_ROWS","CUMSUM","MEAN","ARGMAX","COUNT_EQUAL","REPEAT","REPEAT_BACK","CONCAT","SILU_BACK","NORM","RMS_NORM","RMS_NORM_BACK","GROUP_NORM","L2_NORM","MUL_MAT","MUL_MAT_ID","OUT_PROD","SCALE","SET","CPY","CONT","RESHAPE","VIEW","PERMUTE","TRANSPOSE","GET_ROWS","GET_ROWS_BACK","SET_ROWS","DIAG","SOFT_MAX","SOFT_MAX_BACK","ROPE","ROPE_BACK","CLAMP","CONV_TRANSPOSE_1D","IM2COL","IM2COL_BACK","IM2COL_3D","COL2IM_1D","CONV_2D","CONV_3D","CONV_2D_DW","CONV_TRANSPOSE_2D","POOL_1D","POOL_2D","POOL_2D_BACK","UPSCALE","PAD","PAD_REFLECT_1D","ROLL","ARANGE","TIMESTEP_EMBEDDING","ARGSORT","TOP_K","LEAKY_RELU","TRI","FILL","FLASH_ATTN_EXT","FLASH_ATTN_BACK","SSM_CONV","SSM_SCAN","WIN_PART","WIN_UNPART","GET_REL_POS","ADD_REL_POS","RWKV_WKV6","GATED_LINEAR_ATTN","RWKV_WKV7","SOLVE_TRI","GATED_DELTA_NET","LIGHTNING_INDEXER","DSV4_HC_COMB","DSV4_HC_PRE","DSV4_HC_POST","TOP_K_MASK","UNARY","MAP_CUSTOM1","MAP_CUSTOM2","MAP_CUSTOM3","CUSTOM","CROSS_ENTROPY_LOSS","CROSS_ENTROPY_LOSS_BACK","OPT_STEP_ADAMW","OPT_STEP_SGD","GLU","SLEEP","SIGMOID_BACK"];
function workerTrace(ops) {
  const channel=new BroadcastChannel('dtocr-gpu-acceptance');
  const report={adapters:[],devices:[],hooks:[],graphs:{CPU:0,WebGPU:0},nodes:{CPU:{},WebGPU:{}},
    examples:{CPU:{},WebGPU:{}},commands:{dispatch:0,indirect:0,submit:0},pipelines:{},errors:[],messages:[]};
  const count=(dict,key)=>dict[key]=(dict[key]||0)+1;
  const addError=x=>{if(report.errors.length<12)report.errors.push(String(x).slice(0,380))};
  const info=a=>{const {vendor,architecture,device,description,isFallbackAdapter}=a.info;return {vendor,architecture,device,description,isFallbackAdapter}};
  channel.onmessage=e=>{if(e.data==='inspect')channel.postMessage(report)};
  self.__traceLog=s=>{
    if(!s || s.length>900 || report.messages.length>=180)return;
    if(/webgpu|cpu .*buffer|mtmd_backends|offload|device|graph splits|fallback|unsupported|not support|failed|error|clip_model_loader|image encoded/i.test(s)){
      const line=s.replace(/^@@[A-Z]+@@/,'').trim();
      if(!report.messages.includes(line)){report.messages.push(line);console.info('GPU_LOG '+line)}
    }
  };
  try {
    const request=GPU.prototype.requestAdapter;
    GPU.prototype.requestAdapter=async function(...args){
      const a=await request.apply(this,args);
      report.adapters.push(a?info(a):null);
      return a;
    };
    const get=GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice=async function(...args){
      const device=await get.apply(this,args);
      report.devices.push(info(this));
      device.addEventListener('uncapturederror',e=>addError(e.error.message));
      device.lost.then(r=>{if(r.reason!=='destroyed')addError('lost '+r.message)});
      return device;
    };
    const labels=new WeakMap(), active=new WeakMap();
    for(const key of ['createComputePipeline','createComputePipelineAsync']){
      const original=GPUDevice.prototype[key];
      GPUDevice.prototype[key]=function(...args){
        const value=original.apply(this,args);
        const tag=args[0]?.label||args[0]?.compute?.module?.label||args[0]?.compute?.entryPoint||'unnamed';
        if(key.endsWith('Async'))value.then(v=>labels.set(v,tag),()=>{});
        else labels.set(value,tag);
        return value;
      };
    }
    for(const [target,method] of [[GPUQueue.prototype,'submit'],[GPUComputePassEncoder.prototype,'setPipeline'],
      [GPUComputePassEncoder.prototype,'dispatchWorkgroups'],[GPUComputePassEncoder.prototype,'dispatchWorkgroupsIndirect']]){
      const original=target[method];
      target[method]=function(...args){
        const v=original.apply(this,args);
        if(method==='submit')report.commands.submit++;
        else if(method==='setPipeline')active.set(this,labels.get(args[0])||args[0].label||'unnamed');
        else {report.commands[method.endsWith('Indirect')?'indirect':'dispatch']++;count(report.pipelines,active.get(this)||'unnamed')}
        return v;
      };
    }
  }catch(e){addError(e)}
  // A two-i32 to i32 import/export adapter permits a JS observer in a funcref
  // table. The return value is always that of the original native backend.
  self.__traceInstance=(instance,memory)=>{
    try {
      const table=instance.exports.__indirect_function_table;
      const trampoline=new WebAssembly.Module(Uint8Array.from([0,97,115,109,1,0,0,0,
        1,7,1,96,2,127,127,1,127, 2,7,1,1,109,1,102,0,0, 7,5,1,1,102,0,0]));
      const nonCompute=new Set(['NONE','VIEW','TRANSPOSE','RESHAPE','PERMUTE']);
      const decoder=new TextDecoder();
      for(let j=0;j<table.length;j++){
        const fn=table.get(j);if(!fn)continue;
        const type=({'10286':'WebGPU','10401':'CPU'})[fn.name];
        if(!type)continue;
        report.hooks.push({type,index:j,functionIndex:+fn.name});
        const observe=(backend,graph)=>{
          try {
            const buffer=memory.buffer,v=new DataView(buffer),bytes=new Uint8Array(buffer);
            const u=p=>v.getUint32(p,true);
            const n=u(graph+4),nodes=u(graph+12);
            if(n>65536)throw Error('Unexpected graph ABI');
            report.graphs[type]++;
            for(let k=0;k<n;k++){
              const p=u(nodes+4*k);
              if((u(p+124)&16)===0)continue;
              const op=ops[u(p+56)];
              if(!op)throw Error('Unexpected ggml operator id '+u(p+56));
              if(nonCompute.has(op))continue;
              count(report.nodes[type],op);
              const labels=report.examples[type][op]??=[];
              if(labels.length<6){
                const view=bytes.slice(p+180,p+244);
                const label=decoder.decode(view.subarray(0,view.includes(0)?view.indexOf(0):64));
                if(label&&!labels.includes(label))labels.push(label);
              }
            }
          } catch(e){addError(e)}
          return fn(backend,graph);
        };
        table.set(j,new WebAssembly.Instance(trampoline,{m:{f:observe}}).exports.f);
      }
      console.info('GPU_HOOK '+JSON.stringify(report.hooks));
    }catch(e){addError(e)}
  };
}

export async function instrument(page) {
  const bytes=await readFile('web/vendor/wllama.wasm');
  if(createHash('sha256').update(bytes).digest('hex')!==wasmHash) throw Error('Unsupported wllama ABI');
  await page.addInitScript(source=>{
    const diagnostic=new BroadcastChannel('dtocr-gpu-acceptance');
    window.inspectGpu=()=>new Promise((ok,fail)=>{
      const timeout=setTimeout(()=>fail(Error('Worker diagnostics unavailable')),10000);
      diagnostic.onmessage=e=>{clearTimeout(timeout);ok(e.data)};
      diagnostic.postMessage('inspect');
    });
    window.Blob=new Proxy(window.Blob,{construct(target,args,newTarget){
      const s=args[0]?.[0];
      if(typeof s==='string' && s.startsWith('const RUN_OPTIONS =') && s.includes('wModuleInit')){
        const code=s.replace('onSuccess(instance, wasmModule)','(self.__traceInstance(instance,imports.env.memory),onSuccess(instance,wasmModule))')
            .replace('const logLine = cppLogToJSLog(text);','self.__traceLog(text); const logLine = cppLogToJSLog(text);');
        args[0]=[source,'\n',code];
        console.info('GPU_TRACE attached to wllama worker');
      }
      return Reflect.construct(target,args,newTarget);
    }});
  },'('+workerTrace.toString()+')('+JSON.stringify(ops)+');');
}
