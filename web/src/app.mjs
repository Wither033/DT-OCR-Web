import {icon,setupIcons} from './icons.mjs';
import {$,el,tones,notify,place,makeCard,editCard,parsePages,saveFile} from './ui.mjs';
import {cachedState,models,saveOffline,clearOfflineModels} from './assets.mjs';
import {Recognizer,DEFAULT_THREADS} from './recognizer.mjs';
import {Layout} from './layout.mjs';
import {adapterLabel} from './backend.mjs';
import {openSource,manualRegion,rectangle} from './raster.mjs';
import {DocumentSession,finished} from './pipeline.mjs';
import {contentOf,warning,markdown,structured,parseOTSL,csv,latex,cleanFile,bundle} from './format.mjs';

setupIcons();
const recognizer=new Recognizer(), layout=new Layout();
let doc=null,catalog=[],active=null,tab='blocks',selection=-1,zoom='page',drawing=false;
let draft=null,drag=null,installed=false,engineInfo=null,dragDepth=0,cancelable=true;
const sheet=$('sheet'),viewer=$('viewer'),overlays=$('overlays'),blocks=$('blocks'),results=$('results');
const preferGPU=new URL(location.href).searchParams.get('device')==='webgpu';
$('backend').value=preferGPU?'webgpu':'cpu';
$('threads').value=String(preferGPU?Math.min(2,DEFAULT_THREADS):DEFAULT_THREADS);

function setStatus(label,detail='',value) {
  $('stage').textContent=label;$('detail').textContent=detail;
  if(typeof value==='number') $('meter').value=Math.min(1,Math.max(0,value));
  else $('meter').removeAttribute('value');
}
function cacheStatus() {
  const device=recognizer.info?.device;
  const gpu=$('backend').value==='webgpu';
  $('engine-state').textContent=device?device.label:gpu?'WebGPU · 待加载':installed?'离线副本就绪':'本地模型';
  $('settings').title=device?adapterLabel(device.adapter)+' · '+device.label+' · 视觉 '+device.vision:'模型与设置';
  $('state-dot').className='dot'+(recognizer.ready?' ready':installed?' cached':'');
  $('offline-label').textContent=installed?'已保存离线副本 · 管理':'保存离线副本 · 1.15 GB';
  $('cache').textContent=installed?'清除模型副本':'保存离线副本';
  $('cache-note').textContent=installed?'已保存程序和模型。清除仅移除浏览器中的模型副本，随程序提供的文件仍保留。':'离线副本需要约 1.2 GB。取消勾选后仍可通过本地启动程序直接使用。';
  $('load').disabled=!!active||recognizer.ready;
  $('unload').disabled=!!active||!recognizer.ready;
  $('backend').disabled=$('threads').disabled=recognizer.ready||!!active;
  $('backend-tip').textContent=device?'释放模型后可切换设备或更改线程。':
    gpu?'只在确认显卡加载了模型层后开始识别。显存紧张或设备不可用时，可改用 CPU。':'使用浏览器多线程 WASM，不需要独立显卡。';
  $('use-cpu').hidden=!gpu;
  $('device-report').hidden=!device;
  if(device) {
    $('device-name').textContent=adapterLabel(device.adapter);
    $('language-device').textContent=device.requested==='webgpu'?device.offloaded+' / '+device.total+' 层在 WebGPU（含输出层）':'CPU · WASM';
    $('vision-device').textContent=device.vision==='unknown'?'未确认':device.vision;
    $('device-warning').hidden=device.kvRowsFusion!=='disabled';
    $('device-warning').textContent=device.kvRowsFusion==='disabled'?'当前设备未启用 K/V 行融合优化，使用常规注意力路径。':'';
    $('device-log').textContent=recognizer.info.deviceLog.join('\n');
  } else {
    $('native-log').open=false;$('device-log').textContent='';
  }
}
function controls() {
  for(const c of document.querySelectorAll('[data-idle]')) c.disabled=!!active;
  cacheStatus();
  $('progress').hidden=!active;
  $('cancel').disabled=!cancelable || !!active?.signal.aborted;
  $('cancel').textContent=active?.signal.aborted?'正在停止':'停止';
  if(!doc?.current) return;
  const p=doc.current;
  $('prev').disabled=!!active||p.number===1;
  $('next').disabled=!!active||p.number===doc.source.count;
  $('page-number').disabled=!!active||doc.source.count===1;
  $('page-number').value=p.number;$('page-number').max=doc.source.count;
  $('scope').hidden=doc.source.count===1;
  $('range').hidden=$('scope').hidden||$('scope').value!=='range';
  $('count').textContent=doc.source.count;
  $('file-meta').textContent=doc.source.count+' 页 · '+p.width+' × '+p.height+' px';
  $('detect').replaceChildren(icon('layout'),document.createTextNode(p.mode?'重新分区':'分析版面'));
  $('region-count').textContent=p.regions.length?p.regions.length+' 个区域':'';
  let complete=false;
  try {complete=requestedPages().every(n=>{
    const stored=doc.pages.get(n);
    return stored?.mode && stored.regions.some(r=>r.task!=='skip') && stored.regions.every(finished);
  })} catch {}
  $('run').querySelector('span').textContent=complete?'重新识别':
    doc.ordered.some(page=>page.regions.some(r=>r.result))?'继续识别':'开始识别';
  const regions=doc.exported.flatMap(p=>p.regions);
  const eligible=regions.filter(r=>r.task!=='skip');
  const count=eligible.filter(finished).length;
  const issues=eligible.filter(warning).length;
  $('export').disabled=!!active||!count;
  $('copy').disabled=!count;
  for(const box of overlays.querySelectorAll('.region-box')) box.disabled=!!active;
  $('summary').textContent=!count?'尚无结果':'已完成 '+count+' / '+eligible.length+' 区'+(issues?' · '+issues+' 处待核对':'');
  $('summary').title='当前文档中已分析的所有页面';
  $('mode').title=p.mode?'切换将重置当前页的分区。未分析页将使用此模式。':'设置未分析页面的识别方式';
}
function select(index,from='') {
  if(!doc) return;
  selection=index;
  for(const item of blocks.children) item.classList.toggle('selected',Number(item.dataset.index)===index);
  for(const item of overlays.querySelectorAll('.region-box')) item.classList.toggle('selected',Number(item.dataset.index)===index);
  if(from==='card') overlays.children[index]?.scrollIntoView({block:'nearest',inline:'nearest'});
  if(from==='box'||from==='run') {
    if(from==='box' && tab!=='blocks') chooseTab('blocks');
    const target=blocks.children[index];
    if(target && tab==='blocks') {
      const a=target.getBoundingClientRect(),b=results.getBoundingClientRect();
      if(a.top<b.top+4 || a.bottom>b.bottom-4) results.scrollTop+=a.top-b.top-8;
    }
  }
}
function renderSource() {
  if(!doc) return;
  const p=doc.current;
  const canvas=doc.canvas;
  if(sheet.firstElementChild!==canvas) {
    sheet.querySelector('canvas')?.remove();
    sheet.prepend(canvas);
    canvas.setAttribute('aria-label','第 '+p.number+' 页');
    viewer.scrollTop=viewer.scrollLeft=0;
  }
  setZoom(zoom);
  overlays.replaceChildren();
  p.regions.forEach((r,index)=>{
    const box=el('button','region-box '+r.task);
    box.dataset.index=index;box.style.setProperty('--tone',tones[r.task]);
    box.setAttribute('aria-label','第 '+(index+1)+' 区');
    box.title='第 '+(index+1)+' 区 · 选中后可拖动位置或四角';
    box.disabled=!!active;
    box.classList.toggle('inside',r.box[0]/p.width<0.055);
    place(box,r.box,p);box.append(el('span','',String(index+1)));
    for(const corner of ['nw','ne','sw','se']) {
      const grip=el('i','grip '+corner);grip.dataset.corner=corner;box.append(grip);
    }
    box.onclick=()=>select(index,'box');
    overlays.append(box);
  });
  select(selection);
}
function setZoom(value) {
  if(!doc?.canvas) return;
  zoom=value;
  const w=doc.canvas.width,h=doc.canvas.height;
  const space=Math.max(120,viewer.clientWidth-40);
  const fit=Math.min(space/w,Math.max(180,viewer.clientHeight-40)/h,1.6);
  const ratio=value==='page'?fit:value==='width'?space/w:value;
  sheet.style.width=Math.max(1,Math.round(ratio*w))+'px';
  $('fit').textContent=value==='page'?'适页':value==='width'?'适宽':Math.round(ratio*100)+'%';
}
function changeZoom(factor) {
  if(!doc) return;
  setZoom(Math.max(0.03,Math.min(5,sheet.getBoundingClientRect().width/doc.canvas.width*factor)));
}
new ResizeObserver(()=>{if(doc && typeof zoom==='string') setZoom(zoom)}).observe(viewer);

function metadata() {
  return structured(doc.exported,doc.source.name,engineInfo,catalog);
}
function textView(kind=tab) {
  return kind==='json'?JSON.stringify(metadata(),null,2):markdown(doc.exported);
}
function renderResults() {
  if(!doc?.current) return;
  const p=doc.current;
  const showBlocks=tab==='blocks';
  $('empty').hidden=!showBlocks||p.regions.length>0||!!p.warning;
  $('notice').hidden=!showBlocks||!p.warning;
  $('notice').textContent=p.warning||'';
  blocks.hidden=!showBlocks;$('source-text').hidden=showBlocks;
  if(!showBlocks) {
    $('source-text').textContent=doc.exported.length?textView():'开始识别后，此处将显示全部已处理页面的结果。';
    return;
  }
  const oldScroll=results.scrollTop;
  blocks.replaceChildren(...p.regions.map((r,i)=>makeCard(r,i,p.regions.length,(k,v)=>action(i,k,v),!!active)));
  select(selection);
  results.scrollTop=oldScroll;
}
function refresh() {controls();if(doc){renderSource();renderResults()}}
function chooseTab(next) {
  if(draft && !finishEdit()) return;
  tab=next;
  for(const b of $('tabs').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
  results.scrollTop=0;renderResults();
}
function setDrawing(flag) {
  drawing=flag;
  $('draw').setAttribute('aria-pressed',String(flag));
  sheet.classList.toggle('drawing',flag);
  if(flag) {overlays.hidden=false;$('boxes').setAttribute('aria-pressed','true')}
  if(drag) {
    if(drag.original) place(drag.node,drag.original,doc.current);
    else drag.node.remove();
    drag=null;
  }
}

async function work(label,handler,canCancel=true) {
  if(active || !finishEdit()) return;
  const controller=new AbortController();
  active=controller;cancelable=canCancel;
  $('toast').hidden=true;
  setDrawing(false);setStatus(label);controls();renderResults();
  try {return await handler(controller.signal)}
  catch(e) {
    if(e.name==='AbortError' || controller.signal.aborted) notify('已停止，已完成的内容仍可导出');
    else notify(e.message || String(e),true);
  } finally {
    active=null;cancelable=true;refresh();
  }
}
function finishEdit() {
  if(!draft) return true;
  if(draft.editor.value!==draft.old && !confirm('放弃尚未应用的校对内容？')) {draft.editor.focus();return false}
  draft=null;renderResults();
  return true;
}
function changed(r) {return !!(r?.result || r?.image || r?.edited!==undefined)}
function okToClear(regions) {
  return !regions.some(changed) || confirm('此操作会清除所选区域的已有结果。继续吗？');
}
function action(index,key,value) {
  if(!doc) return;
  const p=doc.current,list=p.regions,r=list[index];
  if(key==='select') {select(index,'card');return}
  if(active || !finishEdit()) return;
  select(index,'card');
  if(key==='edit') {
    const editor=editCard(blocks.children[index],r,s=>{
      if(s!==null) {
        if(s.trim()===r.result?.raw) delete r.edited;
        else r.edited=s;
        delete r.error;
      }
      draft=null;refresh();
    });
    draft={editor,old:editor.value};return;
  }
  if(key==='retry') {
    if(r.edited!==undefined && !confirm('重新识别会替换校对稿。继续吗？')) return;
    return start(r);
  }
  if(key==='delete') {
    if(!okToClear([r]))return;
    list.splice(index,1);selection=Math.min(index,list.length-1);
    if(!list.length){p.mode=null;p.warning='';p.warp=null}
  } else if(key==='up' || key==='down') {
    const next=index+(key==='up'?-1:1);
    if(next>=0 && next<list.length) {[list[next],list[index]]=[r,list[next]];selection=next}
  } else if(key==='type') {
    if(!okToClear([r]))return;
    r.task=value;
    for(const k of ['result','image','edited','error']) delete r[k];
    p.warning='';
  }
  refresh();select(selection,'box');
}

async function cacheFiles(signal) {
  let last=0;
  await saveOffline((ratio,label)=>{
    if(performance.now()-last<80 && ratio>0 && ratio<1) return;
    last=performance.now();
    setStatus('正在保存离线副本 · '+Math.floor(ratio*100)+'%',label,ratio);
  },signal);
  installed=await cachedState();cacheStatus();
}
async function ensureEngine(signal) {
  let skipped='';
  if(!installed && $('auto-cache').checked) {
    try {await cacheFiles(signal)}
    catch(e) {
      signal.throwIfAborted();
      skipped='离线副本未保存，请检查浏览器存储。';
      $('auto-cache').checked=false;
      $('cache-note').textContent=e.message;
    }
  }
  if(!recognizer.ready) {
    let last=-1;
    setStatus('正在加载模型','首次读取可能需要一些时间');
    await recognizer.load({signal,backend:$('backend').value,threads:Number($('threads').value),progress:(n,label)=>{
      const percent=Math.floor(n*100);
      if(percent===last)return;
      last=percent;setStatus(label,'DT-OCR 1.0 · '+percent+'%',n);
    }});
  }
  engineInfo=recognizer.info;
  cacheStatus();
  return skipped;
}
function showOptions() {cacheStatus();$('options').showModal()}
$('settings').onclick=showOptions;
$('backend').onchange=()=>{
  if($('backend').value==='webgpu')$('threads').value=String(Math.min(2,DEFAULT_THREADS));
  cacheStatus();
};
$('use-cpu').onclick=async()=>{
  $('options').close();
  await work('正在切换到 CPU',async()=>{
    await recognizer.close();
    $('backend').value='cpu';$('threads').value=String(DEFAULT_THREADS);
    notify('已切换到 CPU，下一次识别时加载');
  },false);
};
$('help').onclick=()=>$('manual').showModal();
$('offline-link').onclick=()=>installed?showOptions():$('cache').click();
$('load').onclick=()=>{
  $('options').close();
  work('正在加载模型',async signal=>{
    const note=await ensureEngine(signal);notify(note+'模型就绪 · '+engineInfo.backend);
  });
};
$('cache').onclick=()=>{
  $('options').close();
  if(installed && !confirm('移除浏览器内的模型副本？本地安装包中的文件仍会保留。'))return;
  work('管理离线副本',async signal=>{
    if(installed) {
      await recognizer.close();layout.close();
      await clearOfflineModels();
      installed=false;$('auto-cache').checked=false;
      notify('浏览器模型副本已清除');
    } else {
      await cacheFiles(signal);
      notify('离线副本已保存，程序和模型可在断网时使用');
    }
  });
};
$('unload').onclick=()=>{
  $('options').close();
  work('正在释放模型',async()=>{await recognizer.close();layout.close();notify('已释放推理引擎')},false);
};
$('cancel').onclick=()=>{
  if(active && cancelable) {
    active.abort();controls();
    setStatus('正在停止','等待当前浏览器操作结束');
  }
};
function canReplace() {
  return !doc?.modified || confirm('关闭当前文档会清除未导出的结果和手动选区。继续吗？');
}
function openFile(file,mode='auto') {
  if(!file || active || !canReplace()) return;
  return work('正在打开文档',async signal=>{
    const source=await openSource(file);
    const next=new DocumentSession(source,recognizer,layout);
    try {await next.show(1);signal.throwIfAborted()}
    catch(e){await next.destroy();throw e}
    await doc?.destroy();
    doc=next;selection=-1;zoom='page';
    $('home-screen').hidden=true;$('workspace').hidden=false;
    $('filename').textContent=source.name;$('filename').title=source.name;
    $('scope').value='all';$('range').value='';$('format').value='zip';
    $('mode').value=mode;$('mode').dataset.previous=mode;
    overlays.hidden=false;$('boxes').setAttribute('aria-pressed','true');
    if(mode!=='auto') await doc.prepare(1,{mode});
    chooseTab('blocks');
    window.scrollTo(0,0);
  });
}
function closeDocument() {
  if(!doc || active || !finishEdit() || !canReplace()) return;
  return work('关闭文档',async()=>{
    await doc.destroy();doc=null;selection=-1;
    sheet.querySelector('canvas')?.remove();overlays.replaceChildren();blocks.replaceChildren();
    $('source-text').textContent='';$('filename').textContent='';$('filename').title='';
    $('home-screen').hidden=false;$('workspace').hidden=true;
  },false);
}
$('home').onclick=$('back').onclick=closeDocument;
$('open').onclick=$('replace').onclick=()=>$('file').click();
$('file').onchange=e=>{const file=e.target.files[0];e.target.value='';openFile(file)};
for(const button of document.querySelectorAll('[data-sample]')) button.onclick=async()=>{
  const type=button.dataset.sample;
  const name=({pdf:'field-notes.pdf',text:'chinese.png',table:'table.png',formula:'formula.png'})[type];
  try {
    const res=await fetch('./samples/'+name);
    if(!res.ok) throw Error('示例未安装');
    const blob=await res.blob();
    await openFile(new File([blob],name,{type:blob.type}),type==='pdf'?'auto':type);
  } catch(e) {notify(e.message,true)}
};
document.addEventListener('paste',e=>{
  if(active || draft || $('options').open || $('manual').open || e.target.closest('input,textarea')) return;
  const file=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'));
  if(file){e.preventDefault();openFile(file)}
});
document.addEventListener('dragenter',e=>{
  if(!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();dragDepth++;
  if(!active && !$('options').open && !$('manual').open) $('dropmask').hidden=false;
});
document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')) e.preventDefault()});
document.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)$('dropmask').hidden=true});
document.addEventListener('drop',e=>{
  e.preventDefault();dragDepth=0;$('dropmask').hidden=true;
  if(active || $('options').open || $('manual').open)return;
  if(e.dataTransfer.files.length!==1) return notify('请一次打开一个文件');
  openFile(e.dataTransfer.files[0]);
});
async function jump(number) {
  if(!doc || active) return;
  if(!(Number.isInteger(number) && number>=1 && number<=doc.source.count)) {controls();notify('请输入有效页码');return}
  if(number===doc.current.number) return;
  await work('正在渲染第 '+number+' 页',async()=>{
    await doc.show(number);selection=-1;results.scrollTop=0;
  },false);
}
$('prev').onclick=()=>jump(doc.current.number-1);
$('next').onclick=()=>jump(doc.current.number+1);
$('page-number').onchange=e=>jump(Number(e.target.value));
$('page-number').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
$('rotate').onclick=()=>{
  if(!finishEdit()||!okToClear(doc.current.regions))return;
  setDrawing(false);doc.rotate();selection=-1;refresh();
};
$('scope').onchange=controls;
$('range').oninput=controls;
$('mode').onchange=async e=>{
  const mode=e.target.value;
  if(!finishEdit() || !okToClear(doc.current.regions)) {e.target.value=e.target.dataset.previous;return}
  e.target.dataset.previous=mode;
  setDrawing(false);selection=-1;
  Object.assign(doc.current,{mode:null,regions:[],warp:null,warning:''});
  if(mode!=='auto') await doc.prepare(doc.current.number,{mode});
  chooseTab('blocks');refresh();
};
$('less').onclick=()=>changeZoom(1/1.22);$('more').onclick=()=>changeZoom(1.22);
$('fit').onclick=()=>setZoom(zoom==='page'?'width':'page');
$('boxes').onclick=()=>{
  setDrawing(false);overlays.hidden=!overlays.hidden;
  $('boxes').setAttribute('aria-pressed',String(!overlays.hidden));
};
$('draw').onclick=()=>{
  if(!finishEdit())return;
  chooseTab('blocks');setDrawing(!drawing);
  if(drawing)notify('在原图拖出矩形，按 Esc 结束框选');
};
function point(e) {
  const b=sheet.getBoundingClientRect(),p=doc.current;
  return [Math.round(Math.max(0,Math.min(1,(e.clientX-b.left)/b.width))*p.width),
    Math.round(Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))*p.height)];
}
function dragBounds(e) {
  const [x,y]=drag.start,[u,v]=point(e);
  if(drag.original) {
    const [l,t,r,b]=drag.original;
    const clamp=(n,low,high)=>Math.min(high,Math.max(low,n));
    const {width,height}=doc.current;
    const grip=drag.grip;
    if(!grip) {
      const dx=clamp(u-x,-l,width-r),dy=clamp(v-y,-t,height-b);
      return [l+dx,t+dy,r+dx,b+dy];
    }
    const minX=Math.min(6,r-l),minY=Math.min(6,b-t);
    return [grip.includes('w')?clamp(l+u-x,0,r-minX):l,
      grip.includes('n')?clamp(t+v-y,0,b-minY):t,
      grip.includes('e')?clamp(r+u-x,l+minX,width):r,
      grip.includes('s')?clamp(b+v-y,t+minY,height):b];
  }
  return [Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)];
}
overlays.onpointerdown=e=>{
  if(active || !e.isPrimary || e.button!==0 || draft)return;
  if(!drawing) {
    const node=e.target.closest('.region-box.selected');
    if(!node) return;
    const region=doc.current.regions[Number(node.dataset.index)];
    e.preventDefault();overlays.setPointerCapture(e.pointerId);
    drag={node,start:point(e),id:e.pointerId,region,grip:e.target.dataset.corner,original:[...region.box]};
    return;
  }
  e.preventDefault();overlays.setPointerCapture(e.pointerId);
  const node=el('div','new-box');drag={node,start:point(e),id:e.pointerId};
  overlays.append(node);place(node,dragBounds(e),doc.current);
};
overlays.onpointermove=e=>{if(drag?.id===e.pointerId)place(drag.node,dragBounds(e),doc.current)};
overlays.onpointercancel=()=>setDrawing(false);
overlays.onpointerup=e=>{
  if(!drag || e.pointerId!==drag.id)return;
  const box=dragBounds(e);
  if(drag.original) {
    const {original,region,node}=drag;drag=null;
    if(box.every((v,i)=>Math.abs(v-original[i])<2) || !okToClear([region])) {
      place(node,original,doc.current);select(Number(node.dataset.index),'box');return;
    }
    Object.assign(region,{box,quad:rectangle(box),source:'manual',score:null});
    for(const key of ['result','edited','error','query','image'])delete region[key];
    doc.current.mode='manual';refresh();return;
  }
  drag.node.remove();drag=null;
  if(box[2]-box[0]<6 || box[3]-box[1]<6)return;
  const p=doc.current;
  if(p.mode && !['auto','manual'].includes(p.mode) && p.regions.length===1 && !changed(p.regions[0])) p.regions=[];
  p.mode='manual';p.warning='';
  p.regions.push(manualRegion(box,$('draw-type').value));
  selection=p.regions.length-1;refresh();select(selection,'box');
};
document.addEventListener('keydown',e=>{if(e.key==='Escape' && drawing)setDrawing(false)});
$('detect').onclick=$('preflight').onclick=()=>{
  if(!okToClear(doc.current.regions)) return;
  work('正在分析版面',async signal=>{
    await doc.prepare(doc.current.number,{mode:'auto',force:true,margins:$('margins').checked,signal});
    $('mode').value='auto';$('mode').dataset.previous='auto';selection=-1;
    overlays.hidden=false;$('boxes').setAttribute('aria-pressed','true');
    chooseTab('blocks');
  });
};

function requestedPages() {
  if(doc.source.count===1 || $('scope').value==='one') return [doc.current.number];
  if($('scope').value==='range') return parsePages($('range').value,doc.source.count);
  return Array.from({length:doc.source.count},(_,i)=>i+1);
}
function start(only=null) {
  if(active || !doc) return;
  return work('准备识别',async signal=>{
    const numbers=only?[doc.current.number]:requestedPages();
    const repeat=!only && numbers.every(n=>{const p=doc.pages.get(n);return p?.mode && p.regions.every(finished)});
    if(repeat) {
      const total=numbers.flatMap(n=>doc.pages.get(n).regions).filter(r=>r.task!=='skip').length;
      if(!total) {notify('没有待处理区域，请先分析版面或手动框选');return}
      if(!confirm('重新识别选定页面中的 '+total+' 个区域？完成后将替换对应区域的校对稿。'))return;
    }
    chooseTab('blocks');
    const note=await ensureEngine(signal);
    let num=0;
    const report=event=>{
      const {page,stage,region,index,total,p}=event;
      const caption='第 '+page.number+' / '+doc.source.count+' 页';
      if(stage==='page') {
        selection=-1;refresh();results.scrollTop=0;
        setStatus(caption,page.mode?'准备读取选区':'正在分析版面');
      }
      if(stage==='layout')refresh();
      if(stage==='region') {
        const i=page.regions.indexOf(region);
        select(i,'run');blocks.children[i]?.classList.add('pending');
        setStatus(caption+' · 区域 '+(index+1)+' / '+total,region.task==='image'?'保存插图':'视觉编码与文本解码',(p+index/total)/numbers.length);
      }
      if(stage==='partial' && tab==='blocks') {
        const target=blocks.children[page.regions.indexOf(region)]?.querySelector('.content');
        if(target){target.classList.remove('placeholder');target.textContent=event.text}
      }
      if(stage==='result') {
        num++;renderResults();controls();select(selection,'run');
        setStatus(caption+' · 区域 '+(index+1)+' / '+total,'已完成 '+num+' 个区域',(p+(index+1)/total)/numbers.length);
      }
    };
    await doc.run({numbers,mode:$('mode').value,margins:$('margins').checked,signal,only,repeat,report});
    notify(note+(num?'本次完成 '+num+' 个区域，可校对或导出':'没有可识别的区域，请检查分区或手动框选'));
  });
}
$('run').onclick=()=>start();
for(const button of $('tabs').querySelectorAll('button'))button.onclick=()=>chooseTab(button.dataset.tab);
$('copy').onclick=async()=>{
  if(!finishEdit())return;
  const value=textView();
  if(!value)return notify('暂无可复制的内容');
  try {await navigator.clipboard.writeText(value);notify('已复制全部结果 · '+(tab==='json'?'JSON':'Markdown'))}
  catch {notify('剪贴板不可用，请切换到源码视图后手动复制',true)}
};
$('export').onclick=()=>work('正在整理导出文件',async()=>{
  const format=$('format').value, name=cleanFile(doc.source.name), pages=doc.exported;
  const pending=pages.flatMap(p=>p.regions).filter(r=>!finished(r)).length;
  if(pending && !confirm('还有 '+pending+' 个区域尚未处理。只导出目前的结果吗？'))return;
  const blob=(value,mime)=>new Blob([value],{type:mime+';charset=utf-8'});
  if(format==='zip') saveFile(await bundle(pages,metadata()),name+'.zip');
  if(format==='md') saveFile(blob(textView('markdown')+'\n','text/markdown'),name+'.md');
  if(format==='json') saveFile(blob(textView('json'),'application/json'),name+'.json');
  if(format==='csv') {
    const list=doc.current.regions.filter(r=>r.task==='table' && parseOTSL(contentOf(r)));
    const table=list.includes(doc.current.regions[selection])?doc.current.regions[selection]:list[0];
    if(!table) throw Error('当前页没有可转换的表格');
    if(list.length>1 && !list.includes(doc.current.regions[selection])) throw Error('当前页有多张表，请先点选其中一张，或导出完整包');
    saveFile(blob(csv(parseOTSL(contentOf(table))),'text/csv'),name+'-p'+doc.current.number+'.csv');
  }
  if(format==='tex') {
    const formulas=pages.flatMap(p=>p.regions.filter(r=>r.task==='formula' && contentOf(r)).map(r=>'\\[\n'+latex(contentOf(r))+'\n\\]'));
    if(!formulas.length)throw Error('文档中还没有公式');
    saveFile(blob(formulas.join('\n\n')+'\n','text/plain'),name+'.tex');
  }
},false);

window.addEventListener('beforeunload',e=>{
  if(active||doc?.modified){e.preventDefault();e.returnValue=''}
});
try {
  catalog=await models();
  installed=await cachedState().catch(()=>false);
  if(!crossOriginIsolated) notify('请通过项目启动程序打开，当前页面没有启用跨源隔离',true);
} catch(e) {notify(e.message,true)}
controls();
