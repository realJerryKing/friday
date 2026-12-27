import type { Speech } from './adapter.ts';
import {track,tracker} from './tracker.ts';
import {renderReport} from './report.ts';
import {cues} from './cues.ts';
import {rollingMemory} from './rolling.ts';
import {review} from './review.ts';
import {pulse,pulseLocal} from './runtime.ts';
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
  const memory=rollingMemory();
  let tracking=tracker(), unique=0, dirty=false;
  const cache=new Map<string,string[]>();
  let epoch=0, since=0, paused=false;
  const context=()=>{
    const {anchors,recent}=memory.read();
    return [...anchors,...recent].sort((a,b)=>a.atMs-b.atMs);
  };
  // Remember only references, never a second copy of corrected speech.
  type Ref = {segment:string;revision:number;atMs:number};
  let refs:Ref[] = [], generation=0;
  const follow = /^(?:\/follow|然后呢|后来呢|接下来呢|后来大家怎么说的)(?:\s+(\d+))?[？?。]*$/u;
  const reset = () => { refs=[]; generation++; };
  const queryLocal = (question:string) => {
    if(question==='/track'){
      if(dirty){
        tracking=tracker();
        for(const row of snapshot().rows)tracking.add(row);
        dirty=false;
      }
      return {kind:'tracking',...tracking.read(),warnings:[...warnings]};
    }
    if (question==='/pulse') {
      const result=pulseLocal(context());
      reset(); refs=result.evidence.slice();
      return {...result,warnings:[...warnings]};
    }
    const view=snapshot();
    if (question==='/review') {
      const result=review(view);
      reset();
      if (!stopped) refs=result.evidence.map(ref=>({...ref}));
      return {...result,warnings:[...warnings]};
    }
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
    const result=localQuery(view,question,warnings,cache);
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
      memory.clear(); epoch++; paused=type==='pause'; since=throughMs;
      return throughMs;
    },
    queryLocal,
    accept(speech: Speech) {
      if (speech.type !== 'speech') throw Error('Expected speech');
      if (stopped) throw Error('Discussion closed');
      const row = core.accept(speech);
      if (row) {
        if(core.ordinal(row)===unique){
          unique++;
          if(!dirty)tracking.add(row);
        }else{
          dirty=true;
          cache.delete(row.segment);
        }
        throughMs = Math.max(throughMs, row.atMs);
        if (!paused && row.atMs>=since) { memory.accept(row,core.ordinal(row)); epoch++; }
      }
      return row;
    },
    snapshot,
    async query(question: string, options: Inference = {}) {
      if (question==='/pulse') {
        reset();
        const version=epoch, turn=generation;
        const result=await pulse(context(),options);
        if (options.signal?.aborted || version!==epoch || turn!==generation || stopped) return {kind:'pulse',source:'local',reason:'superseded',text:'记录或提问已更新，请重新查询。',evidence:[]};
        refs=result.evidence.slice();
        return {...result,warnings:[...warnings]};
      }
      if (follow.test(question) || /^\/(?:track|report|digest|thread|source|cues|follow|review)(?:\s|$)/.test(question)) return queryLocal(question);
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
      cache.clear();
      memory.clear(); epoch++;
      reset();
      core.accept({type:'stop', id:'stop:'+crypto.randomUUID(), atMs:throughMs});
      const view = snapshot();
      const summary = await brief(view,options);
      return {view, report:{count:view.rows.length, minutes:minutes(view), summary, digest:digest(view,warnings),tracking:track(view.rows)}};
    },
  };
}
