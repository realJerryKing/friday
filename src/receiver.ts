import type { EventEmitter } from 'node:events';
import { companion, type Scope } from './companion.ts';
import type { Questions } from './discussion.ts';

export type ReceiverOptions = {
  signal:AbortSignal;
  trial:boolean;
  watch?:string;
  questions?:Questions;
  write:(event:Record<string,unknown>)=>void;
};

type Sink = {
  send:(packet:unknown)=>void;
  finish:(reason:'stopped'|'interrupted'|'invalid')=>void;
  sinceMs:number;
};
type Bindings = Record<string,(payload:Record<string,unknown>)=>void>;

// Bridge trusted push callbacks to the bounded, ordered companion input.
export async function followReceiver(manager:EventEmitter, scope:Scope, options:ReceiverOptions,
  subscribe:(sink:Sink)=>Bindings) {
  const {trial,watch,write} = options;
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
  function send(packet:unknown) {
    if (end) return;
    if (queue.length>=64) return finish('interrupted');
    const line = JSON.stringify(packet);
    if (Buffer.byteLength(line)>65536) return finish('invalid');
    queue.push(line);
    wake?.();
  }
  async function* input() {
    while (true) {
      if (end==='invalid') throw Error('Invalid transcript');
      if (queue.length) yield queue.shift()!;
      else if (end) return;
      else await new Promise<void>(resolve=>{wake=resolve;});
    }
  }

  for (const [name,handler] of Object.entries(subscribe({send,finish,sinceMs}))) {
    bindings.set(name,event=>{
      if (end) return;
      try { handler(event); } catch { finish('invalid'); }
    });
  }
  bindings.set('error',()=>finish('interrupted'));
  try {
    if (stop.aborted) cancel();
    else {
      stop.addEventListener('abort',cancel,{once:true});
      for (const [name,handler] of bindings) manager.on(name,handler);
    }
    return await companion({...scope,sinceMs,signal:local.signal,trial,watch,write,
      demo:false,input:input(),questions:options.questions,confirmedStop:()=>end==='stopped'});
  } finally {
    stop.removeEventListener('abort',cancel);
    detach();
    queue.length = 0;
  }
}
