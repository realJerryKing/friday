type Ref = {segment:string; revision:number; atMs:number};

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
  let readable = false, left = false, detached = false;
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
        latest.set(segment,{segment,revision,atMs});
        if (latest.size === 1 && revision === 1) write({kind:'first-caption'});
        break;
      }
      case 'answer':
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
        const recent = [...latest.values()].sort((a,b) => a.atMs-b.atMs).slice(-5);
        const matches = (refs:Ref[]) => refs.length === recent.length &&
          refs.every((ref,i) => current(ref) && ref.segment === recent[i].segment);
        const summaryRefs = summary?.evidence ?? [];
        const closed = mode === 'follow' ? detached && !left : left && !detached;
        const demoComplete = mode==='follow' && event.source==='external-transcript' && event.demo===true && event.outcome==='demo-complete';
        const passed = readable && closed && latest.size > 0 && validMinutes && checked.size === latest.size &&
          matches(answer) && matches(summaryRefs) &&
          (event.outcome === 'stopped' || demoComplete) && event.saved === false;
        write({kind:'trial',readable,...(mode === 'follow' ? {mode,detached} : {left}),captions:latest.size,answerReferences:answer.filter(current).length,
          summaryReferences:summaryRefs.filter(current).length,minuteReferences:checked.size,passed});
        return passed;
      }
    }
  };
}
