import type { DiscussionView } from './discussion.ts';

type Row = DiscussionView['rows'][number];
type Quote = Pick<Row, 'text' | 'speaker'> & { evidence: Pick<Row, 'segment' | 'revision' | 'atMs'> };

// Match the whole utterance conservatively: a question or qualification may
// follow the trigger. Keep the unmodified quote, not the normalized match.
type Kind = 'proposals' | 'reasons' | 'decisionStatements' | 'commitmentStatements' | 'risks';
function classify(s: string): Kind[] {
  if (/[?？]|[吗呢么][。！!，,]*$|请问|是否|能否|有没有|要不要|是不是|能不能|可不可以|行不行|对不对|好不好|谁|哪|如何|怎么|何时|什么/u.test(s)) return [];
  const kinds: Kind[] = [];
  if (/^(?:我|我们|我的|我们的)?(?:建议|提议|提案|主张)|^不如|^可以考虑/u.test(s) && !/建议书|建议征集|建议(?:被|已)?取消/u.test(s)) kinds.push('proposals');
  if (/因为|原因是|理由是|依据是|根据.+(?:数据|记录|结果|报告)|(?:数据|测试|结果|报告)(?:显示|表明)/u.test(s) && !/(?:不是|并非|没有|毫无|缺乏|并未).{0,4}(?:因为|依据|数据|测试|结果|报告)/u.test(s)) kinds.push('reasons');
  if (/风险|隐患|阻塞|受阻|担心|可能(?:会)?(?:延期|延误|超时|失败|超支)|卡在/u.test(s) &&
      !/(?:没|无|未|不存在|不再|排除|消除|解除|解决).{0,6}(?:风险|隐患|阻塞|受阻|担心|延期|延误|超时|失败|超支|卡在)|不(?:用|必|需|会|太)?担心|不可能|(?:风险|隐患|阻塞).{0,5}(?:解除|消除|排除|可忽略|不存在|解决)/u.test(s)) kinds.push('risks');

  if (/建议|提议|假如|如果|除非|可能|也许|或许|考虑|打算|计划|暂定|希望|应该|需要|待定|尚待|再说|算了|取消|撤回|不|没|未(?!来)|别|无需|吧/u.test(s)) return kinds;
  if (/^(?:(?:我们|大家|会议|团队|本次会议)?(?:已(?:经)?|最终|正式|一致)?决定(?!权|性|因素|书)|决议[：:]|就这么定|那就定|就按.+执行)/u.test(s)) kinds.push('decisionStatements');
  if (/^(?:由?我(?:来(?!自|到|了|说|看|讲)|负责|承诺)|我(?:会|将|今天|明天|下周|会后).{0,16}(?:整理|提交|确认|完成|跟进|交付|发送|补充|更新|发给|联系))/u.test(s)) kinds.push('commitmentStatements');
  return kinds;
}

export function cues(view: DiscussionView) {
  const groups = { proposals: [] as Quote[], reasons: [] as Quote[], decisionStatements: [] as Quote[],
    commitmentStatements: [] as Quote[], risks: [] as Quote[] };
  let truncated = false;
  // The shared snapshot already excludes paused speech and obsolete revisions,
  // and orders late arrivals by speech time.
  for (const { text, speaker, segment, revision, atMs } of view.rows) {
    if (text.length > 512 || speaker.length > 128 || segment.length > 256) {
      truncated = true;
      continue;
    }
    for (const kind of classify(text.replace(/\s+/gu, ''))) {
      const group = groups[kind];
      if (group.length === 5) { group.shift(); truncated = true; }
      group.push({ text, speaker, evidence: { segment, revision, atMs } });
    }
  }
  const prompts: string[] = [];
  if (groups.proposals.length) prompts.push('请提议人说明备选方案和取舍标准。');
  if (groups.reasons.length) prompts.push('请核对依据的出处、适用条件及反例。');
  if (groups.risks.length) prompts.push('哪些风险仍需处理？如何验证和应对？');
  if (groups.decisionStatements.length) prompts.push('请主持人复述决定的范围与生效条件，询问是否有异议。');
  if (groups.commitmentStatements.length) prompts.push('请当事人确认负责人、交付物与期限。');
  return { source: 'local', throughMs: view.rows.at(-1)?.atMs ?? 0, ...groups, prompts, truncated,
    notice: '仅按本地规则摘录候选原话，供主持人复核；不判定共识，不确认决定或承诺，也不验证依据。' +
      (truncated ? '每类仅保留最近五条，过长的发言或标识已略过。' : '') };
}
