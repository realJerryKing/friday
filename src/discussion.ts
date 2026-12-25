import type { Speech } from './adapter.ts';
import { session } from './meeting.ts';
import { answer, brief, localQuery, minutes } from './runtime.ts';

type Inference = NonNullable<Parameters<typeof brief>[1]>;
export type DiscussionView = ReturnType<ReturnType<typeof session>['snapshot']>['shared'];
export type Questions = (ask:(question:string)=>void) => () => void;

// Register only on a private local channel. A retained callback cannot query an
// old session once its listener is removed, even on an upstream failure.
export function bindQuestions(subscribe:Questions, snapshot:()=>DiscussionView,
  signal:AbortSignal, write:(event:Record<string,unknown>)=>void) {
  let active = true;
  const detach = subscribe(line=>{
    if (!active || signal.aborted) return;
    const question = line.trim();
    if (!question) return;
    if (question.length>500) return write({kind:'warning',reason:'question-limit'});
    write(localQuery(snapshot(),question));
  });
  return () => { active = false; detach(); };
}

// Transport owns admission, consent, retries and departure. No upstream speech
// (including injected control events) gets to ask questions or change that state.
export function discussion(title: string) {
  const core = session({title, agenda:['自由讨论']});
  let throughMs = 0, stopped = false;
  const snapshot = () => core.snapshot().shared;
  return {
    accept(speech: Speech) {
      if (speech.type !== 'speech') throw Error('Expected speech');
      if (stopped) throw Error('Discussion closed');
      const row = core.accept(speech);
      if (row) throughMs = Math.max(throughMs, row.atMs);
      return row;
    },
    snapshot,
    async query(question: string, options: Inference = {}) {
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
      return {view, report:{count:view.rows.length, minutes:minutes(view), summary}};
    },
  };
}
