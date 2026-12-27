import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export async function saveReport(markdown: string, dir?: string): Promise<string> {
  const directory = resolve(dir ?? join(homedir(), 'Friday-Reports'));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Friday report destination must be a directory, not a symbolic link');
  }

  const path = join(directory, `friday-${randomUUID()}.md`);
  // Only clean up a file that this invocation successfully created.
  const file = await open(path, 'wx', 0o600);
  try {
    try {
      await file.writeFile(markdown, 'utf8');
    } finally {
      await file.close();
    }
  } catch (error) {
    await unlink(path);
    throw error;
  }
  return path;
}
