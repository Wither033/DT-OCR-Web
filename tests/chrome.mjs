import {chromium} from 'playwright-core';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {serve} from '../tools/serve.mjs';

export async function inChrome(run, {profile='integration', offline=false, port=0, logging=false, viewport={width:1440,height:960}}={}) {
  const tmp = resolve('.work/tmp');
  await mkdir(tmp, {recursive:true});
  const dir = resolve('.work/browser-'+profile);
  const executablePath = [process.env.DT_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find(x=>x && existsSync(x));
  const {server,url} = await serve(port);
  let ctx;
  try {
    ctx=await chromium.launchPersistentContext(dir,{
      headless:true, executablePath, timeout:150000, viewport, downloadsPath:tmp, artifactsDir:tmp,
      env:{...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp},
      args:['--disable-gpu','--disable-background-networking','--disable-breakpad','--disable-crash-reporter','--no-first-run','--disk-cache-dir='+dir+'/cache','--crash-dumps-dir='+tmp,'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
    });
    const foreign=[];
    await ctx.route(/^https?:\/\//,route=>{
      const u=route.request().url();
      if(!u.startsWith(url)) {foreign.push(u);return route.abort()}
      return route.continue();
    });
    if(offline) {
      await ctx.setOffline(true);
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
    const page=ctx.pages()[0] || await ctx.newPage();
    page.on('pageerror',err=>console.error('PAGE ERROR',err));
    page.on('console',msg=>{if(logging||['error','warning'].includes(msg.type()))console.log(msg.type(),msg.text().slice(0,600))});
    page.on('requestfailed',req=>console.error('REQUEST FAILED',req.url().slice(0,110),req.failure()?.errorText));
    page.on('crash',()=>console.error('CHROME CRASH'));
    page.setDefaultTimeout(120000);
    await page.goto(url);
    console.log('Chrome',ctx.browser()?.version(), 'crossOriginIsolated',await page.evaluate(()=>crossOriginIsolated));
    const result=await run({ctx,page,url,server,foreign});
    if(foreign.length)throw new Error('Unexpected nonlocal fetch '+foreign[0].split('?')[0]);
    return result;
  } finally {await ctx?.close();if(server.listening){server.close();server.closeAllConnections()}}
}
