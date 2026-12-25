import { bindQuestions, discussion, type Questions } from './discussion.ts';
import { tencentCaptions } from './tencent.ts';
import { zoomCaptions } from './zoom.ts';
import { trialReport } from './trial.ts';

export type Scope = {provider:'zoom'; meetingId:string; streamId:string} | {provider:'tencent'; meetingId:string};
type Options = Scope & {
  sinceMs:number;
  input:AsyncIterable<string>;
  signal:AbortSignal;
  // Only an in-process receiver can attest to an orderly upstream stop.
  confirmedStop?:()=>boolean;
  demo:boolean;
  trial:boolean;
  watch?:string;
  questions?:Questions;
  write:(event:Record<string,unknown>) => void;
};

// Input is a pipeline from an authorized, authenticated receiver, never a public
// webhook. Scope and stop come from the local operator, not the first packet.
export async function companion(options:Options) {
  const {provider,meetingId,sinceMs,input,signal,demo,trial,watch,write} = options;
  if ((trial && watch) || (options.questions && (trial || watch))) throw Error('Use one query mode');
  const zoom = options.provider==='zoom' ? zoomCaptions(meetingId,options.streamId,sinceMs) : undefined;
  const tencent = provider==='tencent' ? tencentCaptions(meetingId,sinceMs) : undefined;
  if (!zoom && !tencent) throw Error('Unknown source');
  const core = discussion('Friday');
  const reportTrial = trial ? trialReport(event => {
    write(event.kind==='trial' ? {...event,provider,demo,source:'external-transcript',outcome} : event);
  },'follow') : undefined;
  const emit = (event:Record<string,unknown>) => {
    if (reportTrial) return reportTrial(event);
    write(event);
  };
  const question = trial ? '刚刚讨论了什么？' : watch;
  let readable = false, recovered = 0;
  // Bare EOF on a live pipe never certifies a successful stop.
  let outcome = 'interrupted';
  let detach: (()=>void) | undefined;
  write({kind:'source',provider,demo,trial,source:'external-transcript',saved:false});
  try {
    signal.throwIfAborted();
    if (options.questions) detach = bindQuestions(options.questions,core.queryLocal,signal,write);
    for await (const line of input) {
      if (signal.aborted) break;
      if (!line.trim()) continue;
      if (Buffer.byteLength(line)>65536) throw Error('Oversized delivery');
      const packet:unknown = JSON.parse(line);
      const value = zoom?.read(packet);
      const rows = tencent ? tencent(packet) : value ? [value.speech] : [];
      if (!readable) {
        readable = true;
        emit({kind:'state',state:'events-readable'});
      }
      if (value?.recovered) {
        core.warn('missing-original');
        write({kind:'warning',reason:'missing-original',count:++recovered});
      }
      let changed = false;
      for (const speech of rows) {
        if (signal.aborted) break;
        const row = core.accept(speech);
        if (!row) continue;
        changed = true;
        emit({kind:'upsert',row});
      }
      if (changed && question && !signal.aborted) {
        emit(core.queryLocal(question));
      }
    }
    if (demo) outcome = 'demo-complete';
    else if (options.confirmedStop?.()) outcome = 'stopped';
  } catch {
    if (!signal.aborted) outcome = 'invalid-input';
  } finally {
    detach?.();
    zoom?.close();
    emit({kind:'state',state:'follow-stopped'});
  }
  if (signal.aborted) outcome = 'stopped';
  if (outcome==='interrupted' || outcome==='invalid-input') {
    core.warn(outcome);
    write({kind:'error',reason:outcome});
  }
  const {report} = await core.finish();
  const complete = outcome==='stopped' || outcome==='demo-complete';
  if (complete && !report.count && !trial) write({kind:'warning',reason:readable ? 'no-new-captions' : 'events-unavailable'});
  const passed = emit({kind:'end',source:'external-transcript',provider,demo,saved:false,outcome,...report});
  return complete && report.count>0 && passed!==false;
}
