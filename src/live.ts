import { mkdirSync } from 'node:fs';
import { transcripts } from './adapter.ts';
import { session } from './meeting.ts';
import { brief } from './runtime.ts';

// Bound unfinished lines as well as parsed events. A broken producer may never send LF.
async function* lines(input: AsyncIterable<Buffer>) {
  let tail = Buffer.alloc(0);
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const lf = chunk.indexOf(10, start);
      const part = chunk.subarray(start, lf < 0 ? chunk.length : lf);
      if (tail.length + part.length > 65536) throw new Error('Oversized input');
      tail = Buffer.concat([tail, part]);
      if (lf < 0) break;
      yield tail.toString('utf8');
      tail = Buffer.alloc(0);
      start = lf + 1;
    }
  }
  if (tail.length) yield tail.toString('utf8');
}

async function database() {
  const { Memory } = await import('./memory.ts');
  mkdirSync('.friday', {recursive:true, mode:0o700});
  return new Memory('.friday/meetings.db');
}

const [cmd, id, ...args] = process.argv.slice(2);
const emit = (value: unknown) => console.log(JSON.stringify(value));
const controller = new AbortController();
function stop() {
  controller.abort();
  process.stdin.destroy();
  process.exitCode = 130;
}

async function run() {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id ?? '')) throw new Error('Invalid id');
  if ((cmd === 'search' && args.length === 1 && args[0].trim()) || (cmd === 'forget' && args.length === 0)) {
    const db = await database();
    try {
      if (cmd === 'search') emit(db.search(id, args[0]));
      else { db.remove(id); emit({forgotten:id}); }
    } finally { db.close(); }
    return;
  }
  if (cmd !== 'listen' || args.some(x => !['--save','--cloud'].includes(x))) throw new Error('Usage');
  const meeting = session({title:id, agenda:['自由讨论']});
  let end = 0;
  for await (const event of transcripts(lines(process.stdin))) {
    controller.signal.throwIfAborted();
    const accepted = meeting.accept(event);
    if (!accepted) continue;
    end = Math.max(end, accepted.atMs);
    emit({kind:'upsert', row:accepted});
  }
  controller.signal.throwIfAborted();
  meeting.accept({id:'\uE000end:'+crypto.randomUUID(),type:'stop',atMs:end});
  const { shared } = meeting.snapshot();
  if (!shared.rows.length) throw new Error('Empty stream');
  const model = args.includes('--cloud') ? async (prompt:string, max:number, signal:AbortSignal) => {
    const { piModel } = await import('./pi.ts');
    return piModel(prompt, max, signal);
  } : undefined;
  const summary = await brief(shared, {model, signal:controller.signal});
  controller.signal.throwIfAborted();
  if (args.includes('--save')) {
    const db = await database();
    try {
      controller.signal.throwIfAborted();
      db.save(id, shared);
    } finally { db.close(); }
  }
  emit({kind:'end', count:shared.rows.length, saved:args.includes('--save'), summary});
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try { await run(); }
catch {
  if (!controller.signal.aborted) {
    console.error('Friday: failed. Check input, storage and syntax: listen <id> [--save] [--cloud] | search <id> <term> | forget <id>');
    process.exitCode = 1;
  }
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
}
