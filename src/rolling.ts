import type { Speech } from './adapter.ts';

// Relevance hints for retaining quotes, not judgments about their status.
const signals = [
  /决定|决议|敲定|就这么定|就按|风险|隐患|阻塞|受阻|担心|延期|卡在/u,
  /承诺|我来(?!自|到|了|说|看)|我会(?!议|场|后)|负责|待办|我(?:今天|明天|下周|会后)(?:确认|跟进|提交|完成|整理)/u,
  /分歧|异议|反对|不同意|不赞成|不认同|保留意见|意见不一/u,
  /[?？]|[吗呢][。！!]*$|请问|是否|能否|谁来|何时|如何|怎么|为什么|什么时候|待澄清/u,
];

function copySpeech({ id, atMs, type, segment, revision, speaker, text }: Speech): Speech {
  return { id, atMs, type, segment, revision, speaker, text };
}

// Feed only session.accept results: the session rejects stale revisions even
// for evicted segments and keeps each segment's timestamp fixed.
export function rollingMemory() {
  let recent: Speech[] = [], anchors: Speech[] = [];
  const order=new WeakMap<Speech,number>();
  let sequence=0;
  return {
    accept(row: Speech,ordinal?:number) {
      const rows = [...anchors, ...recent];
      const index = rows.findIndex(item => item.segment === row.segment);
      if (index >= 0 && rows[index].revision >= row.revision) return;
      // Replace in place to preserve arrival order for equal timestamps.
      const copy=copySpeech(row);
      order.set(copy,ordinal ?? (index<0 ? sequence++ : order.get(rows[index])!));
      rows[index < 0 ? rows.length : index] = copy;
      rows.sort((a, b) => a.atMs - b.atMs || order.get(a)!-order.get(b)!);
      recent = rows.slice(-4);
      anchors = rows.slice(0, -4).filter(item => signals.some(re => re.test(item.text.trim()))).slice(-4);
    },
    clear() { recent = []; anchors = []; },
    read() { return { recent: recent.map(copySpeech), anchors: anchors.map(copySpeech) }; },
  };
}
