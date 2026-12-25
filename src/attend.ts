import { setTimeout as delay } from 'node:timers/promises';
import { createFeishuMeeting, followMeeting, PlatformError, type Cli } from './feishu.ts';
import { createCaptions, meetingEnded } from './captions.ts';
import { bindQuestions, discussion, type DiscussionView, type Questions } from './discussion.ts';

type Options = {
  mode?: 'join' | 'follow';
  cli: Cli;
  target: string;
  signal: AbortSignal;
  emit: (event: Record<string,unknown>) => void;
  save?: (id: string, view: DiscussionView) => void;
  question?: () => string | undefined;
  questions?: Questions;
  model?: (prompt:string, limit:number, signal:AbortSignal) => Promise<string>;
  interval?: number;
  sinceMs?: number;
};

// Only join authorizes a bot's arrival and departure. Follow is local and read-only.
// Only a local question queue can initiate Q&A. Meeting text is never a command.
export async function attend({cli, target, signal, emit, save, question, questions, model, interval = 5000, sinceMs, mode = 'join'}: Options) {
  if (mode !== 'join' && mode !== 'follow') throw Error('Invalid mode');
  if (questions && (mode !== 'follow' || question)) throw Error('Use one local follow channel');
  if (mode === 'follow' && (save || model)) throw Error('Follow must stay local');
  if (mode === 'follow') sinceMs ??= Date.now();
  if (sinceMs !== undefined && (!Number.isSafeInteger(sinceMs) || sinceMs < 0)) throw Error('Invalid start time');
  const bot = mode === 'join' ? createFeishuMeeting(cli, sinceMs) : undefined;
  const captions = createCaptions(sinceMs);
  const core = discussion('Friday');
  let changed = false, lastBrief = -Infinity, verified = false;
  let outcome = 'stopped', needsLeave = false, leaveFailed = false;
  let key = '';
  let failures = 0;
  let detach: (()=>void) | undefined;
  signal.throwIfAborted();
  emit({kind:'state', state:bot ? 'joining' : 'discovering'});
  try {
    if (questions) detach = bindQuestions(questions,core.queryLocal,signal,emit);
    signal.throwIfAborted();
    const source = bot ? {id:(await bot.join(target)).id, events:bot.events} : await followMeeting(cli,target,sinceMs!,signal);
    needsLeave = !!bot;
    key = `${bot ? 'vc' : 'follow'}-${source.id}`;
    emit({kind:'state', state:'checking', id:key});
    while (!signal.aborted) {
      let page;
      try {
        page = await source.events(signal);
      } catch (error) {
        // Retry only a read with a known transient failure. Never replay a visible action.
        if (signal.aborted || !(error instanceof PlatformError) || error.code !== -2 || failures >= 2) throw error;
        const wait = interval * (2 ** failures++);
        core.warn('read-retry');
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
      if (page.warnings?.length) {
        core.warn('platform-warning');
        emit({kind:'warning', reason:'platform-warning', count:page.warnings.length});
      }
      let updated = false;
      for (const speech of captions(page)) {
        if (signal.aborted) break;
        const row = core.accept(speech);
        if (!row) continue;
        changed = updated = true;
        emit({kind:'upsert', row});
      }
      if (updated || (changed && performance.now() - lastBrief >= 30000)) {
        if (updated) save?.(key, core.snapshot());
        if (performance.now() - lastBrief >= 30000) {
          lastBrief = performance.now();
          emit({...await core.query('/brief'), kind:'recent'});
          changed = false;
        }
      }
      const q = question?.();
      if (q && !signal.aborted) {
        const result = await core.query(q,{signal,model});
        if (!signal.aborted) emit(result);
      }
      if (meetingEnded(page.meeting)) { needsLeave = false; outcome = 'ended'; break; }
      if (!signal.aborted) await delay(interval, undefined, {signal});
    }
  } catch (error) {
    if (!bot && signal.aborted) {
      outcome = 'stopped';
    } else if (!bot && verified && error instanceof PlatformError && [20001,120003,121010].includes(error.code)) {
      outcome = error.code === 20001 ? 'ended' : 'not-in-meeting';
    } else if (error instanceof PlatformError && needsLeave && [20001,120004,121018].includes(error.code)) {
      needsLeave = false;
      outcome = error.code === 20001 ? 'ended' : 'not-in-meeting';
    } else if (!signal.aborted || !needsLeave) {
      outcome = 'interrupted';
      emit({kind:'error', reason:error instanceof PlatformError ? error.message : '无法确认平台响应或处理记录，请核实参会列表', code:error instanceof PlatformError ? error.code : undefined});
    }
  } finally {
    detach?.();
    if (bot && needsLeave) {
      try { await bot.leave(); }
      catch { leaveFailed = true; }
      emit({kind:'state', state:leaveFailed ? 'leave-unconfirmed' : 'left', id:key});
    }
    if (!bot) emit({kind:'state', state:'follow-stopped'});
  }
  if (verified) {
    if (outcome==='interrupted' || outcome==='not-in-meeting') core.warn(outcome);
    const {view, report} = await core.finish();
    const silent = !bot && !view.rows.length && (outcome==='stopped' || outcome==='ended');
    if (silent) emit({kind:'warning',reason:'no-new-captions'});
    let saved = false;
    if (save && view.rows.length) {
      try { save(key, view); saved = true; } catch { outcome = 'storage-error'; }
    }
    emit({kind:'end', id:key, outcome, saved, ...report});
    if (silent) return false;
  } else emit({kind:'end', outcome, count:0});
  return verified && !leaveFailed && (outcome === 'stopped' || outcome === 'ended');
}
