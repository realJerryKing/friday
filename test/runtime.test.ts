import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/meeting.ts';
import { answer, brief, minutes } from '../src/runtime.ts';

const speech = { type: 'speech', speaker: '甲', revision: 1 };
const view = replay({ title: '不发送标题', agenda: ['其他', '进度'], events: [
  { ...speech, id: 'a', atMs: 1, segment: 's1', text: '无关内容' },
  { type: 'topic', id: 'b', atMs: 2, topic: 2 },
  { ...speech, id: 'c', atMs: 3, segment: 's2', text: '旧版' },
  { ...speech, id: 'd', atMs: 3, segment: 's2', revision: 2, text: '测试通过才发布' },
] }).shared;

test('extracts current evidence and sends only relevant fields to the model', async () => {
  assert.equal((await brief(view)).text, '〔s2 v2〕甲：测试通过才发布');
  const result = await brief(view, { budget: 400, model: async (prompt, limit) => {
    assert.match(prompt, /测试通过才发布/);
    assert.doesNotMatch(prompt, /无关内容|旧版|甲|标题/);
    assert.ok(limit > 0 && limit + Buffer.byteLength(prompt) <= 400);
    return '有条件发布〔s2 v2〕';
  } });
  assert.equal(result.source, 'model');
});

test('skips unavailable work and never exposes provider errors', async () => {
  let calls = 0;
  const model = async () => { calls++; throw Error('secret'); };
  assert.equal((await brief(view, { model, budget: 1 })).reason, 'budget');
  assert.equal((await brief(view, { model, signal: AbortSignal.abort() })).reason, 'cancelled');
  assert.equal((await brief({ ...view, rows: [] }, { model })).reason, 'empty');
  assert.equal(calls, 0);
  assert.deepEqual(await brief(view, { model }), { ...await brief(view), reason: 'model-error' });
});

test('cancellation and deadline return locally even if the provider ignores abort', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const reason of ['cancelled', 'timeout']) {
    const controller = new AbortController();
    let provider: AbortSignal | undefined;
    const pending = brief(view, { signal: controller.signal, model: (_, __, signal) => {
      provider = signal;
      return new Promise<string>(() => {});
    } });
    if (reason === 'cancelled') controller.abort();
    else t.mock.timers.tick(8000);
    assert.deepEqual(await pending, { ...await brief(view), reason });
    assert.ok(provider?.aborted);
  }
});

test('answers cite evidence and never call model without a match', async () => {
  let calls=0;
  const result=await answer(view,'发布',{model:async(prompt,limit)=>{calls++;assert.match(prompt,/测试通过才发布/);assert.ok(limit>0);return '需要验证〔s2 v2〕';}});
  assert.equal(result.source,'model');
  assert.deepEqual(result.evidence,[{segment:'s2',revision:2,atMs:3}]);
  const empty=await answer(view,'完全不同',{model:async()=>{calls++;return 'wrong';}});
  assert.equal(empty.reason,'no-evidence');assert.equal(calls,1);
});

test('minutes keep evidence and do not invent decisions',()=>{
  const result=minutes(view);
  assert.deepEqual(result.sections[1].agreements,[]);
  assert.deepEqual(result.sections[1].discussion[0].evidence,{segment:'s2',revision:2,atMs:3});
});

test('Chinese questions match subject words, not conversational fillers or unrelated conditions', async () => {
  const question = '刚才提到的发布条件是什么？';
  const local = await answer(view, question);
  assert.equal(local.text, '〔s2 v2〕甲：测试通过才发布');
  assert.deepEqual(local.evidence, [{ segment: 's2', revision: 2, atMs: 3 }]);
  let calls = 0;
  const model = async () => { calls++; return 'wrong'; };
  assert.deepEqual(await answer(view, question, { model, budget: 1 }), { ...local, reason: 'budget' });
  const other = { ...view, rows: [{ ...view.rows[0], text: '刚才讨论了天气条件' }] };
  assert.equal((await answer(other, question, { model })).reason, 'no-evidence');
  assert.equal((await answer(view, '刚刚讨论了什么预算？', { model })).reason, 'no-evidence');
  assert.equal(calls, 0);
});

test('topic-free recap returns only the five latest visible rows in time order', async () => {
  const rows = Array.from({ length: 7 }, (_, atMs) => ({ ...view.rows[0], atMs, segment: `s${atMs}` }));
  const result = await answer({ ...view, rows }, '刚刚讨论了什么？');
  assert.deepEqual(result.evidence.map(e => e.atMs), [2, 3, 4, 5, 6]);
  assert.equal((await answer({ ...view, rows: [] }, '刚刚讨论了什么')).reason, 'no-evidence');
});

test('minutes quote questions and action candidates without promoting guesses to commitments', () => {
  const rows = ['我来整理吗？', '我可能会负责整理', '建议由甲负责', '我来整理测试报告。', '明天发布吗']
    .map((text, atMs) => ({ ...view.rows[1], text, atMs, segment: `s${atMs}` }));
  const [other, section] = minutes({ ...view, rows }).sections;
  assert.deepEqual(other.actionCandidates, []);
  assert.deepEqual(section.openQuestions, [section.discussion[0], section.discussion[4]]);
  assert.deepEqual(section.actionCandidates, [{ text: rows[3].text, speaker: '甲',
    evidence: { segment: 's3', revision: 2, atMs: 3 } }]);
  assert.deepEqual(section.agreements, []);
});
