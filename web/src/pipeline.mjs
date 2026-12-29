import {crop,encode,manualRegion,rotatePage} from './raster.mjs';
import {contentOf,warning} from './format.mjs';

export const isMargin=r=>['header','header_image','footer','footer_image','number'].includes(r.label);
export const canRun=r=>r.task!=='skip';
export const finished=r=>r.task==='skip' || (r.task==='image'?!!r.image:!!r.result||r.edited!==undefined);

export class DocumentSession {
  constructor(source,recognizer,layout) {
    this.source=source;
    this.recognizer=recognizer;
    this.layout=layout;
    this.pages=new Map();
    this.current=null;
    this.canvas=null;
  }
  get ordered() {return [...this.pages.values()].sort((a,b)=>a.number-b.number)}
  get exported() {return this.ordered.filter(p=>p.mode || p.regions.length)}
  get modified() {
    return this.ordered.some(p=>p.regions.some(r=>r.result || r.edited!==undefined || r.image || r.source==='manual'));
  }
  async show(number) {
    if(!Number.isInteger(number) || number<1 || number>this.source.count) throw Error('页码超出范围');
    if(number===this.current?.number && this.canvas) return this.current;
    const page=this.pages.get(number) || {number,turns:0,regions:[],warp:null,mode:null};
    const raster=await this.source.render(number);
    const canvas=rotatePage(raster,page.turns);
    if(canvas!==raster) raster.width=raster.height=1;
    if(this.canvas) this.canvas.width=this.canvas.height=1;
    this.current=page;this.canvas=canvas;
    page.width=canvas.width;page.height=canvas.height;
    this.pages.set(number,page);
    return page;
  }
  rotate() {
    const page=this.current;
    page.turns=(page.turns+1)%4;
    const old=this.canvas;
    this.canvas=rotatePage(old,1);
    old.width=old.height=1;
    Object.assign(page,{width:this.canvas.width,height:this.canvas.height,regions:[],mode:null,warp:null,warning:''});
  }
  async prepare(number,{mode='auto',margins=false,threshold=0.25,force=false,signal}={}) {
    const page=await this.show(number);
    signal?.throwIfAborted();
    if(page.mode && !force) return page;
    let regions,warp=null,message='';
    if(mode==='auto') {
      const result=await this.layout.detect(this.canvas,{threshold,signal});
      regions=result.regions;warp=result.warp;
      for(const r of regions) {
        if(isMargin(r) && !margins) {r.preferredTask=r.task;r.task='skip'}
      }
      if(!regions.some(r=>canRun(r) && r.task!=='image')) message='未定位到文字区域，建议手动框选或切换到单一区域。';
    } else {
      regions=[{...manualRegion([0,0,page.width,page.height],mode),source:'full-region',label:'region'}];
    }
    signal?.throwIfAborted();
    Object.assign(page,{regions,warp,mode,warning:message});
    return page;
  }
  async run({numbers,mode='auto',margins=false,threshold=0.25,signal,maxTokens=4096,only=null,repeat=false,report=()=>{}}) {
    for(const [p,number] of numbers.entries()) {
      signal?.throwIfAborted();
      const page=await this.show(number);
      report({stage:'page',page,p});
      await this.prepare(number,{mode,margins,threshold,signal});
      report({stage:'layout',page,p});
      const todo=page.regions.filter(r=>canRun(r) && (only?r===only:repeat||!finished(r)));
      for(const [index,region] of todo.entries()) {
        signal?.throwIfAborted();
        const event={page,p,region,index,total:todo.length};
        report({...event,stage:'region'});
        const image=crop(this.canvas,region,page.regions,page.warp);
        try {
          if(region.task==='image') {
            region.image=await encode(image);
          } else {
            const result=await this.recognizer.recognize(image,region.task,{
              signal,maxTokens,onText:text=>report({...event,stage:'partial',text})
            });
            region.result=result;
            delete region.edited;
          }
          delete region.error;
        } catch(e) {
          if(signal?.aborted || e.name==='AbortError') throw e;
          region.error=e.message || String(e);
          report({...event,stage:'error',error:region.error});
          // Engine failures must be visible. Earlier results remain exportable.
          throw Error('第 '+number+' 页第 '+(page.regions.indexOf(region)+1)+' 区识别失败。'+region.error);
        } finally {image.width=image.height=1}
        report({...event,stage:'result',warning:warning(region),text:contentOf(region)});
      }
      report({stage:'complete',page,p});
    }
    return this.exported;
  }
  async destroy() {
    if(this.canvas) this.canvas.width=this.canvas.height=1;
    this.canvas=null;this.current=null;
    this.pages.clear();
    await this.source.destroy();
  }
}
