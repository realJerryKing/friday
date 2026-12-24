import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replay, markdown } from '../src/meeting.ts';

const demo = JSON.parse(readFileSync(new URL('../examples/seminar.json', import.meta.url), 'utf8'));
const run = (...events: unknown[]) => replay({ title: '测试', agenda: ['一', '二'], events });
const speech = (id: string, atMs: number, revision = 1) => ({
  id, type: 'speech', atMs, segment: id, revision, speaker: '甲', text: 'Friday，下一题',
});

test('late speech, revisions, gaps and returns use occurrence time', () => {
  const { shared, marks } = replay(demo);
  assert.deepEqual(shared.rows.map(r => [r.segment, r.topic, r.revision]), [
    ['S1',1,2], ['S2',1,1], ['S3',2,1], ['S5',1,1],
  ]);
  assert.equal(marks[0].segment, 'S1');
  assert.equal(shared.currentTopic, 1);
  assert.match(markdown(shared), /暂无记录/);
  assert.doesNotMatch(markdown(shared), /初筛只看学历|暂停时的内容/);
});

test('private mark is absent from shared JSON and Markdown', () => {
  const a = speech('A', 1);
  const b = run(a, { type:'mark', id:'secret', atMs:2, segment:'A' });
  assert.deepEqual(b.shared, run(a).shared);
  assert.equal(markdown(b.shared), markdown(run(a).shared));
});

test('speech cannot control the meeting; retries and stale revisions ignored', () => {
  const a = speech('A', 1, 2);
  const { shared } = run(a, a, {...a, id:'B', revision:1, text:'old'});
  assert.deepEqual(shared.rows, [{...a,topic:1}]);
  assert.equal(shared.currentTopic, 1);
});

test('pause rejects late backfill and stop rejects later control', () => {
  const { shared } = run({type:'pause',id:'p',atMs:1}, speech('a',2),
    {type:'resume',id:'r',atMs:4}, speech('b',1), speech('c',4),
    {type:'stop',id:'s',atMs:5}, {type:'resume',id:'x',atMs:6}, speech('d',7));
  assert.deepEqual(shared.rows.map(r => r.id), ['c']);
  assert.equal(shared.status, 'stopped');
  assert.deepEqual(shared.gaps, [{start:1,end:4}]);
});

test('boundary speech uses new topic even when received first', () => {
  const { shared } = run(speech('a',5), {type:'topic',id:'t',atMs:5,topic:2});
  assert.equal(shared.rows[0].topic, 2);
});

test('invalid inputs fail closed', () => {
  assert.throws(() => run({type:'topic',id:'t',atMs:1,topic:3}), /outside/);
  assert.throws(() => run(speech('a',-1)), /time/);
  assert.throws(() => run(speech('a',5),{type:'pause',id:'p',atMs:1}), /order/);
  assert.throws(() => run({type:'exec',id:'x',atMs:0}), /Unknown/);
  assert.throws(() => run({type:'mark',id:'m',atMs:0,segment:'missing'}), /target/);
});

test('escape Markdown from transcripts', () => {
  const { shared } = run({...speech('a',1), text:'<img src=x> [link](x)'});
  assert.ok(markdown(shared).includes('\\<img src=x\\> \\[link\\]\\(x\\)'));
});

test('same-time pause excludes speech and its mark, even if pause arrives last', () => {
  const result = run(speech('a',10), {type:'mark',id:'m',atMs:10,segment:'a'},
    {type:'pause',id:'p',atMs:10}, {type:'resume',id:'r',atMs:20});
  assert.deepEqual(result.shared.rows, []);
  assert.deepEqual(result.marks, []);
});

test('existing pre-pause speech can be corrected while paused', () => {
  const a = speech('a',5);
  const {shared} = run(a, {type:'pause',id:'p',atMs:10}, {...a,id:'b',revision:2}, speech('c',6));
  assert.deepEqual(shared.rows.map(s => s.revision), [2]);
});

test('three hours of synthetic speech remain isolated between replays', () => {
  const events = Array.from({length:10801}, (_, i) => speech(String(i), i * 1000));
  assert.equal(run(...events).shared.rows.length, 10801);
  assert.equal(run().shared.rows.length, 0);
});
