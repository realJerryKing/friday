import test from 'node:test';
import assert from 'node:assert/strict';
import { trialReport } from '../src/trial.ts';
import { attend } from '../src/attend.ts';

test('trial reports only counters; empty or stale minutes cannot pass', () => {
  const out:unknown[] = [];
  const report = trialReport(e => out.push(e));
  const ref = {segment:'private-id',revision:1};
  report({kind:'state',state:'events-readable',id:'private-key'});
  report({kind:'state',state:'left',id:'private-key'});
  const end = {kind:'end',saved:false,outcome:'stopped',minutes:{sections:[{discussion:[{text:'private-text',evidence:ref}]}]}};
  assert.equal(report(end),false);
  report({kind:'upsert',row:{...ref,speaker:'private-name',text:'private-text'}});
  assert.equal(report(end),false);
  report({kind:'answer',text:'private-answer',evidence:[ref]});
  assert.equal(report(end),false);
  const complete = {...end,summary:{text:'private-summary', evidence:[ref]}};
  assert.equal(report(complete),true);
  report({kind:'upsert',row:{...ref,revision:2}});
  assert.equal(report(complete),false);
  assert.equal(report({...complete,minutes:{sections:[{discussion:[{evidence:{...ref,revision:2}}]}]}}),false);
  assert.doesNotMatch(JSON.stringify(out),/private-/);
});

test('synthetic attendance checks actual Q&A, latest five summary and all minutes without printing content', async () => {
  const out:Record<string, unknown>[] = [];
  const report = trialReport(e => out.push(e));
  const stop = new AbortController();
  const meeting = {id:'9000000000000000001', start_time:'1800000000'};
  const items = Array.from({length:7}, (_,i) => ({sentence_id:`private-${i}`, text:`private-text-${i}`,
    speaker:{user_name:'private-name'}, start_time_ms:1800000000000+i}));
  const events = [{event_type:'transcript_received',event_id:'private-event',payload:{transcript_received_items:items}}];
  const commands:string[] = [];
  const result = await attend({target:'012345678',signal:stop.signal, question:()=> '刚刚讨论了什么？',
    emit:e=>{ report(e); if (e.kind==='answer') stop.abort(); },
    cli:async ([,cmd])=>{
      commands.push(cmd);
      if (commands.length>3) throw new Error('unexpected command');
      const data = cmd==='+meeting-join' ? {meeting} : cmd==='+meeting-events' ? {meeting,events,has_more:false} : {};
      return JSON.stringify({ok:true,identity:'bot',data});
    }});
  assert.equal(result,true);
  assert.deepEqual(commands,['+meeting-join','+meeting-events','+meeting-leave']);
  assert.deepEqual(out.at(-1),{kind:'trial',readable:true,left:true,captions:7,answerReferences:5,
    summaryReferences:5,minuteReferences:7,passed:true});
  assert.doesNotMatch(JSON.stringify(out),/private-|9000000000000000001|012345678/);
});
