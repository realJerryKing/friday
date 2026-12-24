import { readFileSync } from 'node:fs';
import { replay, markdown, escapeMarkdown } from './meeting.ts';
import { html } from './view.ts';

const [command, file, ...args] = process.argv.slice(2);
const web = args.includes('--html');
if (command !== 'replay' || !file || (web ? args.length !== 1 : args.some(x => x !== '--json' && x !== '--private'))) {
  console.error('Usage: node src/cli.ts replay <fixture.json> [--html | [--json] [--private]]');
  process.exitCode = 2;
} else {
  try {
    const result = replay(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
    const personal = args.includes('--private');
    if (web) {
      console.log(html(result.shared));
    } else if (args.includes('--json')) {
      console.log(JSON.stringify(personal ? result : result.shared, null, 2));
    } else {
      console.log(markdown(result.shared));
      if (personal) {
        console.log('\n## 私人标记 · 请勿分享');
        for (const m of result.marks) console.log(`- ${m.atMs} ms → ${escapeMarkdown(m.segment)}`);
      }
    }
  } catch (error) {
    console.error('Friday:', error instanceof SyntaxError ? 'Invalid JSON' : (error as Error).message);
    process.exitCode = 1;
  }
}
