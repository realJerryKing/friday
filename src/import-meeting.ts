import {open} from 'node:fs/promises';
import {review} from './import-review.ts';
export * from './import-review.ts';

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
