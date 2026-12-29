import { randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readdirSync, readSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const maxBytes = 32 * 1024 * 1024;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Friday 会议归档无效或无法安全访问。');
}

// Validate each ancestor before creating missing directories, including junctions.
function ensureDirectory(path: string) {
  const parent = dirname(path);
  if (parent !== path) ensureDirectory(parent);
  if (!lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path, { mode: 0o700 });
  const info = lstatSync(path);
  check(info.isDirectory() && !info.isSymbolicLink());
  return info;
}

function parse(bytes: Buffer, id: string): unknown {
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    check(value?.id === id);
    return value;
  } catch {
    // JSON.parse errors can contain transcript fragments.
    throw new Error('Friday 会议归档损坏。');
  }
}

export function archive(dir: string) {
  const root = resolve(dir);
  function prepare() {
    const info = ensureDirectory(root);
    check(process.platform === 'win32' || (info.mode & 0o777) === 0o700);
  }

  function file(id: string) {
    check(typeof id === 'string' && uuid.test(id));
    return join(root, `${id}.json`);
  }

  function read(id: string): unknown {
    const path = file(id);
    const prior = lstatSync(path, { throwIfNoEntry: false });
    if (!prior) return undefined;
    check(prior.isFile() && prior.nlink === 1 && prior.size <= maxBytes);
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = fstatSync(fd);
      check(info.isFile() && info.nlink === 1 && info.dev === prior.dev && info.ino === prior.ino);
      check(info.size === prior.size);
      const bytes = Buffer.alloc(info.size);
      for (let offset = 0; offset < bytes.length;) {
        const n = readSync(fd, bytes, offset, bytes.length - offset, null);
        check(n > 0);
        offset += n;
      }
      check(fstatSync(fd).size === info.size);
      return parse(bytes, id);
    } finally {
      closeSync(fd);
    }
  }

  function files() {
    return readdirSync(root).filter(name => name.endsWith('.json') && uuid.test(name.slice(0, -5)));
  }

  return {
    load(): unknown[] {
      prepare();
      const names = files();
      check(names.length <= 32);
      return names.map(name => {
        const value = read(name.slice(0, -5));
        check(value !== undefined);
        return value;
      });
    },
    save<T extends { id: string }>(value: T): void {
      const id = value.id;
      const path = file(id);
      const bytes = Buffer.from(JSON.stringify(value));
      check(bytes.length <= maxBytes);
      parse(bytes, id);
      prepare();
      const tmp = join(root, `${randomUUID()}.tmp`);
      const fd = openSync(tmp, 'wx', 0o600);
      try {
        try {
          writeFileSync(fd, bytes);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        if (read(id) === undefined) check(files().length < 32);
        renameSync(tmp, path);
      } catch (error) {
        unlinkSync(tmp);
        throw error;
      }
    },
    remove(id: string): void {
      const path = file(id);
      prepare();
      if (read(id) !== undefined) unlinkSync(path);
    },
  };
}
