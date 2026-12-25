import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, getEventListeners } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { followTencent } from '../src/tencent-receiver.ts';

const meetingId = 'demo';
function setup(trial=true) {
  const bus = new EventEmitter(), ctrl = new AbortController();
  const events:Record<string,any>[] = [];
  let ask!:(line:string)=>void;
  const done = followTencent(bus,{meetingId,signal:ctrl.signal,trial,
    questions:trial ? undefined : handler=>{ask=handler;return ()=>{};},write:e=>events.push(e)});
  const now = Date.now()+100;
  const push = (trace_id:string,text:string,meeting_id=meetingId,time=now) => ({event:'meeting.asr-push',trace_id,
    payload:[{meeting_info:{meeting_id,subject:'private-title'},asr_content:[{sid:'a',speech_time:String(time),
      speaker:{userid:'private-id',nickname:'甲'},content:{text,translate:'private-translation'}}]}]});
  const stop = (meeting_id=meetingId,operate_time=now+500,meeting_end_type=0) => ({event:'meeting.end',trace_id:'end',
    payload:[{meeting_info:{meeting_id},operate_time,meeting_end_type}]});
  function check() {
    assert.deepEqual(bus.eventNames(),[]);
    assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
    assert.doesNotMatch(JSON.stringify(events),/private-/);
  }
  return {bus,ctrl,done,events,push,stop,ask,check};
}

test('Tencent receiver: isolate rooms and stale ends, answer privately, drain corrections before ending',async()=>{
  const {bus,done,push,stop,ask,events,check} = setup(false);
  bus.emit('meeting.end',stop('other'));
  bus.emit('meeting.end',stop(meetingId,1));
  bus.emit('meeting.asr-push',push('other','private-other','other'));
  bus.emit('meeting.asr-push',push('past','private-history',meetingId,1));
  const first = push('one','项目周一评审。');
  Object.assign(first.payload[0].meeting_info,{creator:first}); // opaque host metadata must stay out
  bus.emit('meeting.asr-push',first);
  await setImmediate();
  ask('项目');
  assert.match(events.at(-1)?.text,/周一/);
  bus.emit('meeting.asr-push',push('two','项目周二评审。'));
  bus.emit('meeting.asr-push',first);
  bus.emit('meeting.end',stop());
  assert.equal(bus.emit('meeting.end',stop()),false);
  assert.equal(bus.emit('meeting.asr-push',push('late','private-late')),false);
  assert.equal(await done,true);
  ask('/digest');
  const end = events.at(-1)!;
  assert.equal(end.outcome,'stopped');
  assert.equal(end.count,1);
  assert.equal(end.minutes.sections[0].discussion[0].evidence.revision,2);
  assert.match(JSON.stringify(end),/周二/);
  assert.doesNotMatch(JSON.stringify(end),/周一/);
  check();
});

test('Tencent receiver: all defined end types close trials without printing speech or disturbing other subscribers',async()=>{
  for (const type of [0,1,2,3]) {
    const {bus,done,push,stop,events,check} = setup();
    const other = ()=>{};
    bus.on('meeting.end',other);
    bus.emit('meeting.asr-push',push('hidden','private-speech'));
    bus.emit('meeting.end',stop(meetingId,Date.now()+1000,type));
    assert.equal(await done,true);
    assert.deepEqual(bus.listeners('meeting.end'),[other]);
    bus.off('meeting.end',other);
    assert.equal(events.at(-1)?.passed,true);
    assert.equal(events.at(-1)?.captions,1);
    assert.doesNotMatch(JSON.stringify(events),/hidden|甲|:"demo"/);
    check();
  }
});

test('Tencent receiver: idle cancellation drops pending speech; no captions means no pass',async()=>{
  for (const silent of [true,false]) {
    const {bus,ctrl,done,push,events,check} = setup();
    if (!silent) bus.emit('meeting.asr-push',push('1','private-first'));
    await setImmediate();
    bus.emit('meeting.asr-push',push('2','private-pending'));
    ctrl.abort();
    assert.equal(await done,!silent);
    assert.equal(events.at(-1)?.captions,silent ? 0 : 1);
    assert.equal(events.at(-1)?.outcome,'stopped');
    check();
  }
});

test('Tencent receiver: interruption, overload, malformed or mixed deliveries fail even if locally stopped',async()=>{
  for (const fault of ['error','close','overflow','mixed','mixed-end','bad-time','bad-type','wrong-event','large','missing-trace']) {
    const {bus,ctrl,done,push,stop,events,check} = setup();
    bus.emit('meeting.asr-push',push('1','private-first'));
    await setImmediate();
    const update = push('2','private-update');
    switch (fault) {
      case 'error': case 'close': bus.emit(fault,Error('private-detail')); break;
      case 'overflow': for(let i=0;i<65;i++) bus.emit('meeting.asr-push',update); break;
      case 'mixed': bus.emit('meeting.asr-push',{...update,payload:[...update.payload,...push('3','private','other').payload]}); break;
      case 'mixed-end': bus.emit('meeting.end',{...stop(),payload:[...stop().payload,...stop('other').payload]}); break;
      case 'bad-time': bus.emit('meeting.end',stop(meetingId,NaN)); break;
      case 'bad-type': bus.emit('meeting.end',stop(meetingId,Date.now(),4)); break;
      case 'wrong-event': bus.emit('meeting.end',update); break;
      case 'large': bus.emit('meeting.asr-push',push('2','字'.repeat(22000))); break;
      case 'missing-trace': bus.emit('meeting.end',{...stop(),trace_id:''}); break;
    }
    ctrl.abort();
    assert.equal(await done,false,fault);
    const end = events.at(-1)!;
    assert.equal(end.outcome,['error','close','overflow'].includes(fault)?'interrupted':'invalid-input',fault);
    assert.equal(end.passed,false);
    assert.equal(end.captions,1);
    check();
  }
});
