import test from 'node:test';
import assert from 'node:assert/strict';
import { zoomCaptions } from '../src/zoom.ts';
import { discussion } from '../src/discussion.ts';

const start = 1800000000000;
const base = {productType:'meeting',meetingId:'private-meeting',streamId:'private-stream',type:'transcript',
  userId:12345678,userName:'甲',sentenceId:0,attribute:1,language:4,startTime:start+100,endTime:start+800,
  timestamp:start+900,text:'周一评审'};
const decoder = () => zoomCaptions(base.meetingId,base.streamId,start);

test('Zoom RTMS: two speakers share sentence 0, correction changes only its own cited text', async () => {
  const stream = decoder();
  const core = discussion('Friday');
  const second = {...base,userId:2,userName:'乙',text:'测试后决定',startTime:start+200};
  const update = {...base,attribute:2,userName:undefined,text:'周二评审',startTime:start+110,timestamp:start+850};
  for (const packet of [base,second,update,base,update]) {
    const value = stream.read(packet);
    if (!value) continue;
    if (packet===update) assert.equal(value.source.startMs,110);
    core.accept(value.speech);
  }
  const answer = await core.query('评审');
  const {report,view} = await core.finish();
  assert.deepEqual(view.rows.map(r=>[r.speaker,r.text,r.atMs,r.revision]),[['甲','周二评审',100,2],['乙','测试后决定',200,1]]);
  assert.deepEqual(answer.evidence,[{segment:'z1',revision:2,atMs:100}]);
  assert.equal(report.count,2);
  assert.deepEqual(report.minutes.sections[0].discussion[0].evidence,answer.evidence[0]);
  assert.equal(report.summary.evidence.length,2);
  assert.doesNotMatch(JSON.stringify({answer,report,view}),/周一|private-|12345678/);
});

test('Zoom RTMS: recover an orphan, handle missing new sentence IDs and stop without accepting late packets', () => {
  const stream = decoder();
  assert.equal(stream.read({...base,startTime:start-1}),undefined);
  const orphan = stream.read({...base,attribute:2,userName:null})!;
  assert.equal(orphan.recovered,true);
  assert.equal(orphan.speech.speaker,'未知发言人');
  const anonymous = {...base,sentenceId:null};
  assert.equal(stream.read(anonymous)?.speech.segment,'z2');
  assert.equal(stream.read(anonymous),undefined);
  stream.close(); stream.close();
  assert.throws(()=>stream.read(base),/closed/);
});

test('Zoom RTMS: refuse mixed streams, malformed replacements and non-transcript messages', () => {
  const stream = decoder();
  for (const bad of [{meetingId:'other'},{streamId:'other'},{productType:'phone'},{type:'chat'},
    {attribute:2,sentenceId:null},{attribute:3},{endTime:start},{userId:1e20},{text:'\n'}]) {
    assert.throws(()=>stream.read({...base,...bad}),/RTMS/);
  }
  assert.equal(stream.read({...base,text:'/stop'})?.speech.type,'speech');
});
