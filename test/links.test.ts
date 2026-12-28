import assert from 'node:assert/strict';
import test from 'node:test';
import { links } from '../src/links.ts';
import { replay } from '../src/meeting.ts';

const ref = (atMs: number, revision = 1) => ({ segment: `s${atMs}`, revision, atMs });
const say = (atMs: number, text: string, revision = 1) => ({ ...ref(atMs, revision), type: 'speech',
  id: `${atMs}-${revision}`, speaker: '甲', text });
const view = (events: unknown[]) => replay({ title: '模拟', agenda: ['甲', '乙'], events }).shared;

test('indirect explanations can answer a question without hiding a direct follow-up',()=>{
  const rows=['答辩需要展示什么','答辩可以修改代码，解释为什么选择边界条件。',
    '我会演示如何运行测试','同时说明 是否通过检查','请解释为什么选择这个条件',
    '我会解释为什么选它，谁负责测试','说明如何复现？','我不明白为什么失败'];
  const found=links(view(rows.map((text,i)=>say(i,text))));
  assert.deepEqual(found.map(item=>item.question.atMs),[0,4,5,6,7]);
  assert.deepEqual(found[0].response,ref(1));
});

test('links cite the first strictly later matching statement, never another question', () => {
  const { rows, gaps } = view([say(0, 'API 正常。'), say(1, 'API 什么时候上线？'),
    { ...say(1, 'API 已通过测试。'), segment: 'parallel', id: 'parallel' },
    say(2, 'Who owns the API'), say(3, 'Rapid changes.'), say(5, 'API 改期。'), say(4, 'api 由乙负责。')]);
  assert.deepEqual(links({ rows, gaps }), [1, 2].map(t => ({ question: ref(t), response: ref(4), terms: ['api'] })));
});

test('links ignore generic words, recover Chinese terms and only use the latest visible text', () => {
  const result = links(view([say(1, '我们今天确认这个问题吗？'), say(2, '这个问题我们今天确认。'),
    say(3, 'Can we discuss the issue?'), say(4, 'We can discuss the issue.'), say(5, '预算多少？'),
    say(6, '预算三万。'), say(7, '芯片还在测试。'), say(5, '芯片谁负责', 2), say(7, '芯片由乙负责。', 2),
    say(8, '预算呢？'), say(8, '散会。', 2)]));
  assert.deepEqual(result, [{ question: ref(1), terms: [] }, { question: ref(3), terms: [] },
    { question: ref(5, 2), response: ref(7, 2), terms: ['芯片'] }]);
});

test('an intervening topic or pause ends a chain even on returning to the same topic', () => {
  const result = links(view([say(1, '预算是多少？'), { type: 'topic', topic: 2, atMs: 2, id: 'a' },
    say(3, '预算三万。'), { type: 'topic', topic: 1, atMs: 4, id: 'b' }, say(5, '预算两万。'),
    say(6, '采购周期多久？'), { type: 'pause', atMs: 7, id: 'p' }, say(8, '采购周期三天。'),
    { type: 'resume', atMs: 9, id: 'r' }, say(9, '采购周期两天。'), say(10, '预算呢？'), say(11, '预算一万。')]));
  assert.deepEqual(result, [{ question: ref(1), terms: [] }, { question: ref(6), terms: [] },
    { question: ref(10), response: ref(11), terms: ['预算'] }]);
});

test('keep only the last eight questions in speech order, with bounded distinct shared terms', () => {
  assert.deepEqual(links({ rows: [], gaps: [] }), []);
  const tokens = 'alpha alpha bravo charlie delta echo';
  const result = links(view([...Array.from({ length: 1000 }, (_, i) => say(1000 - i, `${tokens}?`)), say(1001, tokens)]));
  assert.deepEqual(result.map(item => item.question.atMs), [993, 994, 995, 996, 997, 998, 999, 1000]);
  assert.deepEqual(result[0].terms, ['alpha', 'bravo', 'charlie', 'delta']);
});
