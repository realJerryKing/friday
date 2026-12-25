import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {nativeFrames} from '../src/windows-audio.ts';

// Explicit opt-in. The target is a disposable, silent process created here;
// never attach to an existing app, use the mic, or open a cloud connection.
test('Windows process loopback: reject stale target, receive silence, stop on target exit',{
  skip:process.platform!=='win32' || process.env.FRIDAY_NATIVE_TEST!=='1',timeout:20000,
},async t=>{
  const target=spawn('powershell.exe',['-NoProfile','-Command',
    '(Get-Process -Id $PID).StartTime.ToFileTimeUtc(); [Console]::ReadLine()']);
  const abort=new AbortController();
  t.after(()=>{abort.abort();target.kill();});
  const [started]=await once(createInterface({input:target.stdout}),'line');
  const args=['--pid',String(target.pid),'--started',started];
  const stale=nativeFrames(args.with(3,String(BigInt(started)-1n)),abort.signal);
  assert.ok((await stale.next()).done);
  let count=0;
  for await (const line of nativeFrames(args,abort.signal)) {
    const {channel,atMs,pcm}=JSON.parse(line);
    assert.equal(channel,'remote');
    assert.equal(atMs,count*20);
    const samples=Buffer.from(pcm,'base64');
    assert.equal(samples.length,640);
    // WASAPI's PCM converter can dither digital silence by one bit.
    for (let i=0;i<640;i+=2) assert.ok(Math.abs(samples.readInt16LE(i))<=1);
    if (++count===10) target.stdin.end();
  }
  assert.ok(count>=10,'No silent frames from the synthetic target');
});
