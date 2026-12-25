import { setTimeout as delay } from 'node:timers/promises';
import { createFeishuMeeting, PlatformError, type Cli } from './feishu.ts';
import { createCaptions } from './captions.ts';
import { session } from './meeting.ts';
import { answer, brief, minutes } from './runtime.ts';

type View = ReturnType<ReturnType<typeof session>['snapshot']>['shared'];
type Options = {
  cli: Cli;
  target: string;
  signal: AbortSignal;
  emit: (event: Record<string,unknown>) => void;
  save?: (id: string, view: View) => void;
  question?: () => string | undefined;
  model?: (prompt:string, limit:number, signal:AbortSignal) => Promise<string>;
  interval?: number;
  sinceMs?: number;
};

// The caller explicitly authorizes a single attendance session, including departure.
// Only a local question queue can initiate Q&A. Meeting text is never a command.
export async function attend({cli, target, signal, emit, save, question, model, interval = 5000, sinceMs}: Options) {
  if (sinceMs !== undefined && (!Number.isSafeInteger(sinceMs) || sinceMs < 0)) throw Error('Invalid start time');
  const bot = createFeishuMeeting(cli, sinceMs);
  const captions = createCaptions(sinceMs);
  const core = session({title:'Friday', agenda:['自由讨论']});
  let last = 0, changed = false, lastBrief = -Infinity, verified = false;
  let outcome = 'stopped', needsLeave = false, leaveFailed = false;
  let key = '';
  let failures = 0;
  signal.throwIfAborted();
  emit({kind:'state', state:'joining'});
  try {
    const joined = await bot.join(target);
    needsLeave = true;
    key = `vc-${joined.id}`;
    emit({kind:'state', state:'checking', id:key});
    while (!signal.aborted) {
      let page;
      try {
        page = await bot.events(signal);
      } catch (error) {
        // Retry only a read with a known transient failure. Never replay a visible action.
        if (signal.aborted || !(error instanceof PlatformError) || error.code !== -2 || failures >= 2) throw error;
        const wait = interval * (2 ** failures++);
        emit({kind:'state', state:'reconnecting', attempt:failures, retryMs:wait});
        await delay(wait, undefined, {signal});
        continue;
      }
      if (signal.aborted) break;
      if (failures) {
        emit({kind:'state', state:'read-restored', missedPolls:failures});
        failures = 0;
      }
      if (!verified) {
        verified = true;
        emit({kind:'state', state:'events-readable', id:key});
      }
      if (page.warnings?.length) emit({kind:'warning', reason:'platform-warning', count:page.warnings.length});
      let updated = false;
      for (const speech of captions(page)) {
        if (signal.aborted) break;
        const row = core.accept(speech);
        if (!row) continue;
        changed = updated = true;
        last = Math.max(last, row.atMs);
        emit({kind:'upsert', row});
      }
      if (updated || (changed && performance.now() - lastBrief >= 30000)) {
        const view = core.snapshot().shared;
        if (updated) save?.(key, view);
        if (performance.now() - lastBrief >= 30000) {
          lastBrief = performance.now();
          emit({kind:'recent', ...await brief(view), throughMs:last});
          changed = false;
        }
      }
      const q = question?.();
      if (q && !signal.aborted) {
        const view = core.snapshot().shared;
        const result = q === '/brief' ? await brief(view,{signal,model}) : await answer(view,q,{signal,model});
        if (!signal.aborted) emit({kind:q === '/brief' ? 'brief' : 'answer', ...result, throughMs:last});
      }
      if (Number(page.meeting.end_time) > 0) { needsLeave = false; outcome = 'ended'; break; }
      if (!signal.aborted) await delay(interval, undefined, {signal});
    }
  } catch (error) {
    if (error instanceof PlatformError && needsLeave && [20001,120004,121018].includes(error.code)) {
      needsLeave = false;
      outcome = error.code === 20001 ? 'ended' : 'not-in-meeting';
    } else if (!signal.aborted || !needsLeave) {
      outcome = 'interrupted';
      emit({kind:'error', reason:error instanceof PlatformError ? error.message : '无法确认平台响应或处理记录，请核实参会列表', code:error instanceof PlatformError ? error.code : undefined});
    }
  } finally {
    if (needsLeave) {
      try { await bot.leave(); }
      catch { leaveFailed = true; }
      emit({kind:'state', state:leaveFailed ? 'leave-unconfirmed' : 'left', id:key});
    }
  }
  if (verified) {
    core.accept({type:'stop', id:'stop:'+crypto.randomUUID(), atMs:last});
    const view = core.snapshot().shared;
    let saved = false;
    if (save && view.rows.length) {
      try { save(key, view); saved = true; } catch { outcome = 'storage-error'; }
    }
    emit({kind:'end', id:key, outcome, count:view.rows.length, saved, minutes:minutes(view), summary:await brief(view)});
  } else emit({kind:'end', outcome, count:0});
  return verified && !leaveFailed && (outcome === 'stopped' || outcome === 'ended');
}
