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

test('trial rejects pre-trial speech even when the platform redelivers it as a new event', async () => {
  const sinceMs = 1800000000123;
  const requests:string[][] = [];
  const out:Record<string,unknown>[] = [];
  const stop = new AbortController();
  const meeting = {id:'9000000000000000001',start_time:'1800000000'};
  const result = await attend({target:'012345678',signal:stop.signal,sinceMs,interval:1,
    question:()=> '刚刚讨论了什么？',emit:e=>{
      out.push(e);
      if (e.kind==='answer' && requests.length===2) stop.abort();
    },cli:async args=>{
      if (args[1] === '+meeting-join') return JSON.stringify({ok:true,data:{meeting}});
      if (args[1] === '+meeting-leave') return JSON.stringify({ok:true});
      requests.push(args);
      if (requests.length>2) throw Error('unexpected request');
      const items = [{sentence_id:'past',text:'private-history',start_time_ms:sinceMs-1}];
      if (requests.length===2) items.push({sentence_id:'live',text:'本轮',start_time_ms:sinceMs});
      return JSON.stringify({ok:true,data:{meeting,has_more:false,page_token:'cursor',events:[{
        event_type:'transcript_received',event_id:`e${requests.length}`,payload:{transcript_received_items:items},
      }]}});
    }});
  assert.equal(result,true);
  assert.deepEqual(requests.map(args=>args.slice(args.indexOf('--start'))),[
    ['--start','1800000000'],['--start','1800000000','--page-token','cursor']]);
  assert.doesNotMatch(JSON.stringify(out),/private-history/);
  assert.deepEqual(out.filter(e=>e.kind==='answer').map(e=>e.evidence),[[],[{segment:'live',atMs:123,revision:1}]]);
  assert.equal(out.at(-1)?.count,1);
});
