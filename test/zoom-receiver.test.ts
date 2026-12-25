import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { followZoom } from '../src/zoom-receiver.ts';

const fixture = readFileSync('examples/zoom.ndjson','utf8').trim().split('\n').map(line=>JSON.parse(line));
const stopped = {meeting_uuid:'demo',rtms_stream_id:'demo-stream'};
test('RTMS private questions: latest revisions while idle, no access after interruption or in trials',async()=>{
  const manager = new EventEmitter();
  const output:Record<string,any>[] = [];
  let ask!:(line:string)=>void, removed = 0;
  const options = {meetingId:'demo',streamId:'demo-stream',signal:new AbortController().signal,
    questions:(handler:typeof ask)=>{ask=handler;return ()=>{removed++;};},
    write:(e:Record<string,unknown>)=>output.push(e)};
  await assert.rejects(followZoom(manager,{...options,trial:true}),/query mode/);
  assert.deepEqual(manager.eventNames(),[]);
  assert.deepEqual(output,[]);
  const done = followZoom(manager,{...options,trial:false});
  const now = Date.now()+1000;
  for (const packet of [fixture[0],fixture[2]]) {
    manager.emit('transcript',{...packet,startTime:now,endTime:now+500,timestamp:now+1000});
    await setImmediate();
    ask('项目');
    assert.equal(output.at(-1)?.evidence[0].revision,packet.attribute);
    assert.ok(output.at(-1)?.text.includes(packet.text));
  }
  manager.emit('meeting.rtms_interrupted',stopped);
  assert.equal(await done,false);
  ask('/brief');
  assert.equal(removed,1);
  assert.equal(output.at(-1)?.outcome,'interrupted');
});

function setup(trial=true) {
  const manager = new EventEmitter();
  const ctrl = new AbortController();
  const output:Record<string,any>[] = [];
  const done = followZoom(manager,{meetingId:'demo',streamId:'demo-stream',signal:ctrl.signal,
    trial,watch:trial ? undefined : '项目',write:e=>output.push(e)});
  const offset = Date.now()-1800000000000;
  const captions = fixture.map(e=>({...e,startTime:e.startTime+offset,endTime:e.endTime+offset,timestamp:e.timestamp+offset}));
  function checkDetached() {
    assert.deepEqual(manager.eventNames(),[]);
    assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
  }
  return {manager,ctrl,output,done,captions,checkDetached};
}

test('RTMS emitter: drain final updates, isolate other streams, keep the last evidence revision',async()=>{
  const {manager,output,done,captions,checkDetached} = setup(false);
  manager.emit('meeting.rtms_stopped',{...stopped,rtms_stream_id:'another'});
  manager.emit('transcript',{...captions[0],streamId:'another',text:'foreign'});
  manager.emit('transcript',{...captions[0],startTime:1,text:'past-only'});
  const extra:any = {}; extra.self = extra;
  for (const e of captions) manager.emit('transcript',{...e,extra});
  manager.emit('meeting.rtms_stopped',stopped);
  assert.equal(manager.emit('transcript',{...captions[0],text:'late-only'}),false);
  assert.equal(await done,true);
  checkDetached();
  const end = output.at(-1)!;
  assert.equal(end.outcome,'stopped');
  assert.equal(end.count,3);
  const answer = output.filter(e=>e.kind==='answer').at(-1)!;
  assert.match(answer.text,/周二/);
  assert.equal(answer.evidence[0].revision,2);
  assert.deepEqual(answer.evidence[0],end.minutes.sections[0].discussion[0].evidence);
  assert.doesNotMatch(JSON.stringify(end),/周一|past-only|foreign|late-only/);
});

test('RTMS emitter: trial redacts all discussion and leaves other subscriptions intact',async()=>{
  const {manager,output,done,captions,checkDetached} = setup();
  const another = ()=>{};
  manager.on('transcript',another);
  for (const e of captions) manager.emit('transcript',e);
  manager.emit('meeting.rtms_stopped',stopped);
  assert.equal(await done,true);
  assert.deepEqual(manager.listeners('transcript'),[another]);
  manager.off('transcript',another);
  checkDetached();
  assert.equal(output.at(-1)?.passed,true);
  assert.equal(output.at(-1)?.captions,3);
  assert.doesNotMatch(JSON.stringify(output),/甲|乙|项目|周二|demo-stream/);
});

test('RTMS emitter: cancel wakes an idle subscription and does not count silence as success',async()=>{
  for (const silent of [false,true]) {
    const {manager,ctrl,done,output,captions,checkDetached} = setup(false);
    if (!silent) manager.emit('transcript',captions[0]);
    await setImmediate();
    manager.emit('transcript',captions[1]);
    ctrl.abort();
    assert.equal(await done,!silent);
    assert.equal(output.at(-1)?.count,silent ? 0 : 1);
    if (silent) assert.deepEqual(output.at(-2),{kind:'warning',reason:'events-unavailable'});
    assert.equal(output.at(-1)?.outcome,'stopped');
    checkDetached();
  }
});

test('RTMS emitter: a local stop cannot hide interruptions, conflicting scope, or overflow',async()=>{
  for (const [name,payload] of [
    ['meeting.rtms_interrupted',stopped],['meeting.rtms_stopped',{...stopped,meeting_uuid:'other'}],
    ['stream_state_changed',{streamId:'demo-stream',state:4}],['session_state_changed',{streamId:'demo-stream',state:5}],
    ['error',Error('private-detail')],['transcript',{...fixture[0],meetingId:'other'}],
    ['transcript',{...fixture[0],text:'x'.repeat(65537)}],['overflow',null],
  ] as const) {
    const {manager,ctrl,output,done,captions,checkDetached} = setup();
    manager.emit('transcript',captions[0]);
    await setImmediate();
    if (name==='overflow') for(let i=0;i<65;i++) manager.emit('transcript',captions[1]);
    else manager.emit(name,payload);
    ctrl.abort();
    assert.equal(await done,false,name);
    assert.equal(output.at(-1)?.passed,false);
    assert.equal(output.at(-1)?.outcome,name==='transcript'?'invalid-input':'interrupted');
    assert.equal(output.at(-1)?.captions,1);
    assert.doesNotMatch(JSON.stringify(output),/private-detail|demo-stream|周一/);
    checkDetached();
  }
});
