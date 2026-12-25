import test from 'node:test';
import assert from 'node:assert/strict';
import { attend } from '../src/attend.ts';
import { trialProbe } from '../src/trial.ts';

const target = '012345678', id = '9000000000000000001', sinceMs = 1800000000123;
const match = {meeting_no:target,meeting_id:id};
const reply = (data:unknown) => JSON.stringify({ok:true,identity:'user',data});
const active = reply({meetings:[{meeting_no:'987654321',meeting_id:'9000000000000000002'},match]});
const page = {meeting:{id,start_time:'1800000000'},events:[],has_more:false};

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
