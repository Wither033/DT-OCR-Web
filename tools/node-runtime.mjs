import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {copyFile} from 'node:fs/promises';
import {root,download,hash,verify,win} from './common.mjs';

const sha='63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088';
const nodePath=join(root,'runtime/node.exe');
mkdirSync(join(root,'runtime'),{recursive:true});
if(!existsSync(nodePath) && win && await hash(process.execPath)===sha) await copyFile(process.execPath,nodePath);
await download('https://nodejs.org/dist/v24.14.0/win-x64/node.exe',nodePath,sha);
await verify(join(root,'licenses/node.txt'),'4573185d56580da2b890ba34a85a409257640f1c5632eade4300137266194d18');
console.log('Verified Node.js v24.14.0 win-x64');
