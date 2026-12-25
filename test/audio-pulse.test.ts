import test from 'node:test';
import assert from 'node:assert/strict';
import {audioMeeting} from '../src/audio.ts';

const frame=()=>JSON.stringify({channel:'remote',atMs:0,pcm:Buffer.alloc(640,3).toString('base64')});
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));

function harness(run:(command:(line:string)=>void,events:Record<string,unknown>[])=>AsyncIterable<string>,
  pulseModel:(prompt:string,maxTokens:number,signal:AbortSignal)=>Promise<string>) {
  const events:Record<string,unknown>[]=[];
  let command!:(line:string)=>void;
  const meeting=audioMeeting({mic:false,now:()=>0,pulseModel,emit:e=>events.push(e),
    controls:receive=>{command=receive;return ()=>{};},
    connect:async(_channel,send)=>({write(){send('合成讨论提到甲方案。',0,20);},async close(){}}),
    capture:()=>run(command,events)});
  return {events,meeting};
}

test('operator /pulse uses injected grounded model and /follow 1 works; speech alone does not call it',async()=>{
  let calls=0;
  const {events,meeting}=harness(async function*(command){
    yield frame(); await tick();
    assert.equal(calls,0);
    command('/pulse'); await tick();
    command('/follow 1'); command('/stop');
  },async()=>{calls++;return '[{"text":"提到甲方案","refs":[1]}]';});
  await meeting;
  assert.equal(calls,1);
  const pulse=events.find(e=>e.kind==='pulse');
  assert.equal(pulse?.source,'model');
  assert.match(String(pulse?.text),/甲方案/);
  assert.ok(events.some(e=>e.kind==='thread'));
});

for (const control of ['/pause','/stop']) test(`pending pulse is cancelled by ${control} and late output is ignored`,async()=>{
  const answer=Promise.withResolvers<string>();
  let signal!:AbortSignal, cancelledBeforeStop=false;
  const {events,meeting}=harness(async function*(command){
    yield frame(); await tick(); command('/pulse'); command(control);
    cancelledBeforeStop=signal.aborted;
    if(control==='/pause') command('/stop');
  },async(_prompt,_maxTokens,received)=>{signal=received;return answer.promise;});
  await meeting;
  assert.ok(cancelledBeforeStop);
  assert.ok(signal.aborted);
  answer.resolve('[{"text":"迟到旧结论","refs":[1]}]');
  await tick();
  assert.equal(events.some(e=>e.kind==='pulse'),false);
  assert.equal(events.some(e=>JSON.stringify(e).includes('迟到旧结论')),false);
});

test('newer pulse cancels the earlier request and prevents its late result',async()=>{
  const first=Promise.withResolvers<string>();
  let calls=0, firstSignal!:AbortSignal;
  const {events,meeting}=harness(async function*(command){
    yield frame(); await tick(); command('/pulse'); command('/pulse'); await tick(); command('/stop');
  },async(_prompt,_maxTokens,signal)=>{
    if(++calls===1){firstSignal=signal;return first.promise;}
    return '[{"text":"当前甲方案","refs":[1]}]';
  });
  await meeting;
  assert.ok(firstSignal.aborted);
  first.resolve('[{"text":"迟到旧结论","refs":[1]}]');
  await tick();
  const pulses=events.filter(e=>e.kind==='pulse');
  assert.equal(pulses.length,1);
  assert.match(String(pulses[0].text),/当前甲方案/);
  assert.doesNotMatch(String(pulses[0].text),/迟到旧结论/);
});
