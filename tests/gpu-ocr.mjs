import {gpuBrowser,save,gpuState} from './gpu-browser.mjs';
import {instrument,wasmHash} from './gpu-trace.mjs';
import assert from 'node:assert/strict';
await gpuBrowser(async({page,proof})=>{
  proof.wasmSha256=wasmHash;
  proof.cases=[];
  const difference=(a,b)=>Object.fromEntries(Object.entries(a).map(([key,v])=>[key,v-(b[key]||0)]).filter(([,v])=>v));
  const counts=(end,start)=>({commands:difference(end.commands,start.commands),
    backendGraphCalls:{WebGPU:end.graphs.WebGPU-start.graphs.WebGPU,CPU:end.graphs.CPU-start.graphs.CPU},
    nodes:{WebGPU:difference(end.nodes.WebGPU,start.nodes.WebGPU),CPU:difference(end.nodes.CPU,start.nodes.CPU)},
    gpuPipelines:difference(end.pipelines,start.pipelines)});
  proof.inputOrigin='Built-in crops only, new Chrome process offline before navigation';
  const diagnostic=async()=>await page.evaluate(()=>window.inspectGpu());
  try {
    proof.setup=await page.evaluate(async()=>{
      const {cachedState,models}=await import('/src/assets.mjs');
      const {Recognizer}=await import('/src/recognizer.mjs');
      if(!await cachedState())throw Error('Load model cache first');
      window.reader=new Recognizer();
      const info=await reader.load({backend:'webgpu',threads:2,progress:(x,t)=>console.log('stage',x,t)});
      return {info,models:await models()};
    });
    proof.loaded=await diagnostic();
    console.log('Loaded',JSON.stringify(proof.setup.info));
    console.log('Worker',proof.loaded.devices,proof.loaded.hooks);
    await save('inference.json',proof);
    assert(proof.loaded.devices.some(a=>a.vendor==='nvidia' && !a.isFallbackAdapter));
    assert(proof.loaded.messages.some(s=>/offloaded [1-9][0-9]*\/[0-9]+ layers/i.test(s)));
    assert.equal(proof.setup.info.device.vision,'WebGPU');
    assert.equal(proof.setup.info.device.offloaded,25);
    assert.equal(proof.setup.info.device.total,25);
    assert.deepEqual(proof.loaded.hooks.map(h=>h.type).sort(),['CPU','WebGPU']);
    let prior=proof.loaded;
    for(const [file,task,limit] of [['chinese.png','text',36],['formula.png','formula',64],['table.png','table',96]]){
      const state=gpuState();
      if(state.freeMiB<1300)throw Error('Not enough graphics memory remaining');
      const data=await page.evaluate(async({file,task,limit})=>{
        const {openSource}=await import('/src/raster.mjs');
        const {parseOTSL}=await import('/src/format.mjs');
        const bytes=await (await fetch('/samples/'+file)).blob();
        const source=await openSource(new File([bytes],file,{type:'image/png'}));
        try {
          const canvas=await source.render(1);
          const result=await reader.recognize(canvas,task,{maxTokens:limit});
          return {file,task,raw:result.raw,finish:result.finish,input:result.input,usage:result.usage,
            table:task==='table'?parseOTSL(result.raw)?.values:undefined};
        } finally {await source.destroy()}
      },{file,task,limit});
      const gpu=await diagnostic();
      const during=counts(gpu,prior);
      prior=gpu;
      proof.cases.push({...data,during,gpuState:state});
      proof.duringOcr=counts(gpu,proof.loaded);
      proof.after=gpu;
      console.log('Result',task,data.raw,'GPU',gpu.commands,'Graphs',gpu.graphs,'errors',gpu.errors);
      await save('inference.json',proof);
      if(gpu.errors.length)break;
    }
    assert.match(proof.cases[0].raw,/离线测试\s*24680/);
    assert.match(proof.cases[1].raw,/x\s*\^/);
    assert.deepEqual(proof.cases[2].table,[['Item','Qty'],['Tea','12'],['Rice','7']]);
    assert(proof.cases.every(r=>r.finish==='stop'));
    for(const {during} of proof.cases){
      assert(during.backendGraphCalls.WebGPU>0 && during.commands.submit>0 && during.commands.dispatch>0);
      assert(during.nodes.WebGPU.IM2COL>0 && during.nodes.WebGPU.GATED_DELTA_NET>0 && during.nodes.WebGPU.MUL_MAT>0);
      assert(Object.keys(during.gpuPipelines).some(k=>k.includes('mul_mat') && k.includes('q8_0')));
      assert(Object.keys(during.gpuPipelines).some(k=>k.includes('mul_mat') && k.includes('f16')));
    }
    assert(proof.after.commands.dispatch>proof.loaded.commands.dispatch);
    assert(!proof.after.errors.length && !proof.foreign.length && !proof.errors.length);
    console.log('PASS browser WebGPU OCR');
  }catch(e) {
    proof.failure=e.message;proof.last=await diagnostic().catch(()=>null);throw e;
  }finally {
    proof.completedAt=new Date().toISOString();await save('inference.json',proof);
    await page.evaluate(async()=>window.reader?.close()).catch(()=>{});
  }
},{offline:true,instrument});
