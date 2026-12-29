import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import {layoutInput,decodeLayout} from './layout-core.mjs';
import {modelBlob} from './assets.mjs';
ort.env.wasm.wasmPaths=new URL('../vendor/ort/',import.meta.url).href;
ort.env.wasm.numThreads=Math.min(3,Math.max(1,(navigator.hardwareConcurrency||4)-1));
ort.env.logLevel='error';
let session;
self.onmessage=async({data:{bitmap,threshold}})=>{
  try {
    if(!session) {
      const blob=await modelBlob('layout');
      session=await ort.InferenceSession.create(new Uint8Array(await blob.arrayBuffer()),{
        executionProviders:['wasm'],graphOptimizationLevel:'all',logSeverityLevel:3
      });
    }
    const {width,height}=bitmap;
    const src=new OffscreenCanvas(width,height);
    const g=src.getContext('2d',{alpha:false,willReadFrequently:true});
    g.drawImage(bitmap,0,0);
    const pixels=layoutInput(g.getImageData(0,0,width,height).data,width,height);
    src.width=src.height=1;
    const vec=values=>new ort.Tensor('float32',new Float32Array(values),[1,2]);
    const out=await session.run({
      image:new ort.Tensor('float32',pixels,[1,3,800,800]),
      im_shape:vec([800,800]),scale_factor:vec([800/height,800/width])
    });
    const tensors=session.outputNames.map(k=>out[k]);
    try {
      self.postMessage(decodeLayout(tensors.map(t=>t.data),width,height,threshold));
    } finally {for(const t of tensors) t.dispose()}
  } catch(e) {self.postMessage({error:e.message || String(e)})}
  finally {bitmap.close()}
};
