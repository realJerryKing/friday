import test from 'node:test';
import assert from 'node:assert/strict';
import { attend } from '../src/attend.ts';
import { checkFollow, followMeeting } from '../src/feishu.ts';
import { trialProbe } from '../src/trial.ts';

const target = '012345678', id = '9000000000000000001', sinceMs = 1800000000123;
const match = {meeting_no:target,meeting_id:id};
const reply = (data:unknown) => JSON.stringify({ok:true,identity:'user',data});
const active = reply({meetings:[{meeting_no:'987654321',meeting_id:'9000000000000000002'},match]});
const page = {meeting:{id,start_time:'1800000000'},events:[],has_more:false};

test('follow check: count rooms only, never select a room, return IDs or request events', async () => {
  const calls:string[][] = [];
  for (const [raw,count] of [[active,2],[reply({meetings:null}),0],[reply({meetings:[]}),0]] as const) {
    const result = await checkFollow(async args=>{calls.push(args);return raw;},new AbortController().signal);
    assert.deepEqual(result,{kind:'follow-check',activeMeetings:count,eventsChecked:false});
  }
  assert.deepEqual(calls,Array(3).fill(['vc','+meeting-list-active','--as','user','--format','json']));
});

test('follow reads CLI empty pages, RFC3339 clocks and final captions before natural stop', async () => {
  for (const ending of [{status:'ended'},{end_time:'2027-01-15T08:00:05Z'}]) {
    const identity = {participant_type:'human',id:'private-user'};
    const meeting = {id,start_time:new Date(sinceMs-123).toISOString()};
    const events = [{event_id:'e1',event_type:'transcript_received',payload:{transcript_received_items:[
      {sentence_id:'s1',start_time_ms:String(sinceMs),text:'本次讨论测试条件'},
    ]}}];
    const results = [active,reply({meeting:{status:'unknown'},identity,has_more:false,events:null,page_token:'next'}),
      reply({meeting:{...meeting,...ending},identity,has_more:false,events})];
    const calls:string[][] = [], out:Record<string,unknown>[] = [];
    const ok = await attend({mode:'follow',target,interval:1,sinceMs,signal:new AbortController().signal,
      question:()=> '测试条件',emit:e=>out.push(e),cli:async args=>{calls.push(args);return results.shift() ?? '';}});
    assert.equal(ok,true);
    assert.deepEqual(calls.map(a=>a[1]),['+meeting-list-active','+meeting-events','+meeting-events']);
    assert.deepEqual(calls[2].slice(-2),['--page-token','next']);
    assert.equal(out.at(-1)?.outcome,'ended');
    assert.equal(out.at(-1)?.count,1);
    assert.deepEqual(out.filter(e=>e.kind==='answer').at(-1)?.evidence,[{segment:'s1',atMs:123,revision:1}]);
  }
});

test('follow rejects incomplete empty pages, unexpected actor type and account switches', async () => {
  const actor = {participant_type:'human',id:'private-a'};
  for (const bad of [{events:null,has_more:true},{events:undefined},{has_more:undefined},
    {identity:{participant_type:'bot'}},{identity:{...actor,id:'private-b'}}]) {
    const results = [active,reply({...page,identity:actor}),reply({...page,...bad})];
    const source = await followMeeting(async()=>results.shift()!,target,sinceMs,new AbortController().signal);
    await source.events();
    await assert.rejects(source.events(),/incomplete|Reader/);
  }
});

test('follow: pin the user meeting, exclude history, answer and detach without writes', async () => {
  const calls:string[][] = [], out:Record<string,unknown>[] = [];
  const ctrl = new AbortController();
  const probe = trialProbe(e=>out.push(e),()=>calls.length * 30000,'follow');
  const items = [sinceMs-1,sinceMs].map((t,i)=>({sentence_id:`private-${i}`,start_time_ms:String(t),text:'private-text'}));
  const events = [{event_id:'e',event_type:'meeting.activity',payload:{activity_event_type:'transcript_received',transcript_received_items:items}}];
  const success = await attend({mode:'follow',target,signal:ctrl.signal,sinceMs,question:probe.question,interval:1,
    emit:e=>{probe.emit(e); if(e.kind==='answer') ctrl.abort();},cli:async args=>{
      calls.push(args);
      if (calls.length>2) throw Error('unexpected call');
      return calls.length===1 ? active : reply({...page,events});
    }});
  assert.equal(success,true);
  assert.deepEqual(calls,[['vc','+meeting-list-active','--as','user','--format','json'],
    ['vc','+meeting-events','--as','user','--meeting-id',id,'--page-all','--format','json','--start','1800000000']]);
  assert.deepEqual(out.at(-1),{kind:'trial',mode:'follow',readable:true,detached:true,captions:1,answerReferences:1,summaryReferences:1,minuteReferences:1,passed:true});
  assert.doesNotMatch(JSON.stringify(out),/private-|9000000000000000001|012345678|joining|left/);
});

test('follow: fail closed on auth, disabled settings, ambiguous meeting or identity mismatch', async () => {
  for (const [body,code] of [
    [{ok:false,error:{subtype:'token_missing',message:'private-value'}},-4],
    [{code:121009},121009], [{code:121005},121005], [{code:121010},121010],
    [{meetings:[]},-5], [{meetings:[match,match]},-5], [{identity:'bot',meetings:[match]},undefined],
  ] as const) {
    const out:Record<string,unknown>[] = [], calls:string[] = [];
    const result = await attend({mode:'follow',target,signal:new AbortController().signal,emit:e=>out.push(e),
      cli:async args=>{calls.push(args[1]);return JSON.stringify(body);}});
    assert.equal(result,false);
    assert.deepEqual(calls,['+meeting-list-active']);
    assert.equal(out.find(e=>e.kind==='error')?.code,code);
    assert.doesNotMatch(JSON.stringify(out),/private-value|密码|joining/);
  }
});

test('follow: losing access or leaving never issues another read, join or leave', async () => {
  for (const [failure,outcome] of [[{code:120003},'not-in-meeting'],[{code:120002},'interrupted'],
    [{code:120004},'interrupted'],[{...page,meeting:{id:'12345678901234'}},'interrupted']] as const) {
    const calls:string[] = [], out:Record<string,unknown>[] = [];
    const responses = [active,reply(page),JSON.stringify(failure)];
    const success = await attend({mode:'follow',target,interval:1,signal:new AbortController().signal,
      emit:e=>out.push(e),cli:async args=>{calls.push(args[1]);return responses.shift() ?? '';}});
    assert.equal(success,false);
    assert.equal(out.at(-1)?.outcome,outcome);
    assert.equal(out.at(-2)?.state,'follow-stopped');
    assert.deepEqual(calls,['+meeting-list-active','+meeting-events','+meeting-events']);
  }
});

test('follow: cancellation during discovery discards the pending result; reject storage and cloud', async () => {
  const ctrl = new AbortController();
  const commands:string[] = [];
  const opts = {mode:'follow' as const,target,signal:ctrl.signal,emit:()=>{},cli:async (args:string[])=>{
    commands.push(args[1]);ctrl.abort();return active;
  }};
  await assert.rejects(attend({...opts,model:async()=>''}),/stay local/);
  await assert.rejects(attend({...opts,save:()=>{}}),/stay local/);
  assert.equal(await attend(opts),false);
  assert.deepEqual(commands,['+meeting-list-active']);
});

test('follow: silent or history-only polls stop cleanly but never claim successful caption capture', async()=>{
  for (const trial of [true,false]) {
    const out:Record<string,unknown>[] = [];
    const ctrl = new AbortController();
    const probe = trial ? trialProbe(e=>out.push(e),undefined,'follow') : undefined;
    const events = [{event_type:'transcript_received',event_id:'past',payload:{transcript_received_items:[
      {sentence_id:'old',start_time_ms:sinceMs-1,text:'private-history'},
    ]}}];
    const ok = await attend({mode:'follow',target,sinceMs,signal:ctrl.signal,interval:1,
      cli:async args=>args[1]==='+meeting-list-active' ? active : reply({...page,events}),
      emit:e=>{
        if (probe) probe.emit(e); else out.push(e);
        if (e.state==='events-readable') ctrl.abort();
      }});
    assert.equal(ok,false);
    assert.doesNotMatch(JSON.stringify(out),/private-history/);
    if (trial) assert.deepEqual(out.at(-1)?.failures,['no-new-captions']);
    else {
      assert.equal(out.at(-2)?.reason,'no-new-captions');
      assert.equal(out.at(-1)?.count,0);
      assert.equal(out.at(-1)?.outcome,'stopped');
    }
  }
});
