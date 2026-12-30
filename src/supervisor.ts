import processes, {type ChildProcess} from 'node:child_process';
import {accessSync,constants} from 'node:fs';
import {delimiter,isAbsolute,join} from 'node:path';

type Start={type:'start';pid:number;started:string;mic:boolean}|{type:'rehearse';mic:boolean}|
  {type:'podcast';pid:number;started:string;mic:true;recordConsent:true;parent:string};
type Command='pause'|'resume'|'stop';

// fork defaults to the host executable (possibly Electron). Resolve Node without
// searching the current project or passing the host PATH, flags or secrets on.
function externalNode() {
  const windows=process.platform==='win32';
  const dirs=(process.env.PATH??'').split(delimiter);
  if(windows && process.env.ProgramFiles) dirs.push(join(process.env.ProgramFiles,'nodejs'));
  for(const dir of dirs) {
    if(!isAbsolute(dir)) continue;
    const exe=join(dir,windows?'node.exe':'node');
    try { accessSync(exe,constants.X_OK); return exe; } catch { /* next PATH entry */ }
  }
  throw Error('Node unavailable');
}

export function launch(start:Start,event:(e:Record<string,unknown>)=>void,exit:()=>void) {
  let child:ChildProcess;
  let closed=false, ended=false, stopping=false, terminating=false;
  let timeout:NodeJS.Timeout|undefined;
  function terminate() {
    if(closed || terminating || !child?.pid) return;
    terminating=true;
    child.kill('SIGKILL');
  }
  function finish() {
    if(closed) return;
    closed=true;
    clearTimeout(timeout);
    process.off('exit',terminate);
    try { if(!ended) event({kind:'end',outcome:'interrupted'}); }
    finally { exit(); }
  }
  function post(message:Start|{type:Command}) {
    if(closed || terminating || !child) return;
    if(!child.connected) return terminate();
    try { child.send(message,error=>{if(error) terminate();}); }
    catch { terminate(); }
  }
  function send(type:Command) {
    if(closed || stopping || terminating || !child) return;
    if(start.type==='podcast'){
      clearTimeout(timeout);
      timeout=setTimeout(terminate,20000);
    }
    if(type==='stop') {
      stopping=true;
      clearTimeout(timeout);
      // Allow the local decoders' eight-second final flush before escalation.
      timeout=setTimeout(terminate,12000);
    }
    post({type});
  }
  try {
    const worker=start.type==='podcast'?'../src/podcast-worker.ts':'../src/companion-worker.ts';
    child=processes.fork(new URL(worker,import.meta.url),[],{
      execPath:externalNode(),execArgv:[],windowsHide:true,
      stdio:['ignore','ignore','ignore','ipc'],
      env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR},
    });
  } catch {
    queueMicrotask(finish);
    return {send,dispose:terminate};
  }
  process.once('exit',terminate);
  // A failed send, disconnect or terminal message is not proof of process exit.
  child.once('close',finish);
  child.once('exit',()=>setImmediate(finish)); // close can be absent after IPC disconnect
  child.on('error',terminate);
  child.once('disconnect',()=>{
    if(!closed && !ended) terminate();
  });
  timeout=setTimeout(terminate,45000);
  child.on('message',message=>{
    if(closed || terminating || ended || !message || typeof message!=='object' || Array.isArray(message)) return;
    const row=message as Record<string,unknown>;
    if(typeof row.kind!=='string') return;
    if(!stopping) clearTimeout(timeout);
    if(!stopping && start.type==='podcast' && row.kind!=='end' && row.state!=='paused') timeout=setTimeout(terminate,20000);
    if(row.kind==='end') {
      ended=true;
      if(!stopping) timeout=setTimeout(terminate,12000);
      stopping=true;
    }
    event(row);
  });
  post(start);
  return {send,dispose:terminate};
}
