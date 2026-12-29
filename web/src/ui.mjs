import {icon} from './icons.mjs';
import {contentOf,latex,names,parseOTSL,toOTSL,warning} from './format.mjs';
import {finished} from './pipeline.mjs';
import katex from '../vendor/math/katex.mjs';

export const $=id=>document.getElementById(id);
export function el(tag,cls='',text='') {
  const node=document.createElement(tag);
  if(cls) node.className=cls;
  if(text) node.textContent=text;
  return node;
}
export const tones={title:'#157062',text:'#277e72',table:'#3c61a0',formula:'#966122',image:'#79538d',skip:'#697974'};
const statusBox=$('toast');
let messageTimer=0;
export function notify(text,error=false) {
  clearTimeout(messageTimer);
  statusBox.textContent=text;statusBox.classList.toggle('error',error);
  statusBox.hidden=false;
  messageTimer=setTimeout(()=>statusBox.hidden=true,error?8500:3400);
}

export function parsePages(s,max) {
  const result=new Set();
  const terms=s.trim().replaceAll('，',',').split(',');
  for(const term of terms) {
    const m=term.trim().match(/^(\d+)(?:\s*[-–—]\s*(\d+))?$/);
    if(!m) throw Error('请输入页码或范围，例如 1, 3-5');
    const from=Number(m[1]), to=Number(m[2]||m[1]);
    if(from<1 || from>to || to>max) throw Error('页码须在 1 至 '+max+' 之间，起始页不能大于结束页');
    for(let i=from;i<=to;i++) result.add(i);
  }
  return [...result].sort((a,b)=>a-b);
}
export function saveFile(blob,name) {
  const url=URL.createObjectURL(blob), a=el('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function manualAction(label,svg,action,key,disabled) {
  const b=el('button','icon-btn'+(key==='delete'?' danger':''));
  b.title=label;b.setAttribute('aria-label',label);b.dataset.action=key;
  b.disabled=disabled;b.append(icon(svg));
  b.onclick=event=>{event.stopPropagation();action(key)};
  return b;
}
export function place(box,coords,page) {
  const [x,y,r,b]=coords;
  box.style.left=(x/page.width*100)+'%';
  box.style.top=(y/page.height*100)+'%';
  box.style.width=((r-x)/page.width*100)+'%';
  box.style.height=((b-y)/page.height*100)+'%';
}
function renderMath(target,s,display=true) {
  try {
    katex.render(s,target,{displayMode:display,trust:false,throwOnError:true,strict:'ignore',maxSize:24,maxExpand:500});
  } catch {target.textContent=display?s:'$'+s+'$'}
}
function richText(target,value) {
  const inline=/(?<!\\)\$([^$\n]+?)\$|\\\((.+?)\\\)/g;
  let offset=0;
  for(const m of value.matchAll(inline)) {
    target.append(value.slice(offset,m.index));
    const span=el('span');renderMath(span,m[1]||m[2],false);target.append(span);
    offset=m.index+m[0].length;
  }
  target.append(value.slice(offset));
}
function renderContent(target,r) {
  const value=contentOf(r);
  if(r.task==='image' && r.image) {
    const img=el('img');
    img.alt='插图裁切预览';
    const url=URL.createObjectURL(r.image);
    img.onload=img.onerror=()=>URL.revokeObjectURL(url);
    img.src=url;
    target.append(img);return;
  }
  if(!value) {
    target.textContent=r.task==='image'?'待裁切保存':r.result?'暂无可用结果':'待识别';
    target.classList.add('placeholder');return;
  }
  if(r.task==='table') {
    const data=parseOTSL(value);
    if(data) {
      const wrap=el('div','table-wrap'),table=el('table');
      const rows=Array.from({length:data.rows},()=>table.insertRow());
      for(const cell of data.cells) {
        const td=rows[cell.row].insertCell();
        td.rowSpan=cell.rowspan;td.colSpan=cell.colspan;td.textContent=cell.text;
      }
      wrap.append(table);target.append(wrap);
      return;
    }
  }
  if(r.task==='formula') renderMath(target,latex(value));
  else richText(target,value);
}
export function makeCard(r,index,total,action,locked) {
  const card=el('section','card '+r.task);
  card.style.setProperty('--tone',tones[r.task]);
  card.dataset.index=index;
  const header=el('div','card-head');
  const number=el('button','card-number',String(index+1));
  number.title='原图定位';number.setAttribute('aria-label','定位第 '+(index+1)+' 区');
  number.onclick=e=>{e.stopPropagation();action('select')};
  const select=el('select');
  for(const [key,label] of Object.entries(names)) select.add(new Option(label,key));
  select.disabled=locked;select.value=r.task;
  select.setAttribute('aria-label','第 '+(index+1)+' 区类型');
  select.onclick=e=>e.stopPropagation();
  select.onchange=()=>{action('type',select.value);select.value=r.task};
  const info=el('span','card-info',r.edited!==undefined?'已校对':r.source==='manual'?'手动':'');
  if(r.score!=null) info.title='版面类别置信度 '+(r.score*100).toFixed(1)+'%';
  header.append(number,select,info);
  const buttons=el('div','card-actions');
  if(!['skip','image'].includes(r.task)) buttons.append(manualAction('编辑原文','edit',action,'edit',locked));
  if(r.task!=='skip') buttons.append(manualAction(finished(r)?'重新识别此区':'只处理此区','retry',action,'retry',locked));
  buttons.append(manualAction('上移','up',action,'up',locked||index===0),
    manualAction('下移','down',action,'down',locked||index===total-1),
    manualAction('移除分区','trash',action,'delete',locked));
  header.append(buttons);
  const value=el('div','content');
  renderContent(value,r);
  card.append(header,value);
  const issue=warning(r);
  if(issue) card.append(el('div','warning',issue));
  card.onclick=()=>action('select');
  return card;
}
export function editCard(card,r,save) {
  const content=card.querySelector('.content');
  const editor=el('textarea','editor');
  editor.value=contentOf(r);
  editor.setAttribute('aria-label','校对原文');
  editor.spellcheck=false;
  editor.rows=Math.min(12,Math.max(3,editor.value.split('\n').length+2));
  const controls=el('div','editor-actions');
  const grid=el('div','table-wrap edit-grid');
  const original=el('button','quiet','恢复原文'),cancel=el('button','outline','取消'),apply=el('button','primary','应用');
  const toggle=el('button','quiet','编辑 OTSL');
  let invalid=false;
  function useGrid(enable) {
    grid.replaceChildren();
    const model=enable && parseOTSL(editor.value);
    grid.hidden=!model;editor.hidden=!!model;
    toggle.textContent=model?'编辑 OTSL':'编辑表格';
    if(!model) {editor.focus();return}
    const table=el('table');
    const rows=Array.from({length:model.rows},()=>table.insertRow());
    grid.append(table);
    for(const cell of model.cells) {
      const td=rows[cell.row].insertCell();
      td.rowSpan=cell.rowspan;td.colSpan=cell.colspan;
      const item=el('textarea','cell-input');
      item.value=cell.text;item.rows=Math.min(6,Math.max(1,cell.text.split('\n').length));
      item.setAttribute('aria-label','第 '+(cell.row+1)+' 行第 '+(cell.column+1)+' 列');
      item.oninput=()=>{
        cell.text=item.value;
        try {
          editor.value=toOTSL(model);
          invalid=apply.disabled=toggle.disabled=false;
        } catch(e) {invalid=apply.disabled=toggle.disabled=true;notify(e.message,true)}
      };
      td.append(item);
    }
    grid.querySelector('textarea')?.focus();
  }
  toggle.onclick=()=>useGrid(grid.hidden);
  original.disabled=!r.result;
  original.onclick=()=>{
    editor.value=r.result?.raw || '';
    invalid=apply.disabled=toggle.disabled=false;
    useGrid(r.task==='table');
  };
  cancel.onclick=()=>save(null);
  apply.onclick=()=>{if(!invalid)save(editor.value)};
  editor.onkeydown=grid.onkeydown=event=>{
    if(event.isComposing) return;
    if(event.key==='Escape') cancel.click();
    if(event.key==='Enter' && (event.ctrlKey||event.metaKey)) apply.click();
  };
  if(r.task==='table') controls.append(toggle);
  controls.append(original,cancel,apply);
  card.onclick=null;
  content.replaceWith(editor,grid,controls);
  for(const item of card.querySelectorAll('.card-head button,.card-head select')) item.disabled=true;
  useGrid(r.task==='table');
  return editor;
}
