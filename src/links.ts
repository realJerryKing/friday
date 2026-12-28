import type { DiscussionView } from './discussion.ts';
import {termKeys} from './terms.ts';

type Row = DiscussionView['rows'][number];
type Ref = Pick<Row, 'segment' | 'revision' | 'atMs'>;
type Link = { question: Ref; response?: Ref; terms: string[] };
const ref = ({ segment, revision, atMs }: Row): Ref => ({ segment, revision, atMs });

const explicit = /[?？]|[吗呢][。！!，,]*$|请问|^(?:who|what|when|where|why|which|how|(?:can|could|should|would|do|will)\s+(?:you|we|they|i))\b/iu;
const question = /是否|能否|有没有|要不要|是不是|能不能|可不可以|行不行|对不对|谁|哪|如何|怎么|何时|什么|多少|几时|多久/u;

function isQuestion(text: string) {
  if (explicit.test(text)) return true;
  if (!question.test(text)) return false;
  // Mask only the declarative phrase: the same ASR row may contain a follow-up.
  const rest = text
    // Indirect interrogatives after a reporting verb can be part of an answer.
    // Keep direct requests (请解释…), negations and any subsequent question intact.
    .replace(/(?:^|[，,。；;]|(?:我|我们|可以|建议|需要|已经|会|并|再|同时|负责))\s*(?:解释|说明|演示|展示|介绍)(?:一下|了)?\s*(?:为什么|如何|怎么|何时|是否)/gu, ' ')
    .replace(/我们?(?:已经|早就|都)?(?:知道|清楚|明白)(?:该|应该)?(?:怎么|如何|何时|谁|什么时候|为什么|是否)/gu, ' ')
    .replace(/(?:什么时候|何时|几时)(?=[^，,。！!；;\n]{0,16}[，,]?\s*(?:目前|暂时)?(?:还没有?|尚未|未)(?:确定|定|敲定|明确))/gu, ' ')
    .replace(/(?:谁|哪[个天里]|怎么|(?<!为)什么(?:时候)?)都(?:可以|行|一样)/gu, ' ');
  return question.test(rest);
}

const words = new Intl.Segmenter('zh', { granularity: 'word' });
const common = new Set(`
  我 你 他 她 它 谁 这 那 在 是 有 来 要 能 会 可 的 了 就 还 再 先 都 不 没 给 由 把 做 看 说 吗 呢
  我们 你们 他们 大家 我来 这个 那个 这些 那些 这样 一下 看一下 刚才 刚刚 最近 之前 现在 今天 明天 下周 已经 还有 没有
  请问 什么 什么时候 时候 哪些 哪个 怎么 怎么样 如何 为什么 多少 是否 能否 有没有 要不要 是不是 能不能 可以 需要 应该 可能
  会议 讨论 提到 关于 问题 情况 内容 事情 项目 方案 时间 条件 负责 负责人 跟进 确认 确定 处理 完成 推进 进行 帮忙 开始 安排
  the an this that these those it we you they our your their there here for to of from in on at by with about and or but if so not
  who what when where why how which is are was were be been have has had can could would should will do does did need please
  today tomorrow now next week meeting question issue project plan time discuss confirm check
`.trim().split(/\s+/u));

function keywords(text: string) {
  const terms = new Set<string>(termKeys(text));
  let previous = '';
  for (const { segment, isWordLike } of words.segment(text.toLowerCase())) {
    if (!isWordLike || common.has(segment) || /^\p{N}+$/u.test(segment)) {
      previous = '';
      continue;
    }
    // ICU sometimes emits technical words such as 芯片 and 流片 one Han character at a time.
    if (/^\p{Script=Han}$/u.test(segment)) {
      if (previous) terms.add(previous + segment);
      previous = previous ? '' : segment;
    } else {
      if (segment.length > 1 && segment.length <= 64) terms.add(segment);
      previous = '';
    }
  }
  return terms;
}

// Shared rows already contain only visible, current revisions in speech-time order.
// A lexical link points to a later remark, not a judgment that it answered anything.
export function links({ rows, gaps }: Pick<DiscussionView, 'rows' | 'gaps'>): Link[] {
  const questions = new Set<number>();
  let start = rows.length;
  while (start && questions.size < 8) {
    if (isQuestion(rows[--start].text.trim())) questions.add(start);
  }
  if (!questions.size) return [];
  const result: Link[] = [];
  const pending = new Map<Link, Set<string>>();
  let gap = 0;
  // Segment each relevant utterance once. At most eight questions can be pending.
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    if (row.topic !== rows[i - 1]?.topic) pending.clear();
    while (gap < gaps.length && gaps[gap].start <= row.atMs) {
      if (gaps[gap].end !== gaps[gap].start) pending.clear();
      gap++;
    }
    if (questions.has(i)) {
      const link: Link = { question: ref(row), terms: [] };
      result.push(link);
      const terms = keywords(row.text);
      if (terms.size) pending.set(link, terms);
    } else if (pending.size) {
      const terms = [...keywords(row.text)];
      for (const [link, wanted] of pending) {
        if (row.atMs <= link.question.atMs) continue;
        const shared = terms.filter(term => wanted.has(term));
        if (!shared.length) continue;
        link.response = ref(row);
        link.terms = shared.slice(0, 4);
        pending.delete(link);
      }
    }
    if (!pending.size && result.length === questions.size) break;
  }
  return result;
}
