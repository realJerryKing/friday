import {resolve} from 'node:path';
import {recoverPair} from '../src/podcast-wav.ts';

const args=process.argv.slice(2);
if(args.length!==1||!args[0].trim()||args[0].startsWith('-')){
  console.error('Usage: node scripts/recover-podcast.ts <segment-directory>');
  process.exitCode=2;
}else{
  try{console.log(JSON.stringify(recoverPair(resolve(args[0]))));}
  catch{
    console.error('Friday: 无法恢复。请检查分段目录中的两条 WAV、可写权限及可用空间；保留原件。');
    process.exitCode=1;
  }
}
