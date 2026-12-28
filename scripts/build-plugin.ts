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
