import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

// Keep the install directory self-contained. Never package ASR, cloud SDKs or the CLI.
const root=fileURLToPath(new URL('../',import.meta.url));
const result=await build({absWorkingDir:root,entryPoints:['src/engine.ts'],bundle:true,
  format:'esm',platform:'node',target:'node22',write:false,metafile:true,charset:'utf8',
  banner:{js:'// Generated from src/engine.ts by npm run build:plugin. Do not edit.'}});
for(const input of Object.keys(result.metafile.inputs)) {
  if(!input.startsWith('src/') || /\/(?:pi|live|audio|asr|windows-audio|local-asr)\.ts$/.test(input)) throw Error(`Unexpected dependency: ${input}`);
}
for(const output of Object.values(result.metafile.outputs)) {
  for(const item of output.imports) if(!['node:crypto','node:perf_hooks'].includes(item.path)) throw Error(`Unexpected import: ${item.path}`);
}
const file=new URL('../plugin/engine.js',import.meta.url);
const content=result.outputFiles[0].text;
if(process.argv.includes('--check')) {
  if((await readFile(file,'utf8')).replaceAll('\r\n','\n')!==content) throw Error('Stale plugin: npm run build:plugin');
} else await writeFile(file,content);
console.log(`Friday engine: ${Object.keys(result.metafile.inputs).length} modules, ${Buffer.byteLength(content)} bytes`);

// The linked installation uses a sibling checkout for the isolated Node worker.
const local=await build({absWorkingDir:root,entryPoints:['src/local-host.ts'],bundle:true,
  format:'esm',platform:'node',target:'node22',write:false,metafile:true,charset:'utf8',
  define:{'import.meta.main':'false'},
  banner:{js:'// Generated from src/local-host.ts by npm run build:plugin. Do not edit.'}});
for(const output of Object.values(local.metafile.outputs))for(const item of output.imports){
  if(!/^node:(crypto|child_process|fs|path|url|util|os|module)$/.test(item.path))throw Error(`Unexpected host import: ${item.path}`);
}
const hostFile=new URL('../plugin/local.js',import.meta.url);
if(process.argv.includes('--check')){
  if((await readFile(hostFile,'utf8')).replaceAll('\r\n','\n')!==local.outputFiles[0].text)throw Error('Stale local host');
}else await writeFile(hostFile,local.outputFiles[0].text);

const client=await build({absWorkingDir:root,entryPoints:['src/workbench.js'],bundle:true,
  format:'iife',platform:'browser',target:'es2023',write:false,charset:'utf8',
  banner:{js:'// Generated from src/workbench.js. Agenda parser: see docs/live-meeting-LICENSE.txt'}});
for(const [path,body] of [['client.js',client.outputFiles[0].text],['docs/live-meeting-LICENSE.txt',await readFile(new URL('../vendor/live-meeting/LICENSE',import.meta.url),'utf8')]]){
  const dest=new URL('../plugin/'+path,import.meta.url);
  if(process.argv.includes('--check')){
    if((await readFile(dest,'utf8')).replaceAll('\r\n','\n')!==body.replaceAll('\r\n','\n'))throw Error('Stale '+path);
  }else await writeFile(dest,body);
}
