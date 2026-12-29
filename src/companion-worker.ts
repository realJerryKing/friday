import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {audioMeeting} from './audio.ts';
import {openLocal} from './local-asr.ts';
import {nativeFrames,parseAudio} from './windows-audio.ts';

type Event=Record<string,unknown>;
type Channel='remote'|'mic';

export function levelMeter(channel:Channel,emit:(event:Event)=>void,now=()=>performance.now()) {
  let next=0;
  return (frame:Uint8Array)=>{
    const time=now();
    if (time<next) return;
    next=time+100;
    const data=new DataView(frame.buffer,frame.byteOffset,frame.byteLength);
    let energy=0;
    for (let i=0;i<data.byteLength;i+=2) energy+=data.getInt16(i,true)**2;
    emit({kind:'level',channel,value:Math.sqrt(energy/(frame.length/2))/32768});
  };
}

// A fresh epoch starts at zero, just like the native helper after resume.
async function* sample(mic:boolean,signal:AbortSignal,stop:()=>void,progress:(value:number)=>void,cursor:{offset:number}) {
  const pcm=await readFile(new URL('../.local/trial-zh.pcm',import.meta.url)).catch(error=>{
    if(error.code!=='ENOENT')throw error;
    return readFile(new URL('../.local/test-zh.pcm',import.meta.url));
  });
  if (!pcm.length || pcm.length%2 || pcm.length>=30*32000) throw Error('Invalid sample');
  const origin=performance.now();
  const start=cursor.offset;
  for (let i=start;i<pcm.length;i+=640) {
    const atMs=(i-start)/32;
    await delay(Math.max(0,origin+atMs-performance.now()));
    if (signal.aborted) return;
    const chunk=Buffer.alloc(640);
    pcm.copy(chunk,0,i,i+640);
    const frame={atMs,pcm:chunk.toString('base64')};
    yield JSON.stringify({channel:'remote',...frame});
    if (mic && !signal.aborted) yield JSON.stringify({channel:'mic',...frame});
    cursor.offset=i+640;
    if(i%3200===0 || cursor.offset>=pcm.length) progress(Math.min(1,cursor.offset/pcm.length));
  }
  if (!signal.aborted) stop();
}

function worker() {
  process.env.FRIDAY_ENDPOINT='fast';
  let control:((line:string)=>void)|undefined;
  const stop=()=>control?.('/stop');
  const emit=(event:Event)=>{
    if (event.kind==='end' && event.outcome==='interrupted') process.exitCode=1;
    if (process.connected) process.send!(event,(error:Error|null)=>{if (error) stop();});
  };
  const finish=()=>{if (process.connected) process.disconnect();};
  process.once('disconnect',stop);
  process.once('message',async (message:Event)=>{
    try {
      if (!process.connected || message?.type==='stop') return;
      const [major,minor]=process.versions.node.split('.').map(Number);
      if (major<24 || (major===24 && minor<2)) throw Error();
      const {type,mic,pid,started}=message;
      if (typeof mic!=='boolean') throw Error();
      let native:string[]|undefined;
      if (type==='start') {
        if (process.platform!=='win32' || !Number.isInteger(pid) || typeof started!=='string') throw Error();
        native=parseAudio(['--pid',String(pid),'--started',started,'--consent','--local',...(mic?['--mic']:[])]).native;
      } else if (type!=='rehearse') throw Error();
      const command=(msg:Event)=>{
        if (msg?.type==='pause' || msg?.type==='resume' || msg?.type==='stop') control?.('/'+msg.type);
      };
      const cursor={offset:0};
      await audioMeeting({mic,emit,now:()=>performance.now(),
        controls:receive=>{
          control=receive;
          process.on('message',command);
          return ()=>{process.off('message',command);control=undefined;};
        },
        capture:signal=>native ? nativeFrames(native,signal) : sample(mic,signal,stop,value=>emit({kind:'progress',value}),cursor),
        connect:async (channel,text,fail,signal)=>{
          const stream=await openLocal(text,fail,signal);
          const meter=levelMeter(channel,emit);
          return {write(frame){stream.write(frame);meter(frame);},close:()=>stream.close()};
        },
      });
    } catch {
      emit({kind:'recovery',reason:'processing',confirmed:0,automaticRetry:false,notice:'请检查启动参数与本地环境。'});
      emit({kind:'end',outcome:'interrupted',saved:false,count:0});
    } finally { finish(); }
  });
}

if (import.meta.main && process.send) worker();
