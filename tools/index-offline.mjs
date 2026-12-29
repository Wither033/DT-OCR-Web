import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const web=fileURLToPath(new URL('../web/',import.meta.url));
export const indexPath=resolve(web,'offline-index.js');
export async function buildIndex(){
  const files=(await readdir(web,{recursive:true,withFileTypes:true})).filter(e=>e.isFile())
    .map(e=>resolve(e.parentPath,e.name).slice(web.length).replaceAll('\\','/'))
    .filter(p=>!p.startsWith('models/') && !['offline-index.js','sw.js'].includes(p) && !p.endsWith('.map')).sort();
  const hash=createHash('sha256');
  for(const f of files) hash.update(f).update(await readFile(resolve(web,f)));
  const build=hash.digest('hex').slice(0,16);
  const text='self.DT_BUILD='+JSON.stringify(build)+';\nself.DT_FILES='+JSON.stringify(files,null,2)+';\n';
  return {files,build,text};
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const {text,build,files}=await buildIndex();
  await writeFile(indexPath,text);
  console.log('Offline shell',build,files.length,'files');
}
