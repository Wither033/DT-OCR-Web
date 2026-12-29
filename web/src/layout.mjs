export class Layout {
  worker=null;
  busy=false;
  close() {this.worker?.terminate(); this.worker=null}
  async detect(canvas,{signal,threshold=0.25}={}) {
    if(this.busy) throw Error('版面处理尚未完成');
    this.busy=true;
    try {
      signal?.throwIfAborted();
      this.worker??=new Worker(new URL('./layout-worker.mjs',import.meta.url),{type:'module'});
      const bitmap=await createImageBitmap(canvas);
      if(signal?.aborted){bitmap.close();signal.throwIfAborted()}
      return await new Promise((ok,fail)=>{
        const cancel=()=>{this.close();fail(new DOMException('已停止','AbortError'))};
        signal?.addEventListener('abort',cancel,{once:true});
        const done=()=>signal?.removeEventListener('abort',cancel);
        this.worker.onerror=e=>{done();this.close();fail(Error(e.message || '版面引擎初始化失败'))};
        this.worker.onmessage=({data})=>{
          done();
          if(data.error){this.close();fail(Error(data.error))}
          else ok(data);
        };
        this.worker.postMessage({bitmap,threshold},[bitmap]);
      });
    } finally {this.busy=false}
  }
}
