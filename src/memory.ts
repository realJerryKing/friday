import { DatabaseSync } from 'node:sqlite';
import type { replay } from './meeting.ts';

type Shared = ReturnType<typeof replay>['shared'];

// Rebuild every object before serialization: callers can attach private fields
// even when the TypeScript type only describes the shared view.
function snapshot(view: Shared): string {
  const { title, agenda, status, currentTopic, gaps, rows } = view;
  if (typeof title !== 'string' || typeof status !== 'string' || !Number.isSafeInteger(currentTopic)
    || !Array.isArray(agenda) || !agenda.every(item => typeof item === 'string')) {
    throw new Error('Invalid shared meeting');
  }
  return JSON.stringify({
    title, agenda: [...agenda], status, currentTopic,
    gaps: Array.from(gaps, ({ start, end }) => {
      if (!Number.isSafeInteger(start) || (end !== undefined && !Number.isSafeInteger(end))) {
        throw new Error('Invalid shared gap');
      }
      return { start, end };
    }),
    rows: Array.from(rows, ({ id, atMs, type, segment, revision, speaker, text, topic }) => {
      if (type !== 'speech' || ![id, segment, speaker, text].every(value => typeof value === 'string')
        || ![atMs, revision, topic].every(Number.isSafeInteger)) throw new Error('Invalid shared speech');
      return { id, atMs, type, segment, revision, speaker, text, topic };
    }),
  });
}

export class Memory {
  #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`CREATE TABLE IF NOT EXISTS friday_meetings (
      id TEXT PRIMARY KEY NOT NULL, snapshot TEXT NOT NULL
    ) STRICT`);
  }

  save(id: string, view: Shared): void {
    this.#db.prepare(`INSERT INTO friday_meetings (id, snapshot) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot`).run(id, snapshot(view));
  }

  load(id: string): Shared | undefined {
    const row = this.#db.prepare('SELECT snapshot FROM friday_meetings WHERE id = ?').get(id);
    return row && JSON.parse(row.snapshot as string);
  }

  search(id: string, query: string): Shared['rows'] {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return this.load(id)?.rows.filter(row => row.text.toLowerCase().includes(term)) ?? [];
  }

  remove(id: string): void {
    this.#db.prepare('DELETE FROM friday_meetings WHERE id = ?').run(id);
  }

  close(): void {
    this.#db.close();
  }
}
