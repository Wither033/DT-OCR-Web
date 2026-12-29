// Confirm that the same observer identifies CPU work when explicitly selected.
import {gpuBrowser,save} from './gpu-browser.mjs';
import {instrument,wasmHash} from './gpu-trace.mjs';
import assert from 'node:assert/strict';
await gpuBrowser(async({page,proof})=>{
  proof.wasmSha256=wasmHash;
  try {
    const result=await page.evaluate(async()=>{
      const {models,cachedState}=await import('/src/assets.mjs');
      const {Recognizer}=await import('/src/recognizer.mjs');
      const {openSource}=await import('/src/raster.mjs');
      if(!await cachedState())throw Error('Model cache is missing');
      window.reader=new Recognizer();
      const info=await reader.load({backend:'cpu',threads:2});
      const before=await window.inspectGpu();
      const file='chinese.png';
      const input=new File([await (await fetch('/samples/'+file)).blob()],file,{type:'image/png'});
      const source=await openSource(input);
      try {
        const r=await reader.recognize(await source.render(1),'text',{maxTokens:36});
        return {file,info,models:await models(),before,after:await window.inspectGpu(),raw:r.raw,finish:r.finish};
      } finally {await source.destroy()}
    });
    proof.control=result;
    assert.match(result.raw,/离线测试\s*24680/);
    assert.equal(result.finish,'stop');assert.equal(result.after.commands.submit,0);
    assert.equal(result.after.graphs.WebGPU,0);
    assert(result.after.graphs.CPU>result.before.graphs.CPU);
    assert(result.after.nodes.CPU.MUL_MAT && result.after.nodes.CPU.GATED_DELTA_NET && result.after.nodes.CPU.IM2COL);
    assert.equal(result.after.errors.length,0);
    console.log('PASS CPU control',result.raw,result.after.graphs,result.after.commands);
  }finally{
    proof.completedAt=new Date().toISOString();
    await save('cpu-control.json',proof);
    await page.evaluate(async()=>window.reader?.close()).catch(()=>{});
  }
},{offline:true,instrument});
