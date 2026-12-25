import { attend } from './attend.ts';
import type { Questions } from './discussion.ts';
import type { Cli } from './feishu.ts';
import { trialProbe } from './trial.ts';

// Only simulate the transport and clock. Discovery, cursor handling, timestamp
// filtering, revisions, questions, finalization and trial checks run unchanged.
export async function rehearseFollow(signal:AbortSignal, write:(event:Record<string,unknown>)=>void,
  operator?:Questions) {
  const controller = new AbortController();
  const stop = AbortSignal.any([signal,controller.signal]);
  const target = '012345678', id = '9000000000000000001', sinceMs = 1800000000123;
  const meeting = {id,meeting_no:target,start_time:'1800000000'};
  const identity = {participant_type:'human',id:'synthetic-user'};
  const reply = (data:unknown) => JSON.stringify({ok:true,identity:'user',data});
  const sentence = (sentence_id:string,offset:number,user_name:string,text:string) => ({
    sentence_id,start_time_ms:String(sinceMs+offset),speaker:{user_name},text,
  });
  const event = (event_id:string,items:ReturnType<typeof sentence>[]) => ({event_id,
    event_type:'transcript_received',payload:{transcript_received_items:items}});
  const initial = event('first',[
    sentence('history',-1,'甲','不应收录的历史发言。'),
    sentence('f1',1000,'甲','项目周一评审。'),
    sentence('f2',3000,'乙','测试报告谁来整理？'),
  ]);
  const correction = event('next',[
    sentence('f1',1000,'甲','项目周二评审。'),
    sentence('f3',5000,'甲','我来整理测试报告。'),
  ]);
  let now = 0;
  const emit = (e:Record<string,unknown>) => write({...e,provider:'feishu',demo:true});
  const probe = operator ? undefined : trialProbe(emit,()=>now,'follow');
  let ask:((value:string)=>void) | undefined, detach:(()=>void) | undefined;
  let passed = false, replayed = false;
  const cli:Cli = async args => {
    if (args[3]!=='user') throw Error('Unexpected identity');
    if (args[1]==='+meeting-list-active') return reply({meetings:[{meeting_no:target,meeting_id:id}]});
    if (args[1]!=='+meeting-events' || args[5]!==id) throw Error('Unexpected operation');
    const cursor = args.includes('--page-token') ? args.at(-1) : undefined;
    if (!cursor && !now) {
      now = 60_000;
      return reply({meeting,identity,events:[initial],has_more:false,page_token:'first'});
    }
    if (cursor==='first' && now===60_000) {
      now = 70_000;
      return reply({meeting,identity,events:[initial,correction],has_more:false,page_token:'next'});
    }
    if (cursor!=='next') throw Error('Unexpected cursor');
    replayed = true;
    if (operator && ask) {
      detach = operator(ask);
      emit({kind:'state',state:'ready-for-questions'});
      if (!stop.aborted) await new Promise<void>(resolve=>stop.addEventListener('abort',()=>resolve(),{once:true}));
    } else controller.abort();
    throw stop.reason;
  };
  emit({kind:'source',source:'synthetic',trial:!!probe,saved:false});
  const ok = await attend({mode:'follow',target,sinceMs,signal:stop,cli,interval:0,
    questions:operator ? handler=>{ask=handler;return ()=>detach?.();} : undefined,
    question:probe?.question,emit:e=>{
      if (!probe) return emit(e);
      const result = probe.emit(e.kind==='end' && !replayed ? {...e,outcome:'interrupted'} : e);
      if (result!==undefined) passed=result;
    }});
  return ok && replayed && (!probe || passed);
}
