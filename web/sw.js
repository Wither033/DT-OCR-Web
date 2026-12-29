/* Static resources only. Browser model files use a separate, verified cache. */
importScripts('./offline-index.js');
const prefix='dtocr-shell-';
const name=prefix+self.DT_BUILD;
const root=self.registration.scope;
const allowed=new Set(self.DT_FILES.map(p=>new URL(p,root).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);
  const files=[...allowed];
  for(let i=0;i<files.length;i+=12) {
    await cache.addAll(files.slice(i,i+12).map(url=>new Request(url,{cache:'reload'})));
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix) && key!==name) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET' || !request.url.startsWith(root)) return;
  const url=new URL(request.url);
  url.search='';url.hash='';
  if(url.href===root) url.pathname+='index.html';
  if(!allowed.has(url.href)) return;
  event.respondWith((async()=>{
    const hit=await (await caches.open(name)).match(url.href);
    if(hit) return hit;
    return fetch(request);
  })());
});
