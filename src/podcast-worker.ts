import {isAbsolute} from 'node:path';
import {nativeFrames,parseAudio} from './windows-audio.ts';
import {podcastSession} from './podcast-session.ts';
import {podcastFrames} from './podcast-frames.ts';

type Message=Record<string,unknown>;
type Controls=(command:'pause'|'resume'|'stop')=>void;
type Options={
  capture:(signal:AbortSignal)=>AsyncIterable<string>;
  listen:(receive:Controls)=>()=>void;
  emit:(event:Message)=>void;
};

export function recordingArgs(start:Message){
  const {type,pid,started,mic,recordConsent,parent}=start;
  if(type!=='podcast'||mic!==true||recordConsent!==true||!Number.isInteger(pid)||typeof started!=='string'||
    typeof parent!=='string'||!isAbsolute(parent))throw Error('Recording consent and local directory required');
  const args=parseAudio(['--pid',String(pid),'--started',started,'--consent','--levels','--mic']).native;
  return {args:[...args,'--podcast'],parent};
}

// No audio leaves this process via IPC. Pause acknowledges only after the
// native source has exited and both files have been sealed.
export async function record(parent:string,{capture,listen,emit}:Options){
  const session=podcastSession(parent);
  let stopped=false,paused=false,abort=new AbortController(),wake=()=>{};
  const detach=listen(command=>{
    if(stopped)return;
    if(command==='stop')stopped=true;
    else paused=command==='pause';
    if(stopped||paused)abort.abort();
    wake();
  });
  let reason='capture',failed=false;
  const update=(state:string,levels?:unknown)=>emit({kind:'recording',...session.status(),state,levels});
  try {
    while(!stopped){
      if(paused){
        const waiting=new Promise<void>(resolve=>{wake=resolve;});
        update('paused');await waiting;continue;
      }
      reason='storage';session.resume();
      const epoch=session.status().epoch;
      abort=new AbortController();
      const frames=podcastFrames();
      reason='capture';update('connecting');
      if(!abort.signal.aborted)for await(const line of capture(abort.signal)){
        if(abort.signal.aborted)break;
        reason='format';
        const pair=frames.read(line);
        if(pair){
          reason='storage';
          session.append(epoch,pair.atMs,pair.host,pair.guests);
          if(pair.atMs%500===0)update('recording',frames.levels());
        }
        reason='capture';
      }
      if(!abort.signal.aborted)throw Error('Source ended');
      reason='storage';session.pause();
    }
  }catch{failed=true;}
  finally{
    abort.abort();detach();
    try{session.stop();}catch{failed=true;reason='storage';}
    emit({kind:'end',...session.status(),outcome:failed?'interrupted':'stopped',...(failed?{reason}:{})});
  }
}

if(import.meta.main && process.send){
  process.once('message',async (start:Message)=>{
    let stop=()=>{};
    const emit=(event:Message)=>{
      if(process.connected)process.send!(event,(error:Error|null)=>{if(error)stop();});
    };
    try{
      if(process.platform!=='win32'||!process.connected)throw Error();
      const {parent,args}=recordingArgs(start);
      await record(parent,{emit,capture:signal=>nativeFrames(args,signal),listen:receive=>{
        stop=()=>receive('stop');
        const command=(msg:Message)=>{
          if(msg?.type==='stop'||msg?.type==='pause'||msg?.type==='resume')receive(msg.type);
        };
        process.once('disconnect',stop);process.on('message',command);
        return ()=>{process.off('message',command);process.off('disconnect',stop);};
      }});
    }catch{emit({kind:'end',outcome:'interrupted',reason:'startup'});}
    finally{if(process.connected)process.disconnect();}
  });
}
