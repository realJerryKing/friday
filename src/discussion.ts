import type { Speech } from './adapter.ts';
import {track} from './tracker.ts';
import {renderReport} from './report.ts';
import {cues} from './cues.ts';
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
  // Remember only references, never a second copy of corrected speech.
  type Ref = {segment:string;revision:number;atMs:number};
  let refs:Ref[] = [], generation=0;
  const follow = /^(?:\/follow|然后呢|后来呢|接下来呢|后来大家怎么说的)(?:\s+(\d+))?[？?。]*$/u;
  const reset = () => { refs=[]; generation++; };
  const queryLocal = (question:string) => {
    const view=snapshot();
    if (question==='/report') return {kind:'report',source:'local',markdown:renderReport(view,[...warnings])};
    if (question==='/cues') return {kind:'cues',source:'local',candidates:cues(view),warnings:[...warnings]};
    const next=follow.exec(question);
    if (next || /^\/follow(?:\s|$)/.test(question)) {
      const index=next?.[1] ? Number(next[1])-1 : 0;
      if (!next || !refs[index] || (!next[1] && refs.length>1)) {
        return {kind:'clarify',source:'local',choices:refs.slice(),text:refs.length
          ? `请用 /follow 1 至 /follow ${refs.length} 指定上一条回答中的引用。`
          : '没有可追问的引用，请先提问或用 /source 指定片段。'};
      }
      const ref=refs[index];
      question=`/thread 〔${ref.segment} v${ref.revision}〕`;
    }
    const result=localQuery(view,question,warnings);
    if ('evidence' in result && !stopped) {
      reset();
      if ('focus' in result && result.focus) {
        refs=[result.kind==='thread' ? result.evidence.at(-1)! : result.focus];
      } else refs=result.evidence.slice();
    }
    return result;
  };
  return {
    warn(reason:CoverageWarning) { warnings.add(reason); },
    boundary(type:'pause'|'resume',atMs:number) {
      reset();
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
      if (follow.test(question) || /^\/(?:track|report|digest|thread|source|cues|follow)(?:\s|$)/.test(question)) return queryLocal(question);
      reset();
      const turn=generation;
      const view = snapshot();
      const until = throughMs;
      const recap = question === '/brief';
      const result = recap ? await brief(view,options) : await answer(view,question,options);
      if (turn===generation && !stopped) refs=result.evidence.slice();
      return {kind:recap ? 'brief' : 'answer', ...result, throughMs:until};
    },
    async finish(options: Inference = {}) {
      if (stopped) throw Error('Discussion closed');
      stopped = true;
      reset();
      core.accept({type:'stop', id:'stop:'+crypto.randomUUID(), atMs:throughMs});
      const view = snapshot();
      const summary = await brief(view,options);
      return {view, report:{count:view.rows.length, minutes:minutes(view), summary, digest:digest(view,warnings),tracking:track(view.rows)}};
    },
  };
}
