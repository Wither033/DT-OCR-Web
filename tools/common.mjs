import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createReadStream,existsSync,mkdirSync} from 'node:fs';
import {readFile,stat,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,dirname,join} from 'node:path';
export const root=fileURLToPath(new URL('../',import.meta.url));
export const work=join(root,'.work');
export const win=process.platform==='win32';
export const readJSON=async name=>JSON.parse(await readFile(resolve(root,name),'utf8'));

export function localEnv(python=false) {
  const tmp=join(work,'tmp');
  const env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,XDG_CACHE_HOME:join(work,'cache'),
    npm_config_cache:join(work,'npm'),npm_config_update_notifier:'false',
    NODE_COMPILE_CACHE:join(work,'node-cache'),PLAYWRIGHT_BROWSERS_PATH:join(work,'browsers')};
  if(python) Object.assign(env,{
    HOME:join(work,'home'),USERPROFILE:join(work,'home'),
    APPDATA:join(work,'home/Roaming'),LOCALAPPDATA:join(work,'home/Local'),
    XDG_CONFIG_HOME:join(work,'config'),XDG_DATA_HOME:join(work,'data'),
    UV_CACHE_DIR:join(work,'uv'),UV_PYTHON_INSTALL_DIR:join(work,'python'),
    UV_TOOL_DIR:join(work,'uvtools'),UV_TOOL_BIN_DIR:join(work,'bin'),UV_PYTHON_BIN_DIR:join(work,'bin'),
    UV_LINK_MODE:'copy',UV_NO_PROGRESS:'1',UV_CONCURRENT_DOWNLOADS:'3',
    PIP_CACHE_DIR:join(work,'pip'),HF_HOME:join(work,'hf'),TORCH_HOME:join(work,'torch'),
    HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',TRANSFORMERS_OFFLINE:'1',
    PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1',CUDA_VISIBLE_DEVICES:'',
    OMP_NUM_THREADS:'2',MKL_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2'
  });
  for(const d of [tmp,env.NODE_COMPILE_CACHE,env.XDG_CACHE_HOME,...(python?[env.APPDATA,env.LOCALAPPDATA,env.UV_PYTHON_BIN_DIR]:[])]) mkdirSync(d,{recursive:true});
  return env;
}
export function run(cmd,args,{python=false,cwd=root}={}) {
  const result=spawnSync(cmd,args,{cwd,env:localEnv(python),stdio:'inherit',windowsHide:true});
  if(result.error) throw result.error;
  if(result.status!==0) throw Error(cmd+' exited with status '+result.status);
}
export async function hash(path) {
  const h=createHash('sha256');
  for await(const part of createReadStream(path,{highWaterMark:1<<20})) h.update(part);
  return h.digest('hex');
}
export async function verify(path,sha256,bytes) {
  if(bytes && (await stat(path)).size!==bytes) throw Error('Unexpected file size for '+path);
  if(await hash(path)!==sha256) throw Error('SHA-256 mismatch for '+path);
}
export async function download(url,path,sha256,bytes) {
  mkdirSync(dirname(path),{recursive:true});
  if(existsSync(path)) {await verify(path,sha256,bytes);return}
  if(!url.startsWith('https://')) throw Error('Only HTTPS downloads are accepted');
  const temporary=path+'.part';
  console.log('Downloading',path);
  run(win?'curl.exe':'curl',['--disable','-fLsS','--proto','=https','--proto-redir','=https',
    '--retry','3','--retry-delay','2','--connect-timeout','20','--speed-limit','1024','--speed-time','90','-o',temporary,url]);
  await verify(temporary,sha256,bytes);
  await rename(temporary,path);
}
export const modelURL=m=>'https://huggingface.co/'+m.repo+'/resolve/'+m.revision+'/'+(m.remote||m.file);
