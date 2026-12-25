import test from 'node:test';
import assert from 'node:assert/strict';
import { trialReport } from '../src/trial.ts';

test('trial reports only counters; empty or stale minutes cannot pass', () => {
  const out:unknown[] = [];
  const report = trialReport(e => out.push(e));
  const ref = {segment:'private-id',revision:1};
  report({kind:'state',state:'events-readable',id:'private-key'});
  report({kind:'state',state:'left',id:'private-key'});
  const end = {kind:'end',saved:false,outcome:'stopped',minutes:{sections:[{discussion:[{text:'private-text',evidence:ref}]}]}};
  assert.equal(report(end),false);
  report({kind:'upsert',row:{...ref,speaker:'private-name',text:'private-text'}});
  assert.equal(report(end),false);
  report({kind:'answer',text:'private-answer',evidence:[ref]});
  assert.equal(report(end),true);
  report({kind:'upsert',row:{...ref,revision:2}});
  assert.equal(report(end),false);
  assert.doesNotMatch(JSON.stringify(out),/private-/);
});
