// Whitelist counters only: do not stream private speech, names, IDs or questions to the test runner.
export function trialReport(write: (value: Record<string,unknown>) => void) {
  let readable = false, left = false, matched = 0;
  const latest = new Map<string,number>();
  const cited = new Map<string,number>();
  return (event: Record<string,unknown>) => {
    switch (event.kind) {
      case 'state':
        if (event.state === 'events-readable') readable = true;
        if (event.state === 'left') left = true;
        write({kind:'state',state:event.state});
        break;
      case 'error':
        write({kind:'error',code:event.code,reason:event.reason});
        break;
      case 'upsert': {
        const row = event.row as {segment:string; revision:number};
        latest.set(row.segment,row.revision);
        if (latest.size === 1 && row.revision === 1) write({kind:'first-caption'});
        break;
      }
      case 'answer':
        if (Array.isArray(event.evidence)) for (const ref of event.evidence) {
          if (latest.get(ref.segment) === ref.revision) cited.set(ref.segment,ref.revision);
        }
        write({kind:'answer',references:cited.size});
        break;
      case 'end': {
        const report = event.minutes as {sections:{discussion:{evidence:{segment:string;revision:number}}[]}[]} | undefined;
        const checked = new Set<string>();
        for (const section of report?.sections ?? []) for (const {evidence} of section.discussion) {
          if (latest.get(evidence.segment) === evidence.revision) checked.add(evidence.segment);
        }
        matched = checked.size;
        const passed = readable && left && latest.size > 0 && matched === latest.size && cited.size > 0 &&
          event.outcome === 'stopped' && event.saved === false;
        write({kind:'trial',readable,left,captions:latest.size,answerReferences:cited.size,minuteReferences:matched,passed});
        return passed;
      }
    }
  };
}
