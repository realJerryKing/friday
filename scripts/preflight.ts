// Metadata only. Never load the native addon, open audio or run the collector.
import {accessSync,constants,readdirSync,statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {release} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {modelDir} from '../src/local-asr.ts';

function bytes(file:string) {
  try {
    const info=statSync(file);
    accessSync(file,constants.R_OK);
    return info.isFile() ? info.size : 0;
  } catch { return 0; }
}

function hasModel(dir:string) {
  // Do not probe a network share supplied via FRIDAY_ASR_DIR.
  if (/^[\\/]{2}/.test(dir)) return false;
  try {
    const names=readdirSync(dir);
    return bytes(join(dir,'tokens.txt'))>0 && ['encoder','decoder','joiner'].every(prefix=>{
      const files=names.filter(name=>name.startsWith(prefix) && name.endsWith('.onnx'));
      return files.length===1 && bytes(join(dir,files[0]))>0;
    });
  } catch { return false; }
}

function hasDependency() {
  try {
    const entry=createRequire(new URL('../src/local-decoder.ts',import.meta.url)).resolve('sherpa-onnx-node');
    const os=process.platform==='win32' ? 'win' : process.platform;
    const addon=createRequire(entry).resolve(`sherpa-onnx-${os}-${process.arch}/sherpa-onnx.node`);
    return bytes(entry)>0 && bytes(addon)>0;
  } catch { return false; }
}

export function preflight({platform=process.platform,node=process.versions.node,osRelease=release(),
    local=fileURLToPath(new URL('../.local/',import.meta.url)),dir=process.env.FRIDAY_ASR_DIR || modelDir,
    asrDependency=hasDependency()}={}) {
  const [major,minor]=node.split('.').map(Number);
  const nodeSupported=major>24 || (major===24 && minor>=2);
  const windows=platform==='win32';
  const windowsBuild=windows ? Number(osRelease.split('.')[2]) || null : null;
  const capturePresent=bytes(join(local,'Capture.exe'))>0;
  const modelFiles=hasModel(dir);
  const size=bytes(join(local,'test-zh.pcm'));
  const syntheticSample=size>0 && size%2===0 && size<30*32_000;
  const windowsCaptureReady=nodeSupported && windowsBuild!==null && windowsBuild>=20348 && capturePresent;
  const windowsLocalReady=windowsCaptureReady && asrDependency && modelFiles;
  const offlineRehearsalReady=nodeSupported && asrDependency && modelFiles && syntheticSample;
  const hints:string[]=[];
  if (!nodeSupported) hints.push('请使用 Node 24.2 或更高版本。');
  if (!windows) hints.push('此平台不支持 Windows 进程采集，可单独进行离线演练。');
  else {
    if (!windowsBuild || windowsBuild<20348) hints.push('请确认 Windows 内部版本至少为 20348。');
    if (!capturePresent) hints.push('请按音频指南运行 build.ps1 构建采集组件。');
  }
  if (!asrDependency) hints.push('请安装 sherpa-onnx-node 及匹配当前平台架构的可选原生包。');
  if (!modelFiles) hints.push('请检查本地模型目录或 FRIDAY_ASR_DIR：需要 tokens.txt 和各一个 encoder、decoder、joiner ONNX 文件。');
  if (!syntheticSample) hints.push('请准备不足 30 秒的 16 kHz 单声道 PCM16 LE 合成样本，Windows 可用 sample-zh.ps1 生成。');
  return {staticOnly:true,node,nodeSupported,platform,windowsBuild,capturePresent,asrDependency,modelFiles,syntheticSample,
    windowsCaptureReady,windowsLocalReady,offlineRehearsalReady,hints};
}

// Earlier Node versions may support TypeScript but not import.meta.main.
if (import.meta.main ?? (process.argv[1]===fileURLToPath(import.meta.url))) {
  if (process.argv.length!==2) {
    console.error('Friday: 会前检查不接受参数。');
    process.exitCode=2;
  } else {
    const report=preflight();
    console.log(JSON.stringify(report));
    if (!report.offlineRehearsalReady || (report.platform==='win32' && !report.windowsLocalReady)) process.exitCode=1;
  }
}
