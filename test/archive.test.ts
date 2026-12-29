import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  statSync, symlinkSync, truncateSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { archive } from '../src/archive.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'friday-archive-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'meetings');
  const id = randomUUID();
  return { root, dir, id, store: archive(dir), path: join(dir, `${id}.json`) };
}

test('private per-meeting replacement survives reopen; removal is selective', t => {
  const { dir, store, id, path } = fixture(t);
  const other = { id: randomUUID(), title: '另一场合成会议' };
  store.save({ id, title: '初稿' });
  store.save(other);
  const revised = { id, title: '修订', rows: ['合成发言'] };
  store.save(revised);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), revised);
  assert.equal(readdirSync(dir).length, 2);
  if (process.platform !== 'win32') {
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
  archive(dir).remove(id);
  store.remove(id);
  assert.deepEqual(archive(dir).load(), [other]);
});

test('rejects non-UUID paths and leaves unrelated files alone', t => {
  const { dir, store } = fixture(t);
  for (const id of ['../escape', 'bad', `${randomUUID()}.json`]) {
    assert.throws(() => store.save({ id }));
    assert.throws(() => store.remove(id));
  }
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, 'unrelated.json'), '{');
  assert.deepEqual(store.load(), []);
});

test('corrupt, mismatched, invalid UTF-8 and oversized originals survive all operations', t => {
  const { dir, store, path, id } = fixture(t);
  store.save({ id });
  const reject = () => {
    assert.throws(() => store.load());
    assert.throws(() => store.save({ id }));
    assert.throws(() => store.remove(id));
    assert.deepEqual(readdirSync(dir), [`${id}.json`]);
  };
  for (const data of [Buffer.from('{'), Buffer.from(JSON.stringify({ id: randomUUID() })),
    Buffer.concat([Buffer.from(`{"id":"${id}","title":"`), Buffer.of(255), Buffer.from('"}')])]) {
    writeFileSync(path, data);
    reject();
    assert.deepEqual(readFileSync(path), data);
  }
  const size = 32 * 1024 * 1024 + 1;
  truncateSync(path, size);
  reject();
  assert.equal(statSync(path).size, size);
});

test('rejects junctions or symlinks in ancestors and hard-linked files', t => {
  const { root, dir, store, path, id } = fixture(t);
  store.save({ id });
  const alias = join(root, 'alias');
  symlinkSync(dir, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => archive(join(alias, 'nested')).save({ id }));
  assert.deepEqual(readdirSync(dir), [`${id}.json`]);
  linkSync(path, join(root, 'original'));
  assert.throws(() => store.load());
  assert.throws(() => store.save({ id }));
  assert.throws(() => store.remove(id));
  assert.equal(statSync(path).nlink, 2);
});

test('does not silently hide records beyond the 32 meeting limit', t => {
  const { store, dir, id } = fixture(t);
  store.load();
  for (let i = 0; i < 32; i++) {
    const key = randomUUID();
    writeFileSync(join(dir, `${key}.json`), JSON.stringify({ id: key }), { mode: 0o600 });
  }
  assert.equal(store.load().length, 32);
  assert.throws(() => store.save({ id }));
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({ id }), { mode: 0o600 });
  assert.throws(() => store.load());
  assert.equal(readdirSync(dir).length, 33);
});
