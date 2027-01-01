import {cp,rm,readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
await rm('www',{recursive:true,force:true});
await cp('../lfp4s','www',{recursive:true});
let html=await readFile('www/index.html','utf8');
html=html.replace(/src="app.js[^\"]*"/,'src="native.js"').replace('<title>','<title>Android · ');
await writeFile('www/index.html',html);
await build({entryPoints:['src/main.js'],bundle:true,format:'esm',target:'chrome89',outfile:'www/native.js'});
