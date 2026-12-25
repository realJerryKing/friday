import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const modelDir = fileURLToPath(new URL('../.local/sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05/',import.meta.url));

// One subprocess per source: native crashes cannot take down the meeting runtime.
export async function openLocal(text:(value:string,start:number,end:number)=>void,fail:()=>void,
                                signal:AbortSignal,dir=process.env.FRIDAY_ASR_DIR || modelDir) {
  signal.throwIfAborted();
  const child = fork(new URL('./local-decoder.ts',import.meta.url),[dir],{
    execArgv:[],serialization:'advanced',stdio:['ignore','ignore','ignore','ipc'],
    env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,
      FRIDAY_ENDPOINT:process.env.FRIDAY_ENDPOINT==='fast' ? 'fast' : undefined},
  });
  const ready = Promise.withResolvers<void>();
  const exited = new Promise<void>(resolve=>child.once('close',()=>resolve()));
  let started=false, closing=false, broken=false, drained=false, pending=0;
  const error = Error('Local ASR unavailable or interrupted');
  function interrupt() {
    if (broken) return;
    broken=true;
    child.kill();
    if (!started) ready.reject(signal.aborted ? signal.reason : error);
    else fail();
  }
  const startup=setTimeout(interrupt,30000);
  signal.addEventListener('abort',interrupt,{once:true});
  child.on('error',interrupt);
  child.on('close',code=>{if (code!==0 || !drained) interrupt();});
  child.on('message',(msg:{kind:string;value?:string;start?:number;end?:number})=>{
    if (broken) return;
    if (msg.kind==='ready') {
      signal.removeEventListener('abort',interrupt);
      started=true; ready.resolve();
    } else if (msg.kind==='ack') pending--;
    else if (msg.kind==='done' && closing && !pending) drained=true;
    else if (msg.kind==='text' && typeof msg.value==='string') text(msg.value,msg.start!,msg.end!);
    else interrupt();
  });
  try { await ready.promise; }
  catch (e) { await exited; throw e; }
  finally { clearTimeout(startup); signal.removeEventListener('abort',interrupt); }
  return {
    write(frame:Uint8Array) {
      // Bound the undelivered audio backlog to two seconds, never silently skip frames.
      if (closing || broken || frame.length!==640 || pending>=100) throw error;
      pending++;
      child.send(frame);
    },
    async close() {
      const timeout=setTimeout(interrupt,8000);
      try {
        if (!closing && !broken) { closing=true; child.send('finish'); }
        await exited;
        if (broken || !drained) throw error;
      } finally { clearTimeout(timeout); }
    },
  };
}
