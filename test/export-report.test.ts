import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { saveReport } from '../src/export-report.ts';

async function sandbox(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'friday-export-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('concurrent exports create separate private Markdown files', async t => {
  const dir = join(await sandbox(t), 'reports');
  const drafts = ['# 合成例会\n', '另一份草稿'];
  const paths = await Promise.all(drafts.map(text => saveReport(text, dir)));
  assert.notEqual(paths[0], paths[1]);
  for (const [i, path] of paths.entries()) {
    assert.ok(isAbsolute(path));
    assert.equal(dirname(path), dir);
    assert.equal(extname(path), '.md');
    assert.equal(await readFile(path, 'utf8'), drafts[i]);
    if (process.platform !== 'win32') {
      assert.equal((await stat(path)).mode & 0o077, 0);
      assert.equal((await stat(dir)).mode & 0o077, 0);
    }
  }
});

test('rejects a linked destination without writing through it', async t => {
  const root = await sandbox(t);
  const target = join(root, 'target');
  const link = join(root, 'linked');
  await mkdir(target);
  await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(saveReport('草稿', link), /symbolic link/);
  assert.deepEqual(await readdir(target), []);
});

test('a failed write removes only the partial export', async t => {
  const dir = await sandbox(t);
  const original = await saveReport('原稿', dir);
  // Node writeFile accepts async iterables; inject a failure after one chunk.
  async function* broken() {
    yield '第一段';
    throw new Error('synthetic write failure');
  }
  await assert.rejects(saveReport(broken() as unknown as string, dir), /synthetic write failure/);
  assert.equal((await readdir(dir)).length, 1);
  assert.equal(await readFile(original, 'utf8'), '原稿');
});
