import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {audioMeeting} from '../src/audio.ts';
import {openLocal} from '../src/local-asr.ts';

test('local ASR: cancel before and during initialization without starting capture',async()=>{
  for (const before of [true,false]) {
    const ctrl=new AbortController();
    if (before) ctrl.abort();
    const connecting=openLocal(assert.fail,assert.fail,ctrl.signal,'not-a-model');
    ctrl.abort();
    await assert.rejects(connecting,{name:'AbortError'});
  }
});

test('local ASR: missing weights interrupt before capture without cloud fallback',async()=>{
  let captured=false, outcome;
  const ok=await audioMeeting({mic:false,now:()=>0,controls:()=>()=>{},
    emit:e=>{if(e.kind==='end') outcome=e.outcome;},
    connect:(_,text,fail,signal)=>openLocal(text,fail,signal,'missing-private-model-folder'),
    async *capture(){captured=true;}});
  assert.equal(ok,false);
  assert.equal(captured,false);
  assert.equal(outcome,'interrupted');
});

// Opt-in synthetic Mandarin PCM, not a live input or a recording of a meeting.
test('local ASR: real streaming decode, evidence lookup and drain on stop',{
  skip:!process.env.FRIDAY_TEST_PCM,timeout:60000,
},async()=>{
  const pcm=await readFile(process.env.FRIDAY_TEST_PCM!);
  const events:any[]=[];
  let command!:(s:string)=>void;
  const ok=await audioMeeting({mic:false,now:()=>performance.now(),emit:e=>events.push(e),
    controls:receive=>{command=receive;return ()=>{};},
    connect:(_,text,fail,signal)=>openLocal(text,fail,signal),
    async *capture(signal){
      let atMs=0;
      for (const clip of [pcm,Buffer.alloc(640*100),pcm]) {
        for(let i=0;i<clip.length;i+=640) {
          if(signal.aborted) return;
          const frame=Buffer.alloc(640);
          clip.copy(frame,0,i,i+640);
          yield JSON.stringify({channel:'remote',atMs,pcm:frame.toString('base64')});
          atMs+=20;
          await delay(20);
        }
        if (clip!==pcm) command('/source 〔a1 v1〕');
      }
      command('/stop');
    }});
  assert.ok(ok);
  const rows=events.filter(e=>e.kind==='upsert');
  assert.ok(rows.length>=2);
  assert.match(rows[0].row.text,/项目/);
  assert.match(rows.at(-1).row.text,/项目/);
  assert.ok(events.some(e=>e.kind!=='upsert' && e.kind!=='end' && JSON.stringify(e).includes('项目')));
  assert.equal(events.at(-1).count,rows.length);
  assert.match(JSON.stringify(events.at(-1).minutes),/项目/);
});
