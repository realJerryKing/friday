import type { replay } from './meeting.ts';

type Row = Pick<ReturnType<typeof replay>['shared']['rows'][number],
  'segment' | 'revision' | 'atMs' | 'speaker' | 'text'>;
type Clue = { text: string; speaker: string; evidence: Pick<Row, 'segment' | 'revision' | 'atMs'> };

// Match explicit cues only. A question about a task is not an assignment,
// and a later remark is not proof that an earlier question was resolved.
function classify(text: string) {
  if (/[?？]|(?:吗|呢|行不行|对不对)[。！!]*$|谁来|谁负责|什么时候|怎么办|待澄清|尚不清楚|^(?:请问|是否|能否|要不要|如何|为什么)/u.test(text))
    return 'openQuestions';
  if (/不同意|不赞成|不认同|反对|有异议|有分歧|存在分歧|意见不一|没谈拢|保留意见|有不同看法/u.test(text) &&
      !/不反对|没有?人?反对|没有?(?:分歧|异议|不同)|不存在分歧|不是不|并非不|意见一致/u.test(text))
    return 'disagreementClues';
  if (/可能|也许|或许|建议|假如|如果|不确定|考虑|打算|不再|不用|无需|取消|不负责|不会|不是我|暂不|不由|别让|不需要|不要|已经|已完成/u.test(text)) return;
  if (/我来(?!自|到|了|说|看)|我会(?!议|场|后)|我负责|由.{1,40}负责|待办[：:]|请.{0,80}(?:确认|跟进|提交|完成|整理)|我(?:今天|明天|下周|会后)(?:确认|跟进|提交|完成|整理)/u.test(text))
    return 'actionCandidates';
}

// Use only visible shared speech. Resolve revisions before matching so even
// a correction to plain speech removes the old clue. Never shorten a quote
// (it may lose a qualification) or a segment ID (it must work with /source).
export function track(rows: readonly Row[]) {
  const current = new Map<string, Row>();
  for (const row of rows) {
    const old = current.get(row.segment);
    if (!old || row.revision > old.revision) current.set(row.segment, row);
  }
  const result=tracker();
  for(const row of current.values())result.add(row);
  return result.read();
}

// Unique segments only. A revision must invalidate the accumulator in its owner.
export function tracker() {
  const groups = { openQuestions: [] as Clue[], disagreementClues: [] as Clue[], actionCandidates: [] as Clue[] };
  let throughMs = 0, truncated = false;
  function add({segment,revision,atMs,speaker,text}:Row){
    throughMs = Math.max(throughMs,atMs);
    if (text.length > 512 || segment.length > 256 || speaker.length > 128) {
      truncated = true;
      return;
    }
    const kind = classify(text.trim());
    if (!kind) return;
    const group = groups[kind];
    group.push({ text, speaker, evidence: { segment, revision, atMs } });
    group.sort((a,b)=>a.evidence.atMs-b.evidence.atMs);
    if (group.length > 5) { group.shift(); truncated = true; }
  }
  function read(){return { source: 'local', throughMs, ...structuredClone(groups), truncated,
    notice: '按原话提示疑问、分歧线索和待办候选，不判断是否已解决，不代表决定或承诺，不执行操作。' +
      (truncated ? '每类仅保留最近五条，过长的发言或标识已略过。' : '') };
  }
  return {add,read};
}
