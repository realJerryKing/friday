import { parseEvent } from './meeting.ts';

export type Speech = Extract<ReturnType<typeof parseEvent>, { type: 'speech' }>;

// Friday speech NDJSON only. The upstream transcriber must normalize vendor
// payloads. Keep arrival order and leave revision reconciliation to replay.
export async function* transcripts(lines: AsyncIterable<string>): AsyncGenerator<Speech> {
  let lineNumber = 0;
  for await (const line of lines) {
    lineNumber++;
    if (Buffer.byteLength(line, 'utf8') > 64 * 1024) {
      throw new Error(`Transcript line ${lineNumber} exceeds 64 KiB`);
    }
    if (!line.trim()) continue;
    let event: ReturnType<typeof parseEvent>;
    try {
      event = parseEvent(JSON.parse(line));
    } catch {
      // JSON.parse errors can contain fragments of confidential speech.
      throw new Error(`Invalid transcript at line ${lineNumber}`);
    }
    if (event.type !== 'speech') throw new Error(`Expected speech at line ${lineNumber}`);
    yield event;
  }
}
