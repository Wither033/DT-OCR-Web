import {gpuBrowser,save} from './gpu-browser.mjs';
await gpuBrowser(async({page,proof})=>{
  await page.evaluate(async()=>{for(const s of await navigator.serviceWorker.getRegistrations())await s.unregister()});
  await page.reload();
  proof.cache=await page.evaluate(async()=>{
    const {saveOffline,cachedState,models}=await import('/src/assets.mjs');
    let previous=-1;
    await saveOffline((fraction,name)=>{
      const pct=Math.floor(fraction*10);
      if(pct>previous){console.log('cache',pct,name);previous=pct}
    });
    return {cached:await cachedState(),models:await models(),shell:(await caches.keys()).filter(k=>k.startsWith('dtocr-shell-'))};
  });
  if(!proof.cache.cached || proof.foreign.length || proof.errors.length)throw Error('Offline copy unavailable');
  await save('cache.json',proof);
  console.log('PASS model and application cache',proof.cache.shell);
});
