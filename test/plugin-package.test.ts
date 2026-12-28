import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=(name:string)=>readFile(new URL('../plugin/'+name,import.meta.url),'utf8');

test('Friday bundle has local metadata, original icon and no runtime installation hooks',async()=>{
  const pkg=JSON.parse(await read('package.json'));
  assert.equal(pkg.name,'@realjerryking/friday');
  for(const key of ['dependencies','optionalDependencies','scripts']) assert.equal(pkg[key],undefined);
  assert.ok((await read(pkg.dsh.bundle.patch)).includes(`name: '${pkg.name}'`));
  const icon=await read(pkg.exports['./icon']);
  assert.match(icon,/^<svg /);assert.ok(Buffer.byteLength(icon)<256*1024);
  for(const lang of ['en','zh-CN']) {
    const {meta}=JSON.parse(await read(pkg.exports['./locale/*.json'].replace('*',lang)));
    assert.ok(meta.title && meta.description && (await read(meta.detail)).includes('Friday'));
  }
  for(const file of [pkg.exports['.'],pkg.exports['./client'],'engine.js']) {
    const source=await read(file);
    const checked=file===pkg.exports['./client']?source.replace("require('react')",'React'):source;
    assert.doesNotMatch(checked,/\b(?:fetch|require|WebSocket)\s*\(|node:(?:child_process|net|fs)|@earendil-works/);
  }
});
