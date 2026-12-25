// node scripts/bench-asr.ts — synthetic PCM only; no devices, cloud or transcript output.
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {openLocal} from '../src/local-asr.ts';

const frameBytes=640, frameMs=20, gapMs=2000;
const endpoint=process.env.FRIDAY_ENDPOINT==='fast' ? 'fast' : 'default';
const keywords=['项目计划','会议安排','星期二'];
const now=()=>performance.now();

async function benchmark(pcm:Buffer,channels:number) {
  const streams:Awaited<ReturnType<typeof openLocal>>[]=[];
  const finals=Array.from({length:channels},()=>[] as {at:number;end:number;complete:boolean}[]);
  const activeEnds:number[]=[];
  const started=now();
  let playback=0, stop=0, failed=false;
  const controller=new AbortController();
  const fail=()=>{ failed=true; controller.abort(); };
  try {
    // Wait for all attempts, including late successes during cancellation.
    await Promise.allSettled(finals.map(async results=>{
      try { streams.push(await openLocal((value,_,end)=>{
        const text=value.replace(/[\s\p{P}]/gu,'');
        if (text) results.push({at:now(),end,complete:keywords.every(word=>text.includes(word))});
      },fail,controller.signal)); } catch { fail(); }
    }));
    if (failed) throw Error('startup');
    playback=now();
    let elapsed=0;
    for (const clip of [pcm,Buffer.alloc(gapMs/frameMs*frameBytes),pcm]) {
      for (let i=0;i<clip.length;i+=frameBytes) {
        const frame=Buffer.alloc(frameBytes);
        clip.copy(frame,0,i,i+frameBytes);
        elapsed+=frameMs;
        await delay(Math.max(1,playback+elapsed-now()),undefined,{signal:controller.signal});
        for (const stream of streams) stream.write(frame);
        // Same RMS threshold as the level meter. Not a voice activity detector.
        let energy=0;
        for (let j=0;j<frameBytes;j+=2) energy+=frame.readInt16LE(j)**2;
        if (energy>=320*300**2) activeEnds.push(elapsed);
      }
    }
    stop=now();
  } catch { fail(); }
  finally {
    const closed=await Promise.allSettled(streams.map(s=>s.close()));
    if (closed.some(r=>r.status==='rejected')) failed=true;
  }
  const finished=now();
  const results=finals.map(events=>{
    const first=events[0], last=events.at(-1);
    const activity=activeEnds.findLast(ms=>ms<=first?.end);
    const tail=stop && last && last.at>=stop ? last : null;
    return {
      finals:events.length,
      firstKeywordsOk:first?.complete ?? false,
      tailKeywordsOk:tail?.complete ?? false,
      firstFinalFromPlaybackMs:first ? Math.round(first.at-playback) : null,
      tailFinalFromStopMs:tail ? Math.round(tail.at-stop) : null,
      estimatedFirstFinalAfterSpeechMs:activity ? Math.round(first.at-playback-activity) : null,
    };
  });
  // Don't mistake an early split in the middle of the sentence for a latency win.
  const ok=!failed && results.every((r,i)=>r.finals===2 && finals[i][0].at<stop && r.firstKeywordsOk && r.tailKeywordsOk);
  console.log(JSON.stringify({endpoint,channels,ok,clipMs:pcm.length/32,gapMs,startupMs:playback ? Math.round(playback-started) : null,
    playbackMs:stop ? Math.round(stop-playback) : null,drainMs:stop ? Math.round(finished-stop) : null,results}));
  if (!ok) process.exitCode=1;
}

try {
  const pcm=await readFile(new URL('../.local/test-zh.pcm',import.meta.url));
  if (!pcm.length || pcm.length%2) throw Error();
  for (const channels of [1,2]) await benchmark(pcm,channels);
} catch {
  console.error('Friday: expected synthetic 16 kHz mono PCM16 LE in .local/test-zh.pcm');
  process.exitCode=1;
}
