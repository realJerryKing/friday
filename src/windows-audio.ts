import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {access} from 'node:fs/promises';
import {audioMeeting} from './audio.ts';
import {openAsr} from './asr.ts';
import {openLocal} from './local-asr.ts';
import {saveReport} from './export-report.ts';

const binary = fileURLToPath(new URL('../.local/Capture.exe',import.meta.url));
const usage = 'node src/windows-audio.ts --pid PID --started FILETIME --consent (--levels | --local | --deepgram) [--mic]';

export function parseAudio(args:string[]) {
  const [p,pid,s,started,consent,mode,extra] = args;
  if (p!=='--pid' || !/^[1-9]\d{0,9}$/.test(pid) || Number(pid)>2147483647 ||
      s!=='--started' || !/^[1-9]\d{16,17}$/.test(started) || consent!=='--consent' ||
      !['--levels','--local','--deepgram'].includes(mode) || args.length>7 || (args.length===7 && extra!=='--mic')) throw Error(usage);
  return {mic:extra==='--mic',mode,native:[p,pid,s,started,...args.slice(6)]};
}

export async function* nativeFrames(args:string[],signal:AbortSignal,diagnose?:(reason:string)=>void) {
  if (signal.aborted) return;
  const child = spawn(binary,args,{windowsHide:true,stdio:['pipe','pipe','ignore'],
    env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}});
  const done = new Promise<void>(resolve=>child.once('close',()=>resolve()));
  const kill = ()=>{ child.kill(); };
  child.on('error',()=>child.stdout.destroy());
  signal.addEventListener('abort',kill,{once:true});
  let timedOut=false;
  const timeout = setTimeout(()=>{timedOut=true;kill();},12000);
  try {
    const lines = createInterface({input:child.stdout});
    for await (const line of lines) {
      if (signal.aborted) break;
      timeout.refresh();
      yield line;
    }
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort',kill);
    if (child.exitCode===null && !child.killed) kill();
    await done;
    if (!signal.aborted) diagnose?.(timedOut?'capture-timeout':child.exitCode===3?'target-unavailable':'capture-failed');
  }
}

async function main() {
  const {mic,mode,native} = parseAudio(process.argv.slice(2));
  const cloud = mode==='--deepgram', local = mode==='--local';
  if (process.platform!=='win32' || !process.stdin.isTTY) throw Error('Interactive Windows console required');
  await access(binary);
  const key = process.env.DEEPGRAM_API_KEY;
  if (cloud && !key) throw Error('Missing key');
  console.error('Friday | /help 查看命令 · /health 音源诊断 · /stop 结束不保存');
  if (mode!=='--levels') console.error('Friday | /pulse 当前摘录 · /review 问题回顾 · /report 草稿 · /save 结束并保存（需确认）');
  console.error(`Friday | ${cloud?'Deepgram 云转写':local?'本地离线转写':'仅本地电平'} | PID ${native[1]} | 麦克风${mic?'开启（独立于会议静音）':'关闭'} | /pause /resume /stop`);
  const ok = await audioMeeting({mic,now:()=>performance.now(),
    levelsOnly:mode==='--levels',save:mode==='--levels'?undefined:saveReport,
    capture:signal=>nativeFrames(native,signal,reason=>console.error(`Friday: ${reason}`)),
    connect:async (_,text,fail,signal)=>local ? openLocal(text,fail,signal) : cloud ? openAsr(key!,text,fail,signal) : {write(){},async close(){}},
    controls:receive=>{
      const input = createInterface({input:process.stdin,terminal:true});
      const stop = ()=>receive('/stop');
      input.on('line',receive).on('close',stop).on('SIGINT',stop);
      process.on('SIGINT',stop);
      return ()=>{ process.off('SIGINT',stop); input.close(); };
    },
    emit:event=>{
      if (event.kind==='recovery') console.error(`Friday | ${event.reason} · 已确认 ${event.confirmed} 条。${event.notice}`);
      if (mode==='--levels' && event.kind==='audio-summary' && event.status!=='signal-detected') {
        console.error(`Friday: ${event.channel} 未检测到超过门限的声音，请核对音源和音量。`);
        process.exitCode=1;
      }
      if (event.kind==='end' && event.outcome==='interrupted') process.exitCode=1;
      console.log(JSON.stringify(event));
    }});
  if (mode!=='--levels' && !ok) process.exitCode=1;
}

if (import.meta.main) main().catch(()=>{
  console.error(`Friday: 无法启动。检查系统、原生构建、参数和授权。\n${usage}`);
  process.exitCode=1;
});
