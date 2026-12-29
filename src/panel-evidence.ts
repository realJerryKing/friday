import {links} from './links.ts';
import {termKeys} from './terms.ts';

type Row = {id:string; text:string; speaker:string; atMs:number};
type Item = Omit<Row,'atMs'> & {time:string; responseId?:string};
const words = new Intl.Segmenter('zh', {granularity:'word'});

function invalid(): never { throw new Error('无效的摘录查询参数。'); }
function integer(value:unknown, max:number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) invalid();
  return value;
}

function search(query:unknown) {
  if (typeof query !== 'string' || query.length > 100 || !query.trim()) invalid();
  const phrase = query.trim().normalize('NFKC').toLowerCase();
  const keys = termKeys(phrase);
  const terms = new Set<string>();
  for (const {segment,isWordLike} of words.segment(phrase)) {
    if (isWordLike && segment.length > 1 && !keys.some(key=>key.includes(segment))) terms.add(segment);
  }
  return (row:Row) => {
    const text = row.text.normalize('NFKC').toLowerCase();
    const found = keys.length ? termKeys(text) : [];
    const matches = keys.filter(key=>found.includes(key)).length;
    if (keys.length && !matches) return 0;
    let score = matches * 3 + (text.includes(phrase) ? 1 : 0);
    for (const term of terms) if (text.includes(term)) score++;
    return score;
  };
}

function clock(ms:number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s/3600), Math.floor(s/60)%60, s%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function evidence(rows:readonly Row[], marks:ReadonlySet<string>, epochs:readonly number[],
  args:Record<string,unknown>): {items:Item[]; truncated:boolean} {
  if (!args || typeof args !== 'object' || Array.isArray(args) || !Object.hasOwn(args,'action')) invalid();
  const {action} = args;
  if (Reflect.ownKeys(args).some(k=>k !== 'action' && k !== 'limit' &&
    !(action === 'line' && k === 'lineId') && !(action === 'recent' && k === 'minutes') && !(action === 'search' && k === 'query'))) invalid();
  const limit = Object.hasOwn(args,'limit') ? integer(args.limit,12) : 8;
  const replies = new Map<string,string>();
  let candidates:readonly Row[] = rows;
  let score:(row:Row)=>number;
  let truncated = false;
  switch (action) {
    case 'line': {
      const id=args.lineId;
      if(typeof id!=='string'||!/^[1-9][0-9]{0,8}$/.test(id)) invalid();
      candidates=rows.slice(Number(id)-1,Number(id));
      score=r=>Number(r.id===id);
      break;
    }
    case 'recent': {
      const minutes = Object.hasOwn(args,'minutes') ? integer(args.minutes,60) : 5;
      const since = rows.reduce((ms,r)=>Math.max(ms,r.atMs),0) - minutes*60000;
      score = r=>Number(r.atMs >= since);
      break;
    }
    case 'marked': score = r=>Number(marks.has(r.id)); break;
    case 'search': score = search(Object.hasOwn(args,'query') ? args.query : undefined); break;
    case 'questions': {
      // Pause offsets refer to insertion order, before sorting dual-channel speech.
      const from = Math.max(0,rows.length-200);
      let epoch = 0;
      const window = rows.slice(from).map((r,i)=>{
        while (epoch < epochs.length && epochs[epoch] <= from+i) epoch++;
        return {...r,segment:r.id,revision:1,topic:String(epoch)};
      }).sort((a,b)=>a.atMs-b.atMs);
      const questions = links({rows:window,gaps:[]});
      const ids = new Set(questions.map(q=>q.question.segment));
      for (const q of questions) if (q.response) replies.set(q.question.segment,q.response.segment);
      candidates = window;
      score = r=>Number(ids.has(r.id));
      truncated = from > 0;
      if (!truncated && questions.length === 8) {
        const first = window.findIndex(r=>ids.has(r.id));
        truncated = links({rows:window.slice(0,first),gaps:[]}).length > 0;
      }
      break;
    }
    default: invalid();
  }

  const ranked = candidates.map(row=>({row,score:score(row)})).filter(hit=>hit.score > 0)
    .sort((a,b)=>b.score-a.score || b.row.atMs-a.row.atMs);
  const items:Item[] = [];
  let remaining = 3000;
  for (const {row} of ranked) {
    if (items.length === limit || !remaining) { truncated = true; break; }
    const text = row.text.slice(0,Math.min(500,remaining)).replace(/[\uD800-\uDBFF]$/,'');
    if (text.length < row.text.length) truncated = true;
    if (!text) break;
    remaining -= text.length;
    const item:Item = {id:row.id,time:clock(row.atMs),speaker:row.speaker,text};
    const response = replies.get(row.id);
    if (response) item.responseId = response;
    items.push(item);
  }
  return {items,truncated};
}
