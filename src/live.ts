import { createReadStream, mkdirSync } from 'node:fs';
import { Socket } from 'node:net';
import { createInterface } from 'node:readline';
import { transcripts } from './adapter.ts';
import { discussion, type Questions } from './discussion.ts';
import { answer, minutes } from './runtime.ts';
import { bundledCli, checkFollow, meetingNumber, PlatformError } from './feishu.ts';
import { attend } from './attend.ts';
import { trialProbe } from './trial.ts';
import { companion } from './companion.ts';
import { rehearseFollow } from './follow-demo.ts';

async function* lines(input: AsyncIterable<Buffer>) {
  const utf8 = new TextDecoder('utf-8',{fatal:true});
  let tail = Buffer.alloc(0);
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const lf = chunk.indexOf(10, start);
      const part = chunk.subarray(start, lf < 0 ? chunk.length : lf);
      if (tail.length + part.length > 65536) throw new Error('Oversized input');
      tail = Buffer.concat([tail, part]);
      if (lf < 0) break;
      yield utf8.decode(tail);
      tail = Buffer.alloc(0);
      start = lf + 1;
    }
  }
  if (tail.length) yield utf8.decode(tail);
}

async function database() {
  const { Memory } = await import('./memory.ts');
  mkdirSync('.friday', {recursive:true, mode:0o700});
  return new Memory('.friday/meetings.db');
}

const help = `Friday · Node 24+
  companion <zoom|tencent> [--demo] [--trial | --watch <question> | --interactive]
    --demo 只使用随附模拟数据。实时模式经标准输入读取已授权的外部字幕，Ctrl+C 停止本地读取。
    --interactive 标准输入仅用于本地提问和控制；真实字幕须由本地启动器通过独立管道 fd 3 提供。
    环境变量 FRIDAY_MEETING_ID；Zoom 另需 FRIDAY_STREAM_ID。仅本地，不入会、不保存。
  follow --demo [--trial]     飞书离线彩排，不连接平台。默认交互，--trial 自动提问和停止。
  follow --check     仅查询当前用户活跃会议数量，不读取事件或字幕。
  follow --meeting-number <9 digits or Feishu /j/ URL> [--trial]
    本人已入会后只读跟会；不让任何人离会。仅本地、不保存。
  follow 和 companion --interactive 可随时提问，/brief 看最近发言，/digest 看全程摘录，
    /track 查问题、分歧和待办线索，/source <片段ID或〔ID v版本〕> 查上下文，
    /thread <引用> 看接下来五条发言，/follow [序号] 追问，/cues 查语义线索，
    /pulse 看当前讨论与早期重点，/review 对照问题与后续发言，/report 看 Markdown 草稿；/stop 或 Ctrl+C 仅停止本地读取。
  join --meeting-number <9 digits or Feishu /j/ URL> --leave-on-stop [--save] [--cloud] [--trial]
    --trial: 90 秒无人值守测试，第 60 秒后请求最近讨论摘录，到期停止并离会。
    会中在本终端输入问题或 /brief；/leave 或 Ctrl+C 停止采集并让机器人离会。
    默认不落库，不外发给模型。--cloud 授权将提问与相关片段发往 OpenAI。
  ask <saved-id> <question> [--cloud]    minutes <saved-id>
  listen <id> [--save] [--cloud | --watch <question>]
    --watch: 每次字幕更新后本地回答同一个问题；不入会，不调用模型。
  search <id> <term>    forget <id>`;
const [cmd, ...args] = process.argv.slice(2);
const emit = (value: unknown) => console.log(JSON.stringify(value));
const controller = new AbortController();
const { signal } = controller;
function stop() {
  controller.abort();
  if (cmd !== 'join' && cmd !== 'follow' && cmd !== 'companion') {
    process.stdin.destroy();
    process.exitCode = 130;
  }
}
async function cloud(prompt:string, max:number, signal:AbortSignal) {
  const { piModel } = await import('./pi.ts');
  return piModel(prompt, max, signal);
}

function terminal() {
  const input = createInterface({input:process.stdin, terminal:!!process.stdin.isTTY, output:process.stderr, historySize:0});
  input.on('close',stop);
  input.on('SIGINT',stop);
  const questions:Questions = ask => {
    const line = (value:string) => {
      const q = value.trim();
      if (q==='/stop' || q==='/leave') stop();
      else if (q && !signal.aborted) ask(q);
    };
    input.on('line',line);
    return () => {input.off('line',line);};
  };
  return {questions,close(){
    input.off('close',stop);
    input.off('SIGINT',stop);
    input.close();
  }};
}

async function meetingCommand(mode: 'join' | 'follow') {
  const [option, target, ...flags] = args;
  const allowed = mode === 'join' ? ['--leave-on-stop','--save','--cloud','--trial'] : ['--trial'];
  if (option !== '--meeting-number' || !target || (mode === 'join' && !flags.includes('--leave-on-stop')) ||
    flags.some(x => !allowed.includes(x)) || new Set(flags).size !== flags.length) throw Error('Usage');
  const number = meetingNumber(target);
  const trial = flags.includes('--trial');
  if (trial && (flags.includes('--cloud') || flags.includes('--save'))) throw Error('Trial must stay local');
  const db = flags.includes('--save') ? await database() : undefined;
  const input = trial ? undefined : terminal();
  const queue: string[] = [];
  const deadline = trial ? setTimeout(stop, 90_000) : undefined;
  const probe = trial ? trialProbe(emit,undefined,mode) : undefined;
  const detach = mode==='join' ? input?.questions(q=>{
    if (q.length<=500 && queue.length<8) queue.push(q);
    else emit({kind:'warning',reason:'question-limit'});
  }) : undefined;
  try {
    const success = await attend({mode, cli:bundledCli, target:number, signal, sinceMs:trial ? Date.now() : undefined, emit:probe ? event => {
      if (probe.emit(event) === false) process.exitCode = 1;
    } : emit,
      save:db?.save.bind(db), questions:mode==='follow' ? input?.questions : undefined,
      question:probe?.question ?? (mode==='join' ? () => queue.shift() : undefined), model:flags.includes('--cloud') ? cloud : undefined});
    if (!success) process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
    detach?.();
    input?.close();
    db?.close();
  }
}

async function companionCommand() {
  const [provider,...flags] = args;
  if (provider!=='zoom' && provider!=='tencent') throw Error('Usage');
  const demo = flags[0]==='--demo';
  if (demo) flags.shift();
  const trial = flags.length===1 && flags[0]==='--trial';
  const interactive = flags.length===1 && flags[0]==='--interactive';
  const watch = flags[1]?.trim();
  if (flags.length && !trial && !interactive && (flags.length!==2 || flags[0]!=='--watch' || !watch || watch.startsWith('--') || watch.length>500)) {
    throw Error('Usage');
  }
  const meetingId = demo ? 'demo' : process.env.FRIDAY_MEETING_ID ?? '';
  const streamId = demo ? 'demo-stream' : process.env.FRIDAY_STREAM_ID ?? '';
  const scope = provider==='zoom' ? {provider,meetingId,streamId} as const : {provider,meetingId} as const;
  if (!meetingId.trim() || (provider==='zoom' && !streamId.trim())) throw Error('Missing scope');
  const sinceMs = demo ? 1800000000000 : Date.now();
  // Never multiplex operator commands into the untrusted transcript pipe.
  const input = demo ? createReadStream(new URL(`../examples/${provider}.ndjson`,import.meta.url))
    : interactive ? new Socket({fd:3,readable:true,writable:false}) : process.stdin;
  let operator:ReturnType<typeof terminal> | undefined;
  let ask:((question:string)=>void) | undefined;
  const questions:Questions = handler => {
    ask = handler;
    return () => {ask = undefined;};
  };
  function startQuestions() {
    operator = terminal();
    operator.questions(q=>ask?.(q));
    emit({kind:'state',state:'ready-for-questions'});
  }
  async function* captions() {
    if (!demo && interactive) startQuestions();
    yield* lines(input);
    // Let scripted questions see the entire fixture, even on a slow disk.
    if (demo && interactive && !signal.aborted) {
      startQuestions();
      await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
    }
  }
  const close = () => input.destroy();
  signal.addEventListener('abort',close,{once:true});
  const deadline = trial && !demo ? setTimeout(stop,90_000) : undefined;
  try {
    if (!await companion({...scope,sinceMs,input:captions(),signal,demo,trial,watch,write:emit,
      questions:interactive ? questions : undefined})) process.exitCode=1;
  } finally {
    clearTimeout(deadline);
    operator?.close();
    signal.removeEventListener('abort',close);
    close();
  }
}

async function run() {
  if (cmd === '--help' || args.includes('--help')) { console.log(help); return; }
  if (cmd === 'companion') return companionCommand();
  if (cmd === 'follow' && args[0] === '--demo') {
    if (args.length!==1 && !(args.length===2 && args[1]==='--trial')) throw Error('Usage');
    const operator:Questions = ask=>{
      const input = terminal();
      const detach = input.questions(ask);
      return ()=>{detach();input.close();};
    };
    if (!await rehearseFollow(signal,emit,args.length===1 ? operator : undefined)) process.exitCode = 1;
    return;
  }
  if (cmd === 'follow' && args.length === 1 && args[0] === '--check') {
    try { emit(await checkFollow(bundledCli,signal)); }
    catch (error) {
      emit({kind:'follow-check',eventsChecked:false,code:error instanceof PlatformError ? error.code : undefined,
        reason:signal.aborted ? '已取消预检' : error instanceof PlatformError ? error.message : '无法确认活跃会议列表'});
      process.exitCode = signal.aborted ? 130 : 1;
    }
    return;
  }
  if (cmd === 'join' || cmd === 'follow') return meetingCommand(cmd);
  const id = args.shift() ?? '';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || id.startsWith('--')) throw Error('Invalid id');
  if ((cmd === 'search' && args.length === 1 && args[0].trim()) ||
      (cmd === 'ask' && args[0]?.trim() && !args[0].startsWith('--') && (args.length === 1 || (args.length === 2 && args[1] === '--cloud'))) ||
      (['minutes','forget'].includes(cmd) && args.length === 0)) {
    const db = await database();
    try {
      if (cmd === 'search') emit(db.search(id, args[0]));
      else if (cmd === 'forget') { db.remove(id); emit({forgotten:id}); }
      else {
        const view = db.load(id);
        if (!view) throw Error('No stored meeting');
        if (cmd === 'minutes') emit(minutes(view));
        else emit(await answer(view,args[0],{signal, model:args[1] === '--cloud' ? cloud : undefined}));
      }
    } finally { db.close(); }
    return;
  }
  if (cmd !== 'listen') throw Error('Usage');
  const watch = args.indexOf('--watch');
  const question = watch < 0 ? undefined : args[watch+1]?.trim();
  if (watch >= 0) {
    if (!question || question.startsWith('--') || question.length > 500 || args.includes('--cloud')) throw Error('Usage');
    args.splice(watch,2);
  }
  if (args.some(x => !['--save','--cloud'].includes(x)) || new Set(args).size !== args.length) throw Error('Usage');
  const meeting = discussion(id);
  let received = false;
  for await (const event of transcripts(lines(process.stdin))) {
    signal.throwIfAborted();
    const accepted = meeting.accept(event);
    if (!accepted) continue;
    received = true;
    emit({kind:'upsert', row:accepted});
    if (question) emit(meeting.queryLocal(question));
  }
  signal.throwIfAborted();
  if (!received) throw Error('Empty stream');
  const {view, report} = await meeting.finish({model:args.includes('--cloud') ? cloud : undefined, signal});
  signal.throwIfAborted();
  if (args.includes('--save')) {
    const db = await database();
    try {
      signal.throwIfAborted();
      db.save(id, view);
    } finally { db.close(); }
  }
  emit({kind:'end', source:'transcript-stream', saved:args.includes('--save'), ...report});
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try { await run(); }
catch {
  if (!signal.aborted || cmd === 'join' || cmd === 'follow') {
    console.error('Friday: failed. Check input, storage and syntax.\n' + help);
    process.exitCode = 1;
  }
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
}
