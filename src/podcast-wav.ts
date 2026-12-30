import {closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, renameSync, writeSync} from 'node:fs';
import {join} from 'node:path';

// One block contains exactly 20 ms of mono signed little-endian PCM.
export const rate=48000, blockBytes=960*3, segmentBlocks=3000;
export const bytesPerHour=rate*3*2*3600;
const tracks=['host','guests'] as const;
const limit=segmentBlocks*blockBytes;

function header(size:number) {
  const h=Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36+size,4); h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16); h.writeUInt16LE(1,20); h.writeUInt16LE(1,22);
  h.writeUInt32LE(rate,24); h.writeUInt32LE(rate*3,28);
  h.writeUInt16LE(3,32); h.writeUInt16LE(24,34);
  h.write('data',36); h.writeUInt32LE(size,40);
  return h;
}

function put(fd:number,data:Buffer,at:number) {
  for(let n=0;n<data.length;){
    const written=writeSync(fd,data,n,data.length-n,at+n);
    if(!written) throw Error('Short WAV write');
    n+=written;
  }
}

function release(fds:number[]) {
  let failed=false;
  for(const fd of fds.splice(0)) try { closeSync(fd); } catch { failed=true; }
  if(failed) throw Error('WAV close failed');
}

// Owned by the recording worker only. A new directory is mandatory for each pair.
export function openPair(directory:string) {
  mkdirSync(directory,{mode:0o700});
  const files=tracks.map(track=>join(directory,track+'.wav'));
  const fds:number[]=[];
  let size=0;
  try {
    for(const file of files){
      const fd=openSync(file+'.part','wx',0o600);
      fds.push(fd); put(fd,header(0),0);
    }
  } catch(error) { release(fds); throw error; }
  return {
    get blocks(){return size/blockBytes;},
    append(host:Buffer,guests:Buffer){
      if(fds.length!==2 || size>=limit || host.length!==blockBytes || guests.length!==blockBytes)
        throw Error('Invalid WAV block');
      try {
        put(fds[0],host,44+size); put(fds[1],guests,44+size);
        size+=blockBytes;
        if(size%(50*blockBytes)===0) fds.forEach(fd=>fsyncSync(fd));
      } catch(error) { release(fds); throw error; }
    },
    abandon(){release(fds);},
    finish(){
      if(fds.length!==2) throw Error('Closed WAV pair');
      try {
        for(const fd of fds){put(fd,header(size),0); fsyncSync(fd);}
      } finally {release(fds);}
      for(const file of files) renameSync(file+'.part',file);
      return size/blockBytes*20;
    }
  };
}

function readExact(fd:number,buf:Buffer,offset:number){
  for(let n=0;n<buf.length;){
    const got=readSync(fd,buf,n,buf.length-n,offset+n);
    if(!got) throw Error('Truncated WAV');
    n+=got;
  }
}

// Never patch the original. A crash can leave only one of the two files renamed.
export function recoverPair(directory:string){
  if(!lstatSync(directory).isDirectory()) throw Error('Invalid segment');
  const fds:number[]=[];
  try {
    const lengths=tracks.map(track=>{
      const file=join(directory,track+'.wav');
      const partial=lstatSync(file+'.part',{throwIfNoEntry:false});
      const done=lstatSync(file,{throwIfNoEntry:false});
      if((partial && done) || !(partial??done)?.isFile()) throw Error('Missing or ambiguous track');
      const fd=openSync(partial?file+'.part':file,'r'); fds.push(fd);
      const size=fstatSync(fd).size-44;
      if(size<blockBytes || size>limit) throw Error('Invalid segment length');
      const h=Buffer.alloc(44); readExact(fd,h,0);
      // Size fields can be stale after an interrupted finalization.
      if(partial){h.writeUInt32LE(36,4);h.writeUInt32LE(0,40);}
      if(!h.equals(header(partial?0:size))) throw Error('Unsupported WAV format');
      return size;
    });
    const blocks=Math.floor(Math.min(...lengths)/blockBytes);
    const output=mkdtempSync(join(directory,'recovered-'));
    const pair=openPair(join(output,'audio'));
    try {
      const a=Buffer.alloc(blockBytes),b=Buffer.alloc(blockBytes);
      for(let i=0;i<blocks;i++){
        readExact(fds[0],a,44+i*blockBytes);readExact(fds[1],b,44+i*blockBytes);
        pair.append(a,b);
      }
      return {output:join(output,'audio'),durationMs:pair.finish(),excludedBytes:lengths.map(n=>n-blocks*blockBytes)};
    } finally {pair.abandon();}
  } finally {release(fds);}
}
