import {open} from 'node:fs/promises';
import {parseAgenda} from '../vendor/live-meeting/agenda.mjs';
import {minutes} from './panel-minutes.ts';

export type Caption = {id:string; sourceId:string; source:'mic'|'remote'|'unknown';
  atMs:number; endMs:number; text:string; speaker:string; refined?:string};

function clean(value:unknown,max:number):value is string {
  return typeof value==='string' && value.length<=max && !!value.trim() &&
    value.isWellFormed() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
}

export function captions(input:string):Caption[] {
  const rows:Caption[]=[], seen=new Set<string>();
  for (const [i,line] of input.split('\n').entries()) {
    if(!line.trim()) continue;
    try {
      if(rows.length>=30000 || line.length>65536) throw Error();
      const {id,t0,t1,text,source,speaker,speakerName,refined}=JSON.parse(line);
      const key=Number.isSafeInteger(id)?String(id):id;
      if(!clean(key,256) || seen.has(key) || !clean(text,4096) || !Number.isFinite(t0) ||
        !Number.isFinite(t1) || t0<0 || t1<t0 || t1>86400 ||
        (refined!=null && refined!=='' && !clean(refined,4096)) ||
        (speakerName!=null && speakerName!=='' && !clean(speakerName,128))) throw Error();
      seen.add(key);
      const track=source==='mic'||source==='remote'?source:'unknown';
      const label=speakerName || (Number.isSafeInteger(speaker)&&speaker>0?`#${speaker}`:'?');
      rows.push({id:String(rows.length+1),sourceId:key,atMs:Math.round(t0*1000),endMs:Math.round(t1*1000),
        source:track,speaker:`${track}:${label}`,text,...(refined?{refined}:{})});
    } catch {throw Error(`Invalid transcript line ${i+1}`);}
  }
  if(!rows.length) throw Error('Empty transcript');
  return rows.sort((a,b)=>a.atMs-b.atMs);
}

type Citation=Pick<Caption,'id'|'sourceId'|'speaker'|'atMs'|'endMs'> & {quote:string};
export function verify(rows:readonly Caption[],ref:Citation) {
  const row=rows.find(r=>r.id===ref.id);
  return !!row && row.sourceId===ref.sourceId && row.speaker===ref.speaker && row.atMs===ref.atMs &&
    row.endMs===ref.endMs && clean(ref.quote,4096) && row.text.includes(ref.quote);
}

export function review(input:string,plan?:string,filename='') {
  const rows=captions(input);
  const agenda=plan===undefined?undefined:parseAgenda(plan,filename);
  if(agenda && (!agenda.entries.length || agenda.warnings.length)) throw Error('Invalid agenda');
  const draft=minutes(rows,[]).map(({kind,id,text})=>{
    const {sourceId,speaker,atMs,endMs}=rows.find(r=>r.id===id)!;
    const citation={id,sourceId,speaker,atMs,endMs,quote:text};
    if(!verify(rows,citation)) throw Error('Invalid citation');
    return {kind,citation};
  });
  return {format:'friday-review-v1',plannedOnly:agenda?.entries.map(({startMin,endMin,topic})=>({startMin,endMin,topic})),
    rows,draft,verification:'literal-only'};
}

async function readBounded(path:string,limit:number) {
  const file=await open(path,'r');
  try {
    const stat=await file.stat();
    if(!stat.isFile() || stat.size>limit) throw Error();
    const data=Buffer.alloc(stat.size+1);
    let n=0;
    while(n<data.length){
      const {bytesRead}=await file.read(data,n,data.length-n,null);
      if(!bytesRead) break;
      n+=bytesRead;
    }
    if(n!==stat.size) throw Error();
    return new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,n));
  } finally {await file.close();}
}

export async function runImport(args:string[]) {
  const [consent,file,flag,agenda]=args;
  if(consent!=='--consent' || !file || !/\.jsonl$/i.test(file) ||
    !(args.length===2 || (args.length===4 && flag==='--agenda' && /\.(csv|json|txt)$/i.test(agenda))))
    throw Error('Invalid arguments');
  return review(await readBounded(file,16*1024*1024),agenda?await readBounded(agenda,65536):undefined,agenda);
}

if(import.meta.main) runImport(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result))).catch(error=>{
  const detail=/^Invalid transcript line \d+$/.test(error.message)?error.message:'检查授权、文件格式与大小';
  console.error(`Friday: ${detail}。用法：node src/import-meeting.ts --consent transcript.jsonl [--agenda agenda.csv]`);
  process.exitCode=1;
});
