/** Copy the pinned browser runtime. No CDN scripts are used at runtime. */
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const vendor=resolve(root,'web/vendor');
async function copy(source,target) {
  const dest=resolve(vendor,target);
  await mkdir(dirname(dest),{recursive:true});
  await cp(resolve(root,'node_modules',source),dest,{recursive:true,force:true});
}
for(const [src,dst] of [
  ['@wllama/wllama/esm/index.js','wllama.js'],
  ['@wllama/wllama/esm/wasm/wllama.wasm','wllama.wasm'],
  ['fflate/esm/browser.js','fflate.js'],
  ['hash-wasm/dist/index.esm.min.js','hash.js'],
  ['katex/dist/katex.mjs','math/katex.mjs'],
  ['katex/dist/katex.min.css','math/katex.min.css'],
  ['katex/dist/fonts','math/fonts'],
  ['@wllama/wllama/LICENCE','../../licenses/wllama.txt'],
  ['pdfjs-dist/LICENSE','../../licenses/pdfjs.txt'],
  ['katex/LICENSE','../../licenses/KaTeX.txt'],
  ['fflate/LICENSE','../../licenses/fflate.txt'],
  ['hash-wasm/LICENSE','../../licenses/hash-wasm.txt'],
]) await copy(src,dst);
for(const f of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']) {
  await copy('onnxruntime-web/dist/'+f,'ort/'+f);
}
for(const f of ['pdf.min.mjs','pdf.worker.min.mjs','pdf.renderer.min.mjs']) {
  await copy('pdfjs-dist/build/'+f,'pdf/'+f);
}
for(const f of ['cmaps','standard_fonts','wasm','iccs']) await copy('pdfjs-dist/'+f,'pdf/'+f);
const pkg=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));
await writeFile(resolve(vendor,'versions.json'),JSON.stringify(pkg.dependencies,null,2)+'\n');
console.log('Browser resources installed from package-lock.json');
