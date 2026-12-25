// Feed the generated sample directly to the real offline pipeline, never a device.
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {audioMeeting} from '../src/audio.ts';
import {openLocal} from '../src/local-asr.ts';

async function rehearse(){
  const pcm=await readFile(new URL('../.local/test-zh.pcm',import.meta.url));
  assert(pcm.length>0 && pcm.length<32_000*30);
  const events:Record<string,unknown>[]=[];
  let command!:(line:string)=>void;
  const start=performance.now();
  const ok=await audioMeeting({mic:true,connect:(_,text,fail,signal)=>openLocal(text,fail,signal),
    now:()=>performance.now(),emit:event=>{events.push(event);},
    controls:send=>{command=send;return ()=>{};},
    async *capture(signal){
      const origin=performance.now();
      const audio=Buffer.concat([pcm,Buffer.alloc(64000+((640-pcm.length%640)%640)),pcm]);
      for(let i=0;i<audio.length;i+=640){
        const atMs=i/32;
        await delay(Math.max(0,origin+atMs-performance.now()),undefined,{signal});
        const chunk=Buffer.alloc(640); audio.copy(chunk,0,i,i+640);
        for(const channel of ['remote','mic']) yield JSON.stringify({channel,atMs,pcm:chunk.toString('base64')});
      }
      command('/pulse');command('/follow 1');command('/report');command('/stop');
    }});
  assert(ok);
  const event=(kind:string)=>events.find(e=>e.kind===kind);
  const rows=events.filter(e=>e.kind==='upsert').map(e=>e.row as {text:string;speaker:string});
  const complete=(text:string)=>['项目计划','会议安排','星期二'].every(k=>text.replace(/[\s\p{P}]/gu,'').includes(k));
  assert(rows.length===4 && rows.every(r=>complete(r.text)));
  for(const speaker of ['应用音频','本机麦克风']) assert(rows.filter(r=>r.speaker===speaker).length===2);
  assert((event('pulse')?.evidence as unknown[]).length===2 && event('pulse')?.source==='local');
  assert(event('thread')?.focus && complete(String(event('report')?.markdown)));
  assert(event('end')?.count===4 && event('end')?.saved===false && event('end')?.outcome==='stopped');
  console.log(JSON.stringify({ok:true,channels:2,rows:rows.length,checks:['keywords','pulse','thread','report','drain'],elapsedMs:Math.round(performance.now()-start)}));
}
try {await rehearse();} catch {console.error('Friday offline rehearsal failed; check sample, model, or pipeline.');process.exitCode=1;}
