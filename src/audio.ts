import {discussion} from './discussion.ts';
import {links} from './links.ts';
import type {Speech} from './adapter.ts';

type Channel = 'remote' | 'mic';
const guidance={
  'connect':'检查所选识别服务或本地模型是否可用。',
  'recognizer':'识别流中断，请检查识别器状态和处理负载。',
  'recognizer-output':'识别结果无效，请核对识别器版本与时间戳。',
  'capture':'音源已中断，请重新核对目标进程、启动时间和设备。',
  'frame':'音频帧或通道时序异常，请核对采集组件和音源。',
  'drain':'尾句处理未完成，请人工核对最后一段。',
  'processing':'记录处理失败，请检查本地运行环境。',
};
type Failure=keyof typeof guidance;
type Emit = (event:Record<string,unknown>)=>void;
type Stream = {write(data:Uint8Array):void; close():Promise<void>};
type Options = {
  mic:boolean;
  emit:Emit;
  now:()=>number;
  controls:(receive:(line:string)=>void)=>()=>void;
  connect:(channel:Channel, text:(value:string,start:number,end:number)=>void, fail:()=>void, signal:AbortSignal)=>Promise<Stream>;
  capture:(signal:AbortSignal)=>AsyncIterable<string>;
  // Trusted host injection only; no environment-driven model or automatic uploads.
  pulseModel?:(prompt:string,maxTokens:number,signal:AbortSignal)=>Promise<string>;
};

// The native helper supplies silence on the same 20 ms clock for both streams.
// Activity is a level meter, not a speech classifier or a transmission gate.
function counters() { return {receivedMs:0,aboveThresholdMs:0}; }

export function meter(stats=counters()) {
  let active = false, tail = 0;
  return (frame:Buffer) => {
    let energy = 0;
    for (let i=0;i<640;i+=2) energy += frame.readInt16LE(i)**2;
    stats.receivedMs+=20;
    if (energy >= 320*300**2) { tail = 15; stats.aboveThresholdMs+=20; }
    else if (tail) tail--;
    if (active !== (tail>0)) return active = tail>0;
  };
}

export async function audioMeeting({mic,emit,now,controls,connect,capture,pulseModel}:Options) {
  const core = discussion('Friday');
  const channels:Channel[] = mic ? ['remote','mic'] : ['remote'];
  const totals = {remote:counters(),mic:counters()};
  const origin = now();
  let stopped = false, paused = false, failed = false, serial = 0;
  let watching = false;
  let coaching=false, lastHint=-Infinity;
  const window:Speech[]=[];
  const consider=(row:Speech)=>{
    window.push(row);
    if (window.length>4) window.shift();
    if (window.length!==4 || now()-lastHint<60000) return;
    const rows=window.map(s=>({...s,topic:1})).sort((a,b)=>a.atMs-b.atMs);
    if (rows[0].segment!==window[0].segment || rows[1].atMs===rows[0].atMs) return;
    const first=links({gaps:[],rows})
      .find(m=>m.question.segment===rows[0].segment);
    if (!first || first.response) return;
    lastHint=now();
    emit({kind:'coach',source:'local',question:first.question,text:rows[0].text,
      prompt:'后三条发言未匹配到相关关键词。要回看原问题吗？这不代表问题尚未解决。'});
  };
  let gapStart:number|undefined, inGap=false;
  let abort = new AbortController();
  let pending:AbortController|undefined;
  const cancelPulse=()=>{pending?.abort();pending=undefined;};
  let wake = ()=>{};
  let cause:Failure|undefined;
  const fail = (reason:Failure) => {
    cause ??= reason;
    failed = true; stopped = true; cancelPulse(); abort.abort(); wake();
  };
  const detach = controls(raw=>{
    const line = raw.trim();
    if (stopped || !line) return;
    if (line.length>500) return emit({kind:'warning',reason:'question-limit'});
    cancelPulse();
    if (line==='/stop') { stopped=true; abort.abort(); wake(); }
    else if (line==='/pause') {
      paused=true; window.length=0; core.warn('paused'); abort.abort();
      if (!inGap) gapStart ??= Math.round(now()-origin);
    } else if (line==='/resume') { paused=false; wake(); }
    else if (line==='/coach on' || line==='/coach off') {
      coaching=line==='/coach on'; window.length=0;
      emit({kind:'coach-mode',enabled:coaching});
    }
    else if (line==='/track on' || line==='/track off') {
      watching=line==='/track on';
      emit({kind:'tracking-mode',enabled:watching});
      if (watching) emit(core.queryLocal('/track'));
    }
    else if (line==='/pulse' && pulseModel && !paused && !abort.signal.aborted) {
      const task=pending=new AbortController();
      // Never await inference on the audio path or deliver a stale answer after stop.
      void core.query(line,{model:pulseModel,signal:task.signal}).then(result=>{
        if (pending!==task) return;
        pending=undefined;
        emit(result);
      },()=>{
        if (pending!==task) return;
        pending=undefined;
        emit(core.queryLocal('/pulse'));
      }).catch(()=>fail('processing'));
    }
    else emit(core.queryLocal(line));
  });
  try {
    while (!stopped) {
      if (paused) {
        const waiting = new Promise<void>(resolve=>{ wake=resolve; });
        emit({kind:'state',state:'paused'});
        await waiting;
        continue;
      }
      abort = new AbortController();
      const {signal} = abort;
      const onError = (error:unknown,reason:Failure) => {
        if (!signal.aborted || error!==signal.reason) fail(reason);
      };
      const streams = new Map<Channel,Stream>();
      const next = {remote:0,mic:0};
      const levels = {remote:meter(totals.remote),mic:meter(totals.mic)};
      let base = 0, sealed = false, stage:Failure='connect';
      try {
        emit({kind:'state',state:'connecting',channels});
        const open = async (channel:Channel) => {
          if (signal.aborted) return;
          const stream = await connect(channel,(text,start,end)=>{
            if (sealed || failed) return;
            if (!Number.isFinite(start) || !Number.isFinite(end) || start<0 || end<start ||
                !next[channel] || start>=next[channel] || typeof text!=='string' || !text.trim() || text.length>16384) return fail('recognizer-output');
            const id = `a${++serial}`;
            try {
              const row = core.accept({type:'speech',segment:id,id,revision:1,text,
                speaker:channel==='mic'?'本机麦克风':'应用音频', atMs:base+Math.round(start)});
              emit({kind:'upsert',row});
              if (watching && !signal.aborted) emit(core.queryLocal('/track'));
              if (coaching && row && !signal.aborted) consider(row);
            } catch { fail('processing'); }
          },()=>{ if (!sealed) fail('recognizer'); },signal);
          streams.set(channel,stream);
        };
        // Abort siblings on first failure, but collect late successes for cleanup.
        await Promise.all(channels.map(channel=>open(channel).catch(error=>onError(error,'connect'))));
        if (signal.aborted) continue;
        base = Math.round(now()-origin);
        if (inGap) { base=core.boundary('resume',base); inGap=false; }
        let ready = false;
        stage='capture';
        for await (const line of capture(signal)) {
          if (signal.aborted) break;
          stage='frame';
          if (line.length>2048) throw Error('Frame limit');
          const {channel,atMs,pcm}:{channel:Channel;atMs:number;pcm:string} = JSON.parse(line);
          const stream = streams.get(channel);
          if (!stream || atMs!==next[channel] || typeof pcm!=='string' || pcm.length!==856) throw Error('Unexpected frame');
          const data = Buffer.from(pcm,'base64');
          if (data.length!==640 || data.toString('base64')!==pcm) throw Error('Invalid PCM');
          next[channel]+=20;
          if (mic && Math.abs(next.remote-next.mic)>1000) throw Error('Clock drift');
          stage='recognizer';
          stream.write(data);
          if (signal.aborted) break;
          stage='processing';
          if (!ready && channels.every(c=>next[c]>0)) {
            ready=true; emit({kind:'state',state:'streaming',channels});
          }
          const active = levels[channel](data);
          if (active!==undefined) emit({kind:'activity',channel,active,atMs:base+atMs});
          stage='capture';
        }
        if (!signal.aborted) fail('capture');
      } catch (error) {
        onError(error,stage);
      }
      finally {
        const results = await Promise.allSettled([...streams.values()].map(async s=>s.close()));
        sealed = true;
        if (gapStart!==undefined) {
          core.boundary('pause',gapStart); inGap=true; gapStart=undefined;
        }
        if (results.some(r=>r.status==='rejected')) fail('drain');
      }
    }
  } finally { cancelPulse(); detach(); }
  if (failed) core.warn('interrupted');
  const {report} = await core.finish();
  for (const channel of channels) {
    const {receivedMs,aboveThresholdMs}=totals[channel];
    emit({kind:'audio-summary',channel,receivedMs,aboveThresholdMs,
      status:!receivedMs?'no-frames':aboveThresholdMs?'signal-detected':'below-threshold'});
  }
  if (cause) emit({kind:'recovery',reason:cause,confirmed:report.count,automaticRetry:false,
    notice:guidance[cause]+' 下方仅含已确认内容，可能缺少尾句。未自动保存。请重新确认授权和目标后再开启新会话。'});
  emit({kind:'end',outcome:failed?'interrupted':'stopped',saved:false,...report});
  return !failed && report.count>0;
}
