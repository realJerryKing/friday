import assert from 'node:assert/strict';
import test from 'node:test';
import { parseGrounded } from '../src/grounding.ts';

const claim = { text: '甲说："版本: 1.2"，仍需复核。', refs: [3, 1] };

test('accepts one to six claims, preserving order and trimming prose only', () => {
  const six = Array(6).fill(claim);
  assert.deepEqual(parseGrounded(JSON.stringify(six, null, 2), 3), six);
  assert.deepEqual(parseGrounded(JSON.stringify([{ refs: [3, 1], text: ` ${claim.text} ` }]), 3), [claim]);
  const full = [{ text: '📌'.repeat(240), refs: [1] }];
  assert.deepEqual(parseGrounded(JSON.stringify(full), 1), full);
});

test('rejects non-JSON, ambiguous keys, invalid shapes and oversized responses atomically', () => {
  const valid = JSON.stringify([claim]);
  for (const raw of ['', 'null', '{}', '[]', '```json\n' + valid + '\n```', valid + '说明', ' '.repeat(8192) + valid,
    '[{"text":"旧","te\\u0078t":"新","refs":[1]}]', JSON.stringify(Array(7).fill(claim))]) {
    assert.equal(parseGrounded(raw, 3), null);
  }
  for (const item of [null, [], 1, { text: '缺引用' }, { refs: [2] }, { ...claim, extra: true }]) {
    assert.equal(parseGrounded(JSON.stringify([claim, item]), 3), null);
  }
});

test('rejects unsafe or empty text after decoding JSON escapes', () => {
  for (const text of [false, '', ' 　', '长'.repeat(241), '〔s v1〕', '〔', '〕', '伪\n造', '\t开头', '甲\x1b[2J',
    '甲\x85', '甲\u2028乙', '甲\u2029乙', '甲\u202e乙', '\u200b', '\ud800']) {
    assert.equal(parseGrounded(JSON.stringify([{ text, refs: [1] }]), 1), null);
  }
});

test('requires unique one-based integer references into the supplied snapshot', () => {
  for (const refs of [null, 1, [], [0], [-1], [4], [1, 1], [true], ['1'], [1.2], [[1]], [1, null]]) {
    assert.equal(parseGrounded(JSON.stringify([claim, { ...claim, refs }]), 3), null);
  }
  assert.equal(parseGrounded('[{"text":"甲","refs":[1.0000000000000001]}]', 1), null);
  for (const count of [0, -1, 3.5, NaN, Infinity, 2 ** 53]) assert.equal(parseGrounded(JSON.stringify([claim]), count), null);
});
