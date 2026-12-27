import assert from 'node:assert/strict';
import test from 'node:test';
import { links } from '../src/links.ts';
import { replay } from '../src/meeting.ts';

function analyze(...texts: string[]) {
  const events = texts.map((text, atMs) => ({ type: 'speech', id: `e${atMs}`, segment: `s${atMs}`,
    revision: 1, speaker: '甲', atMs, text }));
  return links(replay({ title: '模拟', agenda: ['交付'], events }).shared);
}

test('embedded questions, unresolved dates and free choices are statements', () => {
  for (const text of ['我知道怎么做', '我们已经知道该如何处理。', '什么时候交付还没确定',
    '芯片何时交付，目前尚未确定。', '谁都可以', '谁都可以负责。', '什么时候都行']) {
    assert.deepEqual(analyze(text), [], text);
  }
});

test('keep explicit questions, bare ASR questions and separate follow-ups', () => {
  for (const text of ['谁都可以吗', '什么时候交付还没确定？', '请问谁负责', '你知道怎么做',
    '什么时候交付', '谁可以负责', '为什么还没确定', '为什么都可以', '我知道怎么做，但谁来验收',
    '谁都可以，预算是多少', 'Who owns the API']) {
    assert.equal(analyze(text).length, 1, text);
  }
});

test('a statement can still be linked to an earlier question', () => {
  const result = analyze('API 什么时候交付', 'API 什么时候交付还没确定。');
  assert.equal(result.length, 1);
  assert.equal(result[0].response?.segment, 's1');
});
