// All drawing uses opaque white RGB, including transparent PNG and PDF margins.
const MAX_PIXELS=16000000, MAX_EDGE=8192;
export function surface(w,h,read=false) {
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));
  const g=c.getContext('2d',{alpha:false,willReadFrequently:read});
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  g.imageSmoothingQuality='high';
  return c;
}
export function encode(canvas, type='image/png') {
  return new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('图像编码失败')),type,0.95));
}
function maxScale(w,h,scale=1) {
  if(!(w>0 && h>0 && Number.isFinite(w*h))) throw Error('无法读取页面尺寸');
  return Math.min(scale, MAX_EDGE/Math.max(w,h),Math.sqrt(MAX_PIXELS/(w*h)));
}
export async function openSource(file) {
  if(!file?.size) throw Error('文件为空');
  if(file.size>512*1024**2) throw Error('单个文件限 512 MiB，请拆分后再试');
  const head=new Uint8Array(await file.slice(0,1024).arrayBuffer());
  const pdf=new TextDecoder('latin1').decode(head).includes('%PDF-');
  if(pdf) {
    const lib=await import('../vendor/pdf/pdf.min.mjs');
    const base=new URL('../vendor/pdf/',import.meta.url).href;
    lib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
    const task=lib.getDocument({
      data:new Uint8Array(await file.arrayBuffer()), cMapUrl:base+'cmaps/', cMapPacked:true,
      standardFontDataUrl:base+'standard_fonts/', wasmUrl:base+'wasm/', iccUrl:base+'iccs/',
      useWorkerFetch:true, isEvalSupported:false,enableXfa:false,
      useSystemFonts:true, stopAtErrors:false
    });
    let doc;
    try {doc=await task.promise} catch(e) {
      await task.destroy();
      throw Error(e.name==='PasswordException'?'PDF 受密码保护，请先在本地解锁':'PDF 损坏或无法打开');
    }
    return {name:file.name, count:doc.numPages, type:'pdf',
      async render(number) {
        const page=await doc.getPage(number);
        try {
          const size=page.getViewport({scale:1});
          const scale=maxScale(size.width,size.height,200/72);
          const viewport=page.getViewport({scale});
          const canvas=surface(Math.ceil(viewport.width),Math.ceil(viewport.height),true);
          // Deliberately no getTextContent(). Recognition always sees the raster.
          await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport,background:'#fff'}).promise;
          return canvas;
        } finally {page.cleanup()}
      },
      async destroy(){await task.destroy()}
    };
  }
  if(!(/\.(png|jpe?g|webp|bmp|avif)$/i.test(file.name)||/^image\/(png|jpeg|webp|bmp|avif)$/.test(file.type))) {
    throw Error('请选择 PDF、PNG、JPEG、WebP、BMP 或 AVIF 文件');
  }
  let bitmap;
  try {bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch {throw Error('此图片无法解码，请尝试导出为 PNG 或 JPEG')}
  return {name:file.name,count:1,type:'image',
    async render() {
      const s=maxScale(bitmap.width,bitmap.height);
      const canvas=surface(bitmap.width*s,bitmap.height*s,true);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      return canvas;
    },
    async destroy(){bitmap.close()}
  };
}

export function rotatePage(src,turns) {
  const q=(turns%4+4)%4;
  if(!q) return src;
  const dst=surface(q%2?src.height:src.width,q%2?src.width:src.height,true);
  const ctx=dst.getContext('2d');
  ctx.translate(dst.width/2,dst.height/2);
  ctx.rotate(q*Math.PI/2);
  ctx.drawImage(src,-src.width/2,-src.height/2);
  return dst;
}

export function rectangle(box) {
  const [x,y,r,b]=box;
  return [[x,y],[r,y],[r,b],[x,b]];
}
export function manualRegion(box,task='text') {
  return {box,quad:rectangle(box),label:'manual',task,source:'manual',score:null};
}

export function paddedBox(region,others,width,height) {
  const [x,y,r,b]=region.box;
  if(region.source!=='PP-DocLayoutV4') return [x,y,r,b];
  // The DT-OCR table crop extends the right/bottom by 4/5 pixels. For text,
  // preserve a thin border without including lines from the adjacent region.
  const gap=region.task==='table'?[0,0,4,5]:[3,2,3,2];
  for(const other of others) {
    if(other===region) continue;
    const [u,v,p,q]=other.box;
    if(Math.min(q,b)>Math.max(v,y)) {
      if(p<=x) gap[0]=Math.min(gap[0],Math.floor((x-p)/2));
      if(u>=r) gap[2]=Math.min(gap[2],Math.floor((u-r)/2));
    }
    if(Math.min(r,p)>Math.max(x,u)) {
      if(q<=y) gap[1]=Math.min(gap[1],Math.floor((y-q)/2));
      if(v>=b) gap[3]=Math.min(gap[3],Math.floor((v-b)/2));
    }
  }
  return [Math.max(0,x-gap[0]),Math.max(0,y-gap[1]),Math.min(width,r+gap[2]),Math.min(height,b+gap[3])];
}

// Rectifying transform from the PP-DocLayoutV4 warp head (PaddleX page_rectify).
// Points live in the square input frame while rotation, shear and keystone act.
export function correction(w,h,warp) {
  if(!warp || warp.length!==5 || !warp.every(Number.isFinite) || warp[1]<0.90) return null;
  let [roll,,shear,kx,ky]=warp;
  const q=Math.round(roll/90), rad=Math.PI/180;
  const tilt=Math.atan(Math.max(Math.abs(kx)*h/(2*w),Math.abs(ky)*w/(2*h)))/rad;
  if(Math.max(Math.abs(roll-q*90),Math.abs(shear),tilt)<2) {
    if(q%4===0) return null;
    return {quarter:q};
  }
  if(Math.max(Math.abs(kx),Math.abs(ky))>1.5) kx=ky=0;
  const floor=Math.max(1,(Math.abs(kx)+Math.abs(ky))/1.7);
  kx/=floor;ky/=floor;
  const c=Math.cos(roll*rad),s=Math.sin(roll*rad),t=Math.tan(shear*rad);
  const W=q%2?h:w,H=q%2?w:h;
  return {
    map(x,y) {
      const a=x/w-0.5,b=y/h-0.5,d=1+kx*a+ky*b;
      const u=(c*a-s*b)/d, v=(s*a+c*b)/d;
      return [(u+t*v+0.5)*W,(v+0.5)*H];
    },
    unmap(x,y) {
      const v=y/H-0.5,u=x/W-0.5-t*v;
      const a=c*u+s*v,b=-s*u+c*v,d=1-kx*a-ky*b;
      return [(a/d+0.5)*w,(b/d+0.5)*h];
    }
  };
}

function rectified(src,box,quad,transform) {
  const pts=quad.map(p=>transform.map(...p));
  const x=pts.map(p=>p[0]),y=pts.map(p=>p[1]);
  const left=Math.min(...x)-2, top=Math.min(...y)-2;
  const w=Math.max(...x)-left+2,h=Math.max(...y)-top+2;
  if(!Number.isFinite(w*h)||w<3||h<3||w>src.width*10||h>src.height*10)return null;
  const scale=Math.min(1,2048/Math.max(w,h));
  const out=surface(w*scale,h*scale,true);
  const [x0,y0,x1,y1]=box;
  const srcData=src.getContext('2d').getImageData(x0,y0,x1-x0,y1-y0);
  const ctx=out.getContext('2d'),image=ctx.getImageData(0,0,out.width,out.height);
  const pixels=srcData.data, stride=srcData.width;
  for(let j=0;j<out.height;j++) for(let i=0;i<out.width;i++) {
    const [u,v]=transform.unmap(left+(i+0.5)/scale,top+(j+0.5)/scale);
    const a=u-0.5-x0,b=v-0.5-y0,ix=Math.floor(a),iy=Math.floor(b);
    if(!(ix>=0 && iy>=0 && ix<stride && iy<srcData.height)) continue;
    const dx=a-ix,dy=b-iy,idx=(iy*stride+ix)*4;
    const right=ix+1<stride?4:0,down=iy+1<srcData.height?stride*4:0;
    for(let k=0;k<3;k++) {
      const p=idx+k;
      const lo=pixels[p]*(1-dx)+pixels[p+right]*dx;
      const hi=pixels[p+down]*(1-dx)+pixels[p+down+right]*dx;
      image.data[(j*out.width+i)*4+k]=lo*(1-dy)+hi*dy;
    }
  }
  ctx.putImageData(image,0,0);
  return out;
}

export function crop(src,region,regions=[],warp) {
  const box=paddedBox(region,regions,src.width,src.height);
  const [x,y,r,b]=box;
  if(!(r>x && b>y)) throw Error('选区为空，请重画');
  const fix=region.source==='PP-DocLayoutV4'?correction(src.width,src.height,warp):null;
  if(fix?.map) {
    const out=rectified(src,box,region.quad,fix);
    if(out) return out;
  }
  const scale=Math.min(1,2048/Math.max(r-x,b-y));
  const out=surface((r-x)*scale,(b-y)*scale);
  out.getContext('2d').drawImage(src,x,y,r-x,b-y,0,0,out.width,out.height);
  return fix?.quarter?rotatePage(out,fix.quarter):out;
}
