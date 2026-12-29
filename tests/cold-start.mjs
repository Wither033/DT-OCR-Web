// Run after browser-document.mjs has closed its entire browser process.
// The static host is closed before navigating in this new Chromium instance.
import {inChrome} from './chrome.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {unzipSync,strFromU8} from 'fflate';
const dir='evidence/browser-document';
const challenge=JSON.parse(await readFile(dir+'/challenge.json','utf8'));
await inChrome(async({page,ctx,server,url,foreign})=>{
  assert(!server.listening);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  await page.waitForSelector('#open');
  await page.waitForFunction(()=>document.querySelector('#engine-state').textContent.includes('离线副本就绪'));
  const state=await page.evaluate(async()=>({
    online:navigator.onLine,isolated:crossOriginIsolated,serviceWorker:!!navigator.serviceWorker.controller,
    modelsCached:await (await import('/src/assets.mjs')).cachedState()
  }));
  assert(!state.online && state.modelsCached && state.serviceWorker && state.isolated);
  console.log('Reopened cached app in a new browser process without a server',url);
  await page.setInputFiles('#file',dir+'/challenge.png');
  await page.waitForSelector('#sheet canvas');
  await page.waitForFunction(()=>document.getElementById('progress').hidden);
  await page.selectOption('#mode','text');
  await page.click('#run');
  await page.waitForSelector('#progress');
  await page.waitForFunction(()=>document.getElementById('progress').hidden,null,{timeout:480000});
  assert.equal(await page.locator('#toast.error:visible').count(),0);
  await page.click('[data-tab="json"]');
  const meta=JSON.parse(await page.locator('#source-text').innerText());
  const r=meta.pages[0].regions[0];
  await page.click('[data-tab="blocks"]');
  await page.screenshot({path:dir+'/restart.png'});
  const result={...state,staticServerClosedBeforeNavigation:!server.listening,chrome:ctx.browser().version(),
    engine:meta.engine,expectedDigits:challenge.digits,raw:r.raw,finish:r.finish,
    externalRequests:foreign.length,errors,completedAt:new Date().toISOString()};

  assert.equal(r.raw.replace(/\D/g,''),challenge.digits);
  assert.equal(r.finish,'stop');assert(!errors.length && !foreign.length);
  console.log('PASS cold offline UI, random crop:',r.raw);
  const idle=async()=>{
    await page.waitForFunction(()=>document.getElementById('progress').hidden,null,{timeout:600000});
    if(await page.locator('#toast.error:visible').count()) throw Error(await page.locator('#toast').textContent());
  };
  await page.click('#back');await idle();
  await page.click('[data-sample="pdf"]');await page.waitForSelector('#sheet canvas');await idle();
  await page.selectOption('#scope','range');
  await page.fill('#range','1');
  await page.click('#run');await page.waitForSelector('#progress');await idle();
  assert.match(await page.locator('#blocks').innerText(),/近岸水质观测记录/);
  assert.equal(await page.locator('#blocks table [rowspan="2"]').count(),1);
  await page.evaluate(()=>document.getElementById('results').scrollTop=0);
  await page.waitForSelector('#toast',{state:'hidden'});
  await page.screenshot({path:dir+'/review.png'});
  console.log('PASS page range and visual review');
  await page.selectOption('#scope','all');
  await page.click('#run');await page.waitForSelector('#progress');await idle();
  assert.equal(await page.inputValue('#page-number'),'2');
  assert.match(await page.locator('#blocks').innerText(),/Coastal Water Survey/);
  await page.selectOption('#format','zip');
  const download=page.waitForEvent('download',{timeout:30000});
  await page.click('#export');
  await (await download).saveAs(dir+'/from-ui.zip');await idle();
  const files=unzipSync(await readFile(dir+'/from-ui.zip'));
  const assembled=JSON.parse(strFromU8(files['result.json']));
  const regions=assembled.pages.flatMap(p=>p.regions);
  result.document={pages:assembled.pages.length,regions:regions.length,stops:regions.filter(r=>r.finish==='stop').length,
    files:Object.keys(files).sort()};
  result.externalRequests=foreign.length;
  result.completedAt=new Date().toISOString();
  await writeFile(dir+'/restart.json',JSON.stringify(result,null,2)+'\n');
  assert.equal(result.document.pages,2);assert.equal(result.document.stops,13);
  assert.match(strFromU8(files['document.md']),/rowspan="2"/);
  assert(!errors.length && !foreign.length);
  console.log('PASS multi-page UI ZIP from browser after offline restart');
},{offline:true,profile:'offline-probe',port:18746,logging:true});
