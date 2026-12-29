// Project-owned list of dependencies and models that may be copied from the
// 0.1.0 portable package. Do not trust filenames supplied by another install.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {readJSON} from './common.mjs';

export async function runtimeFiles(){
  const list=(await readFile(new URL('./runtime-sha256.txt',import.meta.url),'utf8')).replaceAll('\r\n','\n');
  if(createHash('sha256').update(list).digest('hex')!=='c11d68f2ee21de29e2849d3249301e4cde99e0eca998a5abcf37f21eed5a3c61'){
    throw Error('This is not the portable runtime manifest for DT-OCR Web 0.2.0');
  }
  const entries=new Map();
  for(const line of list.trimEnd().split('\n')){
    const m=/^([a-f0-9]{64})  (runtime\/node\.exe|web\/(?:models|vendor)\/[A-Za-z0-9_./-]+)$/.exec(line);
    if(!m || m[2].split('/').some(s=>!s||s==='..'||s==='.') || entries.has(m[2])){
      throw Error('Invalid runtime entry');
    }
    entries.set(m[2],m[1]);
  }
  if(entries.size!==279)throw Error('Incomplete runtime manifest');
  const expected=await readJSON('tools/official-models.json');
  for(const m of expected){
    if(entries.get('web/models/'+m.file)!==m.sha256)throw Error('Unexpected model '+m.file);
  }
  return entries;
}
