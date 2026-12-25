type Ref = {segment:string; revision:number; atMs:number};

// Validate references against the independent stream of upserts, including
// earlier windows outside the five rows used for the short recap.
function validDigest(value:unknown, ordered:Ref[]) {
  const digest = value as {count:number; highlights:{count:number; fromMs:number; throughMs:number; evidence:Ref}[]};
  const n = Math.min(6,ordered.length);
  if (digest?.count !== ordered.length || !Array.isArray(digest.highlights) || digest.highlights.length !== n) return false;
  return digest.highlights.every((item,i)=>{
    const start = Math.floor(i * ordered.length / n), end = Math.floor((i+1) * ordered.length / n);
    const ref = item?.evidence;
    return !!ref && item.count === end-start && item.fromMs === ordered[start].atMs && item.throughMs === ordered[end-1].atMs &&
      ordered.slice(start,end).some(row=>row.segment===ref.segment && row.atMs===ref.atMs && row.revision===ref.revision);
  });
}

// The trial only asks a local question, after fresh events have been processed.
// Don't consume a one-shot timer on an empty page or reuse an answer after a revision.
export function trialProbe(write: (value: Record<string,unknown>) => void, now = () => performance.now(), mode: 'join' | 'follow' = 'join') {
  const ready = now() + 60_000;
  const report = trialReport(write,mode);
  let changed = false;
  return {
    emit(event: Record<string,unknown>) {
      if (event.kind === 'upsert') changed = true;
      return report(event);
    },
    question() {
      if (!changed || now() < ready) return;
      changed = false;
      return '刚刚讨论了什么？';
    },
  };
}

// Whitelist counters only: do not stream private speech, names, IDs or questions to the test runner.
export function trialReport(write: (value: Record<string,unknown>) => void, mode: 'join' | 'follow' = 'join') {
  let readable = false, left = false, detached = false, answered = false;
  const latest = new Map<string,Ref>();
  let answer: Ref[] = [];
  const current = (ref:Ref) => {
    const row = latest.get(ref.segment);
    return row !== undefined && row.revision === ref.revision && row.atMs === ref.atMs;
  };
  return (event: Record<string,unknown>) => {
    switch (event.kind) {
      case 'state':
        if (event.state === 'events-readable') readable = true;
        if (event.state === 'left') left = true;
        if (event.state === 'follow-stopped') detached = true;
        write({kind:'state',state:event.state});
        break;
      case 'error':
        write({kind:'error',code:event.code,reason:event.reason});
        break;
      case 'upsert': {
        const {segment,revision,atMs} = event.row as Ref;
        const first = !latest.size;
        latest.set(segment,{segment,revision,atMs});
        if (first) write({kind:'first-caption'});
        break;
      }
      case 'answer':
        answered = true;
        answer = Array.isArray(event.evidence) && event.evidence.every(current) ? event.evidence : [];
        write({kind:'answer',references:answer.length});
        break;
      case 'end': {
        const report = event.minutes as {sections:{discussion:{evidence:Ref}[]}[]} | undefined;
        const checked = new Set<string>();
        let validMinutes = true;
        for (const section of report?.sections ?? []) for (const {evidence} of section.discussion) {
          if (!current(evidence) || checked.has(evidence.segment)) validMinutes = false;
          else checked.add(evidence.segment);
        }
        const summary = event.summary as {evidence?:Ref[]} | undefined;
        const ordered = [...latest.values()].sort((a,b) => a.atMs-b.atMs);
        const recent = ordered.slice(-5);
        const matches = (refs:Ref[]) => refs.length === recent.length &&
          refs.every((ref,i) => current(ref) && ref.segment === recent[i].segment);
        const summaryRefs = summary?.evidence ?? [];
        const closed = mode === 'follow' ? detached && !left : left && !detached;
        const demoComplete = mode==='follow' && event.source==='external-transcript' && event.demo===true && event.outcome==='demo-complete';
        // Report only fixed diagnostic codes. Never echo an upstream payload,
        // including an arbitrary outcome or any text from a failed citation.
        const failures:string[] = [];
        if (!readable) failures.push('events-unavailable');
        if (!closed) failures.push('stop-unconfirmed');
        if (event.outcome!=='stopped' && !demoComplete) failures.push('unexpected-end');
        if (event.saved!==false && readable) failures.push('storage-unconfirmed');
        if (!latest.size) {
          if (readable) failures.push('no-new-captions');
        } else {
          if (!matches(answer)) failures.push(answered ? 'answer-mismatch' : 'answer-missing');
          if (!matches(summaryRefs)) failures.push('summary-mismatch');
          if (!validDigest(event.digest,ordered)) failures.push('digest-mismatch');
          if (!validMinutes || checked.size!==latest.size) failures.push('minutes-mismatch');
        }
        const passed = !failures.length;
        write({kind:'trial',readable,...(mode === 'follow' ? {mode,detached} : {left}),captions:latest.size,answerReferences:answer.filter(current).length,
          summaryReferences:summaryRefs.filter(current).length,minuteReferences:checked.size,passed,...(passed ? {} : {failures})});
        return passed;
      }
    }
  };
}
