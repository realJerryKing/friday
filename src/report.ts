import type { DiscussionView } from './discussion.ts';
import { escapeMarkdown } from './meeting.ts';
import { digest, type CoverageWarning } from './runtime.ts';
import { track } from './tracker.ts';
import { cues } from './cues.ts';
import {review} from './review.ts';

const warningText: Record<CoverageWarning, string> = {
  'read-retry': '读取曾重试，可能漏收发言',
  'platform-warning': '平台返回警告',
  'missing-original': '部分更正缺少原始片段',
  interrupted: '接收中断，结尾可能缺失',
  'not-in-meeting': '未在会议中',
  'invalid-input': '收到无效输入',
  paused: '记录曾暂停',
};

// Keep untrusted labels and quotes on one line, including in Markdown previews
// that support automatic links, mentions or inline math.
function plain(value: string) {
  return escapeMarkdown(value.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' '))
    .replace(/[:@$]/g, '\\$&');
}

function stamp(ms: number) {
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0');
}

function quote({ speaker, text, evidence }: ReturnType<typeof track>['openQuestions'][number]) {
  const { atMs, segment, revision } = evidence;
  return `- ${stamp(atMs)} · ${plain(speaker)}：${plain(text)} 〔${plain(segment)} v${revision}〕`;
}

export function renderReport(view: DiscussionView, warnings: CoverageWarning[]): string {
  const clues = track(view.rows);
  const categories = [
    ['疑问', clues.openQuestions], ['分歧线索', clues.disagreementClues], ['待办候选', clues.actionCandidates],
  ] as const;
  const first = view.rows[0], last = view.rows.at(-1);
  const span = !first || !last ? '暂无记录' : first.atMs === last.atMs
    ? `仅 ${stamp(first.atMs)}` : `${stamp(first.atMs)} – ${stamp(last.atMs)}`;
  const lines = [
    `# ${plain(view.title)} · 会议纪要草稿`, '',
    `> Friday 本地整理 · ${view.rows.length} 条可见发言。仅依据收到的最新版本，不代表完整记录或会议共识。`,
    '', '## 复核概览', '',
    `- 可见发言首末时间：${span}。`,
    `- 下方讨论跟踪所列（每类最近至多五条）：${categories.map(([title, items]) => `${title} ${items.length} 条`).join('、')}。`,
    '', '## 记录缺口与提示', '',
  ];
  for (const warning of new Set(warnings)) {
    lines.push(Object.hasOwn(warningText, warning) ? `- ${warningText[warning]}（\`${warning}\`）` : '- 未知记录警告');
  }
  for (const { start, end } of view.gaps) {
    lines.push(`- 记录暂停：${stamp(start)} – ${end === undefined ? '未恢复' : stamp(end)}`);
  }
  if (!warnings.length && !view.gaps.length) lines.push('未报告记录缺口。');

  lines.push('', '## 议题摘录', '', '每个议题按发言顺序分段选取至多六条原话，末尾标注片段及版本。');
  const groups = view.agenda.map((): DiscussionView['rows'] => []);
  for (const row of view.rows) groups[row.topic - 1].push(row);
  groups.forEach((rows, index) => {
    const { highlights } = digest({ ...view, rows });
    lines.push('', `### ${index + 1}. ${plain(view.agenda[index])}（${highlights.length}/${rows.length} 条）`, '');
    if (!rows.length) lines.push('暂无记录。');
    else lines.push(...highlights.map(quote));
  });

  lines.push('', '## 讨论跟踪', '', clues.notice);
  for (const [title, items] of categories) {
    lines.push('', `### ${title}`, '');
    if (!items.length) lines.push('未识别到相关线索。');
    else lines.push(...items.map(quote));
  }
  const pairs=review(view);
  if (pairs.items.length) {
    lines.push('', '## 问题与后续发言', '', '最近至多八个疑问。共同关键词只能提示关联，不能判定是否已解决。', '');
    for (const {question:q,questionText,response:r,responseText,terms} of pairs.items) {
      lines.push(`- ${stamp(q.atMs)} ${plain(questionText)} 〔${plain(q.segment)} v${q.revision}〕`);
      lines.push(r ? `  - 可能相关（${plain(terms.join('、'))}）：${stamp(r.atMs)} ${plain(responseText!)} 〔${plain(r.segment)} v${r.revision}〕` : '  - 未匹配到后续发言，请人工核对。');
    }
  }
  const {prompts,notice} = cues(view);
  if (prompts.length) {
    lines.push('', '## 主持人复核提示', '', notice);
    for (const prompt of prompts) lines.push(`- ${plain(prompt)}`);
  }
  return lines.join('\n') + '\n';
}
