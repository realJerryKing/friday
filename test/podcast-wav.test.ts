import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openPair,recoverPair,blockBytes,segmentBlocks} from '../src/podcast-wav.ts';

function fixture(t:{after:(fn:()=>void)=>void}){
  const root=mkdtempSync(join(tmpdir(),'friday-wav-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'001');
  const a=Buffer.alloc(blockBytes,13),b=Buffer.alloc(blockBytes,57);
  return {dir,a,b,pair:openPair(dir)};
}

test('one minute of synthetic PCM stays isolated and sample-aligned',t=>{
  const {dir,a,b,pair}=fixture(t);
  assert.throws(()=>openPair(dir));
  assert.throws(()=>pair.append(a,b.subarray(1)));
  for(let i=0;i<segmentBlocks;i++)pair.append(a,b);
  assert.throws(()=>pair.append(a,b));
  assert.equal(pair.finish(),60000);
  assert.throws(()=>pair.append(a,b));
  for(const [track,value] of [['host',13],['guests',57]] as const){
    const data=readFileSync(join(dir,track+'.wav'));
    assert.equal(data.length,8640044);
    assert.equal(data.readUInt32LE(4),data.length-8);
    assert.equal(data.readUInt32LE(24),48000);
    assert.equal(data.readUInt16LE(34),24);
    assert.equal(data.readUInt32LE(40),data.length-44);
    assert(data.subarray(44).equals(Buffer.alloc(8640000,value)));
  }
});

test('recovery copies only complete common frames and never changes source',t=>{
  const {dir,a,b,pair}=fixture(t);
  pair.append(a,b);pair.append(a,b);pair.abandon();
  const host=join(dir,'host.wav.part');
  appendFileSync(host,a);appendFileSync(join(dir,'guests.wav.part'),b.subarray(0,17));
  const before=readFileSync(host);
  const result=recoverPair(dir);
  assert.deepEqual(result.excludedBytes,[2880,17]);assert.equal(result.durationMs,40);
  assert(readFileSync(join(result.output,'host.wav')).subarray(44).equals(Buffer.concat([a,a])));
  assert(readFileSync(host).equals(before));
});

test('recovery tolerates interrupted rename but rejects altered format',t=>{
  const {dir,a,b,pair}=fixture(t);
  pair.append(a,b);pair.finish();
  const host=join(dir,'host.wav'); renameSync(host,host+'.part');
  assert.equal(recoverPair(dir).durationMs,20);
  const buf=readFileSync(host+'.part');buf[34]=16;writeFileSync(host+'.part',buf);
  assert.throws(()=>recoverPair(dir),/format/);
});
