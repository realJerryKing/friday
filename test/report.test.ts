import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/meeting.ts';
import { renderReport } from '../src/report.ts';

const speech = (text: string, atMs: number, revision = 1) => ({
  type: 'speech', id: `event-${atMs}-${revision}`, segment: `s${atMs}`, revision, atMs, speaker: '甲', text,
});

test('draft groups current shared evidence by topic and separates clues from decisions', () => {
  const { shared } = replay({ title: '例会', agenda: ['测试', '发布', '其他'], events: [
    speech('旧版本', 1), { type: 'mark', id: 'private', atMs: 2, segment: 's1' },
    { type: 'pause', id: 'p', atMs: 3 }, speech('暂停时谁负责？', 4), { type: 'resume', id: 'r', atMs: 5 },
    { type: 'topic', topic: 2, id: 't', atMs: 6 }, speech('我不同意发布。', 7),
    speech('谁来测试？', 1, 2), speech('我来跟进。', 61002), { type: 'pause', id: 'p2', atMs: 62000 },
  ] });
  const report = renderReport(shared, ['interrupted', 'interrupted']);
  assert.match(report, /会议纪要草稿/);
  assert.match(report, /1\. 测试.*甲：谁来测试？ 〔s1 v2〕.*2\. 发布.*01:01\.002.*3\. 其他.*暂无记录/s);
  assert.match(report, /不代表决定或承诺.*疑问.*谁来测试？.*分歧线索.*我不同意发布。.*待办候选.*我来跟进。 〔s61002 v1〕/s);
  assert.doesNotMatch(report, /旧版本|暂停时|private|event-/);
  assert.equal(report.match(/interrupted/g)?.length, 1);
  assert.match(report, /00:00\.003 – 00:00\.005.*01:02\.000 – 未恢复/s);
});

test('untrusted labels, quotes and source IDs cannot introduce markup or extra blocks', () => {
  const { shared } = replay({ title: '<img>', agenda: ['`标签`'], events: [
    { ...speech('我来确认！![图](https://example.com)\u2028## 伪标题', 1), speaker: '**甲**', segment: '[ID]\u202e' },
  ] });
  const report = renderReport(shared, []);
  assert.doesNotMatch(report, /<img>|`标签`|!\[|https:|\*\*甲|\[ID\]|[\u2028\u202e]|^## 伪标题/m);
  assert.match(report, /我来确认！/);
});

test('sampling and tracking disclose limits; an empty meeting invents no evidence', () => {
  const view = (n: number) => replay({ title: '模拟', agenda: ['讨论'], events:
    Array.from({ length: n }, (_, i) => speech(`第${i}项呢？`, i)) }).shared;
  assert.match(renderReport(view(8), []), /6\/8 条.*最近五条/s);
  const empty = renderReport(view(0), []);
  assert.match(empty, /0 条可见发言.*暂无记录/s);
  assert.doesNotMatch(empty, /〔/);
});
