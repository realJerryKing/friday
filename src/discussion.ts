import type { Speech } from './adapter.ts';
import {track} from './tracker.ts';
import {renderReport} from './report.ts';
import { session } from './meeting.ts';
import { answer, brief, digest, localQuery, minutes, type CoverageWarning } from './runtime.ts';

type Inference = NonNullable<Parameters<typeof brief>[1]>;
export type DiscussionView = ReturnType<ReturnType<typeof session>['snapshot']>['shared'];
export type Questions = (ask:(question:string)=>void) => () => void;

// Register only on a private local channel. A retained callback cannot query an
// old session once its listener is removed, even on an upstream failure.
export function bindQuestions(subscribe:Questions, query:(question:string)=>Record<string,unknown>,
  signal:AbortSignal, write:(event:Record<string,unknown>)=>void) {
  let active = true;
  const detach = subscribe(line=>{
    if (!active || signal.aborted) return;
    const question = line.trim();
    if (!question) return;
    if (question.length>500) return write({kind:'warning',reason:'question-limit'});
    write(query(question));
  });
  return () => { active = false; detach(); };
}

// Transport owns admission, consent, retries and departure. No upstream speech
// (including injected control events) gets to ask questions or change that state.
export function discussion(title: string) {
  const core = session({title, agenda:['自由讨论']});
  let throughMs = 0, stopped = false;
  const warnings = new Set<CoverageWarning>();
  const snapshot = () => core.snapshot().shared;
  const queryLocal = (question:string) => question==='/report'
    ? {kind:'report',source:'local',markdown:renderReport(snapshot(),[...warnings])}
    : localQuery(snapshot(),question,warnings);
  return {
    warn(reason:CoverageWarning) { warnings.add(reason); },
    boundary(type:'pause'|'resume',atMs:number) {
      throughMs = Math.max(throughMs + (type==='pause'?1:0),atMs);
      core.accept({type,id:type+':'+crypto.randomUUID(),atMs:throughMs});
      return throughMs;
    },
    queryLocal,
    accept(speech: Speech) {
      if (speech.type !== 'speech') throw Error('Expected speech');
      if (stopped) throw Error('Discussion closed');
      const row = core.accept(speech);
      if (row) throughMs = Math.max(throughMs, row.atMs);
      return row;
    },
    snapshot,
    async query(question: string, options: Inference = {}) {
      if (/^\/(?:track|report|digest|thread|source)(?:\s|$)/.test(question)) return queryLocal(question);
      const view = snapshot();
      const until = throughMs;
      const recap = question === '/brief';
      const result = recap ? await brief(view,options) : await answer(view,question,options);
      return {kind:recap ? 'brief' : 'answer', ...result, throughMs:until};
    },
    async finish(options: Inference = {}) {
      if (stopped) throw Error('Discussion closed');
      stopped = true;
      core.accept({type:'stop', id:'stop:'+crypto.randomUUID(), atMs:throughMs});
      const view = snapshot();
      const summary = await brief(view,options);
      return {view, report:{count:view.rows.length, minutes:minutes(view), summary, digest:digest(view,warnings),tracking:track(view.rows)}};
    },
  };
}
