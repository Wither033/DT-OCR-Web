// Real application UI, no worker hooks, no runtime replacement. Limit this
// acceptance run to the first image-only page with a table and one formula.
import {gpuBrowser,gpuState,output,save} from './gpu-browser.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {unzipSync,strFromU8} from 'fflate';
import assert from 'node:assert/strict';

await gpuBrowser(async({page,proof})=>{
  const idle=async()=>{
    await page.waitForFunction(()=>document.querySelector('#progress').hidden,null,{timeout:180000});
    if(await page.locator('#toast.error:visible').count())throw Error(await page.locator('#toast').textContent());
  };
  proof.instrumented=false;
  proof.file='samples/field-notes.pdf';
  proof.page=1;
  await page.waitForFunction(()=>document.querySelector('#engine-state').textContent.includes('WebGPU'));
  assert.equal(await page.inputValue('#backend'),'webgpu');
  assert.equal(await page.inputValue('#threads'),'2');
  await page.click('[data-sample="pdf"]');
  await page.waitForSelector('#sheet canvas');await idle();
  await page.selectOption('#scope','one');
  await page.click('#run');await page.waitForSelector('#progress');
  await idle();
  await page.waitForSelector('#toast',{state:'hidden'});
  proof.afterRun=gpuState();
  proof.actual=await page.locator('#engine-state').innerText();
  assert.match(proof.actual,/WebGPU.*25\/25/);
  await page.evaluate(()=>document.querySelector('#results').scrollTop=0);
  await page.screenshot({path:output+'/review.png'});
  await page.click('#settings');
  proof.indicator={device:await page.innerText('#device-name'),language:await page.innerText('#language-device'),
    vision:await page.innerText('#vision-device'),details:await page.innerText('#device-report')};
  assert.equal(proof.indicator.vision,'WebGPU');
  await page.screenshot({path:output+'/backend.png'});
  await page.click('#native-log summary');
  const logs=await page.innerText('#device-log');
  assert.match(logs,/offloaded 25\/25 layers to GPU/);
  assert.match(logs,/mtmd_backends: using WebGPU/);
  await writeFile(output+'/device.log.txt',logs+'\n');
  await page.keyboard.press('Escape');
  await page.selectOption('#format','zip');
  const download=page.waitForEvent('download',{timeout:30000});
  await page.click('#export');await (await download).saveAs(output+'/page-1.zip');await idle();
  const files=unzipSync(await readFile(output+'/page-1.zip'));
  const result=JSON.parse(strFromU8(files['result.json']));
  const md=strFromU8(files['document.md']);
  await writeFile(output+'/page-1.md',md);
  await writeFile(output+'/page-1.json',JSON.stringify(result,null,2)+'\n');
  const regions=result.pages[0].regions;
  const table=regions.find(r=>r.table);
  const formula=regions.find(r=>r.formula);
  proof.pageResult={pages:result.pages.length,regions:regions.length,normalStops:regions.filter(r=>r.finish==='stop').length,
    skipped:regions.filter(r=>r.task==='skip').length,title:regions[0].raw,
    tableCells:table?.table.cells.length,formula:formula?.formula,files:Object.keys(files)};
  proof.engine=result.engine;
  assert.equal(result.pages.length,1);
  assert.equal(proof.pageResult.normalStops,6);
  assert.equal(proof.pageResult.title,'近岸水质观测记录');
  assert.match(md,/colspan="2"/);assert.match(md,/rowspan="2"/);
  assert.match(md,/18\.5/);assert.match(md,/19\.2/);assert.match(formula.formula,/\\frac/);
  await page.click('#settings');
  await page.click('#use-cpu');await idle();
  assert.equal(await page.inputValue('#backend'),'cpu');
  await page.click('[data-tab="json"]');
  const retained=JSON.parse(await page.locator('#source-text').innerText());
  assert.equal(retained.pages[0].regions[0].raw,proof.pageResult.title);
  assert.equal(retained.engine.device.requested,'webgpu');
  proof.manualCpuSwitchPreservedResults=true;
  proof.completedAt=new Date().toISOString();
  await save('ui.json',proof);
  assert(!proof.errors.length && !proof.foreign.length);
  console.log('PASS uninstrumented offline UI',proof.actual,JSON.stringify(proof.pageResult));
},{offline:true,gpuShortcut:true});
