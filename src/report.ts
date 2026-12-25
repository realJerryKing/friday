import type { DiscussionView } from './discussion.ts';
import { escapeMarkdown } from './meeting.ts';
import { digest, type CoverageWarning } from './runtime.ts';
import { track } from './tracker.ts';
import { cues } from './cues.ts';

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
  const lines = [
    `# ${plain(view.title)} · 会议纪要草稿`, '',
    `> Friday 本地整理 · ${view.rows.length} 条可见发言。仅依据收到的最新版本，不代表完整记录或会议共识。`,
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

  const clues = track(view.rows);
  lines.push('', '## 讨论跟踪', '', clues.notice);
  for (const [title, items] of [
    ['疑问', clues.openQuestions], ['分歧线索', clues.disagreementClues], ['待办候选', clues.actionCandidates],
  ] as const) {
    lines.push('', `### ${title}`, '');
    if (!items.length) lines.push('未识别到相关线索。');
    else lines.push(...items.map(quote));
  }
  const review = cues(view);
  if (review.prompts.length) {
    lines.push('', '## 主持人复核提示', '', review.notice);
    for (const prompt of review.prompts) lines.push(`- ${plain(prompt)}`);
  }
  return lines.join('\n') + '\n';
}
