import type { EventEmitter } from 'node:events';
import { companion } from './companion.ts';
import type { Questions } from './discussion.ts';

type Options = {
  meetingId:string;
  streamId:string;
  signal:AbortSignal;
  trial:boolean;
  watch?:string;
  questions?:Questions;
  write:(event:Record<string,unknown>)=>void;
};

// Attach to an initialized, trusted RTMSManager.instance. The host owns webhook
// authentication, stream admission and network shutdown. Never start streams here.
export async function followZoom(manager:EventEmitter, options:Options) {
  const {meetingId,streamId,trial,watch,write} = options;
  const sinceMs = Date.now();
  const stop = trial ? AbortSignal.any([options.signal,AbortSignal.timeout(90_000)]) : options.signal;
  // Once the receiver fails, a concurrent local timeout cannot erase that failure.
  const local = new AbortController();
  const queue:string[] = [];
  let wake:(()=>void) | undefined;
  let end:'stopped'|'interrupted'|'invalid'|'cancelled'|undefined;
  const bindings = new Map<string,(payload:Record<string,unknown>)=>void>();
  function detach() {
    for (const [name,handler] of bindings) manager.off(name,handler);
  }
  function finish(reason:NonNullable<typeof end>) {
    if (end) return;
    end = reason;
    detach();
    // Preserve ordered captions preceding an authenticated normal stop only.
    if (reason!=='stopped') queue.length = 0;
    wake?.();
  }
  function cancel() {
    if (end==='invalid' || end==='interrupted') return;
    local.abort();
    queue.length = 0;
    finish('cancelled');
  }
  function transcript(event:Record<string,unknown>) {
    if (end || event?.streamId!==streamId) return;
    try {
      if (event.meetingId!==meetingId || event.productType!=='meeting') return finish('invalid');
      if (queue.length>=64) return finish('interrupted');
      // Whitelist transcript fields; never serialize the receiver or opaque extras.
      const {type,productType,userId,userName,text,sentenceId,attribute,startTime,endTime,timestamp,language} = event;
      const line = JSON.stringify({type,productType,meetingId,streamId,userId,userName,text,sentenceId,
        attribute,startTime,endTime,timestamp,language});
      if (Buffer.byteLength(line)>65536) return finish('invalid');
      queue.push(line);
      wake?.();
    } catch { finish('invalid'); }
  }
  async function* input() {
    while (true) {
      if (end==='invalid') throw Error('Invalid transcript');
      if (queue.length) yield queue.shift()!;
      else if (end) return;
      else await new Promise<void>(resolve=>{wake=resolve;});
    }
  }

  bindings.set('transcript',transcript);
  bindings.set('meeting.rtms_stopped',e=>{
    if (e?.rtms_stream_id===streamId) finish(e.meeting_uuid===meetingId ? 'stopped' : 'interrupted');
  });
  bindings.set('meeting.rtms_interrupted',e=>{
    if (e?.rtms_stream_id===streamId) finish('interrupted');
  });
  // Terminal socket states alone do not attest to an orderly webhook stop.
  bindings.set('stream_state_changed',e=>{ if (e?.streamId===streamId && e.state===4) finish('interrupted'); });
  bindings.set('session_state_changed',e=>{ if (e?.streamId===streamId && e.state===5) finish('interrupted'); });
  bindings.set('error',()=>finish('interrupted'));
  try {
    if (stop.aborted) cancel();
    else {
      stop.addEventListener('abort',cancel,{once:true});
      for (const [name,handler] of bindings) manager.on(name,handler);
    }
    return await companion({provider:'zoom',meetingId,streamId,sinceMs,signal:local.signal,trial,watch,write,
      demo:false,input:input(),questions:options.questions,confirmedStop:()=>end==='stopped'});
  } finally {
    stop.removeEventListener('abort',cancel);
    detach();
    queue.length = 0;
  }
}
