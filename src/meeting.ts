type Base = { id: string; atMs: number };
type Segment = Base & { type: 'speech'; segment: string; revision: number; speaker: string; text: string };
type Mark = Base & { type: 'mark'; segment: string };
type Change = Base & { type: 'topic'; topic: number };
type Event = Segment | Mark | Change | (Base & { type: 'pause' | 'resume' | 'stop' });
type Span = { start: number; end?: number };

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const label = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0 && !/[\u0000-\u001f]/.test(s);
const time = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

// Fixture order = arrival order. Only speech can arrive late. All controls are
// synthetic host events; never interpret speech text as a command.
export function parseEvent(raw: unknown): Event {
  check(raw && typeof raw === 'object', 'Invalid event');
  const o = raw as Record<string, unknown>;
  const { id, atMs, type, topic, speaker, text, revision, segment } = o;
  check(label(id) && time(atMs), 'Invalid event id or time');
  switch (type) {
    case 'speech':
      check(label(segment) && label(speaker) && label(text) && time(revision) && revision > 0, 'Invalid speech');
      return { id, atMs, type, segment, speaker, text, revision };
    case 'topic':
      check(time(topic) && topic > 0, 'Invalid topic');
      return { id, atMs, type, topic };
    case 'mark':
      check(label(segment), 'Invalid mark');
      return { id, atMs, type, segment };
    case 'pause': case 'resume': case 'stop':
      return { id, atMs, type };
    default: throw new Error('Unknown event type');
  }
}

export function session(input: unknown) {
  check(input && typeof input === 'object', 'Invalid fixture');
  const { title, agenda } = input as Record<string, unknown>;
  check(label(title) && Array.isArray(agenda) && agenda.length && agenda.every(label), 'Invalid meeting');
  const seen = new Set<string>();
  const segments = new Map<string, Segment>();
  const order=new WeakMap<Segment,number>();
  const changes: Change[] = [];
  const marks: Mark[] = [];
  const gaps: Span[] = [];
  let paused = false, stopped = false, clock = 0;

  const accept = (raw: unknown) => {
    if (stopped) return;
    const e = parseEvent(raw);
    if (seen.has(e.id)) return;
    seen.add(e.id);
    if (e.type === 'speech') {
      const old = segments.get(e.segment);
      if (paused && !old) return;
      if (gaps.some(g => e.atMs >= g.start && e.atMs < (g.end ?? Infinity))) return;
      if (old && e.revision <= old.revision) return;
      check(!old || old.atMs === e.atMs, 'Revision changed segment time');
      order.set(e,old?order.get(old)!:segments.size);
      segments.set(e.segment, e);
      clock = Math.max(clock, e.atMs);
      return e;
    }
    check(e.atMs >= clock, 'Out-of-order control');
    clock = e.atMs;
    switch (e.type) {
      case 'topic':
        check(e.topic <= agenda.length, 'Topic outside agenda');
        changes.push(e);
        break;
      case 'mark':
        check(segments.has(e.segment), 'Missing mark target');
        marks.push(e);
        break;
      case 'pause':
        if (!paused) gaps.push({ start: clock });
        paused = true;
        break;
      case 'resume':
        if (paused) gaps[gaps.length - 1].end = clock;
        paused = false;
        break;
      case 'stop': stopped = true; break;
    }
  }

  const snapshot = () => {
    // A pause can arrive after speech with the same timestamp.
    const excluded = new Set(gaps.filter(g => g.end !== g.start).map(g => g.start));
    const visible = [...segments.values()].filter(s => !excluded.has(s.atMs));
    // Merge the ordered timelines once; repeated visits belong to the same topic.
    let cursor = 0, topic = 1;
    const rows = visible.sort((a,b) => a.atMs - b.atMs).map(s => {
      while (cursor < changes.length && changes[cursor].atMs <= s.atMs) topic = changes[cursor++].topic;
      return { ...s, topic };
    });
    const status = stopped ? 'stopped' : paused ? 'paused' : 'active';
    const shared = { title, agenda: [...agenda], status, currentTopic: changes.at(-1)?.topic ?? 1, gaps: gaps.map(g => ({...g})), rows };
    return { shared, marks: marks.filter(m => !excluded.has(segments.get(m.segment)!.atMs)).map(m => ({...m})) };
  }
  return { accept, snapshot, ordinal:(row:Segment)=>order.get(row) };
}

export function replay(input: unknown) {
  const meeting = session(input);
  const events = (input as Record<string, unknown>).events;
  check(Array.isArray(events), 'Missing events');
  for (const raw of events) meeting.accept(raw);
  return meeting.snapshot();
}

type Shared = ReturnType<typeof replay>['shared'];
const stamp = (ms: number) => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map(v => String(v).padStart(2, '0')).join(':');
export const escapeMarkdown = (s: string) => s.replace(/[\\`*_{}\[\]()<>#+.!|~&-]/g, '\\$&');

// Accept only the public projection, never private notes or raw input.
export function markdown(view: Shared) {
  const escape = escapeMarkdown;
  const lines = [`# ${escape(view.title)}`, '', '> Friday · 模拟回放 · 分议题发言摘录，未经审核，不代表会议共识。', '', `状态：${view.status} · 当前议题 ${view.currentTopic}/${view.agenda.length}`];
  for (const gap of view.gaps) lines.push(`- 记录暂停：${stamp(gap.start)} – ${gap.end === undefined ? '未恢复' : stamp(gap.end)}`);
  view.agenda.forEach((name: string, i: number) => {
    lines.push('', `## ${i + 1}. ${escape(name)}`, '');
    const rows = view.rows.filter(s => s.topic === i + 1);
    if (!rows.length) lines.push('暂无记录');
    for (const s of rows) lines.push(`- ${stamp(s.atMs)} · ${escape(s.speaker)}：${escape(s.text)} 〔${escape(s.segment)} v${s.revision}〕`);
  });
  return lines.join('\n');
}
