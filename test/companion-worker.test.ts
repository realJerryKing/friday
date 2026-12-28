import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {levelMeter} from '../src/companion-worker.ts';

test('worker meters are independent, bounded and never forward PCM',()=>{
  const events:unknown[]=[];
  let time=0;
  const [remote,mic]=(['remote','mic'] as const).map(channel=>levelMeter(channel,e=>events.push(e),()=>time));
  const frame=Buffer.alloc(650).subarray(10);
  remote(frame);
  frame.fill(Buffer.from([0,128]));
  time=99;remote(frame);mic(frame);
  time=100;remote(frame);
  assert.deepEqual(events,[{kind:'level',channel:'remote',value:0},
    {kind:'level',channel:'mic',value:1},{kind:'level',channel:'remote',value:1}]);
});

function launch(t:TestContext) {
  const child=fork(new URL('../src/companion-worker.ts',import.meta.url),[],{execArgv:[],
    env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,FRIDAY_ASR_DIR:'missing-synthetic-model'}});
  t.after(()=>{if (child.exitCode===null) child.kill();});
  const events:Record<string,unknown>[]=[];
  child.on('message',e=>events.push(e));
  return {child,events,closed:once(child,'close')};
}

test('invalid start fails closed without echoing arguments',{timeout:10000},async t=>{
  const {child,events,closed}=launch(t);
  child.send({type:'start',pid:-1,started:'never-echo',mic:false});
  assert.equal((await closed)[0],1);
  assert.deepEqual(events.map(e=>e.kind),['recovery','end']);
  assert.equal(events.at(-1)?.outcome,'interrupted');
  assert.ok(!JSON.stringify(events).includes('never-echo'));
});

test('rehearsal fails locally on missing model; never retries or switches backend',{timeout:10000},async t=>{
  const {child,events,closed}=launch(t);
  child.send({type:'rehearse',mic:false});
  child.send({type:'rehearse',mic:true});
  assert.equal((await closed)[0],1);
  assert.deepEqual(events.map(e=>e.kind),['state','audio-summary','recovery','end']);
  assert.equal(events[2].reason,'connect');
  assert.equal(events[2].automaticRetry,false);
  assert.ok(!JSON.stringify(events).includes('missing-synthetic-model'));
});

test('pause and resume restart both channels; stop cancels startup',{timeout:10000},async t=>{
  const {child,events,closed}=launch(t);
  child.on('message',e=>{
    if (e.state==='paused') {
      child.send({type:'resume'});
      child.send({type:'stop'});
    }
  });
  child.send({type:'rehearse',mic:true});
  child.send({type:'pause'});
  assert.equal((await closed)[0],0);
  assert.deepEqual(events.filter(e=>e.kind==='state').map(e=>e.state),['connecting','paused','connecting']);
  assert.deepEqual(events.filter(e=>e.kind==='audio-summary').map(e=>e.channel),['remote','mic']);
  assert.equal(events.at(-1)?.outcome,'stopped');
});

test('disconnect stops a paused rehearsal without loading a model',{timeout:10000},async t=>{
  const {child,events}=launch(t);
  // With parent-initiated IPC disconnect on Windows, close may not follow exit.
  const exited=once(child,'exit');
  child.on('message',e=>{if(e.state==='paused') child.disconnect();});
  child.send({type:'rehearse',mic:true});
  child.send({type:'pause'});
  assert.equal((await exited)[0],0);
  assert.deepEqual(events.map(e=>e.state),['connecting','paused']);
});
