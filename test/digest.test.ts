import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { replay } from '../src/meeting.ts';
import { digest, localQuery, minutes } from '../src/runtime.ts';
import { attend } from '../src/attend.ts';
import { companion } from '../src/companion.ts';

const speech = (atMs:number, text:string, revision=1) => ({type:'speech', atMs, speaker:'甲', text,
  id:`event-${atMs}-${revision}`, segment:`s${atMs}`, revision});

test('whole discussion: choose six chronological quotes using only latest visible versions',()=>{
  const rows = ['我来做旧版。','嗯','谁来测试？','收到','我来整理报告。','谢谢',
    '现有接口尚未验证。','好','建议由乙负责','明白','还有问题吗？','好的'].map((text,i)=>speech(i,text));
  const view = replay({title:'演练',agenda:['议题'],events:[...rows.toReversed(),speech(0,'前提是测试通过。',2)]}).shared;
  const result = digest(view);
  assert.deepEqual(result.highlights.map(h=>h.evidence.atMs),[0,2,4,6,8,10]);
  assert.equal(result.highlights[0].evidence.revision,2);
  assert.equal(result.throughMs,11);
  assert.equal(result.count,12);
  assert.deepEqual(result.counts,{statement:7,question:2,actionCandidate:1,constraintCandidate:2});
  assert.doesNotMatch(JSON.stringify(result),/旧版|event-/);
  const {discussion,actionCandidates,openQuestions} = minutes(view).sections[0];
  assert.equal(actionCandidates.length,result.counts.actionCandidate);
  assert.equal(openQuestions.length,result.counts.question);
  for (const h of result.highlights) {
    const source = discussion.find(d=>d.evidence.segment===h.evidence.segment)!;
    assert.equal(h.text,source.text);
    assert.equal(h.speaker,source.speaker);
    assert.deepEqual(h.evidence,source.evidence);
  }
  assert.equal(digest({...view,rows:[]}).highlights.length,0);
});

test('negation and hypothetical requests are not counted as action candidates',()=>{
  const events = ['不是我来整理。','我不会提交。','如果由甲负责，我来协助。','暂不由乙负责。','我会议结束后再看。']
    .map((text,i)=>speech(i,text));
  const view = replay({title:'演练',agenda:['甲'],events}).shared;
  assert.equal(digest(view).counts.actionCandidate,0);
  assert.deepEqual(minutes(view).sections[0].actionCandidates,[]);
});

test('source context respects gaps, topic boundaries and missing or superseded versions',()=>{
  const view = replay({title:'演练',agenda:['甲','乙'],events:[speech(0,'前文'),
    {type:'pause',atMs:1,id:'pause'},speech(2,'暂停区间'),{type:'resume',atMs:3,id:'resume'},
    speech(3,'旧值'),speech(3,'更正',2),{type:'topic',topic:2,id:'next',atMs:4},speech(4,'另一个议题')]}).shared;
  const result = localQuery(view,'/source 〔s3 v1〕');
  assert.equal(result.kind,'source-context');
  assert.equal('reason' in result && result.reason,'revision-mismatch');
  assert.deepEqual('evidence' in result && result.evidence,[{segment:'s3',revision:2,atMs:3}]);
  assert.doesNotMatch(JSON.stringify(result),/旧值|前文|暂停区间|另一个议题/);
  for (const input of ['/source','/source s2','/source 〔s5 v1〕']) {
    const missing = localQuery(view,input);
    assert.equal('reason' in missing && missing.reason,'no-evidence');
  }
});

for (const [provider,id] of [['zoom','z1'],['tencent','a']]) {
  test(`${provider}: inspect an obsolete citation and recover the corrected question context`,()=>{
    const run = spawnSync(process.execPath,['src/live.ts','companion',provider,'--demo','--interactive'],{
      input:`/track\n/digest\n/source 〔${id} v1〕\n/source ${id}\n/stop\n`,encoding:'utf8',timeout:5000});
    assert.equal(run.status,0,run.stderr);
    const [tracking,summary,mismatch,current,stop,end] = run.stdout.trim().split('\n').map(s=>JSON.parse(s)).slice(-6);
    assert.deepEqual(tracking,{kind:'tracking',...end.tracking,warnings:[]});
    assert.match(tracking.openQuestions[0].text,/谁来整理/);
    assert.deepEqual(summary,{kind:'digest',...end.digest});
    assert.deepEqual(summary.highlights.map((h:any)=>h.evidence),end.summary.evidence);
    assert.equal(mismatch.reason,'revision-mismatch');
    assert.equal(current.reason,'current');
    assert.deepEqual(current.focus,mismatch.focus);
    assert.match(current.text,/周二.*\n.*谁来整理/);
    assert.doesNotMatch(JSON.stringify([summary,mismatch,current,end]),/周一/);
    assert.equal(stop.state,'follow-stopped');
  });
}

test('follow digest remembers read interruptions even after recovery and access loss',async()=>{
  const target='123456789', id='9000000000000000001', sinceMs=1800000000000;
  const outputs:Record<string,any>[] = [];
  let ask!:(line:string)=>void;
  const replies = [{meetings:[{meeting_no:target,meeting_id:id}]},{ok:false,error:'ETIMEDOUT'},
    {meeting:{id},warnings:['private-warning'],has_more:false,events:[{event_type:'transcript_received',event_id:'evt',
      payload:{transcript_received_items:[{sentence_id:'s',start_time_ms:sinceMs,text:'检查恢复状态。'}]}}]},
    {code:120003}];
  const ok = await attend({mode:'follow',target,sinceMs,interval:1,signal:new AbortController().signal,
    questions:handler=>{ask=handler;return ()=>{};},emit:e=>outputs.push(e),cli:async args=>{
      assert.equal(args[3],'user');
      if (replies.length===1) {ask('/digest');ask('/source s');}
      return JSON.stringify(replies.shift());
    }});
  assert.equal(ok,false);
  const summary = outputs.find(e=>e.kind==='digest')!;
  assert.deepEqual(summary.warnings,['read-retry','platform-warning']);
  assert.deepEqual(outputs.at(-1)?.digest.warnings,[...summary.warnings,'not-in-meeting']);
  assert.equal(outputs.find(e=>e.kind==='source-context')?.focus.segment,'s');
  assert.doesNotMatch(JSON.stringify(outputs),/private-warning/);
});

test('orphan correction and premature EOF both survive in the last digest',async()=>{
  const lines = readFileSync('examples/zoom.ndjson','utf8').trim().split('\n');
  const out:Record<string,any>[] = [];
  const ok = await companion({provider:'zoom',meetingId:'demo',streamId:'demo-stream',sinceMs:1800000000000,
    demo:false,trial:false,signal:new AbortController().signal,watch:'/digest',
    input:(async function*(){yield lines[2];})(),write:event=>out.push(event)});
  assert.equal(ok,false);
  assert.deepEqual(out.find(e=>e.kind==='digest')?.warnings,['missing-original']);
  assert.deepEqual(out.at(-1)?.digest.warnings,['missing-original','interrupted']);
});
