// Generated from src/engine.ts by npm run build:plugin. Do not edit.

// src/meeting.ts
function check(condition, message) {
  if (!condition) throw new Error(message);
}
var label = (s) => typeof s === "string" && s.trim().length > 0 && !/[\u0000-\u001f]/.test(s);
var time = (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
function parseEvent(raw) {
  check(raw && typeof raw === "object", "Invalid event");
  const o = raw;
  const { id, atMs, type, topic, speaker, text, revision, segment } = o;
  check(label(id) && time(atMs), "Invalid event id or time");
  switch (type) {
    case "speech":
      check(label(segment) && label(speaker) && label(text) && time(revision) && revision > 0, "Invalid speech");
      return { id, atMs, type, segment, speaker, text, revision };
    case "topic":
      check(time(topic) && topic > 0, "Invalid topic");
      return { id, atMs, type, topic };
    case "mark":
      check(label(segment), "Invalid mark");
      return { id, atMs, type, segment };
    case "pause":
    case "resume":
    case "stop":
      return { id, atMs, type };
    default:
      throw new Error("Unknown event type");
  }
}
function session(input) {
  check(input && typeof input === "object", "Invalid fixture");
  const { title, agenda } = input;
  check(label(title) && Array.isArray(agenda) && agenda.length && agenda.every(label), "Invalid meeting");
  const seen = /* @__PURE__ */ new Set();
  const segments = /* @__PURE__ */ new Map();
  const order = /* @__PURE__ */ new WeakMap();
  const changes = [];
  const marks = [];
  const gaps = [];
  let paused = false, stopped = false, clock = 0;
  const accept = (raw) => {
    if (stopped) return;
    const e = parseEvent(raw);
    if (seen.has(e.id)) return;
    seen.add(e.id);
    if (e.type === "speech") {
      const old = segments.get(e.segment);
      if (paused && !old) return;
      if (gaps.some((g) => e.atMs >= g.start && e.atMs < (g.end ?? Infinity))) return;
      if (old && e.revision <= old.revision) return;
      check(!old || old.atMs === e.atMs, "Revision changed segment time");
      order.set(e, old ? order.get(old) : segments.size);
      segments.set(e.segment, e);
      clock = Math.max(clock, e.atMs);
      return e;
    }
    check(e.atMs >= clock, "Out-of-order control");
    clock = e.atMs;
    switch (e.type) {
      case "topic":
        check(e.topic <= agenda.length, "Topic outside agenda");
        changes.push(e);
        break;
      case "mark":
        check(segments.has(e.segment), "Missing mark target");
        marks.push(e);
        break;
      case "pause":
        if (!paused) gaps.push({ start: clock });
        paused = true;
        break;
      case "resume":
        if (paused) gaps[gaps.length - 1].end = clock;
        paused = false;
        break;
      case "stop":
        stopped = true;
        break;
    }
  };
  const snapshot = () => {
    const excluded = new Set(gaps.filter((g) => g.end !== g.start).map((g) => g.start));
    const visible = [...segments.values()].filter((s) => !excluded.has(s.atMs));
    let cursor = 0, topic = 1;
    const rows = visible.sort((a, b) => a.atMs - b.atMs).map((s) => {
      while (cursor < changes.length && changes[cursor].atMs <= s.atMs) topic = changes[cursor++].topic;
      return { ...s, topic };
    });
    const status = stopped ? "stopped" : paused ? "paused" : "active";
    const shared = { title, agenda: [...agenda], status, currentTopic: changes.at(-1)?.topic ?? 1, gaps: gaps.map((g) => ({ ...g })), rows };
    return { shared, marks: marks.filter((m) => !excluded.has(segments.get(m.segment).atMs)).map((m) => ({ ...m })) };
  };
  return { accept, snapshot, ordinal: (row) => order.get(row) };
}

// src/terms.ts
var acronyms = ["rtl", "fpga", "eda", "llm", "ai", "asic", "soc", "cpu", "gpu", "npu", "tpu", "vhdl", "uvm", "sram", "dram", "hbm", "pcie", "ddr"];
var forms = [
  "risc[ \\t]*(?:[-‐–][ \\t]*)?v",
  "system[ \\t]*verilog",
  "verilog",
  ...acronyms.flatMap((key) => [key, [...key].join("[ \\t]+")])
];
var part = "[\\p{Script=Latin}\\p{N}\\p{M}_]";
var pattern = new RegExp(`(?<!${part})(?:${forms.join("|")})(?!${part})`, "gu");
function termKeys(text) {
  const keys = /* @__PURE__ */ new Set();
  for (const [term] of text.normalize("NFKC").toLowerCase().matchAll(pattern)) {
    keys.add(term.replace(/[^a-z]/g, ""));
    if (keys.size === 16) break;
  }
  return [...keys];
}

// src/links.ts
var ref = ({ segment, revision, atMs }) => ({ segment, revision, atMs });
var explicit = /[?？]|[吗呢][。！!，,]*$|请问|^(?:who|what|when|where|why|which|how|(?:can|could|should|would|do|will)\s+(?:you|we|they|i))\b/iu;
var question = /是否|能否|有没有|要不要|是不是|能不能|可不可以|行不行|对不对|谁|哪|如何|怎么|何时|什么|多少|几时|多久/u;
function isQuestion(text) {
  if (explicit.test(text)) return true;
  if (!question.test(text)) return false;
  const rest = text.replace(/(?:^|[，,。；;]|(?:我|我们|可以|建议|需要|已经|会|并|再|同时|负责))\s*(?:解释|说明|演示|展示|介绍)(?:一下|了)?\s*(?:为什么|如何|怎么|何时|是否)/gu, " ").replace(/我们?(?:已经|早就|都)?(?:知道|清楚|明白)(?:该|应该)?(?:怎么|如何|何时|谁|什么时候|为什么|是否)/gu, " ").replace(/(?:什么时候|何时|几时)(?=[^，,。！!；;\n]{0,16}[，,]?\s*(?:目前|暂时)?(?:还没有?|尚未|未)(?:确定|定|敲定|明确))/gu, " ").replace(/(?:谁|哪[个天里]|怎么|(?<!为)什么(?:时候)?)都(?:可以|行|一样)/gu, " ");
  return question.test(rest);
}
var words = new Intl.Segmenter("zh", { granularity: "word" });
var common = new Set(`
  我 你 他 她 它 谁 这 那 在 是 有 来 要 能 会 可 的 了 就 还 再 先 都 不 没 给 由 把 做 看 说 吗 呢
  我们 你们 他们 大家 我来 这个 那个 这些 那些 这样 一下 看一下 刚才 刚刚 最近 之前 现在 今天 明天 下周 已经 还有 没有
  请问 什么 什么时候 时候 哪些 哪个 怎么 怎么样 如何 为什么 多少 是否 能否 有没有 要不要 是不是 能不能 可以 需要 应该 可能
  会议 讨论 提到 关于 问题 情况 内容 事情 项目 方案 时间 条件 负责 负责人 跟进 确认 确定 处理 完成 推进 进行 帮忙 开始 安排
  the an this that these those it we you they our your their there here for to of from in on at by with about and or but if so not
  who what when where why how which is are was were be been have has had can could would should will do does did need please
  today tomorrow now next week meeting question issue project plan time discuss confirm check
`.trim().split(/\s+/u));
function keywords(text) {
  const terms = new Set(termKeys(text));
  let previous = "";
  for (const { segment, isWordLike } of words.segment(text.toLowerCase())) {
    if (!isWordLike || common.has(segment) || new RegExp("^\\p{N}+$", "u").test(segment)) {
      previous = "";
      continue;
    }
    if (new RegExp("^\\p{Script=Han}$", "u").test(segment)) {
      if (previous) terms.add(previous + segment);
      previous = previous ? "" : segment;
    } else {
      if (segment.length > 1 && segment.length <= 64) terms.add(segment);
      previous = "";
    }
  }
  return terms;
}
function links({ rows, gaps }) {
  const questions = /* @__PURE__ */ new Set();
  let start = rows.length;
  while (start && questions.size < 8) {
    if (isQuestion(rows[--start].text.trim())) questions.add(start);
  }
  if (!questions.size) return [];
  const result = [];
  const pending = /* @__PURE__ */ new Map();
  let gap = 0;
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    if (row.topic !== rows[i - 1]?.topic) pending.clear();
    while (gap < gaps.length && gaps[gap].start <= row.atMs) {
      if (gaps[gap].end !== gaps[gap].start) pending.clear();
      gap++;
    }
    if (questions.has(i)) {
      const link = { question: ref(row), terms: [] };
      result.push(link);
      const terms = keywords(row.text);
      if (terms.size) pending.set(link, terms);
    } else if (pending.size) {
      const terms = [...keywords(row.text)];
      for (const [link, wanted] of pending) {
        if (row.atMs <= link.question.atMs) continue;
        const shared = terms.filter((term) => wanted.has(term));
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

// src/review.ts
function review(view) {
  const matches = links(view);
  const wanted = new Set(matches.flatMap((m) => [m.question.segment, m.response?.segment]));
  const selected = new Map(view.rows.filter((r) => wanted.has(r.segment)).map((r) => [r.segment, r]));
  const items = matches.map(({ question: question2, response, terms }, i) => ({
    index: i + 1,
    question: question2,
    questionText: selected.get(question2.segment).text,
    response,
    responseText: response && selected.get(response.segment).text,
    terms,
    prompt: response ? "这段发言回应了原问题的哪一部分？还有什么条件需要确认？" : "是否需要请提问人确认，或补充回应？"
  }));
  return {
    kind: "review",
    source: "local",
    items,
    evidence: matches.map((m) => m.question),
    notice: "最近至多八个疑问，按共同关键词查找后续发言。匹配不代表已解决，未匹配也不代表无人回应。用 /follow 序号回看提问后的讨论。"
  };
}

// src/engine.ts
var dialogue = [
  ["主持人", "课程项目如何验证个人贡献？"],
  ["助教", "我建议结合课程项目的提交记录和现场演示，核对个人贡献。"],
  ["学生代表", "如果用 AI 生成了测试代码，答辩还要展示什么？"],
  ["助教", "答辩可以现场修改测试代码，解释为什么选择这些边界条件。"],
  ["主持人", "现场演示需要多长时间？"],
  ["学生代表", "现场演示建议五分钟，另外预留三分钟给同学提问。"]
];
var step = 5e3;
var course = { id: "course", title: "课程项目评审 · 合成演练", topic: "答辩方案", dialogue };
var scripts = [
  course,
  { id: "riscv", title: "RISC-V 开发板联调 · 合成演练", topic: "开发板验证", dialogue: [
    ["硬件工程师", "开发板上电后如何检查串口输出？"],
    ["固件工程师", "串口输出先看启动日志，再核对波特率。"],
    ["测试工程师", "中断测试需要覆盖哪些外设？"],
    ["固件工程师", "中断测试先覆盖定时器和按键。"],
    ["硬件工程师", "功耗数据要在什么时候采集？"],
    ["测试工程师", "功耗数据分别在空闲和满载时采集。"]
  ] },
  { id: "community", title: "社区读书会筹备 · 合成演练", topic: "活动分工", dialogue: [
    ["组织者", "读书会的场地能容纳多少人？"],
    ["志愿者", "图书馆二楼的场地能容纳三十人。"],
    ["领读人", "报名通道何时关闭？"],
    ["组织者", "报名通道周五晚上八点关闭。"],
    ["志愿者", "分组讨论要准备什么材料？"],
    ["领读人", "分组讨论每桌准备一套问题卡和便签。"]
  ] }
];
function createEngine(now = () => performance.now()) {
  const engine = playback(course);
  return { act: (action) => engine.act(action, now()), dispose: engine.dispose };
}
function createManager(now = () => performance.now()) {
  const engines = scripts.map((script) => ({ id: script.id, title: script.title, engine: playback(script) }));
  function act(action, id) {
    if ((id !== void 0 || action !== "status") && !engines.some((m) => m.id === id)) throw Error("Unknown rehearsal id");
    const t = now();
    return { meetings: engines.map((m) => ({ id: m.id, title: m.title, ...m.engine.act(m.id === id ? action : "status", t) })) };
  }
  return { act, dispose() {
    for (const m of engines) m.engine.dispose();
  } };
}
function playback({ title, topic, dialogue: dialogue2 }) {
  const fresh = () => session({ title, agenda: [topic] });
  let core = fresh(), cursor = 0, elapsedMs = 0, origin = 0, disposed = false;
  let state = "idle";
  function advance(t) {
    if (state !== "running") return;
    elapsedMs = Math.min(step * dialogue2.length, Math.max(elapsedMs, Math.floor(t - origin)));
    while (cursor < dialogue2.length && cursor * step <= elapsedMs) {
      const [speaker, text] = dialogue2[cursor];
      const id = `s${cursor + 1}`;
      core.accept({ type: "speech", id, segment: id, revision: 1, atMs: cursor * step, speaker, text });
      cursor++;
    }
    if (elapsedMs === step * dialogue2.length) state = "ended";
  }
  function act(action, t) {
    if (disposed) throw Error("Disposed");
    advance(t);
    switch (action) {
      case "start":
        if (state === "idle" || state === "ended") {
          core = fresh();
          cursor = elapsedMs = 0;
          origin = t;
          state = "running";
          advance(t);
        }
        break;
      case "pause":
        if (state === "running") state = "paused";
        break;
      case "resume":
        if (state === "paused") {
          origin = t - elapsedMs;
          state = "running";
        }
        break;
      case "stop":
        if (state === "running" || state === "paused") state = "ended";
        break;
      case "status":
        break;
      default:
        throw Error("Unknown rehearsal action");
    }
    const view = core.snapshot().shared;
    const rows = view.rows.map(({ segment: id, text, speaker, atMs }) => ({ id, text, speaker, atMs }));
    const notes = review(view).items.map(({ question: question2, questionText, response }) => ({
      text: questionText + (response ? " · 有相关发言，待确认" : " · 暂未匹配相关发言"),
      refs: response ? [question2.segment, response.segment] : [question2.segment]
    }));
    return { state, elapsedMs, rows, notes, ...state === "running" ? { nextMs: cursor * step - elapsedMs } : {} };
  }
  return { act, dispose() {
    disposed = true;
    core = fresh();
  } };
}
export {
  createEngine,
  createManager
};
