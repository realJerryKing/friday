import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const example = 'examples/seminar.json';
function cli(...args: string[]) {
  return execFileSync(process.execPath, ['src/cli.ts', ...args], {
    encoding: 'utf8', stdio: 'pipe',
  });
}

test('默认 Markdown 隐藏私人标记，--private 追加标记', () => {
  const shared = cli('replay', example);
  assert.match(shared, /^# 工程能力如何验证 · 合成研讨会/);
  assert.match(shared, /## 1\. 简历初筛/);
  assert.doesNotMatch(shared, /私人标记|8000 ms/);
  const personal = cli('replay', example, '--private');
  assert.ok(personal.startsWith(shared));
  assert.match(personal, /## 私人标记 · 请勿分享\s+- 8000 ms → S1/);
});

test('JSON 仅在 --private 下返回私人标记', () => {
  const shared = JSON.parse(cli('replay', example, '--json'));
  assert.equal(shared.rows.length, 4);
  assert.ok(!('marks' in shared));
  const personal = JSON.parse(cli('replay', example, '--json', '--private'));
  assert.deepEqual(personal.shared, shared);
  assert.deepEqual(personal.marks, [{ id: 'b', atMs: 8000, type: 'mark', segment: 'S1' }]);
});

test('HTML 只允许共享视图，并包含议题和记录缺口', () => {
  const page = cli('replay', example, '--html');
  assert.match(page, /^<!doctype html>/);
  assert.match(page, /href="#topic-2"/);
  assert.match(page, /记录暂停：00:40 – 01:00/);
  assert.doesNotMatch(page, /私人标记|暂停时的内容|<script/i);
  for (const flag of ['--private','--json']) assert.throws(() => cli('replay', example, '--html', flag), {status:2, stdout:''});
});

test('参数错误和输入错误使用不同退出码，标准输出为空', () => {
  const usage = { status: 2, stdout: '', stderr: /Usage:/ };
  assert.throws(() => cli('replay'), usage);
  assert.throws(() => cli('replay', example, '--bad'), usage);
  assert.throws(() => cli('replay', 'AGENTS.md'), { status: 1, stdout: '', stderr: /Friday: Invalid JSON/ });
  assert.throws(() => cli('replay', 'package.json'), { status: 1, stdout: '', stderr: /Friday:/ });
});
