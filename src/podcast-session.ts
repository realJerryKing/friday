import {mkdtempSync,statfsSync} from 'node:fs';
import {join} from 'node:path';
import {blockBytes,bytesPerHour,openPair,segmentBlocks} from './podcast-wav.ts';

const reserve=64*1024**2;
function available(dir:string){
  const s=statfsSync(dir);
  return s.bavail*s.bsize;
}

// Each epoch starts with a fresh capture clock. No queued data crosses a pause.
export function podcastSession(parent:string,free=available){
  const dir=mkdtempSync(join(parent,'friday-podcast-'));
  let pair:ReturnType<typeof openPair>|undefined;
  let state:'recording'|'paused'|'stopped'|'failed'='recording';
  let epoch=1,blocks=0,segment=0,next=0,remaining=0;
  function capacity(){
    const bytes=free(dir)-reserve;
    if(!Number.isFinite(bytes)||bytes<bytesPerHour/3600)throw Error('Insufficient recording space');
    remaining=Math.floor(bytes*3600/bytesPerHour);
  }
  capacity();
  function seal(){
    try {pair?.finish();} catch(error){state='failed';throw error;}
    finally {pair=undefined;}
  }
  return {
    status:()=>({dir,state,epoch,segment,durationMs:blocks*20,remainingSeconds:remaining,lowSpace:remaining<600}),
    append(sourceEpoch:number,atMs:number,host:Buffer,guests:Buffer){
      if(state!=='recording'||sourceEpoch!==epoch)return false;
      try {
        if(atMs!==next || host.length!==blockBytes || guests.length!==blockBytes)throw Error('Podcast clock or format mismatch');
        if(next%1000===0)capacity();
        pair??=openPair(join(dir,String(++segment).padStart(6,'0')));
        pair.append(host,guests);next+=20;blocks++;
        if(pair.blocks===segmentBlocks)seal();
        return true;
      } catch(error){state='failed';seal();throw error;}
    },
    pause(){if(state==='recording'){state='paused';seal();}},
    resume(){if(state==='paused'){capacity();next=0;epoch++;state='recording';}},
    stop(){if(state!=='failed'){state='stopped';seal();}}
  };
}
