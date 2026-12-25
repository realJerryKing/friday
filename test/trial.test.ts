import test from 'node:test';
import assert from 'node:assert/strict';
import { trialProbe, trialReport } from '../src/trial.ts';
import { attend } from '../src/attend.ts';

const digestOf = (refs:{segment:string;revision:number;atMs:number}[]) => ({count:refs.length,
  highlights:refs.map(evidence=>({fromMs:evidence.atMs,throughMs:evidence.atMs,count:1,evidence,text:'private-digest'}))});

test('trial reports fixed failure codes without leaking failed references or unknown outcomes',()=>{
  const out:Record<string,unknown>[] = [];
  const report = trialReport(e=>out.push(e),'follow');
  const end = {kind:'end',outcome:'stopped',saved:false};
  report({...end,outcome:'private-reason'});
  assert.deepEqual(out.at(-1)?.failures,['events-unavailable','stop-unconfirmed','unexpected-end']);
  report({kind:'state',state:'events-readable'});
  report({kind:'state',state:'follow-stopped'});
  const row = {segment:'private-id',revision:2,atMs:55};
  report({kind:'upsert',row});
  assert.equal(out.at(-1)?.kind,'first-caption');
  report(end);
  assert.deepEqual(out.at(-1)?.failures,['answer-missing','summary-mismatch','digest-mismatch','minutes-mismatch']);
  report({kind:'answer',evidence:[{...row,revision:1}]});
  report({...end,saved:true,summary:{evidence:[row]},digest:digestOf([row]),minutes:{sections:[{discussion:[{evidence:row}]}]}});
  assert.deepEqual(out.at(-1)?.failures,['storage-unconfirmed','answer-mismatch']);
  assert.doesNotMatch(JSON.stringify(out),/private-/);
});

test('trial reports only counters; empty or stale minutes cannot pass', () => {
  const out:unknown[] = [];
  const report = trialReport(e => out.push(e));
  const ref = {segment:'private-id',revision:1,atMs:0};
  report({kind:'state',state:'events-readable',id:'private-key'});
  report({kind:'state',state:'left',id:'private-key'});
  const end = {kind:'end',saved:false,outcome:'stopped',minutes:{sections:[{discussion:[{text:'private-text',evidence:ref}]}]}};
  assert.equal(report(end),false);
  report({kind:'upsert',row:{...ref,speaker:'private-name',text:'private-text'}});
  assert.equal(report(end),false);
  report({kind:'answer',text:'private-answer',evidence:[ref]});
  assert.equal(report(end),false);
  const complete = {...end,summary:{text:'private-summary', evidence:[ref]},digest:digestOf([ref])};
  assert.equal(report(complete),true);
  assert.equal(report({...complete,minutes:{sections:[{discussion:[{evidence:ref},{evidence:ref}]}]}}),false);
  report({kind:'answer',evidence:[ref,{...ref,revision:0}]});
  assert.equal(report(complete),false);
  report({kind:'answer',evidence:[ref]});
  report({kind:'upsert',row:{...ref,revision:2}});
  assert.equal(report(complete),false);
  assert.equal(report({...complete,minutes:{sections:[{discussion:[{evidence:{...ref,revision:2}}]}]}}),false);
  assert.doesNotMatch(JSON.stringify(out),/private-/);
});

test('trial checks both recaps against the five most recent final versions, not just counts', () => {
  const report = trialReport(()=>{});
  const refs = Array.from({length:6},(_,i)=>({segment:`s${i}`,revision:1,atMs:i*10}));
  report({kind:'state',state:'events-readable'});
  for (const row of refs.toReversed()) report({kind:'upsert',row});
  const evidence = refs.slice(-5);
  report({kind:'answer',evidence});
  report({kind:'state',state:'left'});
  const end = {kind:'end',saved:false,outcome:'stopped',summary:{evidence},digest:digestOf(refs),
    minutes:{sections:[{discussion:refs.map(evidence=>({evidence}))}]}};
  assert.equal(report(end),true);
  for (const digest of [undefined,digestOf(evidence),digestOf(refs.toReversed()),
    digestOf(refs.with(0,{...refs[0],revision:2})),digestOf(refs.with(0,refs[1]))]) {
    assert.equal(report({...end,digest}),false);
  }
  for (const invalid of [refs.slice(0,5),evidence.toReversed(),[...evidence.slice(0,4),{...refs[5],atMs:51}]]) {
    assert.equal(report({...end,summary:{evidence:invalid}}),false);
  }
  const corrected = {...refs[5],revision:2};
  report({kind:'upsert',row:corrected});
  const updated = refs.with(5,corrected);
  const fixedEnd = {...end,summary:{evidence:updated.slice(-5)},digest:digestOf(updated),
    minutes:{sections:[{discussion:updated.map(evidence=>({evidence}))}]}};
  assert.equal(report(fixedEnd),false);
  report({kind:'answer',evidence:updated.slice(-5)});
  assert.equal(report(fixedEnd),true);
});

test('trial waits for late speech, ignores duplicate deliveries and refreshes corrected answers before leaving', async () => {
  const out:Record<string,unknown>[] = [];
  let now = 0;
  const probe = trialProbe(e=>out.push(e),()=>now);
  const ctrl = new AbortController();
  const meeting = {id:'9000000000000000001',start_time:'1800000000'};
  const speech = (version:number) => ({event_type:'transcript_received',event_id:`e${version}`,
    payload:{transcript_received_items:[{sentence_id:'private-id',text:`private-${version}`,start_time_ms:1800000000010}]}});
  const pages = [[],[],[speech(1)],[speech(1)],[speech(2)]];
  const calls:string[] = [];
  const answerTimes:number[] = [];
  const result = await attend({target:'012345678',signal:ctrl.signal,interval:1,question:probe.question,
    emit:e=>{
      probe.emit(e);
      if (e.kind==='answer') {answerTimes.push(now); if (now===75000) ctrl.abort();}
    },cli:async ([,cmd])=>{
      calls.push(cmd);
      if (cmd==='+meeting-join') return JSON.stringify({ok:true,data:{meeting}});
      if (cmd==='+meeting-leave') return JSON.stringify({ok:true});
      if (!pages.length) throw Error('unexpected poll');
      now = 80_000 - pages.length*5000;
      return JSON.stringify({ok:true,data:{meeting,events:pages.shift(),has_more:false}});
    }});
  assert.equal(result,true);
  assert.deepEqual(answerTimes,[65000,75000]);
  assert.deepEqual(calls,['+meeting-join',...Array(5).fill('+meeting-events'),'+meeting-leave']);
  assert.equal(out.at(-1)?.passed,true);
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
