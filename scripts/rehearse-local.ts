// Feed the generated sample directly to the real offline pipeline, never a device.
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {audioMeeting} from '../src/audio.ts';
import {openLocal} from '../src/local-asr.ts';

async function rehearse(){
  const restart=process.argv[2]==='--restart';
  assert(process.argv.length===(restart?3:2));
  let epochs=0, calls=0;
  const pcm=await readFile(new URL('../.local/test-zh.pcm',import.meta.url));
  assert(pcm.length>0 && pcm.length<32_000*30);
  const events:Record<string,unknown>[]=[];
  let command!:(line:string)=>void;
  const start=performance.now();
  const ok=await audioMeeting({mic:true,connect:(_,text,fail,signal)=>openLocal(text,fail,signal),
    // Exercise the host interface without resolving credentials or making requests.
    pulseModel:restart?async prompt=>{
      calls++;
      const items=JSON.parse(prompt.split('\n').at(-1)!);
      assert.equal(items.length,2);
      assert(items.every((item:{text:string})=>item.text.includes('项目计划')));
      return JSON.stringify([{text:'提到了项目计划',refs:[1,2]}]);
    }:undefined,
    now:()=>performance.now(),emit:event=>{
      events.push(event);
      if(restart && event.state==='paused')command('/resume');
    },
    controls:send=>{command=send;return ()=>{};},
    async *capture(signal){
      const origin=performance.now();
      assert(++epochs<=2);
      const silence=Buffer.alloc(96000+((640-pcm.length%640)%640));
      const audio=restart?(epochs===1?pcm:Buffer.concat([pcm,silence])):Buffer.concat([pcm,silence,pcm]);
      if(restart && epochs===2)command('/pulse');
      for(let i=0;i<audio.length;i+=640){
        const atMs=i/32;
        await delay(Math.max(0,origin+atMs-performance.now()),undefined,{signal});
        const chunk=Buffer.alloc(640); audio.copy(chunk,0,i,i+640);
        for(const channel of ['remote','mic']) yield JSON.stringify({channel,atMs,pcm:chunk.toString('base64')});
      }
      if(restart && epochs===1){command('/pause');return;}
      command('/pulse');
      if(restart)await delay(0);
      command('/follow 1');command('/report');command('/stop');
    }});
  assert(ok);
  if(restart)assert.deepEqual(events.filter(e=>e.kind==='state').map(e=>e.state),
    ['connecting','streaming','paused','connecting','streaming']);
  if(restart)assert.equal((events.find(e=>e.kind==='pulse')?.evidence as unknown[]).length,0);
  const event=(kind:string)=>events.findLast(e=>e.kind===kind);
  const rows=events.filter(e=>e.kind==='upsert').map(e=>e.row as {text:string;speaker:string});
  const complete=(text:string)=>['项目计划','会议安排','星期二'].every(k=>text.replace(/[\s\p{P}]/gu,'').includes(k));
  assert(rows.length===4 && rows.every(r=>complete(r.text)));
  for(const speaker of ['应用音频','本机麦克风']) assert(rows.filter(r=>r.speaker===speaker).length===2);
  assert.equal(calls,restart?1:0);
  assert.equal((event('pulse')?.evidence as unknown[]).length,2);
  assert.equal(event('pulse')?.source,restart?'model':'local');
  if(restart)assert.equal(event('pulse')?.reason,'validated-references');
  assert(event('thread')?.focus && complete(String(event('report')?.markdown)));
  assert(event('end')?.count===4 && event('end')?.saved===false && event('end')?.outcome==='stopped');
  console.log(JSON.stringify({ok:true,channels:2,epochs,rows:rows.length,mockCalls:calls,checks:['keywords','pulse','thread','report','drain'],elapsedMs:Math.round(performance.now()-start)}));
}
try {await rehearse();} catch {console.error('Friday offline rehearsal failed; check sample, model, or pipeline.');process.exitCode=1;}
