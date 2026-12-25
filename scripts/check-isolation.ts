// Non-interactive harness: use the same capture, meter, and ASR as the TTY-only CLI.
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {audioMeeting, meter} from '../src/audio.ts';
import {openLocal} from '../src/local-asr.ts';
import {nativeFrames, parseAudio} from '../src/windows-audio.ts';

if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--allow-test-playback') {
  console.error('Use Windows PowerShell: scripts/check-isolation.ps1 -AllowTestPlayback');
  process.exit(2);
}

const script = fileURLToPath(new URL('./check-isolation.ps1',import.meta.url));
const powershell = join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe');
const stop = new AbortController();
const failed = Promise.withResolvers<never>();
const fail = (reason:string) => failed.reject(Error(reason));
const timeout = setTimeout(()=>fail('timeout'),60000);
process.once('SIGINT',()=>fail('cancelled'));

function player(role:'target'|'control') {
  const child = spawn(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
    '-File',script,'-AllowTestPlayback','-Player',role],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  child.on('error',()=>fail('player-start'));
  child.stdin.on('error',()=>fail('player-input'));
  child.on('exit',()=>{ if (!stop.signal.aborted) fail('player-exited: check offline zh-CN voice'); });
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const ready = Promise.withResolvers<void>();
  const stats = {receivedMs:0,aboveThresholdMs:0};
  const measure = meter(stats);
  let matched = false, foreign = false;
  async function listen() {
    const started = await lines.next();
    stop.signal.throwIfAborted();
    if (started.done) throw Error('player-not-ready');
    const {native} = parseAudio(['--pid',String(child.pid),'--started',started.value,'--consent',role==='target'?'--local':'--levels']);
    const ok = await audioMeeting({mic:false,now:()=>performance.now(),
      controls:receive=>{
        const finish = ()=>receive('/stop');
        stop.signal.addEventListener('abort',finish,{once:true});
        return ()=>stop.signal.removeEventListener('abort',finish);
      },
      capture:signal=>nativeFrames(native,signal,fail),
      connect:async (_,text,interrupt,signal)=>{
        const stream = role==='target' ? await openLocal(text,interrupt,signal) : undefined;
        return {write(frame:Uint8Array){measure(Buffer.from(frame.buffer,frame.byteOffset,frame.byteLength)); stream?.write(frame);},
          async close(){await stream?.close();}};
      },
      emit:e=>{
        if (e.kind==='state' && e.state==='streaming') ready.resolve();
        if (e.kind==='upsert') {
          const text = (e.row as {text:string}).text;
          matched ||= text.includes('项目');
          foreign ||= /公园|散步|天气/.test(text);
        }
        if (e.kind==='end' && e.outcome!=='stopped') fail(`${role}-interrupted: check capture and local ASR`);
      }});
    if (role==='target' && (!ok || !matched || foreign)) throw Error('offline-keyword-check');
  }
  async function play() {
    stop.signal.throwIfAborted();
    child.stdin.write('play\n');
    if ((await lines.next()).value!=='done') throw Error('playback-failed');
    await delay(1000); // Include WASAPI latency and trailing silence before switching roles.
  }
  return {child,ready:ready.promise,listen,play,stats};
}

const target = player('target'), control = player('control');
const listening = Promise.all([target.listen(),control.listen()]);
listening.catch(error=>fail(error.message==='offline-keyword-check'?'offline-keyword-check':'player-or-capture-failed: check offline zh-CN voice and native build'));
async function check() {
  await Promise.all([target.ready,control.ready]);
  // Each negative test has a positive witness on the same playback, ruling out
  // a false pass if the unrelated player was muted or never produced audio.
  for (const [name,source,other] of [['control',control,target],['target',target,control]] as const) {
    const before = {...source.stats}, silent = {...other.stats};
    await source.play();
    const signalMs = source.stats.aboveThresholdMs-before.aboveThresholdMs;
    const leakMs = other.stats.aboveThresholdMs-silent.aboveThresholdMs;
    const sourceMs = source.stats.receivedMs-before.receivedMs, otherMs = other.stats.receivedMs-silent.receivedMs;
    console.log(JSON.stringify({playing:name,sourceMs,otherMs,signalMs,leakMs}));
    if (sourceMs<1000 || Math.abs(sourceMs-otherMs)>200 || signalMs<300 || leakMs!==0) throw Error('isolation-or-signal-check');
  }
  stop.abort();
  await listening;
}
try {
  await Promise.race([failed.promise,check()]);
  console.log(JSON.stringify({passed:true,offlineKeyword:true,mic:false}));
} catch (error) {
  console.error(JSON.stringify({passed:false,reason:(error as Error).message}));
  process.exitCode=1;
} finally {
  clearTimeout(timeout);
  stop.abort();
  target.child.kill(); control.child.kill();
}
