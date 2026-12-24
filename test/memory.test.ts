import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/meeting.ts';
import { Memory } from '../src/memory.ts';

function meeting(text: string, revision = 1) {
  return replay({ title: 'Friday 合成会议', agenda: ['计划'], events: [
    { type: 'speech', id: 's', segment: 'a', atMs: 1, speaker: '甲', text, revision },
    { type: 'mark', id: '私人标记', segment: 'a', atMs: 2 },
    { type: 'pause', id: 'p', atMs: 3 },
  ] });
}

test('Friday stores only shared fields, including nested rows and gaps', t => {
  const memory = new Memory(':memory:');
  t.after(() => memory.close());
  const { shared, marks } = meeting('讨论发布方案');
  const annotated = { ...shared, marks, rows: shared.rows.map(row => ({ ...row, marks })),
    gaps: shared.gaps.map(gap => ({ ...gap, marks })) };
  memory.save('a', annotated);
  assert.deepEqual(memory.load('a'), shared);
  assert.deepEqual(memory.search('a', '论发布'), shared.rows);
  assert.deepEqual(memory.search('a', '私人标记'), []);
  assert.throws(() => memory.save('a', { ...shared, rows: marks } as unknown as typeof shared));
  assert.deepEqual(memory.load('a'), shared);
});

test('Friday replaces a meeting atomically and scopes search and deletion by id', t => {
  const memory = new Memory(':memory:');
  t.after(() => memory.close());
  const old = meeting('旧版本').shared;
  const next = meeting('新版本', 2).shared;
  const id = "a' OR 1=1 --";
  memory.save(id, old);
  memory.save('b', old);
  memory.save(id, next);
  assert.deepEqual(memory.search(id, '旧版本'), []);
  assert.deepEqual(memory.search(id, '新版'), next.rows);
  assert.deepEqual(memory.search('b', '新版本'), []);
  memory.remove(id);
  assert.equal(memory.load(id), undefined);
  assert.deepEqual(memory.search(id, '新版本'), []);
  assert.deepEqual(memory.load('b'), old);
});
