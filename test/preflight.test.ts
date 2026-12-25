import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test,{type TestContext} from 'node:test';
import {preflight} from '../scripts/preflight.ts';

function fixture(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'friday-private-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const name of ['Capture.exe','tokens.txt','encoder-a.onnx','decoder.onnx','joiner.onnx','test-zh.pcm']) {
    writeFileSync(join(dir,name),Buffer.alloc(640));
  }
  return {platform:'win32' as const,node:'24.2.0',osRelease:'10.0.20348',local:dir,dir,asrDependency:true};
}

test('preflight separates Windows capture prerequisites from portable rehearsal',t=>{
  const env=fixture(t);
  const ok=preflight(env);
  assert.ok(ok.windowsCaptureReady && ok.windowsLocalReady && ok.offlineRehearsalReady);
  assert.deepEqual(ok.hints,[]);
  for (const overrides of [{platform:'linux' as const},{platform:'darwin' as const},{osRelease:'10.0.20347'}]) {
    const report=preflight({...env,...overrides});
    assert.ok(!report.windowsCaptureReady && !report.windowsLocalReady && report.offlineRehearsalReady);
  }
  const old=preflight({...env,node:'24.1.0'});
  assert.ok(!old.windowsCaptureReady && !old.offlineRehearsalReady);
  writeFileSync(join(env.local,'Capture.exe'),'');
  const missing=preflight(env);
  assert.ok(!missing.windowsCaptureReady && missing.offlineRehearsalReady);
  assert.match(missing.hints.join(''),/build.ps1/);
});

test('preflight rejects missing dependency and ambiguous or empty model components',t=>{
  const env=fixture(t);
  const absent=preflight({...env,asrDependency:false});
  assert.ok(absent.windowsCaptureReady && !absent.windowsLocalReady && !absent.offlineRehearsalReady);
  writeFileSync(join(env.dir,'encoder-private.onnx'),'extra');
  const ambiguous=preflight(env);
  assert.ok(!ambiguous.modelFiles && !ambiguous.windowsLocalReady && !ambiguous.offlineRehearsalReady);
  assert.doesNotMatch(JSON.stringify(ambiguous),/private/);
  const empty=fixture(t);
  writeFileSync(join(empty.dir,'decoder.onnx'),'');
  assert.equal(preflight(empty).modelFiles,false);
});

test('invalid sample does not prevent Windows local use',t=>{
  const env=fixture(t);
  for (const size of [0,639,30*32_000]) {
    writeFileSync(join(env.local,'test-zh.pcm'),Buffer.alloc(size));
    const report=preflight(env);
    assert.ok(report.windowsLocalReady && !report.syntheticSample && !report.offlineRehearsalReady);
  }
});

test('preflight CLI never echoes arguments, credentials or model paths',()=>{
  const run=(...args:string[])=>spawnSync(process.execPath,['scripts/preflight.ts',...args],{encoding:'utf8',
    env:{SystemRoot:process.env.SystemRoot,FRIDAY_ASR_DIR:'private-folder/missing-model',DEEPGRAM_API_KEY:'private-key'}});
  const missing=run();
  assert.equal(missing.status,1);
  assert.equal(missing.stderr,'');
  assert.doesNotMatch(missing.stdout,/private|missing-model|[\\/]/);
  const report=JSON.parse(missing.stdout);
  assert.ok(report.staticOnly && !report.modelFiles && !report.offlineRehearsalReady);
  assert.match(report.hints.join(''),/FRIDAY_ASR_DIR/);
  const bad=run('--private-argument');
  assert.equal(bad.status,2);
  assert.equal(bad.stdout,'');
  assert.doesNotMatch(bad.stderr,/private/);
});
