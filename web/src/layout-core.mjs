// PP-DocLayoutV4 post-processing, adapted for one page and browser typed arrays.
// The D²RO decode follows PaddleX and OmniDoc's reference implementation.
// See NOTICE and licenses/ for authorship and Apache-2.0 terms.
export const labels = [
  'abstract','algorithm','aside_text','chart','content','display_formula','doc_title',
  'figure_title','footer','footer_image','footnote','formula_number','header',
  'header_image','image','inline_formula','number','paragraph_title','reference',
  'reference_content','seal','table','text','vertical_text','vision_footnote'
];
export function taskFor(label) {
  if(label === 'table') return 'table';
  if(['inline_formula','display_formula'].includes(label)) return 'formula';
  if(['image','chart','footer_image','header_image'].includes(label)) return 'image';
  if(['doc_title','paragraph_title'].includes(label)) return 'title';
  return 'text';
}

// Each node is one unique model query. Positive successor edges form short local
// chains. Remove the weakest edge of each cycle before sorting those chains.
function breakCycles(edges) {
  const n = edges.length;
  function cycle() {
    const seen = new Uint8Array(n), path = [];
    function walk(i) {
      if(seen[i] === 1) return path.slice(path.indexOf(i));
      if(seen[i] === 2) return;
      seen[i]=1;
      path.push(i);
      for(const j of edges[i].keys()) {
        const found=walk(j);
        if(found) return found;
      }
      path.pop();
      seen[i]=2;
    }
    for(let i=0;i<n;i++) {
      const found=walk(i);
      if(found) return found;
    }
  }
  let loop;
  while((loop=cycle())) {
    const after=i=>loop[(i+1)%loop.length];
    let weakest=0;
    for(let i=1;i<loop.length;i++) {
      if(edges[loop[i]].get(after(i))<edges[loop[weakest]].get(after(weakest))) weakest=i;
    }
    edges[loop[weakest]].delete(after(weakest));
  }
}

export function readingOrder(ids, relative, successor, stride=300) {
  const unique=[...new Set(ids)].sort((a,b)=>a-b);
  const n=unique.length;
  const votes=new Float64Array(n);
  const weights=Array.from({length:n},()=>new Float64Array(n));
  const edges=Array.from({length:n},()=>new Map());
  const indegree=new Uint16Array(n);
  const parents=Array.from({length:n},(_,i)=>i);
  function root(i) {
    while(parents[i]!==i) i=parents[i]=parents[parents[i]];
    return i;
  }
  for(let i=0;i<n;i++) for(let j=0;j<n;j++) if(i!==j) {
    const k=unique[i]*stride+unique[j];
    if(successor[k]>0) edges[i].set(j,successor[k]);
    weights[i][j]=1/(1+Math.exp(-relative[k]));
    votes[j]+=weights[i][j];
  }
  breakCycles(edges);
  for(let i=0;i<n;i++) for(const j of edges[i].keys()) {
    parents[root(i)]=root(j);
    indegree[j]++;
  }
  const groups=new Map();
  for(let i=0;i<n;i++) {
    const key=root(i);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(i);
  }
  const sequences=[];
  for(const group of groups.values()) {
    const available=group.filter(i=>!indegree[i]);
    const chain=[];
    while(available.length) {
      let index=0, high=-Infinity;
      for(let t=0;t<available.length;t++) {
        const i=available[t];
        let sum=0;
        for(const j of available) sum+=weights[i][j];
        if(sum>high || (sum===high && i<available[index])) {high=sum;index=t}
      }
      const [i]=available.splice(index,1);
      chain.push(unique[i]);
      for(const j of edges[i].keys()) if(--indegree[j]===0) available.push(j);
    }
    sequences.push({chain,rank:group.reduce((a,b)=>a+votes[b],0)/group.length});
  }
  return sequences.sort((a,b)=>a.rank-b.rank).flatMap(s=>s.chain);
}

export const area = b=>Math.max(0,b[2]-b[0])*Math.max(0,b[3]-b[1]);
function intersection(a,b) {
  return Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*
         Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
}
function overlaps(a,b) {
  const inter=intersection(a.box,b.box);
  const s=area(a.box), t=area(b.box);
  const iou=inter/(s+t-inter || 1);
  if(iou>(a.label===b.label?0.6:0.98)) return true;
  // Avoid recognising a line twice when both its paragraph and the line pass
  // the detection threshold. Inline math is already read as part of a line.
  if(inter < Math.min(s,t)*0.86) return false;
  const tasks=[a.task,b.task];
  if(tasks.includes('image')) return false;
  if(a.task==='table' || b.task==='table') return true;
  if(a.label==='inline_formula' || b.label==='inline_formula') return true;
  return a.task===b.task && (a.task==='text' || a.task==='title');
}

export function decodeLayout(outputs,width,height,threshold=0.25) {
  const [det,count,queries,relative,successor,warp]=outputs;
  if(det.length%10 || relative.length!==90000 || successor.length!==90000 || warp.length!==5) {
    throw Error('PP-DocLayoutV4 返回的张量形状不匹配');
  }
  const rows=[];
  for(let i=0;i<Math.min(det.length/10,count[0]);i++) {
    const offset=i*10, label=labels[det[offset]], score=det[offset+1], query=Number(queries[i]);
    if(!label || !(score>threshold) || query<0 || query>=300) continue;
    const quad=[];
    for(let j=0;j<4;j++) {
      const x=det[offset+2+j*2]+width/1600;
      const y=det[offset+3+j*2]+height/1600;
      quad.push([Math.max(0,Math.min(width,x)),Math.max(0,Math.min(height,y))]);
    }
    const xs=quad.map(p=>p[0]), ys=quad.map(p=>p[1]);
    const box=[Math.floor(Math.min(...xs)),Math.floor(Math.min(...ys)),Math.ceil(Math.max(...xs)),Math.ceil(Math.max(...ys))];
    if(!(area(box)>12)) continue;
    rows.push({query,score,label,quad,box,task:taskFor(label),source:'PP-DocLayoutV4'});
  }
  const order=readingOrder(rows.map(r=>r.query),relative,successor);
  const keep=[];
  for(const r of rows.sort((a,b)=>b.score-a.score)) {
    if(!keep.some(other=>overlaps(r,other))) keep.push(r);
  }
  const filtered=keep.filter(r=>!(r.label==='image' && area(r.box)>width*height*(width>height?0.82:0.93)));
  const regions=(filtered.length?filtered:keep).sort((a,b)=>order.indexOf(a.query)-order.indexOf(b.query));
  return {regions,warp:Array.from(warp)};
}

// Equivalent input convention to Resize(800, 800, INTER_CUBIC), RGB/255, CHW.
// Half-pixel coordinates and cubic coefficient -0.75 match the OpenCV kernel.
export function layoutInput(rgba,width,height,side=800) {
  const plane=side*side, result=new Float32Array(3*plane);
  function kernel(d) {
    const x=Math.abs(d), a=-0.75;
    return x<=1 ? ((a+2)*x-(a+3))*x*x+1 :
      x<2 ? ((a*x-5*a)*x+8*a)*x-4*a : 0;
  }
  function axis(length,step) {
    const index=new Int32Array(side*4), value=new Float32Array(side*4);
    for(let i=0;i<side;i++) {
      const pos=(i+0.5)*length/side-0.5;
      for(let j=0;j<4;j++) {
        const k=Math.floor(pos)+j-1;
        index[i*4+j]=Math.max(0,Math.min(length-1,k))*step;
        value[i*4+j]=kernel(pos-k);
      }
    }
    return {index,value};
  }
  const X=axis(width,4),Y=axis(height,width*4);
  for(let y=0;y<side;y++) for(let x=0;x<side;x++) {
    let r=0,g=0,b=0;
    for(let j=y*4;j<y*4+4;j++) for(let i=x*4;i<x*4+4;i++) {
      const p=Y.index[j]+X.index[i], w=Y.value[j]*X.value[i];
      r+=rgba[p]*w;g+=rgba[p+1]*w;b+=rgba[p+2]*w;
    }
    const pos=y*side+x;
    result[pos]=Math.max(0,Math.min(255,Math.round(r)))/255;
    result[plane+pos]=Math.max(0,Math.min(255,Math.round(g)))/255;
    result[plane*2+pos]=Math.max(0,Math.min(255,Math.round(b)))/255;
  }
  return result;
}
