// Converts DT-OCR's OTSL result into a rectangular grid. Imported text is never
// interpreted as markup. Only the fixed table tags below are emitted as HTML.
export const names={title:'标题',text:'正文',table:'表格',formula:'公式',image:'插图',skip:'忽略'};
export const contentOf=r=>(r.edited ?? r.result?.raw ?? '').trim();
export const escapeHTML=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export const cleanFile=name=>(name || 'document').replace(/\.[^.]+$/,'').replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').slice(0,90).trim() || 'document';

export function parseOTSL(text) {
  const rows=[];
  let row=[];
  const tags=[...text.matchAll(/<(fcel|ecel|lcel|ucel|xcel|nl)>/gi)];
  if(!tags.length || text.slice(0,tags[0].index).trim()) return null;
  for(let i=0;i<tags.length;i++) {
    const t=tags[i], kind=t[1].toLowerCase();
    const value=text.slice(t.index+t[0].length,tags[i+1]?.index??text.length).trim();
    if(kind==='nl') {
      if(value) return null;
      if(row.length) rows.push(row);
      row=[];
    } else {
      if(value && kind!=='fcel') return null;
      row.push({kind,text:value});
    }
  }
  if(row.length) rows.push(row);
  if(!rows.length) return null;
  // Use median row width, but never discard a cell with actual contents.
  const lengths=rows.map(r=>r.length).sort((a,b)=>a-b);
  let columns=lengths[Math.floor((lengths.length-1)/2)];
  for(const list of rows) for(let x=0;x<list.length;x++) {
    if(['fcel','lcel','xcel'].includes(list[x].kind)) columns=Math.max(columns,x+1);
  }
  if(columns>512 || columns*rows.length>100000) return null;
  const grid=Array.from({length:rows.length},()=>Array(columns));
  const cells=[];
  let repaired=false;
  for(let y=0;y<rows.length;y++) for(let x=0;x<columns;x++) {
    const item=rows[y][x];
    if(!item) repaired=true;
    const kind=item?.kind || 'ecel';
    let origin=null;
    if(kind==='lcel') origin=grid[y][x-1];
    if(kind==='ucel') origin=grid[y-1]?.[x];
    if(kind==='xcel') {
      const left=grid[y][x-1], up=grid[y-1]?.[x];
      if(left===up) origin=up;
    }
    if(!origin) {
      if(kind!=='fcel' && kind!=='ecel') repaired=true;
      origin={row:y,column:x,text:item?.text || '',rowspan:1,colspan:1};
      cells.push(origin);
    } else {
      origin.rowspan=Math.max(origin.rowspan,y-origin.row+1);
      origin.colspan=Math.max(origin.colspan,x-origin.column+1);
    }
    grid[y][x]=origin;
  }
  // A non-rectangular span cannot be represented in HTML without losing cells.
  for(const c of cells) for(let y=c.row;y<c.row+c.rowspan;y++) {
    for(let x=c.column;x<c.column+c.colspan;x++) if(grid[y][x]!==c) return null;
  }
  const values=grid.map((r,y)=>r.map((c,x)=>c.row===y && c.column===x?c.text:''));
  const html=['<table>'];
  for(let y=0;y<grid.length;y++) {
    const line=['  <tr>'];
    for(let x=0;x<columns;x++) {
      const c=grid[y][x];
      if(c.row!==y || c.column!==x) continue;
      const span=(c.rowspan>1?' rowspan="'+c.rowspan+'"':'')+(c.colspan>1?' colspan="'+c.colspan+'"':'');
      line.push('<td'+span+'>'+escapeHTML(c.text).replace(/\r?\n/g,'<br>')+'</td>');
    }
    html.push(line.join('')+'</tr>');
  }
  html.push('</table>');
  return {rows:rows.length,columns,cells,values,html:html.join('\n'),repaired};
}
// Re-encode the grid after editing. Continuation tags preserve merged cells.
export function toOTSL(table) {
  const grid=Array.from({length:table.rows},()=>Array(table.columns).fill('<ecel>'));
  for(const cell of table.cells) {
    const value=String(cell.text).trim();
    if(/<(?:fcel|ecel|lcel|ucel|xcel|nl)>/i.test(value)) throw Error('单元格中不能包含 OTSL 控制标签');
    for(let y=0;y<cell.rowspan;y++) for(let x=0;x<cell.colspan;x++) {
      grid[cell.row+y][cell.column+x]=y?(x?'<xcel>':'<ucel>'):x?'<lcel>':value?'<fcel>'+value:'<ecel>';
    }
  }
  return grid.map(row=>row.join('')+'<nl>').join('');
}
export function csv(table) {
  function field(value) {
    let s=String(value);
    if(/^[\s\uFEFF]*[=+@-]/u.test(s) && !/^\s*[-+]?\d+(?:\.\d+)?\s*$/.test(s)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  return '\uFEFF'+table.values.map(r=>r.map(field).join(',')).join('\r\n')+'\r\n';
}
export function latex(raw) {
  let s=raw.trim();
  for(const [a,b] of [['\\[','\\]'],['\\(','\\)'],['$$','$$'],['$','$']]) {
    if(s.length>=a.length+b.length && s.startsWith(a) && s.endsWith(b)) {
      s=s.slice(a.length,-b.length).trim();
      break;
    }
  }
  return s;
}
export const assetPath=(n,i)=>'page-'+String(n).padStart(3,'0')+'-block-'+String(i+1).padStart(3,'0');
export function warning(r) {
  if(r.task==='skip') return '';
  if(r.error) return r.error;
  if(r.result?.issue && r.edited===undefined) return r.result.issue;
  if(r.task==='table' && contentOf(r)) {
    const t=parseOTSL(contentOf(r));
    if(!t) return '表格结构不完整，已保留原始内容';
    if(t.repaired) return '已补齐缺失单元格，请核对';
  }
  return '';
}
export function markdownBlock(r,number,i,{images=false,firstHeading=false}={}) {
  if(r.task==='skip') return '';
  if(r.task==='image') return !r.image?'':images?'![图 '+(i+1)+'](images/'+assetPath(number,i)+'.png)':'[插图 '+(i+1)+'，见完整导出包]';
  const value=contentOf(r);
  if(!value) return '';
  if(r.task==='formula') return '$$\n'+latex(value)+'\n$$';
  if(r.task==='table') {
    const t=parseOTSL(value);
    return t?t.html:'<pre>'+escapeHTML(value)+'</pre>';
  }
  // Keep text, punctuation and inline mathematics. Disable raw HTML and image
  // links in Markdown imported from the document.
  const safe=value.replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/!\[/g,'\\![');
  if(r.task==='title') return (r.label==='paragraph_title'&&!firstHeading?'## ':'# ')+safe.replace(/\s*\n\s*/g,' ');
  return safe;
}
export function pageMarkdown(page,options) {
  return page.regions.map((r,i)=>markdownBlock(r,page.number,i,{...options,firstHeading:i===0 && r.task==='title'})).filter(Boolean).join('\n\n');
}
export function markdown(pages,options) {
  return pages.map(p=>pageMarkdown(p,options)).filter(Boolean).join('\n\n---\n\n');
}
export function structured(pages,source,engine,models) {
  return {
    schema:'dt-ocr-web/1', source, engine, models,
    layout:'PP-DocLayoutV4 · ONNX Runtime Web / WASM',
    coordinates:'pixels, [left, top, right, bottom], origin at upper left after rotation',
    pages:pages.map(p=>({
      number:p.number,width:p.width,height:p.height,rotation:(p.turns||0)*90,
      mode:p.mode,warp:p.warp || null,warning:p.warning||'',
      regions:p.regions.map((r,i)=>{
        const value=contentOf(r);
        const t=r.task==='table'?parseOTSL(value):null;
        return {
          order:i+1,label:r.label,task:r.task,source:r.source,score:r.score,
          box:r.box,quad:r.quad,query:r.query,
          raw:r.result?.raw ?? null,edited:r.edited ?? null,
          markdown:markdownBlock(r,p.number,i,{images:true,firstHeading:i===0 && r.task==='title'}),warning:warning(r),
          formula:r.task==='formula'?latex(value):undefined,
          table:t?{rows:t.rows,columns:t.columns,cells:t.cells,html:t.html}:undefined,
          image:r.image?'images/'+assetPath(p.number,i)+'.png':undefined,
          finish:r.result?.finish || null, input:r.result?.input,elapsedMs:r.result?.elapsedMs,usage:r.result?.usage
        };
      })
    }))
  };
}
export async function bundle(pages,metadata) {
  const {zipSync,strToU8}=await import('../vendor/fflate.js');
  const files={'document.md':strToU8(markdown(pages,{images:true})+'\n'),'result.json':strToU8(JSON.stringify(metadata,null,2))};
  for(const p of pages) for(const [i,r] of p.regions.entries()) {
    const path=assetPath(p.number,i);
    if(r.task==='skip') continue;
    if(r.task==='image' && r.image) files['images/'+path+'.png']=[new Uint8Array(await r.image.arrayBuffer()),{level:0}];
    const value=contentOf(r);
    if(!value) continue;
    if(r.task==='formula') files['formulas/'+path+'.tex']=strToU8(latex(value)+'\n');
    if(r.task==='table') {
      const table=parseOTSL(value);
      files['tables/'+path+'.otsl']=strToU8(value);
      if(table) {
        files['tables/'+path+'.csv']=strToU8(csv(table));
        files['tables/'+path+'.html']=strToU8('<!doctype html><meta charset="utf-8"><title>'+path+'</title><style>table{border-collapse:collapse}td{border:1px solid #aaa;padding:.5em;white-space:pre-wrap}</style>'+table.html);
      }
    }
  }
  return new Blob([zipSync(files,{level:4})],{type:'application/zip'});
}
