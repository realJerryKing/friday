import test from 'node:test';
import assert from 'node:assert/strict';
import { tencentCaptions } from '../src/tencent.ts';
import { discussion } from '../src/discussion.ts';

const start = 1800000000000;
const part = (meeting_id:string, text:string) => ({meeting_info:{meeting_id,subject:'private-topic'},asr_content:[
  {sid:'old',speech_time:String(start-1),content:{text:'private-history'}},
  {sid:'a',speech_time:String(start+10),speaker:{nickname:'甲',userid:'private-id'},content:{text,translate:[{text:'private-translation'}]}},
]});
const push = (trace_id:string, text:string) => ({event:'meeting.asr-push',trace_id,payload:[part('demo',text)]});

test('Tencent contract: filter history, deduplicate retries, update cited answers and minutes', async () => {
  const read = tencentCaptions('demo',start);
  const core = discussion('Friday');
  const first = push('1','项目周一发布');
  for (const s of read(first)) core.accept(s);
  assert.deepEqual(read(push('2','项目周一发布')),[]);
  for (const s of read(push('3','项目周二发布'))) core.accept(s);
  assert.deepEqual(read(first),[]);
  const answer = await core.query('项目');
  const {report} = await core.finish();
  assert.deepEqual(answer.evidence,[{segment:'a',revision:2,atMs:10}]);
  assert.equal(report.minutes.sections[0].discussion.length,1);
  assert.deepEqual(report.minutes.sections[0].discussion[0].evidence,answer.evidence[0]);
  assert.match(JSON.stringify(answer),/项目周二发布/);
  assert.doesNotMatch(JSON.stringify({answer,report}),/private-|周一/);
});

test('Tencent contract: refuse mixed rooms, malformed batches and control messages atomically', () => {
  const read = tencentCaptions('demo',start);
  const valid = push('1','测试');
  assert.throws(()=>read({...valid,event:'stop'}));
  assert.throws(()=>read({...valid,payload:[...valid.payload,part('other','private-text')]}));
  assert.throws(()=>read(push('1','\n')));
  assert.equal(read(valid)[0].revision,1);
});
