import {test} from 'node:test';
import assert from 'node:assert/strict';
import {podcastFrames} from '../src/podcast-frames.ts';

function packet(channel:string,atMs:number,sample=0){
  const data=Buffer.alloc(2880);data.writeIntLE(sample,0,3);
  return JSON.stringify({channel,atMs,pcm:data.toString('base64')});
}
test('podcast pairs only matching ticks; rejects ASR audio and malformed packets',()=>{
  const f=podcastFrames();
  assert.throws(()=>f.read(packet('mic',0)));
  assert.throws(()=>f.read(JSON.stringify({channel:'remote',atMs:0,pcm:Buffer.alloc(640).toString('base64')})));
  assert.throws(()=>f.read('private text'),/Invalid podcast packet/);
  assert.equal(f.read(packet('remote',0,-4194304)),undefined);
  assert.throws(()=>f.read(packet('mic',20)));
  const pair=f.read(packet('mic',0,8388607))!;
  assert.equal(pair.host.readIntLE(0,3),8388607);
  assert.equal(pair.guests.readIntLE(0,3),-4194304);
  const levels=f.levels();assert(levels.host.clipped);assert.equal(levels.guests.peakDb,-6);
  assert.throws(()=>f.read(packet('remote',0)));
});
test('quiet warning persists across level polls and recovers independently',()=>{
  const f=podcastFrames();
  for(let at=0;at<15000;at+=20){
    f.read(packet('remote',at,40000));f.read(packet('mic',at));
    if(at%1000===0)assert(!f.levels().host.silent);
  }
  const levels=f.levels();assert(levels.host.silent);assert(!levels.guests.silent);
  f.read(packet('remote',15000));f.read(packet('mic',15000,-8388608));
  const end=f.levels();assert(!end.host.silent);assert(end.host.clipped);
});
