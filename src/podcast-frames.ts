import {blockBytes} from './podcast-wav.ts';

function meter(){
  let peak=0,quiet=0,clipped=false;
  return {
    add(pcm:Buffer){
      let max=0;
      for(let i=0;i<pcm.length;i+=3)max=Math.max(max,Math.abs(pcm.readIntLE(i,3)));
      peak=Math.max(peak,max);
      quiet=max<8389?quiet+20:0;
      clipped ||= max>=8388607;
    },
    snapshot(){
      const value={peakDb:peak?Math.round(20*Math.log10(peak/8388608)):-144,silent:quiet>=15000,clipped};
      peak=0;clipped=false;
      return value;
    }
  };
}

// Native worker emits remote first, then mic, at the same 20 ms tick.
export function podcastFrames(){
  const hostMeter=meter(),guestMeter=meter();
  let pending:Buffer|undefined,next=0;
  return {
    read(line:string){
      if(line.length>4096)throw Error('Oversized podcast frame');
      let row;
      try {row=JSON.parse(line);}catch{throw Error('Invalid podcast packet');}
      if(row?.atMs!==next || row.channel!==(pending?'mic':'remote') || typeof row.pcm!=='string' || row.pcm.length!==3840)
        throw Error('Unexpected podcast frame');
      const pcm=Buffer.from(row.pcm,'base64');
      if(pcm.length!==blockBytes || pcm.toString('base64')!==row.pcm)throw Error('Invalid podcast PCM');
      if(!pending){pending=pcm;return;}
      const guests=pending;pending=undefined;
      hostMeter.add(pcm);guestMeter.add(guests);
      next+=20;
      return {atMs:next-20,host:pcm,guests};
    },
    levels:()=>({host:hostMeter.snapshot(),guests:guestMeter.snapshot()})
  };
}
