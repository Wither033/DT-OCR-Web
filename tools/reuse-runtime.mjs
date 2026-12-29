// Offline upgrade. Import only a verified runtime from a local portable
// installation. Keep profiles, user documents, exports and development data separate.
import {constants} from 'node:fs';
import {copyFile,lstat,mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {root,readJSON,verify} from './common.mjs';
import {runtimeFiles} from './runtime-files.mjs';
import {buildIndex,indexPath} from './index-offline.mjs';

if(!process.argv[2])throw Error('Usage: node tools/reuse-runtime.mjs <existing portable installation>');
const original=await realpath(resolve(process.argv[2]));
const target=await realpath(root);
if(original===target)throw Error('Extract the new source archive in a separate folder');
if(JSON.stringify(await readJSON('web/models.json'))!==JSON.stringify(await readJSON('tools/official-models.json'))){
  throw Error('Choose a fresh source package with the original official model manifest');
}
const allowed=await runtimeFiles();
async function regularFile(base,file){
  let path=base;
  const parts=file.split('/');
  for(const [i,part] of parts.entries()){
    path=join(path,part);
    const item=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e});
    if(!item)return false;
    if(item.isSymbolicLink() || (i===parts.length-1?!item.isFile():!item.isDirectory())){
      throw Error('Expected regular files and directories only: '+file);
    }
  }
  return true;
}
const missing=[];
console.log('Checking the original model and runtime files locally...');
for(const [file,digest] of allowed){
  if(await regularFile(target,file)){
    await verify(join(target,file),digest);
  }else{
    if(!await regularFile(original,file))throw Error('Missing file in the portable version: '+file);
    await verify(join(original,file),digest);
    missing.push(file);
  }
}
for(const file of missing){
  const dest=join(target,file);
  await mkdir(dirname(dest),{recursive:true});
  await copyFile(join(original,file),dest,constants.COPYFILE_EXCL);
  await verify(dest,allowed.get(file));
}
const {text,build}=await buildIndex();
if(await regularFile(target,'web/offline-index.js')){
  if(await readFile(indexPath,'utf8')!==text)throw Error('Offline index differs. Use a fresh source directory.');
}else{
  await writeFile(indexPath,text,{flag:'wx'});
}
console.log('Verified '+allowed.size+' files. Copied '+missing.length+'. Offline shell '+build);
console.log('Ready. Run Start-DT-OCR-WebGPU.cmd for hardware acceleration or Start-DT-OCR.cmd for CPU.');
