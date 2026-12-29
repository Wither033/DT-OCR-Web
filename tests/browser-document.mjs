// This integration test disables the network and stops the static host before
// opening a fresh tab. The extra random crop is created after disconnection.
import {inChrome} from './chrome.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir='evidence/browser-document';
await mkdir(dir,{recursive:true});
await inChrome(async({page,ctx,url,server,foreign})=>{
  await page.evaluate(async()=>{
    for(const s of await navigator.serviceWorker.getRegistrations()) await s.unregister();
  });
  await page.reload();
  await page.evaluate(async()=>{
    const {saveOffline}=await import('/src/assets.mjs');
    let last=-1;
    await saveOffline((ratio,label)=>{
      const n=Math.floor(ratio*10);
      if(n>last) console.log('cache',n,label);
      last=n;
    });
  });
  await ctx.setOffline(true);
  server.close();server.closeAllConnections();
  const offline=await ctx.newPage();
  const errors=[];
  offline.on('console',msg=>console.log(msg.type(),msg.text().slice(0,240)));
  offline.on('pageerror',err=>errors.push(err.message));
  offline.on('request',r=>{if(r.url().startsWith('http') && !r.url().startsWith(url)) foreign.push(r.url())});
  await offline.goto(url,{timeout:120000});
  const setup=await offline.evaluate(async()=>{
    const [{models,cachedState},{openSource},{Recognizer},{Layout},{DocumentSession}]=await Promise.all([
      import('/src/assets.mjs'),import('/src/raster.mjs'),import('/src/recognizer.mjs'),
      import('/src/layout.mjs'),import('/src/pipeline.mjs')
    ]);
    const file=new File([await (await fetch('/samples/field-notes.pdf')).blob()],'field-notes.pdf',{type:'application/pdf'});
    const source=await openSource(file);
    const recognizer=new Recognizer();
    await recognizer.load();
    window.session=new DocumentSession(source,recognizer,new Layout());
    window.catalog=await models();
    return {browser:navigator.userAgent,online:navigator.onLine,cached:await cachedState(),isolated:crossOriginIsolated,
      hasServiceWorker:!!navigator.serviceWorker.controller,engine:recognizer.info,models:catalog,pageCount:source.count};
  });
  console.log('Offline',JSON.stringify(setup));
  assert.equal(setup.online,false);assert.equal(setup.pageCount,2);
  assert(setup.cached && setup.hasServiceWorker && setup.isolated && setup.engine.vision);
  for(let i=1;i<=setup.pageCount;i++) {
    const row=await offline.evaluate(async number=>{
      const {structured,pageMarkdown}=await import('/src/format.mjs');
      await session.run({numbers:[number],maxTokens:1024,report:event=>{
        if(event.stage==='layout') console.log('Page',number,'regions',event.page.regions.map(r=>r.label).join(' '));
        if(event.stage==='result') console.log('Result',number,event.index,event.region.task,event.region.result?.finish,event.text);
      }});
      const p=session.current;
      const meta=structured([p],session.source.name,session.recognizer.info,catalog);
      return {meta,md:pageMarkdown(p)};
    },i);
    await writeFile(dir+'/page-'+i+'.json',JSON.stringify(row.meta,null,2));
    await writeFile(dir+'/page-'+i+'.md',row.md+'\n');
  }
  // The random digits exist only in the disconnected browser. Pass the
  // recognizer a raster and the task name, never the expected transcription.
  const challenge=await offline.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=520;canvas.height=130;
    const g=canvas.getContext('2d',{alpha:false});
    g.fillStyle='white';g.fillRect(0,0,520,130);
    g.fillStyle='#131313';g.font='bold 60px Arial';
    const digits=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
    g.fillText('Code '+digits,35,84);
    const response=await session.recognizer.recognize(canvas,'text',{maxTokens:64});
    return {digits,response,online:navigator.onLine,image:canvas.toDataURL().split(',')[1]};
  });
  await writeFile(dir+'/challenge.png',Buffer.from(challenge.image,'base64'));
  delete challenge.image;
  challenge.matched=challenge.response.raw.replace(/\D/g,'')===challenge.digits;
  await writeFile(dir+'/challenge.json',JSON.stringify(challenge,null,2));
  console.log('Random offline crop',challenge.digits,challenge.response.raw);
  const result=await offline.evaluate(async()=>{
    const {structured,markdown,bundle}=await import('/src/format.mjs');
    const pages=session.exported;
    const data=structured(pages,session.source.name,session.recognizer.info,catalog);
    const md=markdown(pages);
    const zip=await bundle(pages,data);
    const bytes=new Uint8Array(await zip.arrayBuffer());
    let s='';
    for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
    await session.destroy();session.layout.close();await session.recognizer.close();
    return {data,md,zip:btoa(s)};
  });
  const regions=result.data.pages.flatMap(p=>p.regions);
  const recognized=regions.filter(r=>r.raw);
  const evidence={...setup,chrome:ctx.browser()?.version(),staticServerClosed:true,errors,
    testDocument:'web/samples/field-notes.pdf',externalRequests:foreign.length,
    regions:regions.length,skipped:regions.filter(r=>r.task==='skip').length,
    challengeMatched:challenge.matched,
    recognized:recognized.length,normalStops:recognized.filter(r=>r.finish==='stop').length,
    completedAt:new Date().toISOString()};
  await writeFile(dir+'/verification.json',JSON.stringify(evidence,null,2));
  await writeFile(dir+'/document.md',result.md+'\n');
  await writeFile(dir+'/result.json',JSON.stringify(result.data,null,2));
  await writeFile(dir+'/document.zip',Buffer.from(result.zip,'base64'));
  assert.equal(errors.length,0);
  assert.equal(foreign.length,0);
  assert.match(result.md,/近岸水质观测记录/);
  assert.match(result.md,/Coastal Water Survey/i);
  assert(regions.some(r=>r.table?.cells.some(c=>c.colspan>=2)));
  assert(regions.some(r=>r.table?.cells.some(c=>c.rowspan>=2)));
  assert(regions.filter(r=>r.formula).length>=2);
  assert.equal(recognized.length,evidence.normalStops);
  assert.equal(recognized.length,13);
  assert.equal(challenge.online,false);assert.equal(challenge.response.finish,'stop');
  assert(challenge.matched);
  console.log('PASS',evidence.recognized,'blocks on',setup.pageCount,'image-only pages, offline');
},{profile:'offline-probe',port:18746,logging:true});
