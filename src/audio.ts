import {discussion} from './discussion.ts';

type Channel = 'remote' | 'mic';
type Emit = (event:Record<string,unknown>)=>void;
type Stream = {write(data:Uint8Array):void; close():Promise<void>};
type Options = {
  mic:boolean;
  emit:Emit;
  now:()=>number;
  controls:(receive:(line:string)=>void)=>()=>void;
  connect:(channel:Channel, text:(value:string,start:number,end:number)=>void, fail:()=>void, signal:AbortSignal)=>Promise<Stream>;
  capture:(signal:AbortSignal)=>AsyncIterable<string>;
};

// The native helper supplies silence on the same 20 ms clock for both streams.
// Activity is a level meter, not a speech classifier or a transmission gate.
export function meter() {
  let active = false, tail = 0;
  return (frame:Buffer) => {
    let energy = 0;
    for (let i=0;i<640;i+=2) energy += frame.readInt16LE(i)**2;
    if (energy >= 320*300**2) tail = 15;
    else if (tail) tail--;
    if (active !== (tail>0)) return active = tail>0;
  };
}

export async function audioMeeting({mic,emit,now,controls,connect,capture}:Options) {
  const core = discussion('Friday');
  const channels:Channel[] = mic ? ['remote','mic'] : ['remote'];
  const origin = now();
  let stopped = false, paused = false, failed = false, serial = 0;
  let gapStart:number|undefined, inGap=false;
  let abort = new AbortController();
  let wake = ()=>{};
  const fail = () => { failed = true; stopped = true; abort.abort(); wake(); };
  const detach = controls(raw=>{
    const line = raw.trim();
    if (stopped || !line) return;
    if (line==='/stop') { stopped=true; abort.abort(); wake(); }
    else if (line==='/pause') {
      paused=true; core.warn('paused'); abort.abort();
      if (!inGap) gapStart ??= Math.round(now()-origin);
    } else if (line==='/resume') { paused=false; wake(); }
    else if (line.length<=500) emit(core.queryLocal(line));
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
      const streams = new Map<Channel,Stream>();
      const next = {remote:0,mic:0};
      const levels = {remote:meter(),mic:meter()};
      let base = 0, sealed = false;
      try {
        emit({kind:'state',state:'connecting',channels});
        for (const channel of channels) {
          if (signal.aborted) break;
          const stream = await connect(channel,(text,start,end)=>{
            if (sealed || failed) return;
            if (!Number.isFinite(start) || !Number.isFinite(end) || start<0 || end<start ||
                !next[channel] || start>=next[channel] || !text.trim() || text.length>16384) return fail();
            const id = `a${++serial}`;
            try {
              const row = core.accept({type:'speech',segment:id,id,revision:1,text,
                speaker:channel==='mic'?'本机麦克风':'应用音频', atMs:base+Math.round(start)});
              emit({kind:'upsert',row});
            } catch { fail(); }
          },()=>{ if (!sealed) fail(); },signal);
          streams.set(channel,stream);
        }
        if (signal.aborted) continue;
        base = Math.round(now()-origin);
        if (inGap) { base=core.boundary('resume',base); inGap=false; }
        let ready = false;
        for await (const line of capture(signal)) {
          if (signal.aborted) break;
          if (line.length>2048) throw Error('Frame limit');
          const {channel,atMs,pcm}:{channel:Channel;atMs:number;pcm:string} = JSON.parse(line);
          const stream = streams.get(channel);
          if (!stream || atMs!==next[channel] || typeof pcm!=='string' || pcm.length!==856) throw Error('Unexpected frame');
          const data = Buffer.from(pcm,'base64');
          if (data.length!==640 || data.toString('base64')!==pcm) throw Error('Invalid PCM');
          next[channel]+=20;
          if (mic && Math.abs(next.remote-next.mic)>1000) throw Error('Clock drift');
          stream.write(data);
          if (!ready && channels.every(c=>next[c]>0)) {
            ready=true; emit({kind:'state',state:'streaming',channels});
          }
          const active = levels[channel](data);
          if (active!==undefined) emit({kind:'activity',channel,active,atMs:base+atMs});
        }
        if (!signal.aborted) fail();
      } catch (error) {
        if (!signal.aborted || error!==signal.reason) fail();
      }
      finally {
        const results = await Promise.allSettled([...streams.values()].map(async s=>s.close()));
        sealed = true;
        if (gapStart!==undefined) {
          core.boundary('pause',gapStart); inGap=true; gapStart=undefined;
        }
        if (results.some(r=>r.status==='rejected')) fail();
      }
    }
  } finally { detach(); }
  if (failed) core.warn('interrupted');
  const {report} = await core.finish();
  emit({kind:'end',outcome:failed?'interrupted':'stopped',saved:false,...report});
  return !failed && report.count>0;
}
