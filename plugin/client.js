// Generated from src/workbench.js. Agenda parser: see docs/live-meeting-LICENSE.txt
(() => {
  // vendor/live-meeting/agenda.mjs
  var MAX_ENTRIES = 200;
  function clampText(value, limit) {
    return String(value ?? "").slice(0, limit);
  }
  function parseClock(value) {
    if (value === null || value === void 0) return null;
    if (typeof value === "number" && Number.isFinite(value)) {
      if (value >= 0 && value <= 24) return Math.round(value * 60);
      if (value > 24 && value <= 24 * 60) return Math.round(value);
      return null;
    }
    const text = String(value).trim();
    if (text.length === 0) return null;
    const match = /^(\d{1,2})[:：](\d{2})(?::\d{2})?$/.exec(text);
    if (match) {
      const hours = Number(match[1]);
      const minutes2 = Number(match[2]);
      if (hours >= 0 && hours <= 23 && minutes2 >= 0 && minutes2 <= 59) return hours * 60 + minutes2;
    }
    const iso = /T(\d{2}):(\d{2})/.exec(text);
    if (iso) return Number(iso[1]) * 60 + Number(iso[2]);
    return null;
  }
  function splitSpeakerOrg(value) {
    const text = String(value ?? "").trim();
    if (text.length === 0) return { speaker: "", org: "", rest: "" };
    const bracket = /^([^（(]{1,40})[（(]([^）)]{1,60})[）)]\s*(.*)$/.exec(text);
    if (bracket) return { speaker: bracket[1].trim(), org: bracket[2].trim(), rest: bracket[3].trim() };
    const at = /^([^@]{1,40})@([^\s,，;；]{1,60})\s*(.*)$/.exec(text);
    if (at) return { speaker: at[1].trim(), org: at[2].trim(), rest: at[3].trim() };
    return { speaker: text, org: "", rest: "" };
  }
  function parseTimeRange(text) {
    const range = /(\d{1,2})[:：](\d{2})\s*(?:-|–|—|~|～|至|到)\s*(\d{1,2})[:：](\d{2})/.exec(text);
    if (range) {
      const start = Number(range[1]) * 60 + Number(range[2]);
      let end = Number(range[3]) * 60 + Number(range[4]);
      if (end <= start) end += 24 * 60;
      return { startMin: start, endMin: end, before: text.slice(0, range.index), after: text.slice(range.index + range[0].length) };
    }
    const single = /(\d{1,2})[:：](\d{2})/.exec(text);
    if (single) {
      const start = Number(single[1]) * 60 + Number(single[2]);
      return {
        startMin: start,
        endMin: start + 30,
        before: text.slice(0, single.index),
        after: text.slice(single.index + single[0].length)
      };
    }
    return { startMin: null, endMin: null, before: "", after: text };
  }
  function parseCsvLine(line) {
    const cells = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (quoted) {
        if (char === '"' && line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
        } else {
          cell += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === ",") {
        cells.push(cell.trim());
        cell = "";
      } else {
        cell += char;
      }
    }
    cells.push(cell.trim());
    return cells;
  }
  function normalizeParticipants(source) {
    if (!Array.isArray(source)) return [];
    const list = [];
    for (const item of source) {
      if (item === null || item === void 0) continue;
      if (typeof item === "string") {
        const parsed = splitSpeakerOrg(item);
        const name2 = clampText(parsed.speaker, 60).trim();
        const org2 = clampText(parsed.org, 80).trim();
        if (name2.length > 0 || org2.length > 0) list.push({ name: name2, org: org2 });
        continue;
      }
      if (typeof item !== "object") continue;
      const name = clampText(item.name ?? item.speaker ?? item.presenter ?? item.who, 60).trim();
      const org = clampText(item.org ?? item.unit ?? item.organization ?? item.company ?? item.department, 80).trim();
      if (name.length > 0 || org.length > 0) list.push({ name, org });
    }
    return list.slice(0, 20);
  }
  function joinParticipants(participants, key) {
    const values = [];
    for (const person of participants) {
      const value = person[key];
      if (value && !values.includes(value)) values.push(value);
    }
    return values.join("、");
  }
  function fromObject(item) {
    if (item === null || typeof item !== "object") return null;
    const start = parseClock(item.start ?? item.startTime ?? item.from ?? item.time);
    let end = parseClock(item.end ?? item.endTime ?? item.to);
    if (start !== null && end !== null && end <= start) end += 24 * 60;
    if (start !== null && end === null) end = start + 30;
    const speakerField = clampText(item.speaker ?? item.name ?? item.presenter ?? item.who, 60).trim();
    const orgField = clampText(item.org ?? item.unit ?? item.organization ?? item.company ?? item.department, 80).trim();
    const participants = normalizeParticipants(item.participants ?? item.people ?? item.speakers);
    if (participants.length === 0 && (speakerField.length > 0 || orgField.length > 0)) {
      participants.push({ name: speakerField, org: orgField });
    }
    const speaker = speakerField || joinParticipants(participants, "name");
    const org = orgField || joinParticipants(participants, "org");
    const topic = clampText(item.topic ?? item.title ?? item.subject ?? item.content, 240).trim();
    if (speaker.length === 0 && topic.length === 0 && start === null) return null;
    return {
      startMin: start,
      endMin: end,
      speaker,
      org,
      topic,
      participants,
      raw: clampText(item.raw, 300)
    };
  }
  function fromTextLine(rawLine) {
    let line = rawLine.trim();
    if (line.length === 0) return null;
    if (/^([-*+]|\d+[.)])\s+/.test(line)) line = line.replace(/^([-*+]|\d+[.)])\s+/, "");
    if (line.startsWith("|")) line = line.split("|").map((cell) => cell.trim()).filter(Boolean).join("  ");
    if (/^(#|\/\/)/.test(line)) return null;
    if (/^(会议)?(日程|议程|schedule|agenda)\s*$/i.test(line)) return null;
    if (/^(时间|日程|议程|start|time)/i.test(line) && /(发言人|speaker|单位|org)/i.test(line)) return null;
    const range = parseTimeRange(line);
    let body = range.after.trim();
    body = body.replace(/^[-–—~～|,，:：\s]+/, "");
    let speaker = "";
    let org = "";
    let topic = body;
    const topicOnly = /^(讨论|问答|休息|茶歇|午餐|晚餐|开场|总结|合影|签到|自由交流|闭幕|结束|Q&A)/i.test(body);
    if (topicOnly) {
      speaker = "";
      topic = body;
    } else if (body.includes("|")) {
      const cells = body.split("|").map((cell) => cell.trim()).filter(Boolean);
      if (cells.length >= 3) {
        speaker = cells[0];
        org = cells[1];
        topic = cells.slice(2).join(" ");
      } else if (cells.length === 2) {
        speaker = cells[0];
        topic = cells[1];
      }
    } else {
      const colon = /^([^：:]{1,24})[：:]\s*(.+)$/.exec(body);
      if (colon) {
        const parsed = splitSpeakerOrg(colon[1]);
        speaker = parsed.speaker;
        org = parsed.org;
        topic = [parsed.rest, colon[2]].filter(Boolean).join(" ");
      } else {
        const parsed = splitSpeakerOrg(body);
        if ((parsed.rest ?? "").length > 0) {
          speaker = parsed.speaker;
          org = parsed.org;
          topic = parsed.rest;
        } else if (body.length <= 30 && /\s/.test(body)) {
          const parts = body.split(/\s+/);
          if (parts.length >= 2) {
            speaker = parts[0];
            org = parts[1];
            topic = parts.slice(2).join(" ");
          }
        } else if (body.length > 24) {
          speaker = "";
          topic = body;
        } else {
          speaker = body;
          topic = "";
        }
      }
    }
    if (speaker.length === 0 && topic.length === 0 && range.startMin === null) return null;
    return {
      startMin: range.startMin,
      endMin: range.endMin,
      speaker: clampText(speaker, 60).trim(),
      org: clampText(org, 80).trim(),
      topic: clampText(topic, 240).trim(),
      raw: clampText(rawLine.trim(), 300)
    };
  }
  function normalizeEntries(entries) {
    const cleaned = entries.filter((entry) => entry && (entry.startMin !== null || entry.speaker.length > 0 || entry.topic.length > 0)).slice(0, MAX_ENTRIES).map((entry) => {
      const participants = normalizeParticipants(entry.participants);
      const speaker = participants.length > 0 ? joinParticipants(participants, "name") : clampText(entry.speaker, 60).trim();
      const org = participants.length > 0 ? joinParticipants(participants, "org") || clampText(entry.org, 80).trim() : clampText(entry.org, 80).trim();
      return {
        startMin: entry.startMin ?? null,
        endMin: entry.endMin ?? null,
        speaker,
        org,
        topic: clampText(entry.topic, 240).trim(),
        participants: participants.length > 0 ? participants : entry.speaker ? [{ name: speaker, org }] : [],
        raw: clampText(entry.raw, 300)
      };
    });
    cleaned.sort((a, b) => {
      if (a.startMin === null && b.startMin === null) return 0;
      if (a.startMin === null) return 1;
      if (b.startMin === null) return -1;
      return a.startMin - b.startMin;
    });
    for (let index = 0; index < cleaned.length; index += 1) {
      const entry = cleaned[index];
      if (entry.startMin !== null && entry.endMin === null) {
        const next = cleaned[index + 1];
        entry.endMin = next && next.startMin !== null && next.startMin > entry.startMin ? next.startMin : entry.startMin + 30;
      }
    }
    return cleaned;
  }
  function parseAgenda(input, filename = "") {
    const text = clampText(input, 2e4).trim();
    const source = String(filename || "").toLowerCase().endsWith(".json") ? "json" : String(filename || "").toLowerCase().endsWith(".csv") ? "csv" : "text";
    if (text.length === 0) return { entries: [], warnings: ["日程为空"], source };
    const warnings = [];
    if (source === "json" || text.startsWith("[") || text.startsWith("{")) {
      try {
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.entries) ? parsed.entries : Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed?.agenda) ? parsed.agenda : [];
        const entries2 = normalizeEntries(list.map(fromObject).filter(Boolean));
        if (entries2.length === 0) warnings.push("JSON 里没有识别到日程条目");
        return { entries: entries2, warnings, source: "json" };
      } catch {
        warnings.push("JSON 解析失败，已按文本处理");
      }
    }
    const rawLines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    const csvLike = source === "csv" || rawLines.length > 1 && rawLines[0].includes(",") && /(start|end|speaker|time|开始|结束|发言|时间)/i.test(rawLines[0]);
    if (csvLike) {
      const header = parseCsvLine(rawLines[0]).map((cell) => cell.toLowerCase());
      const indexOf = (...names) => header.findIndex((cell) => names.some((name) => cell.includes(name)));
      const startIndex = indexOf("start", "开始", "time", "时间");
      const endIndex = indexOf("end", "结束");
      const speakerIndex = indexOf("speaker", "发言", "name", "姓名", "讲者");
      const orgIndex = indexOf("org", "unit", "单位", "公司", "部门");
      const topicIndex = indexOf("topic", "subject", "主题", "内容", "title");
      const entries2 = [];
      for (const line of rawLines.slice(1)) {
        const cells = parseCsvLine(line);
        if (cells.length === 0) continue;
        const start = startIndex >= 0 ? parseClock(cells[startIndex]) : null;
        const end = endIndex >= 0 ? parseClock(cells[endIndex]) : null;
        entries2.push({
          startMin: start,
          endMin: end,
          speaker: speakerIndex >= 0 ? cells[speakerIndex] ?? "" : "",
          org: orgIndex >= 0 ? cells[orgIndex] ?? "" : "",
          topic: topicIndex >= 0 ? cells[topicIndex] ?? "" : "",
          raw: line
        });
      }
      const normalized2 = normalizeEntries(entries2);
      if (normalized2.length === 0) warnings.push("CSV 里没有识别到日程条目");
      return { entries: normalized2, warnings, source: "csv" };
    }
    const entries = [];
    for (const line of rawLines) {
      const entry = fromTextLine(line);
      if (entry) entries.push(entry);
    }
    const normalized = normalizeEntries(entries);
    if (normalized.length === 0) warnings.push("没有识别到日程条目；请使用「时间 姓名（单位） 主题」或 CSV/JSON。");
    return { entries: normalized, warnings, source: "text" };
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
      if (!isWordLike || common.has(segment) || /^\p{N}+$/u.test(segment)) {
        previous = "";
        continue;
      }
      if (/^\p{Script=Han}$/u.test(segment)) {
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

  // src/panel-minutes.ts
  function statement(s) {
    if (/[?？]|[吗呢吧][。！!]*$|请问|是否|能否|有没有|要不要|是不是|能不能|谁|哪|如何|怎么|何时|什么|如果|假如|除非|可能|也许|建议|提议|考虑|暂定|待定|打算|希望|取消|撤回|作废/u.test(s)) return;
    if (/不同意|不赞成|不认同|反对|有异议|有分歧|存在分歧|意见不一|没谈拢|保留意见|有不同看法/u.test(s) && !/(?:不|没|无|未|并非|没有|无人|消除|解决).{0,6}(?:不同意|不赞成|不认同|反对|异议|分歧|不同看法|保留意见)|意见一致|(?:分歧|异议).{0,6}(?:消除|解决|不存在)/u.test(s)) return "dispute";
    if (/没|未(?!来)|并非|无需|无须|别让|尚待|再说|算了/u.test(s)) return;
    if (/^(?:(?:我们|大家|会议|团队|本次会议)?(?:已经|已|最终|正式|一致)*决定(?!权|性|因素|书|于)|决议[：:]|就这么定|那就定|就按.+执行|一致通过|最终确定)/u.test(s) && !/不再算|不算|不是|不确定|不做决定/u.test(s)) return "decision";
    if (/不|无待办|已经|已完成|已提交|已交付|已处理|已关闭|结束了/u.test(s)) return;
    if (/待办[：:](?!无|暂无)|由.{1,32}负责(?!人)|我(?:来(?!自|到|了|说|看|讲)|负责|承诺)|请.{0,40}(?:确认|跟进|提交|完成|整理|核对|补充|更新)|我(?:会|将|今天|明天|下周|会后).{0,16}(?:确认|跟进|提交|完成|整理|交付|发送|补充|更新|发给|联系)/u.test(s)) return "task";
  }
  function minutes(rows, epochs) {
    let epoch = 0;
    const ordered = rows.map((r, i) => {
      while (epoch < epochs.length && epochs[epoch] <= i) epoch++;
      return { ...r, segment: r.id, revision: 1, topic: String(epoch) };
    }).sort((a, b) => a.atMs - b.atMs);
    const questions = new Set(links({ rows: ordered, gaps: [] }).map((q) => q.question.segment));
    const counts = { decision: 0, task: 0, dispute: 0, question: 0 };
    const items = [];
    for (let i = ordered.length - 1; i >= 0 && items.length < 32; i--) {
      const { id, text } = ordered[i];
      const kind = questions.has(id) ? "question" : statement(text.replace(/\s+/gu, ""));
      if (!kind || counts[kind] >= 8) continue;
      counts[kind]++;
      items.push({ kind, id, text: text.slice(0, 240).replace(/[\uD800-\uDBFF]$/u, "") });
    }
    return items;
  }

  // src/import-review.ts
  function clean(value, max) {
    return typeof value === "string" && value.length <= max && !!value.trim() && value.isWellFormed() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
  }
  function captions(input) {
    const rows = [], seen = /* @__PURE__ */ new Set();
    for (const [i, line] of input.split("\n").entries()) {
      if (!line.trim()) continue;
      try {
        if (rows.length >= 3e4 || line.length > 65536) throw Error();
        const { id, t0, t1, text, source, speaker, speakerName, refined } = JSON.parse(line);
        const key = Number.isSafeInteger(id) ? String(id) : id;
        if (!clean(key, 256) || seen.has(key) || !clean(text, 4096) || !Number.isFinite(t0) || !Number.isFinite(t1) || t0 < 0 || t1 < t0 || t1 > 86400 || refined != null && refined !== "" && !clean(refined, 4096) || speakerName != null && speakerName !== "" && !clean(speakerName, 128)) throw Error();
        seen.add(key);
        const track = source === "mic" || source === "remote" ? source : "unknown";
        const label = speakerName || (Number.isSafeInteger(speaker) && speaker > 0 ? `#${speaker}` : "?");
        rows.push({
          id: String(rows.length + 1),
          sourceId: key,
          atMs: Math.round(t0 * 1e3),
          endMs: Math.round(t1 * 1e3),
          source: track,
          speaker: `${track}:${label}`,
          text,
          ...refined ? { refined } : {}
        });
      } catch {
        throw Error(`Invalid transcript line ${i + 1}`);
      }
    }
    if (!rows.length) throw Error("Empty transcript");
    return rows.sort((a, b) => a.atMs - b.atMs);
  }
  function verify(rows, ref2) {
    const row = rows.find((r) => r.id === ref2.id);
    return !!row && row.sourceId === ref2.sourceId && row.speaker === ref2.speaker && row.atMs === ref2.atMs && row.endMs === ref2.endMs && clean(ref2.quote, 4096) && row.text.includes(ref2.quote);
  }
  function review(input, plan, filename = "") {
    const rows = captions(input);
    const agenda = plan === void 0 ? void 0 : parseAgenda(plan, filename);
    if (agenda && (!agenda.entries.length || agenda.warnings.length)) throw Error("Invalid agenda");
    const draft = minutes(rows, []).map(({ kind, id, text }) => {
      const { sourceId, speaker, atMs, endMs } = rows.find((r) => r.id === id);
      const citation = { id, sourceId, speaker, atMs, endMs, quote: text };
      if (!verify(rows, citation)) throw Error("Invalid citation");
      return { kind, citation };
    });
    return {
      format: "friday-review-v1",
      plannedOnly: agenda?.entries.map(({ startMin, endMin, topic }) => ({ startMin, endMin, topic })),
      rows,
      draft,
      verification: "literal-only"
    };
  }

  // src/brief-view.ts
  function currentBrief(meeting, snapshot, now) {
    if (!meeting.briefRevision || snapshot?.revision !== meeting.briefRevision || !(snapshot.expires > now)) return null;
    const state = meeting.briefState;
    if (snapshot.card) return state === (snapshot.card.feedback ?? "ready") ? snapshot : null;
    return state === "waiting" || state === "read" ? snapshot : null;
  }

  // src/facilitate.ts
  function candidates(rows, confirmed) {
    const used = new Set(confirmed.map((x) => x.rowId));
    const result = [];
    for (const r of rows.slice(-200).reverse()) {
      const text = r.text.trim();
      if (used.has(r.id) || text.length > 300 || /[?？“”「」"\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|是否|能否|要不|如果|假如|建议|可能|尚未|不再|取消|撤回|不负责|暂缓|改口|还没|没有|吗|但|不过|\b(?:if|not|never|maybe|but|cancelled)\b/i.test(text)) continue;
      const decision = /^(?:我们|大家|本次会议|会议)?(?:一致|最终|正式|已经|已)?(?:决定|确定采用|通过了|同意采用)|^we (?:decided|agreed) to /i.test(text);
      if (!decision && !/^(?:我来|我会|我负责|我们负责|我承诺|待办[：:]|下一步由|由.{1,16}负责)|^(?:i will|i'll|action item:) /i.test(text)) continue;
      result.push({ rowId: r.id, text, kind: decision ? "decision" : "task" });
      if (result.length === 8) break;
    }
    return result;
  }
  function nextCue(minutes2, groups, history) {
    if (minutes2 !== null && minutes2 <= 2) return "wrap";
    if (history) return "follow";
    const known = groups.filter((g) => g.alias);
    if (known.length >= 2 && Math.max(...known.map((g) => g.count)) >= 3 * Math.min(...known.map((g) => g.count))) return "invite";
    return "focus";
  }
  function participation(rows, labels) {
    const groups = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const alias = labels.get(row.id) ?? "";
      const old = groups.get(alias);
      groups.set(alias, { count: (old?.count ?? 0) + 1, last: old && old.last.atMs > row.atMs ? old.last : row });
    }
    return Array.from(groups, ([alias, group]) => ({ alias, ...group }));
  }
  var concepts = [["读研", "研究生", "考研", "读硕士", "念硕士"], ["就业", "求职", "找工作", "招聘"], ["项目经验", "实践机会", "工程实践", "项目经历"], ["人工智能", "大模型", "ai"], ["芯片验证", "硬件验证", "芯片测试"], ["本科生", "大学生", "本科阶段"]];
  var norm = (s) => s.normalize("NFKC").toLowerCase();
  var contains = (s, k) => k === "ai" ? /(?:^|[^a-z0-9])ai(?![a-z0-9])/.test(s) : s.includes(k);
  function questionKey(s) {
    const q = s.replace(/^(?:我再问一下|再问一次|请问|那么|所以)[, ]?/, "").replace(/[?。!]+$/u, "").replace(/\s/gu, "");
    if (/^(?:(?:读研|读硕士|念硕士|读研究生)(?:到底)?(?:值得吗|值不值得|是否值得|划不划算|划算吗)|值不值得(?:读研|读硕士|念硕士|读研究生))$/.test(q)) return "grad:value";
    if (/^(?:读研|读硕士|读研究生)(?:如何|怎么)(?:选|选择)方向$/.test(q)) return "grad:direction";
    if (/^(?:找工作|求职)(?:如何|怎么)准备$/.test(q)) return "job:prepare";
    return q;
  }
  function discussionClues(rows, term, afterPause) {
    const key = norm(term.trim());
    const clues = [];
    if (!key || !Number.isSafeInteger(afterPause) || afterPause < 0) return clues;
    const terms = [key, ...concepts.filter((g) => g.some((k) => contains(key, k))).flat()];
    const questions = /* @__PURE__ */ new Map();
    const positions = /* @__PURE__ */ new Map();
    let pair, repeat, branch;
    for (const row of rows.slice(-80)) {
      if (!(Number(row.id) > afterPause)) continue;
      const s = norm(row.text.trim());
      if (!terms.some((k) => contains(s, k))) {
        if (/^(?:另外|顺便|题外话|另一个话题|建议另开一场|下次可以讨论)[, :、]?.{4}/u.test(s)) branch = row;
        continue;
      }
      if (/[?]|如何|能否|为什么|怎么办|怎么做|吗$/.test(s)) {
        const q = questionKey(s);
        if (q.length < 4) continue;
        const prior = questions.get(q);
        if (prior) repeat = [prior, row];
        questions.set(q, row);
        continue;
      }
      const match = /^(?:如果|假如|对于|针对|当|在)([^,。;]{2,36})[, ]\s*(?:我|我们)?(不建议|反对|不支持|支持|建议|赞成)(.{2,})$/u.exec(s);
      if (!match) continue;
      const [, condition, verb, subject] = match;
      const stance = /^(?:不|反对)/.test(verb) ? -1 : 1;
      const target = subject.replace(/[。!\s]+$/u, "");
      if (!terms.some((k) => contains(target, k)) || /[;,。]|但是|不过/.test(target)) continue;
      const other = positions.get(-stance);
      if (other && other.condition !== condition && other.target === target) pair = [other.row, row];
      positions.set(stance, { condition, row, target });
    }
    if (pair) clues.push({ kind: "premise", refs: pair });
    if (repeat) clues.push({ kind: "repeat", refs: repeat });
    if (branch) clues.push({ kind: "branch", refs: [branch] });
    return clues;
  }
  function coverage(rows, term) {
    const key = norm(term.trim());
    const groups = concepts.filter((group) => group.some((k) => contains(key, k)));
    const hits = [];
    let count = 0, dispute, decision, question2;
    if (key) for (const row of rows) {
      const s = norm(row.text);
      if (!contains(s, key) && !groups.some((group) => group.some((k) => contains(s, k)))) continue;
      if (/(?:没有|还没|尚未|暂不|不再|未曾).{0,5}(?:讨论|谈及|提到|涉及)/u.test(s)) continue;
      count++;
      if (hits.length < 3) hits.push(row);
      if (/[?？]|如何|能否|为什么|怎么办/u.test(s)) question2 = row;
      else if (/不同意|我反对|有分歧|不赞成/u.test(s) && !/没有分歧|并非不同意|不是不同意/.test(s)) dispute = row;
      else if (/^(我们|大家|会议)?(一致|最终|已)?(决定|确定|通过了)/u.test(s.trim())) decision = row;
    }
    const focus = dispute ?? question2 ?? decision;
    if (focus && !hits.includes(focus)) hits[2] = focus;
    const stage = dispute ? "dispute" : decision ? "decision" : count >= 4 ? "repeated" : count >= 2 ? "initial" : count ? "mention" : "none";
    return { hits, count, stage, cue: dispute ? "compare" : question2 ? "ask" : decision ? "verify" : count ? "example" : "invite", focus };
  }
  function planTopics(text, name) {
    const { entries, warnings } = parseAgenda(text, name);
    if (warnings.length || !entries.length || entries.length > 40) throw Error();
    return entries.map(({ topic, startMin, endMin, speaker }) => ({
      title: topic || speaker || "—",
      budget: startMin !== null && endMin > startMin ? endMin - startMin : 0
    }));
  }
  function allocation(budgets, done, elapsedMs) {
    const total = budgets.reduce((a, b) => a + b, 0);
    const left = Math.max(0, total - Math.floor(elapsedMs / 6e4));
    const pending = budgets.reduce((s, n, i) => s + (done[i] ? 0 : n), 0);
    let weight = 0;
    return { left, shares: budgets.map((n, i) => {
      if (done[i] || !pending) return 0;
      const before = weight;
      weight += n;
      return Math.floor(left * weight / pending) - Math.floor(left * before / pending);
    }) };
  }

  // src/workbench.js
  window.__ModuleLoader__.load({
    id: "@realjerryking/friday",
    factory(require2) {
      const React = require2("react");
      const { createElement: h, useState, useRef, useEffect } = React;
      const ns = "friday.rehearsal";
      const kind = "friday-meeting";
      async function openMeeting(ctx, local, meeting, signal) {
        const sessionId = meeting.sessionId || await ctx.sessions.create({});
        if (!meeting.sessionId) {
          await local.call({ action: "bind", id: meeting.id, sessionId }, AbortSignal.timeout(8e3));
          local.pendingNames.add(sessionId);
          await local.run();
        }
        await ctx.sessions.using(sessionId, { source: "controllerOperation" }, async (ref2) => {
          const { session } = await ref2.ready;
          if (local.pendingNames.has(sessionId)) {
            const result = await session.rename(meeting.title.trim());
            if (!result.ok) throw Error();
            local.pendingNames.delete(sessionId);
          }
          if (signal.aborted) return;
          const release = await ctx.sidebarRight.retain(sessionId, AbortSignal.any([signal, AbortSignal.timeout(1e4)]));
          try {
            if (signal.aborted) return;
            if (!ctx.sidebarRight.openTabIn(sessionId, kind, { destination: "sidebar" })) throw Error();
            ctx.uiWorkspace.openSession(sessionId);
          } finally {
            release();
          }
        });
      }
      function createStore(ctx, local = false) {
        let snapshot = { meetings: [], busy: true, error: false };
        let timer, pending, closed = false;
        const listeners = /* @__PURE__ */ new Set();
        function publish(next) {
          snapshot = next;
          for (const fn of listeners) fn();
        }
        async function call(args, signal) {
          const result = await ctx.connection.rpc.call("/friday", local ? "local" : "rehearsal", args, signal);
          if (!result.ok) throw new Error(result.error?.message || "");
          return result.value;
        }
        let watching = 0;
        async function run(action = "status", id) {
          if (closed || pending && snapshot.busy) return;
          clearTimeout(timer);
          pending?.abort();
          const request = pending = new AbortController();
          const timeout = setTimeout(() => request.abort(), 8e3);
          if (action !== "status") publish({ ...snapshot, busy: true });
          try {
            const result = await call(id ? { action, id } : { action }, request.signal);
            if (closed || request !== pending) return;
            if (!Array.isArray(result?.meetings)) throw Error();
            publish({ meetings: result.meetings, podcast: result.podcast, archiveError: !!result.archiveError, busy: false, error: false });
          } catch {
            if (!closed && request === pending) publish({ ...snapshot, busy: false, error: true });
          } finally {
            clearTimeout(timeout);
            if (!closed && request === pending) {
              pending = null;
              const next = local ? recording(snapshot.podcast) ? [500] : !watching ? [] : snapshot.meetings.some(inProgress) ? [500] : snapshot.meetings.some((m) => m.granted) ? [2e3] : [] : snapshot.meetings.flatMap((m) => m.state === "running" ? [m.nextMs + 50] : []);
              timer = setTimeout(run, snapshot.error ? 1e4 : Math.min(4e3, ...next));
            }
          }
        }
        ctx.effect(() => {
          run();
          return () => {
            closed = true;
            clearTimeout(timer);
            pending?.abort();
            listeners.clear();
          };
        });
        return {
          run,
          call,
          watch(value) {
            watching += value ? 1 : -1;
            if (value) run();
          },
          getSnapshot: () => snapshot,
          subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
          }
        };
      }
      function inProgress(m) {
        return !["ended", "interrupted"].includes(m.state);
      }
      function recording(rec) {
        return !!rec && !["stopped", "interrupted"].includes(rec.state);
      }
      const zh = {
        archiveError: "本机归档不可用，当前仅使用内存。请备份并检查配置目录 data/friday 的文件与权限。",
        shareTitle: "跨场记忆 · 仅分享标星原文",
        shareHint: "选择一场已保存的历史会议，仅允许当前对话读取其此刻已标星的内容。摘录可能发送给模型并留在聊天中。请先确认分享许可。",
        shareNow: "确认分享标星",
        unshare: "撤回历史分享",
        chooseHistory: "选择历史会议",
        sharedFrom: "已分享历史标记",
        historySearch: "按标题筛选历史会议",
        noHistory: "没有匹配的历史会议。",
        saved: "本机保存已开启",
        unsaved: "本机保存已关闭",
        restored: "从本机恢复",
        saveError: "本机保存失败，副本可能不完整。请及时导出转写。",
        saveOn: "开启本机保存",
        saveOff: "关闭并删除本机副本",
        confirmSave: "确认开启",
        confirmErase: "确认关闭并删除副本",
        saveHint: "本场已有和后续的转写、标记、决定与待办（含负责人和期限）、会议标题及会话绑定将以明文保存在本机，不保存音频。退出时可能丢失最后几句。",
        eraseHint: "关闭后删除本机副本并清空决定、待办及已存议程。转写仍留在内存中，不删除对话或已导出的文件。",
        minutes: "结构化线索",
        generate: "生成线索",
        regenerate: "重新生成",
        generating: "正在提取线索…",
        noClues: "未找到相关线索。",
        minutesHint: "根据生成时的转写提取，仅供复核，并非定论。点击编号查看原文。",
        decision: "决定",
        task: "待办",
        dispute: "分歧",
        question: "疑问",
        citations: "最近引用",
        jumpId: "发言编号",
        jump: "定位",
        invalidId: "未找到此编号，请核对已同步的发言。",
        grant: "允许本对话读取",
        revoke: "撤销授权",
        approved: "已授权",
        denied: "未授权",
        usage: "读取次数",
        characters: "摘录字符（非 Token）",
        disclosure: "允许当前对话的 Agent 按需读取本场转写（含后续发言）。摘录可能发送给所选模型并保留在聊天记录中。撤销只阻止新的读取。请确认已有分享许可。",
        chatFailed: "会议仍可在此管理。对话未能打开，请刷新并重试，不要重复启动采集。",
        autoChat: "开始后将用会议名称创建独立对话。转写不会自动发给 Agent。",
        missingMeeting: "此对话没有可用的会议记录。记录可能已移除或服务已重启。",
        meetingChat: "打开会议对话",
        privateNote: "关闭此页不停止会议，也不撤销授权。已读取的摘录可能保留在对话中。",
        sampleProgress: "样本读取进度",
        level: "实时音量",
        activeSession: "音频会话活跃",
        sourceHelp: "先打开会议客户端，再刷新应用列表。优先选音频会话活跃的应用。应用选项包含其子进程，不区分同一应用内的会议或通知。",
        brand: "Friday",
        title: "会议中心",
        entry: "Friday · 会议中心",
        back: "返回对话",
        open: "进入工作台",
        privacy: "仅回放合成文本，不录音、不连接真实会议。",
        live: "演练中",
        lines: "发言",
        links: "线索",
        idle: "未开始",
        running: "演练中",
        paused: "已暂停",
        ended: "已结束",
        start: "开始演练",
        restart: "重新演练",
        pause: "暂停",
        resume: "继续",
        stop: "结束",
        latest: "回到最新",
        status: "刷新",
        loading: "正在同步",
        failed: "无法同步 Friday，请刷新重试。",
        stale: "同步中断，显示上次结果。请刷新重试。",
        transcript: "发言原文",
        notes: "问题与回应线索",
        cite: "查看原文",
        reviewHint: "最近 200 条中的疑问与相关发言，仅按关键词关联，不代表已解决。",
        empty: "开始演练后，合成发言将按时间出现。",
        waiting: "等待发言…",
        hint: "出现关联线索后，点击时间可查看对应发言。",
        none: "本次演练暂无内容。",
        recording: "采集",
        simulation: "演练",
        local: "本地会议",
        demo: "文本演练",
        create: "新增会议",
        cancel: "取消",
        name: "会议名称",
        source: "应用音频",
        choose: "请选择目标应用",
        quiet: "当前无声",
        mic: "麦克风",
        include: "同时转写我的默认麦克风",
        taken: "麦克风已由其他会议使用。",
        sample: "静默样本",
        trial: "用样本试转写",
        offline: "只处理离线样本，不采集应用或麦克风。",
        consent: "我已获得参会者同意，授权本次采集并在本机转写所选应用及其子进程的声音",
        plusMic: "和我的默认麦克风",
        capture: "开始本地转写",
        newHint: "请先自行入会。Friday 不会入会或发言。切换面板不会停止采集。",
        memory: "转写默认仅保留在内存中。如需跨重启保留，请在会议详情中开启本机保存或手动导出。",
        limit: "最多同时进行 3 场会议，请先结束一场。",
        background: "本地会议尚未停止，切换到文本演练不会中止采集。",
        refreshSources: "刷新应用列表",
        required: "必填，最多 60 字",
        sampleMic: "模拟麦克风声道",
        noMeetings: "暂无会议。新增会议后，可选择应用或试用静默样本。",
        noSource: "没有可用的应用音频。请先让目标应用播放声音再刷新。",
        connecting: "连接中",
        streaming: "转写中",
        stopping: "正在结束",
        interrupted: "已中断",
        stopLocal: "停止",
        active: "进行中",
        remove: "删除",
        confirm: "确认删除",
        irreversible: "删除此会议、全部转写和标记，以及已保存的本机副本？此操作无法撤销。",
        mark: "标记",
        unmark: "取消标记",
        marked: "只看标记",
        search: "搜索发言或来源",
        follow: "跟随最新",
        older: "上一页",
        newer: "下一页",
        noMatch: "没有匹配的发言。",
        emptyLocal: "没有转写内容。",
        copy: "复制全部",
        copied: "已复制全部转写。",
        download: "导出全部 TXT",
        sent: "已请求下载，请检查下载列表。",
        transferError: "操作失败，请检查剪贴板或下载权限。",
        syncError: "请求未确认，请刷新并核对会议状态。",
        retry: "重试",
        disconnected: "同步中断，采集可能仍在继续，请刷新核对。"
      };
      const en = {
        archiveError: "Archive unavailable. Memory only. Back up and inspect data/friday in this profile.",
        shareTitle: "Cross-meeting memory · starred lines only",
        shareHint: "Allow this chat to read currently starred lines from one saved meeting. Excerpts may reach the model and remain in chat. Confirm permission to share first.",
        shareNow: "Confirm sharing",
        unshare: "Revoke sharing",
        chooseHistory: "Select a past meeting",
        sharedFrom: "Shared history",
        historySearch: "Filter past meetings by title",
        noHistory: "No matching past meetings.",
        saved: "Local saving on",
        unsaved: "Local saving off",
        restored: "Restored from disk",
        saveError: "Local save failed. The copy may be incomplete. Export the transcript now.",
        saveOn: "Enable local saving",
        saveOff: "Turn off and delete local copy",
        confirmSave: "Confirm saving",
        confirmErase: "Confirm and delete local copy",
        saveHint: "Existing and future transcripts, bookmarks, decisions, tasks (including owners and dates), meeting title and chat binding will be stored in plain text on this device. Audio is not saved. The last few lines may be lost on exit.",
        eraseHint: "Turning off saving deletes the local copy and clears decisions, tasks and saved agenda. Transcripts stay in memory. Chats and exported files are not deleted.",
        minutes: "Structured clues",
        generate: "Generate clues",
        regenerate: "Regenerate",
        generating: "Finding clues…",
        noClues: "No clues found.",
        minutesHint: "Clues reflect the transcript at generation time, not confirmed conclusions. Select a line number to check the source.",
        decision: "Decision",
        task: "Task",
        dispute: "Disagreement",
        question: "Question",
        citations: "Recent citations",
        jumpId: "Line number",
        jump: "Jump",
        invalidId: "Line not found. Check synced lines.",
        grant: "Allow this chat to read",
        revoke: "Revoke access",
        approved: "Allowed",
        denied: "Off",
        usage: "Reads",
        characters: "Excerpt characters (not tokens)",
        disclosure: "Allow this chat’s agent to request excerpts of this meeting, including future speech. Excerpts may reach the selected model and remain in chat history. Revoking only stops new reads. Confirm permission to share first.",
        chatFailed: "Manage this meeting here. Refresh and retry opening the chat without restarting capture.",
        autoChat: "A separate chat will use the meeting title. No transcript is sent to the agent automatically.",
        missingMeeting: "No meeting available for this chat. The record may have been removed or the service restarted.",
        meetingChat: "Open meeting chat",
        privateNote: "Closing this tab does not stop the meeting or revoke access. Retrieved excerpts may remain in chat.",
        sampleProgress: "Sample input progress",
        level: "Live volume",
        activeSession: "Active audio session",
        sourceHelp: "Open the meeting client and refresh. Prefer an active audio session. Child processes and in-app notifications may be included.",
        recording: "Live",
        simulation: "Demo",
        reviewHint: "Questions and related remarks in the last 200 lines. Keyword overlap does not imply resolution.",
        brand: "Friday",
        title: "Meeting center",
        entry: "Friday · Meeting center",
        back: "Back to chat",
        open: "Open workspace",
        privacy: "Synthetic text only. No recording or connection to real meetings.",
        live: "Playing",
        lines: "Lines",
        links: "Clues",
        idle: "Ready",
        running: "Playing",
        paused: "Paused",
        ended: "Ended",
        start: "Start rehearsal",
        restart: "Replay",
        pause: "Pause",
        resume: "Resume",
        stop: "End",
        latest: "Jump to latest",
        status: "Refresh",
        loading: "Syncing",
        failed: "Could not sync Friday. Refresh to retry.",
        stale: "Sync interrupted. Showing the last results. Refresh to retry.",
        transcript: "Transcript",
        notes: "Questions and possible replies",
        cite: "Show source",
        empty: "Start the rehearsal to see the sample conversation unfold.",
        waiting: "Waiting for speech…",
        hint: "When a clue appears, select its timestamp to see the source.",
        none: "Nothing to show for this rehearsal.",
        local: "Local meetings",
        demo: "Text rehearsals",
        create: "New meeting",
        cancel: "Cancel",
        name: "Meeting name",
        source: "App audio",
        choose: "Choose an app",
        quiet: "Silent now",
        mic: "Microphone",
        include: "Include my default microphone",
        taken: "Another meeting is using the microphone.",
        sample: "Silent sample",
        trial: "Try a sample",
        offline: "Uses offline samples only, without app or microphone capture.",
        consent: "I have participant consent and authorize local capture and transcription of the selected app and its subprocesses",
        plusMic: " and my default microphone",
        capture: "Start local transcription",
        newHint: "Join the meeting yourself. Friday does not join or speak. Switching panels does not stop capture.",
        memory: "Transcripts stay in memory by default. To keep them across restarts, enable local saving in meeting details or export them.",
        limit: "Up to 3 concurrent meetings. Stop one first.",
        background: "A local meeting is still active. Switching to text rehearsals does not stop capture.",
        refreshSources: "Refresh apps",
        required: "Required, up to 60 characters",
        sampleMic: "Simulate microphone channel",
        noMeetings: "No meetings yet. Create one to select an app or try a silent sample.",
        noSource: "No audio apps found. Play audio in the target app, then refresh.",
        connecting: "Connecting",
        streaming: "Transcribing",
        stopping: "Stopping",
        interrupted: "Interrupted",
        stopLocal: "Stop",
        active: "In progress",
        remove: "Delete",
        confirm: "Confirm deletion",
        irreversible: "Delete this meeting, transcript, bookmarks and any saved copy on this device? This cannot be undone.",
        mark: "Bookmark",
        unmark: "Unmark",
        marked: "Bookmarks only",
        search: "Search speech or source",
        follow: "Follow latest",
        older: "Previous",
        newer: "Next",
        noMatch: "No matching speech.",
        emptyLocal: "No transcript.",
        copy: "Copy all",
        copied: "Full transcript copied.",
        download: "Export all TXT",
        sent: "Download requested. Check your downloads.",
        transferError: "Check clipboard or download permissions.",
        syncError: "Request not confirmed. Refresh and check meeting status.",
        retry: "Retry",
        disconnected: "Sync interrupted. Capture may still be running. Refresh to check."
      };
      const css = `
      .friday-panel { container-type:inline-size; flex:1; width:100%; height:100%; min-height:0; min-width:0; overflow:auto; overscroll-behavior:contain;
        background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:14px; line-height:1.6; text-align:left;
        white-space:normal; overflow-wrap:anywhere; user-select:text; --accent:var(--dsw-alias-brand-primary); --line:var(--dsw-alias-border-l1);
        --tint:color-mix(in srgb,var(--accent) 10%,transparent) }
      .friday-panel * { box-sizing:border-box }
      .friday-panel .friday-inner { margin:auto; max-width:1120px; padding:clamp(16px,4cqw,44px) }
      .friday-panel header, .friday-panel nav, .friday-panel .friday-row { display:flex; flex-wrap:wrap; align-items:center; gap:10px }
      .friday-panel header { padding-bottom:15px; border-bottom:1px solid var(--line) }
      .friday-panel .friday-grow { margin-inline-end:auto }
      .friday-panel h1 { font-size:23px; line-height:1.35; margin:0; font-weight:600 }
      .friday-panel nav { margin:24px 0 16px }
      .friday-panel small, .friday-panel time { color:var(--dsw-alias-label-secondary); font-size:12px }
      .friday-panel time, .friday-panel button { font-variant-numeric:tabular-nums }
      .friday-entry, .friday-panel button { display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; font:inherit;
        font-weight:500; color:var(--dsw-alias-label-primary); background:transparent; border:1px solid var(--dsw-alias-border-l1); border-radius:9px; padding:5px 11px }
      .friday-entry { pointer-events:auto; padding:2px 7px; font-size:12px; border-color:transparent; color:var(--dsw-alias-label-secondary) }
      .friday-panel .friday-primary, .friday-panel .friday-cite, .friday-panel [data-current] { color:var(--accent); background:var(--tint); border-color:transparent }
      .friday-panel .friday-cite { font-size:12px; padding:2px 7px; margin:4px 5px 0 0 }
      .friday-entry:hover, .friday-panel button:enabled:hover { background:var(--dsw-alias-bg-layer-2); border-color:var(--dsw-alias-border-l2) }
      .friday-panel button:disabled { opacity:.55; cursor:not-allowed }
      .friday-panel input:not([type=checkbox]), .friday-panel select { background:var(--dsw-alias-bg-base); color:inherit; font:inherit;
        min-width:0; max-width:100%; padding:6px 10px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px }
      .friday-panel input, .friday-panel progress { accent-color:var(--accent) }
      .friday-panel .friday-form { display:grid; gap:14px; margin-top:14px; grid-template-columns:minmax(0,1fr) }
      .friday-panel .friday-form label:not(:has(input[type=checkbox])) { display:grid; gap:4px }
      .friday-panel .friday-row > input { flex:1; min-width:min(180px,100%) }
      .friday-panel .friday-level { display:inline-block; width:110px; height:7px; border-radius:6px; background:var(--dsw-alias-bg-layer-2); overflow:hidden }
      .friday-panel .friday-level span { display:block; height:100%; background:var(--accent); transition:width .2s }
      .friday-panel .friday-danger { color:var(--dsw-alias-state-error-primary) }
      .friday-panel .friday-row + .friday-row { margin-top:12px }
      .friday-panel [data-state=streaming] { color:var(--dsw-alias-state-success-primary) }
      .friday-panel [data-state=interrupted] { color:var(--dsw-alias-state-error-primary) }
      .friday-entry:focus-visible, .friday-panel :focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px }
      .friday-panel .friday-state { display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--dsw-alias-label-secondary) }
      .friday-panel .friday-state::before { content:''; background:currentColor; width:6px; height:6px; border-radius:50% }
      .friday-panel [data-state=running] { color:var(--accent) }
      .friday-panel .friday-cards, .friday-panel .friday-columns { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr)); gap:14px; margin-top:20px }
      .friday-panel .friday-card, .friday-panel section { min-width:0; padding:18px; border:1px solid var(--line); border-radius:14px; background:var(--dsw-alias-bg-layer-1) }
      .friday-panel .friday-card { display:flex; flex-direction:column; align-items:stretch; text-align:left; gap:12px }
      .friday-panel .friday-card strong { flex:1; font-size:17px }
      .friday-panel .friday-open { display:flex; justify-content:space-between; color:var(--accent); border-top:1px solid var(--line); padding-top:12px; font-size:13px }
      .friday-panel .friday-columns { grid-template-columns:1.15fr 1fr }
      .friday-panel .friday-list { height:clamp(230px,calc(100dvh - 330px),780px); overflow:auto; margin-top:12px; border-top:1px solid var(--line) }
      .friday-panel article { padding:10px; margin:6px 3px; border-radius:9px }
      .friday-panel article small { display:flex; justify-content:space-between; gap:6px; margin-bottom:4px }
      .friday-panel .friday-error { color:var(--dsw-alias-state-error-primary); margin-top:12px }
      @container (max-width:650px) { .friday-panel .friday-columns { grid-template-columns:1fr } .friday-panel .friday-list { height:max(160px,27dvh) } }
    `;
      function Icon({ size, active }) {
        return h(
          "svg",
          { width: size, height: size, viewBox: "0 0 20 20", "aria-hidden": true },
          h("path", { d: "M2 9v2m4-6v10m4-13v16m4-12v8m4-6v4", stroke: active ? "var(--dsw-alias-brand-primary)" : "currentColor", strokeWidth: 1.8, strokeLinecap: "round" })
        );
      }
      function Badge({ store, local, t, wide }) {
        const demo = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const real = React.useSyncExternalStore(local.subscribe, local.getSnapshot);
        const live = real.meetings.filter((m) => !m.rehearsal && inProgress(m));
        const paused = live.filter((m) => m.state === "paused").length;
        const capture = live.length - paused;
        const simulated = real.meetings.filter((m) => m.rehearsal && inProgress(m)).length + demo.meetings.filter((m) => m.state === "running").length;
        const error = real.error || !live.length && demo.error;
        const rec = recording(real.podcast);
        if (!rec && !live.length && !simulated && !error) return null;
        const label = error ? t(real.error ? "disconnected" : "failed") : rec ? podcastLabel(real.podcast, t) : capture ? `${t("recording")} ${capture}` : paused ? `${t("paused")} ${paused}` : `${t("simulation")} ${simulated}`;
        const color = error || capture || rec ? "var(--dsw-alias-state-error-primary)" : "var(--dsw-alias-brand-primary)";
        return h("span", { title: label, "aria-label": label, role: "img", style: wide ? { color, fontSize: 12, fontWeight: 600, padding: "0 6px", borderRadius: 9, background: `color-mix(in srgb,${color} 12%,transparent)` } : { display: "block", background: color, width: 7, height: 7, borderRadius: "50%" } }, wide ? error ? "!" : label : null);
      }
      function clock(ms) {
        const seconds = Math.floor(ms / 1e3);
        return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
      }
      function Elapsed({ meeting, error }) {
        const [delta, setDelta] = useState(0);
        useEffect(() => {
          setDelta(0);
          if (error || meeting.state !== "running" || !Number.isFinite(meeting.nextMs)) return;
          const since = performance.now();
          const tick = setInterval(() => setDelta(Math.min(meeting.nextMs, performance.now() - since)), 1e3);
          return () => clearInterval(tick);
        }, [meeting, error]);
        return h("time", null, clock(meeting.elapsedMs + delta));
      }
      function State({ meeting, t }) {
        return h("span", { className: "friday-state", "data-state": meeting.state }, t(meeting.state));
      }
      function Workspace({ meeting, store, t, busy, error }) {
        const [current, setCurrent] = useState(null);
        const sources = useRef(/* @__PURE__ */ new Map());
        const { state, rows, notes } = meeting;
        const active = state === "running" || state === "paused";
        const byId = new Map(rows.map((row) => [row.id, row]));
        useEffect(() => {
          if (current && !sources.current.has(current)) setCurrent(null);
          if (!current) {
            const list = sources.current.get(rows.at(-1)?.id)?.parentElement;
            if (list) list.scrollTop = list.scrollHeight;
          }
        }, [rows.length, current]);
        function cite(id) {
          const node = sources.current.get(id);
          setCurrent(id);
          node?.focus({ preventScroll: true });
          node?.scrollIntoView({ block: "center" });
        }
        function control(action, label = action) {
          return h("button", { type: "button", disabled: busy || error, className: action === "stop" ? "" : "friday-primary", onClick: () => {
            if (action === "start") setCurrent(null);
            store.run(action, meeting.id);
          } }, t(label));
        }
        function column(title, items, empty) {
          return h(
            "section",
            null,
            h(
              "div",
              { className: "friday-row" },
              h("strong", null, t(title)),
              h("small", { className: "friday-grow" }, items.length),
              title === "transcript" && current && h("button", { type: "button", className: "friday-cite", onClick: () => setCurrent(null) }, t("latest"))
            ),
            h("div", { className: "friday-list" }, items.length ? items : h("article", null, h("small", null, t(state === "ended" ? "none" : empty))))
          );
        }
        return h(
          React.Fragment,
          null,
          h(
            "nav",
            null,
            h("h1", { className: "friday-grow" }, meeting.title),
            h(State, { meeting, t }),
            h(Elapsed, { meeting, error }),
            active ? control(state === "running" ? "pause" : "resume") : control("start", state === "ended" ? "restart" : "start"),
            active && control("stop")
          ),
          h(
            "div",
            { className: "friday-columns" },
            column("transcript", rows.map((row) => h(
              "article",
              {
                key: row.id,
                tabIndex: -1,
                ref: (node) => {
                  if (node) sources.current.set(row.id, node);
                  else sources.current.delete(row.id);
                },
                "data-current": current === row.id ? "" : void 0
              },
              h("small", null, row.speaker, h("time", null, clock(row.atMs))),
              row.text
            )), state === "idle" ? "empty" : "waiting"),
            column("notes", notes.map((note, i) => h(
              "article",
              { key: i },
              note.text,
              h("div", null, note.refs.filter((id) => byId.has(id)).map((id) => {
                const row = byId.get(id);
                const label = `${t("cite")} · ${row.speaker} · ${clock(row.atMs)}`;
                return h("button", {
                  key: id,
                  type: "button",
                  className: "friday-cite",
                  title: label,
                  "aria-label": label,
                  "aria-pressed": current === id,
                  onClick: () => cite(id)
                }, row.speaker, clock(row.atMs));
              }))
            )), "hint")
          )
        );
      }
      function button(text, onClick, disabled = false, className = "") {
        return h("button", { type: "button", onClick, disabled, className }, text);
      }
      function check(text, checked, change, disabled = false) {
        return h("label", null, h("input", { type: "checkbox", checked, disabled, onChange: (e) => change(e.target.checked) }), " ", text);
      }
      function Alert({ message }) {
        return message ? h("div", { role: "alert", className: "friday-error" }, message) : null;
      }
      function podcastLabel(rec, t) {
        const cn = t("title") === "会议中心";
        const states = cn ? { connecting: "连接录音设备", pausing: "正在封存", paused: "录音已暂停", stopping: "正在停止录音", stopped: "录音已停止", interrupted: "录音中断" } : { connecting: "Connecting", pausing: "Sealing", paused: "Recording paused", stopping: "Stopping", stopped: "Recording stopped", interrupted: "Recording interrupted" };
        return `${rec.state === "recording" ? "● REC" : states[rec.state] || "Podcast"} · ${clock(rec.durationMs)}`;
      }
      function Podcast({ local, t, act, busy, error, rec, canStart }) {
        const cn = t("title") === "会议中心", active = recording(rec);
        const [info, setInfo] = useState(null), [source, choose] = useState(""), [consent, allow] = useState(false);
        const [failed, fail] = useState(false), req = useRef(null);
        useEffect(() => () => req.current?.abort(), []);
        function reset() {
          req.current?.abort();
          choose("");
          allow(false);
          setInfo(null);
          fail(false);
        }
        async function list() {
          reset();
          setInfo({ loading: true });
          const request = req.current = new AbortController();
          try {
            const result = await local.call({ action: "podcastSources" }, AbortSignal.any([request.signal, AbortSignal.timeout(15e3)]));
            if (!request.signal.aborted) setInfo(result);
          } catch {
            if (!request.signal.aborted) {
              fail(true);
              setInfo(null);
            }
          }
        }
        function meter(key, label) {
          const v = rec.levels?.[key];
          if (!v) return null;
          return h(
            "span",
            { className: "friday-row" },
            label,
            h("meter", { "aria-label": label, min: -60, max: 0, value: Math.max(-60, v.peakDb) }),
            `${v.peakDb} dBFS`,
            h(Alert, { message: v.clipped ? cn ? "峰值触顶" : "Peak limit" : v.silent && (cn ? "持续低电平 ≥15 秒" : "Low for ≥15 s") })
          );
        }
        if (!active && !canStart) return rec?.state === "interrupted" ? h(Alert, { message: rec.notice }) : null;
        return h(
          "section",
          { "aria-label": "Podcast" },
          h(
            "div",
            { className: "friday-row" },
            h("strong", null, "Podcast"),
            rec && h("strong", { style: { color: active ? "var(--dsw-alias-state-error-primary)" : void 0 } }, podcastLabel(rec, t)),
            rec && h("small", null, rec.source),
            active && rec.state === "recording" && button(cn ? "暂停录音" : "Pause recording", () => act({ action: "podcastPause", id: rec.id }), busy),
            active && rec.state === "paused" && button(cn ? "继续录音" : "Resume recording", () => act({ action: "podcastResume", id: rec.id }), busy || error),
            active && button(cn ? "停止录音" : "Stop recording", () => act({ action: "podcastStop", id: rec.id }), busy || rec.state === "stopping", "friday-danger"),
            !active && !info && button(cn ? "设置双轨录音" : "Set up recording", list, busy || error)
          ),
          active && h("small", null, cn ? "录音与转写独立，暂停或结束转写不会停止录音。" : "Recording continues when transcription pauses or ends."),
          active && !error && h(
            "div",
            { className: "friday-row" },
            rec.state === "recording" && meter("host", t("mic")),
            rec.state === "recording" && meter("guests", t("source")),
            Number.isFinite(rec.remainingSeconds) && h("small", null, cn ? `磁盘约可录 ${Math.floor(rec.remainingSeconds / 60)} 分钟` : `~${Math.floor(rec.remainingSeconds / 60)} min left`),
            h(Alert, { message: rec.lowSpace && (cn ? "磁盘余量不足 10 分钟" : "Under 10 minutes of space") })
          ),
          rec?.dir && h("small", { style: { display: "block", overflowWrap: "anywhere" } }, rec.dir),
          h(Alert, { message: rec?.notice || failed && t("failed") }),
          !active && info && h(
            "div",
            null,
            h("p", null, cn ? "48 kHz / 24-bit WAV · 约 1.04 GB/小时 · 用户主目录下 Friday Podcasts。默认麦克风不受会议静音控制。" : "48 kHz / 24-bit WAV · ~1.04 GB/h · Friday Podcasts in your home folder. Meeting mute does not mute this mic."),
            h(
              "div",
              { className: "friday-row" },
              info.loading ? t("loading") : !info.ready ? cn ? "请检查 Windows 采集组件。" : "Check Windows capture components." : !info.sources.length ? t("noSource") : h(
                "select",
                { "aria-label": t("source"), value: source, onChange: (e) => {
                  choose(e.target.value);
                  allow(false);
                } },
                h("option", { value: "" }, t("choose")),
                info.sources.map((s) => h("option", { key: s.id, value: s.id }, s.name + (s.active ? "" : ` · ${t("quiet")}`)))
              ),
              button(t("refreshSources"), list, info.loading),
              button(t("cancel"), reset)
            ),
            source && h(
              "div",
              { className: "friday-row" },
              check(cn ? "已获全体参会者同意，在本机录制所选应用及其子进程和默认麦克风。公开发布须另获授权。" : "All participants consent to local recording of this app tree and default mic. Publication requires separate permission.", consent, allow),
              button(cn ? "开始双轨录音" : "Start recording", () => {
                reset();
                act({ action: "podcastStart", sourceId: source, recordConsent: consent, mic: true });
              }, !consent || busy || error, "friday-danger")
            )
          )
        );
      }
      function NewMeeting({ local, t, act, busy, taken, disabled, cancel }) {
        const [info, setInfo] = useState(null);
        const [error, setError] = useState("");
        const [revision, refresh] = useState(0);
        const [name, setName] = useState("");
        const [sourceId, choose] = useState("");
        const [mic, include] = useState(false);
        const [sampleMic, simulate] = useState(false);
        const [consent, authorize] = useState(false);
        useEffect(() => {
          const req = new AbortController();
          local.call({ action: "sources" }, AbortSignal.any([req.signal, AbortSignal.timeout(15e3)])).then((value) => {
            if (!req.signal.aborted) setInfo(value);
          }).catch((err) => {
            if (!req.signal.aborted) setError(err.message || t("failed"));
          });
          return () => req.abort();
        }, [revision, local, t]);
        useEffect(() => {
          if (taken) {
            include(false);
            authorize(false);
          }
        }, [taken]);
        const title = name.trim();
        const blocked = busy || disabled || !title;
        return h(
          "section",
          { className: "friday-form" },
          h(
            "div",
            { className: "friday-row" },
            h("strong", { className: "friday-grow" }, t("create")),
            button(t("refreshSources"), () => {
              choose("");
              authorize(false);
              setInfo(null);
              setError("");
              refresh((n) => n + 1);
            }, busy || !info && !error),
            button(t("cancel"), cancel, busy)
          ),
          h("small", null, t("newHint")),
          h("label", null, t("name"), h("input", { value: name, required: true, placeholder: t("required"), maxLength: 60, disabled: busy, onChange: (e) => {
            setName(e.target.value);
            authorize(false);
          } })),
          !info && !error && h("progress", { "aria-label": t("loading") }),
          h(Alert, { message: error }),
          info && h(
            React.Fragment,
            null,
            info.hints.map((hint, i) => h("small", { key: i }, hint)),
            h("label", null, t("source"), h(
              "select",
              { value: sourceId, disabled: busy || !info.ready, onChange: (e) => {
                choose(e.target.value);
                authorize(false);
              } },
              h("option", { value: "" }, t("choose")),
              info.sources.map((s) => {
                const app = { "feishu.exe": "飞书", "lark.exe": "Lark", "zoom.exe": "Zoom", "wemeetapp.exe": "腾讯会议", "tencentmeeting.exe": "腾讯会议", "voovmeeting.exe": "VooV Meeting" }[s.name.toLowerCase()];
                return h("option", { key: s.id, value: s.id }, app ? `${app} (${s.name})` : s.name, " · ", t(s.active ? "activeSession" : "quiet"));
              })
            )),
            h("small", null, t("sourceHelp")),
            info.ready && !info.sources.length && h("small", null, t("noSource")),
            check(t("include"), mic, (value) => {
              include(value);
              authorize(false);
            }, busy || taken),
            taken && h("small", null, t("taken")),
            check(t("consent") + (mic ? t("plusMic") : ""), consent, authorize, busy || !sourceId || !info.ready),
            h("div", { className: "friday-row" }, button(t("capture"), () => {
              authorize(false);
              choose("");
              setInfo({ ...info, sources: info.sources.filter((s) => s.id !== sourceId) });
              act({ action: "start", title, sourceId, mic, consent });
            }, blocked || !info.ready || !sourceId || !consent || mic && taken, "friday-primary")),
            h(
              "div",
              { className: "friday-row", style: { borderTop: "1px solid var(--line)", paddingTop: 14 } },
              button(t("trial"), () => act({ action: "rehearse", title, mic: sampleMic }), blocked || !info.rehearsalReady),
              check(t("sampleMic"), sampleMic, simulate, busy || !info.rehearsalReady),
              h("small", null, t("offline"))
            )
          )
        );
      }
      function Levels({ meeting, t }) {
        function channel(key, label) {
          const value = meeting.state === "streaming" ? Math.round(100 * Math.min(1, Math.max(0, meeting.levels[key]))) : 0;
          return h("small", { className: "friday-row" }, label, h("span", {
            className: "friday-level",
            role: "meter",
            "aria-label": label,
            "aria-valuemin": 0,
            "aria-valuemax": 100,
            "aria-valuenow": value
          }, h("span", { style: { width: `${value}%` } })));
        }
        return h("div", { className: "friday-row" }, t("level"), channel("remote", meeting.rehearsal ? t("sample") : t("source")), meeting.mic && channel("mic", meeting.rehearsal ? t("sampleMic") : t("mic")));
      }
      function LocalSaving({ meeting, t, act, busy }) {
        const [confirming, confirm] = useState(false);
        const enabled = !meeting.saved;
        function persist() {
          confirm(false);
          act({ action: "persist", id: meeting.id, enabled });
        }
        return h(
          React.Fragment,
          null,
          h(Alert, { message: meeting.saveError && t("saveError") }),
          h(
            "details",
            { onToggle: (e) => {
              if (!e.currentTarget.open) confirm(false);
            } },
            h("summary", null, t(meeting.saved ? "saved" : "unsaved"), meeting.restored && ` · ${t("restored")}`),
            h("small", null, t(enabled ? "saveHint" : "eraseHint")),
            h("div", { className: "friday-row" }, confirming ? h(
              React.Fragment,
              null,
              button(t("cancel"), () => confirm(false)),
              button(t(enabled ? "confirmSave" : "confirmErase"), persist, busy, enabled ? "friday-primary" : "friday-danger")
            ) : button(t(enabled ? "saveOn" : "saveOff"), () => confirm(true), busy))
          )
        );
      }
      async function decode(file, max) {
        if (!file || file.size > max) throw Error();
        return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      }
      function Offline({ t }) {
        const cn = t("title") === "会议中心", file = useRef(null);
        const [allowed, allow] = useState(false), [result, set] = useState(null), [page, turn] = useState(0);
        const [pending, wait] = useState(false), [failed, fail] = useState(false);
        async function read() {
          if (!allowed || pending) return;
          wait(true);
          fail(false);
          turn(0);
          set(null);
          try {
            set(review(await decode(file.current.files[0], 16 * 1024 * 1024)));
          } catch {
            fail(true);
          } finally {
            wait(false);
          }
        }
        const clear = () => {
          set(null);
          fail(false);
          allow(false);
          file.current.value = "";
        };
        return h(
          "details",
          null,
          h("summary", null, cn ? "导入已有转写 · 本地预览" : "Import transcript · local preview"),
          h("small", null, cn ? "DSH Meeting JSONL ≤16 MiB。仅当前面板，不保存、不共享。" : "DSH Meeting JSONL ≤16 MiB. Panel only, not saved or shared."),
          h("input", { type: "file", accept: ".jsonl", disabled: pending, ref: file, onChange: () => {
            allow(false);
            set(null);
            fail(false);
          } }),
          check(cn ? "我有权读取这份记录" : "Authorized to read this file", allowed, allow, pending),
          button(cn ? "预览" : "Preview", read, !allowed || pending),
          button(cn ? "清除" : "Clear", clear, pending),
          failed && h(Alert, { message: cn ? "请检查 JSONL 格式、大小和片段编号。" : "Check JSONL format, size and IDs." }),
          result && h(
            React.Fragment,
            null,
            h(Plan, { key: "import", rows: result.rows, t, jump: (id) => turn(Math.floor(result.rows.findIndex((r) => r.id === id) / 40)) }),
            h("details", null, h("summary", null, t("minutes")), h("small", null, t("minutesHint")), result.draft.map(({ kind: kind2, citation: c }) => h("article", { key: c.id }, t(kind2), button("#" + c.id, () => turn(Math.floor(result.rows.findIndex((r) => r.id === c.id) / 40))), c.quote))),
            button("←", () => turn(page - 1), page === 0),
            ` ${page + 1} / ${Math.ceil(result.rows.length / 40)} `,
            button("→", () => turn(page + 1), (page + 1) * 40 >= result.rows.length),
            result.rows.slice(page * 40, page * 40 + 40).map((r) => h("article", { key: r.id }, `#${r.id} · ${clock(r.atMs)} · ${r.speaker} `, r.text))
          )
        );
      }
      function FollowUp({ meeting, meetings, local, groups, minutes: minutes2, goal, cn }) {
        const [id, choose] = useState(""), [preview, set] = useState(null);
        const req = useRef(null);
        const tr = (zh2, en2) => cn ? zh2 : en2;
        const options = meetings.filter((m) => m.id !== meeting.id && m.saved && !m.saveError && m.endedAt && m.endedAt <= meeting.startedAt && (m.openTasks || m.markCount));
        const source = options.find((m) => m.id === id);
        const version = source?.actionVersion ?? "", markVersion = source?.markVersion ?? 0;
        function clear() {
          req.current?.abort();
          choose("");
          set(null);
        }
        useEffect(() => () => req.current?.abort(), [id, version, markVersion, !!source]);
        async function load() {
          req.current?.abort();
          const ctl = req.current = new AbortController();
          set({ pending: true });
          try {
            const value = await local.call({ action: "followUp", id: meeting.id, historyId: id, version, markVersion }, AbortSignal.any([ctl.signal, AbortSignal.timeout(8e3)]));
            if (!ctl.signal.aborted) set({ id, version, markVersion, value });
          } catch {
            if (!ctl.signal.aborted) set({ error: true });
          }
        }
        const old = source && preview?.id === id && preview.version === version && preview.markVersion === markVersion ? preview.value : null;
        const cue = nextCue(minutes2, groups, old ? old.tasks.length + old.total : 0);
        const prompts = {
          wrap: tr("时间紧，先确认结论和下一步，其他问题留到会后。", "Wrap up with decisions and next steps."),
          follow: tr("先核实上次的进度：哪些已有结果，哪些仍需讨论？", "Check prior progress: what still needs discussion?"),
          invite: tr("已标注片段数相差较大。要不要邀请其他人补充？条数不代表发言时长。", "Label counts vary. Invite another perspective? Counts are not speaking time."),
          focus: tr("围绕目标，哪一点还需要一个具体例子？", "What needs a concrete example to advance the goal?")
        };
        return h(
          "article",
          null,
          h("strong", null, tr("本地主持建议", "Local prompt")),
          h("p", null, goal && `${goal} · `, prompts[cue]),
          options.length > 0 && h(
            "details",
            { onToggle: (e) => {
              if (!e.currentTarget.open) clear();
            } },
            h("summary", null, tr("回顾上次待办与星标问题", "Review earlier tasks and starred questions")),
            h("small", null, tr("仅在此预览，不复制或分享。星标问题不代表尚未解决。", "Preview only. Starred questions may already be resolved.")),
            h(
              "select",
              { value: id, style: { maxWidth: "100%" }, "aria-label": tr("历史会议", "Archive"), onChange: (e) => {
                clear();
                choose(e.target.value);
              } },
              h("option", { value: "" }, tr("选择一场", "Choose meeting")),
              options.map((m) => h("option", { key: m.id, value: m.id }, `${m.title} · ${new Date(m.startedAt).toLocaleString()}`))
            ),
            button(tr("读取并预览", "Preview"), load, !source),
            button(tr("清除", "Clear"), clear),
            preview?.error && h(Alert, { message: tr("请重新选择。", "Select again.") }),
            old && h(
              React.Fragment,
              null,
              h("strong", null, `${tr("未完成", "Open")} · ${old.tasks.length}`),
              old.tasks.map((a, i) => h("p", { key: i }, `#${a.rowId} · `, [a.text, a.owner, a.due].filter(Boolean).join(" · "))),
              h("strong", null, `${tr("星标问题", "Starred questions")} · ${old.questions.length}/${old.total}`),
              old.questions.map((q) => h("p", { key: q.rowId }, `★ #${q.rowId} · ${q.text}`))
            )
          )
        );
      }
      function DiscussionClues({ rows, term, afterPause, minutes: minutes2, cn, jump }) {
        const clues = React.useMemo(() => discussionClues(rows, term, afterPause), [rows, term, afterPause]);
        if (!clues.length) return null;
        const prompts = cn ? { premise: "立场措辞相反，但条件不同。如果换成同一前提，各自还会这样选择吗？", repeat: "问题重复出现。已有回答具体解释了哪一步？还缺什么证据？", branch: "发现转题措辞。这个话题值得另开一场，还是直接影响当前决定？" } : { premise: "Different conditions: would the positions change under the same assumption?", repeat: "Repeated question: what has been answered and what evidence is missing?", branch: "Possible tangent: schedule separately or address now?" };
        return h(
          "article",
          null,
          h("strong", null, cn ? "讨论线索 · " : "Discussion clues · ", term),
          h("small", null, cn ? "首个未完成议题 · 暂停后最近 80 条中文措辞，不判定说话人或是否解决。" : "First open topic · last 80 lines since pause, Chinese wording only. No speaker or resolution inferred."),
          clues.map(({ kind: kind2, refs }) => h(
            "div",
            { key: kind2 },
            h("p", null, minutes2 !== null && minutes2 <= 2 ? cn ? "收尾后再核对：" : "Review after closing: " : "", prompts[kind2]),
            refs.map((r) => h("div", { key: r.id }, button(`#${r.id} ${clock(r.atMs)}`, () => jump(r.id), false, "friday-cite"), r.text.slice(0, 160)))
          ))
        );
      }
      function Plan({ rows, t, jump, meeting, local, meetings, groups, busy }) {
        const cn = t("title") === "会议中心", [goal, setGoal] = useState(""), [topics, set] = useState([]), [failed, fail] = useState(false), [pending, wait] = useState(false);
        const [open, show] = useState(false);
        const [version, stamp] = useState(0), [message, notify] = useState("");
        const saved = !!meeting?.saved;
        useEffect(() => {
          if (!saved) {
            stamp(0);
            notify("");
          }
        }, [saved]);
        async function sync(write) {
          wait(true);
          notify("");
          try {
            const args = write ? { action: "savePlan", id: meeting.id, plan: { goal, topics, version: version + 1 } } : { action: "readPlan", id: meeting.id };
            const result = await local.call(args, AbortSignal.timeout(8e3));
            if (write) {
              stamp(result.version);
              notify(cn ? "已保存点击时的版本" : "Snapshot saved");
            } else if (result.plan) {
              setGoal(result.plan.goal);
              set(result.plan.topics);
              stamp(result.plan.version);
              notify(cn ? "已读取" : "Loaded");
            } else notify(cn ? "没有已保存议程" : "No saved plan");
          } catch {
            notify(cn ? "同步失败，请检查保存权限或重新读取最新版本。" : "Check storage or reload the latest version.");
          } finally {
            wait(false);
          }
        }
        const elapsed = React.useMemo(() => rows.reduce((n, r) => Math.max(n, r.endMs ?? r.atMs), 0), [rows]);
        const { left, shares } = allocation(topics.map((x) => x.budget), topics.map((x) => x.done), elapsed);
        const focus = topics.find((x) => !x.done && x.title.trim());
        function update(i, change) {
          set((old) => old.map((x, j) => i === j ? { ...x, ...change } : x));
        }
        async function load(e) {
          const f = e.target.files[0];
          if (!f) return;
          e.target.value = "";
          wait(true);
          fail(false);
          try {
            set(planTopics(await decode(f, 65536), f.name));
          } catch {
            fail(true);
          } finally {
            wait(false);
          }
        }
        return h(
          "details",
          { onToggle: (e) => {
            if (e.target === e.currentTarget) show(e.currentTarget.open);
          } },
          h("summary", null, cn ? "会议目标与动态议程" : "Goal & agenda"),
          h("small", null, cn ? "默认仅当前面板。按末条发言估算余量。词组关联仅供核对，导入或读取会替换议题。" : "Temporary by default. Estimates use last speech. Related terms are clues only. Load replaces topics."),
          saved && h("div", { className: "friday-row" }, button(cn ? "保存本场议程" : "Save plan", () => sync(true), pending), button(cn ? "读取并替换" : "Load & replace", () => sync(false), pending), h("small", { role: "status" }, message)),
          h(
            "div",
            { className: "friday-row" },
            h("input", { placeholder: cn ? "本场要达成什么？" : "Meeting goal", maxLength: 300, value: goal, onChange: (e) => setGoal(e.target.value) }),
            h("input", { type: "file", accept: ".csv,.txt,.json", disabled: pending, onChange: load, "aria-label": cn ? "导入日程" : "Load agenda" }),
            button(cn ? "＋ 议题" : "＋ Topic", () => set([...topics, { title: "", budget: 10 }]), pending || topics.length >= 40)
          ),
          failed && h(Alert, { message: cn ? "日程需为 CSV、JSON 或文本，最多 40 项、64 KiB。" : "Use CSV, JSON or text, ≤40 entries and 64 KiB." }),
          !!topics.length && h("strong", null, `${topics.filter((x) => x.done).length}/${topics.length} · ${cn ? "预计剩余" : "Remaining"} ${left} min`),
          open && meeting && !busy && h(FollowUp, { meeting, meetings, local, groups, minutes: topics.some((x) => x.budget) ? left : null, goal, cn }),
          open && meeting && focus && h("details", null, h("summary", null, cn ? "回看议题线索（可能已过时）" : "Review earlier clues (may be stale)"), h(DiscussionClues, { rows, term: focus.keyword ?? focus.title, afterPause: meeting.afterPause, minutes: topics.some((x) => x.budget) ? left : null, cn, jump })),
          open && topics.map((x, i) => h(Topic, { key: i, x, i, rows, update, jump, cn, goal, share: shares[i], remove: () => set(topics.filter((_, j) => i !== j)) }))
        );
      }
      function Topic({ x, i, rows, update, jump, cn, goal, share, remove }) {
        const term = x.keyword ?? x.title;
        const { hits, stage, cue, count, focus } = React.useMemo(() => coverage(rows, term), [rows, term]);
        const labels = cn ? { none: "暂无关联", mention: "提及", initial: "初步涉及", repeated: "多次涉及", decision: "决定线索", dispute: "分歧线索" } : { none: "No hits", mention: "Mention", initial: "Initial", repeated: "Repeated", decision: "Possible decision", dispute: "Possible disagreement" };
        const prompts = cn ? { compare: "请双方各举一个例子，比较适用条件。", ask: "这个问题是否已有回应？请核对后再追问。", verify: "请确认决定是否仍有效，谁来跟进？", example: "能否给出一个实际案例？", invite: "邀请嘉宾简述看法。" } : { compare: "Compare examples and their assumptions.", ask: "Check for a reply before following up.", verify: "Confirm the decision and owner.", example: "Ask for a concrete example.", invite: "Invite a perspective." };
        return h(
          "article",
          null,
          h(
            "div",
            { className: "friday-row" },
            h("input", { value: x.title, maxLength: 240, placeholder: cn ? "议题" : "Topic", onChange: (e) => update(i, { title: e.target.value, done: false }) }),
            h("input", { type: "number", min: 0, max: 1440, style: { width: 70 }, value: x.budget, "aria-label": cn ? "计划分钟" : "Minutes", onChange: (e) => update(i, { budget: Math.min(1440, Math.max(0, Math.floor(Number(e.target.value)))) }) }),
            " min",
            button("×", remove)
          ),
          h(
            "div",
            { className: "friday-row" },
            h("input", { placeholder: cn ? "关键词（默认议题）" : "Keyword (defaults to title)", value: x.keyword ?? "", onChange: (e) => update(i, { keyword: e.target.value || void 0 }), maxLength: 80 }),
            check(cn ? "确认完成" : "Confirmed", !!x.done, (done) => update(i, { done })),
            !x.done && h("small", null, `${cn ? "建议" : "Suggested"} ${share} min`)
          ),
          term && h("small", null, `${labels[stage]} · ${count}`),
          term && !x.done && h("p", null, goal ? `${goal.slice(0, 60)} · ` : "", focus ? `#${focus.id} ` : "", share ? prompts[cue] : cn ? "无剩余配额，建议转为会后跟进。" : "No time allocated; consider follow-up."),
          hits.map((r) => h("div", { key: r.id }, button(`#${r.id} ${clock(r.atMs)}`, () => jump(r.id), false, "friday-cite"), r.text.slice(0, 120)))
        );
      }
      function Strategy({ meeting, local, t, act, busy, jump }) {
        const cn = t("title") === "会议中心", [plan, setPlan] = useState(null), [index, pick] = useState(0);
        const [snapshot, show] = useState(null), [error, fail] = useState(false), [nonce, retry] = useState(0);
        const { id, sessionId, briefState, briefRevision } = meeting;
        const view = currentBrief(meeting, snapshot, Date.now());
        useEffect(() => {
          const req = new AbortController(), signal = AbortSignal.any([req.signal, AbortSignal.timeout(8e3)]);
          fail(false);
          show(null);
          setPlan(null);
          pick(0);
          Promise.all([local.call({ action: "readPlan", id }, signal), local.call({ action: "strategyView", id, sessionId }, signal)]).then(([p, v]) => {
            if (!req.signal.aborted) {
              setPlan(p.plan);
              show(v.view);
            }
          }).catch(() => {
            if (!req.signal.aborted) fail(true);
          });
          return () => req.abort();
        }, [id, sessionId, briefState, briefRevision, nonce]);
        const card = view?.card, topic = plan?.topics[index], refresh = () => retry((n) => n + 1);
        const feedback = (value) => act({ action: "strategyFeedback", id, sessionId, ticket: view.ticket, feedback: value }).then(refresh);
        return h(
          "article",
          null,
          h("div", { className: "friday-row" }, h("strong", null, cn ? "Agent 主持卡" : "Agent facilitation"), button(cn ? "刷新已存议程" : "Reload saved plan", refresh, busy)),
          briefState === "outdated" && h("p", { role: "status" }, cn ? "新发言可能改变判断，已撤销旧卡或请求。需要更新时请重新授权，不会自动重读。" : "New evidence may change the advice. Card or request withdrawn. Authorize again to refresh; no automatic reads."),
          error && h(Alert, { message: t("syncError") }),
          !view && !plan?.topics.length && h("small", null, cn ? "请先保存议程，再刷新。" : "Save an agenda and reload."),
          !view && !!plan?.topics.length && h(
            React.Fragment,
            null,
            h(
              "select",
              { "aria-label": cn ? "共享议题" : "Shared topic", value: index, onChange: (e) => pick(Number(e.target.value)), style: { maxWidth: "100%" } },
              plan.topics.map((x, i) => h("option", { key: i, value: i }, `${i + 1}. ${x.title}`))
            ),
            h("p", null, cn ? "将共享目标：" : "Goal to share: ", plan.goal || "—"),
            h("small", null, cn ? "本地整理最近 200 条连续发言，优先保留相关更正、问题、反例、观点和依据。授权时冻结最多 8 条（含近期上下文），不会自动调用模型。" : "Local index of 200 uninterrupted lines. Freeze up to 8 excerpts including recent context on approval. No automatic model calls."),
            h("small", null, cn ? "仅向绑定对话开放一次已存目标、所选标题和本场摘录。5 分钟有效。读取后可能进入模型和对话历史，无法撤回。" : "One read of saved goal, selected title and excerpts for the linked chat within 5 min. Model and chat history cannot be recalled."),
            button(cn ? "授权本议题一次" : "Allow once", () => act({ action: "authorizeTopic", id, sessionId, version: plan.version, topic: index }).then(refresh), busy || !topic?.title.trim() || !meeting.count || meeting.reads >= 30 || !["streaming", "ended", "interrupted"].includes(meeting.state))
          ),
          view && h(
            React.Fragment,
            null,
            h("p", null, view.topic, ` · #${view.through} · +${Math.max(0, meeting.count - view.through)} `, cn ? "条新发言未分析" : "new lines excluded"),
            !card && h("p", { role: "status" }, briefState === "read" ? cn ? "摘录已读取。证据不足时不会生成卡片。" : "Read. Insufficient evidence may result in no card." : cn ? "在绑定对话里说「请生成本场主持卡」。" : "Ask the linked chat to generate a facilitation card."),
            card && h(
              React.Fragment,
              null,
              h("small", null, cn ? "模型推断，仅核验引文字面" : "Inference · only literal quotes verified"),
              h("p", null, card.finding),
              card.quotes.map((q) => h("div", { key: q.id }, button("#" + q.id, () => jump(q.id), false, "friday-cite"), q.text)),
              h("p", null, h("strong", null, card.question)),
              card.feedback ? h("small", null, card.feedback === "used" ? cn ? "已采纳" : "Used" : cn ? "已略过" : "Skipped") : h("div", { className: "friday-row" }, button(cn ? "采纳" : "Use", () => feedback("used"), busy), button(cn ? "略过" : "Skip", () => feedback("dismissed"), busy))
            ),
            h("small", null, new Date(view.expires).toLocaleTimeString(), cn ? " 到期 · 仅本地标记" : " expires · local feedback only"),
            button(cn ? "清除本卡与议题授权" : "Clear card & topic access", () => feedback("clear"), busy)
          )
        );
      }
      function Actions({ meeting, local, rowFor, jump, cn, act, busy, rows }) {
        const [open, toggle] = useState(false), [data, set] = useState(null), [draft, edit] = useState(null);
        const [pendingOnly, filter] = useState(false), [remove, ask] = useState(null);
        const { id, actionVersion: version = "" } = meeting;
        const proposals = React.useMemo(() => open && data?.items ? candidates(rows, data.items) : [], [open, data, rows]);
        const tr = (zh2, en2) => cn ? zh2 : en2;
        useEffect(() => {
          set(null);
          edit(null);
          ask(null);
          if (!open) return;
          const req = new AbortController();
          local.call({ action: "readActions", id }, AbortSignal.any([req.signal, AbortSignal.timeout(8e3)])).then((value) => {
            if (!req.signal.aborted) set(value);
          }).catch(() => {
            if (!req.signal.aborted) set({ error: true });
          });
          return () => req.abort();
        }, [id, version, open, local]);
        const change = (key, item) => act({ action: "editAction", id, version, key, item });
        const patch = (fields) => edit({ ...draft, ...fields });
        const field = (key, title, maxLength, type = "text") => h("input", { type, maxLength, value: draft[key], placeholder: title, "aria-label": title, onChange: (e) => patch({ [key]: e.target.value }) });
        const source = draft && rowFor(draft.rowId);
        const task = tr("待办", "Task"), decision = tr("决定", "Decision"), cancel = tr("取消", "Cancel");
        const now = /* @__PURE__ */ new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        return h(
          "details",
          { onToggle: (e) => toggle(e.currentTarget.open) },
          h("summary", null, `${tr("决定与待办 · 未完成", "Decisions and tasks · open")} ${meeting.openTasks ?? 0}`),
          h("small", null, meeting.saved ? tr("随本场归档。取消保存会清空清单。", "Archived with meeting. Disabling storage clears this list.") : tr("仅本次运行有效，未存盘。", "In memory only; not saved.")),
          open && data && (data.version !== version ? h(Alert, { message: tr("请关闭后重新打开清单。", "Close and reopen the list.") }) : h(
            React.Fragment,
            null,
            h(
              "div",
              { className: "friday-row" },
              button(tr("+ 新增", "+ Add"), () => {
                ask(null);
                edit({ key: null, kind: "task", rowId: "", text: "", owner: "", due: "", done: false });
              }, busy || !!draft),
              button(pendingOnly ? tr("显示全部", "Show all") : tr("只看未完成", "Open only"), () => filter(!pendingOnly))
            ),
            !draft && !pendingOnly && h(
              "details",
              null,
              h("summary", null, `${tr("本地候选 · 最近 200 条", "Local suggestions · last 200")} (${proposals.length})`),
              h("small", null, tr("按措辞筛选，需核对后文。不会自动记录或填入负责人和期限。", "Wording only. Check later context. No automatic saving, owners or dates.")),
              proposals.map((p) => h(
                "article",
                { key: p.rowId },
                button("#" + p.rowId, () => jump(p.rowId)),
                p.text,
                button(tr("核对为", "Review as ") + (p.kind === "task" ? task : decision), () => {
                  ask(null);
                  edit({ ...p, key: null, owner: "", due: "", done: false });
                }, busy)
              ))
            ),
            draft && h(
              "article",
              null,
              h("div", { className: "friday-row" }, h(
                "select",
                { "aria-label": tr("类型", "Type"), value: draft.kind, onChange: (e) => patch({ kind: e.target.value, owner: "", due: "", done: false }) },
                h("option", { value: "task" }, task),
                h("option", { value: "decision" }, decision)
              ), field("rowId", tr("原文编号（数字）", "Line number"), 6)),
              source ? h("p", null, button(`#${source.id} ${clock(source.atMs)}`, () => jump(source.id)), source.text) : h("small", null, tr("请填写本场发言编号并核对原文。", "Enter a line number and verify its text.")),
              h(
                "div",
                { className: "friday-row" },
                field("text", tr("确认内容", "Confirmed item"), 300),
                draft.kind === "task" && field("owner", tr("负责人（选填）", "Owner (optional)"), 60),
                draft.kind === "task" && field("due", tr("截止日期（选填）", "Due (optional)"), 10, "date")
              ),
              button(tr("确认记录", "Confirm"), () => {
                const { key, ...item } = draft;
                change(key, item);
              }, busy || !source || !draft.text.trim()),
              button(cancel, () => edit(null), busy)
            ),
            data.items.filter((a) => !pendingOnly || a.kind === "task" && !a.done).map(({ key, ...a }) => h(
              "article",
              { key },
              h("strong", null, a.kind === "decision" ? decision : a.done ? tr("已完成", "Done") : a.due && a.due < today ? tr("已逾期", "Overdue") : task),
              button(`#${a.rowId}`, () => jump(a.rowId), !rowFor(a.rowId), "friday-cite"),
              a.text,
              h("small", null, [a.owner, a.due].filter(Boolean).join(" · ")),
              h(
                "div",
                { className: "friday-row" },
                a.kind === "task" && button(a.done ? tr("重开", "Reopen") : tr("完成", "Complete"), () => change(key, { ...a, done: !a.done }), busy || !!draft),
                button(tr("编辑", "Edit"), () => {
                  ask(null);
                  edit({ key, ...a });
                }, busy || !!draft),
                remove === key ? h(React.Fragment, null, button(tr("确认删除", "Confirm deletion"), () => change(key, null), busy), button(cancel, () => ask(null))) : button(tr("删除", "Delete"), () => ask(key), busy || !!draft)
              )
            ))
          ))
        );
      }
      function Compare({ meeting, meetings, local, rows, jump, cn }) {
        const [choice, choose] = useState(""), [term, type] = useState(""), [result, set] = useState(null);
        const request = useRef(null);
        const options = meetings.filter((m) => m.id !== meeting.id && m.saved && m.endedAt && m.markCount);
        const source = options.find((m) => m.id === choice), version = source?.markVersion ?? 0;
        function reset() {
          request.current?.abort();
          set(null);
        }
        useEffect(() => () => request.current?.abort(), [choice, version, source?.saved]);
        async function compare() {
          reset();
          const req = request.current = new AbortController();
          set({ pending: true });
          try {
            const old = await local.call({ action: "compareMarked", id: meeting.id, historyId: choice, term, version }, AbortSignal.any([req.signal, AbortSignal.timeout(8e3)]));
            if (!req.signal.aborted) set({ old, current: coverage(rows, term), size: rows.length, choice, version });
          } catch {
            if (!req.signal.aborted) set({ error: true });
          }
        }
        if (!options.length) return null;
        const valid = source && result?.old && result.version === version && result.choice === choice;
        return h(
          "details",
          { onToggle: (e) => {
            if (!e.currentTarget.open) {
              reset();
              choose("");
              type("");
            }
          } },
          h("summary", null, cn ? "跨场对照 · 仅本机" : "Local comparison"),
          h("small", null, cn ? "仅比较所选归档的星标与本场已加载发言。词组命中不代表共识。关闭即清除，不给 Agent 授权。" : "Compare archived stars with loaded lines. Matches are clues only. Close to clear. No Agent access granted."),
          h(
            "div",
            { className: "friday-row" },
            h(
              "select",
              { value: choice, style: { maxWidth: "100%" }, "aria-label": cn ? "历史会议" : "Archive", onChange: (e) => {
                reset();
                choose(e.target.value);
              } },
              h("option", { value: "" }, cn ? "选择历史会议" : "Select archive"),
              options.map((m) => h("option", { key: m.id, value: m.id }, `${m.title} · ${new Date(m.startedAt).toLocaleString()} · ★${m.markCount}`))
            ),
            h("input", { value: term, maxLength: 80, placeholder: cn ? "议题或关键词" : "Topic or keyword", onChange: (e) => {
              reset();
              type(e.target.value);
            } }),
            button(cn ? "对照" : "Compare", compare, !source || !term.trim()),
            button(cn ? "清除" : "Clear", () => {
              reset();
              choose("");
              type("");
            })
          ),
          result?.error && h(Alert, { message: cn ? "请重新选择归档。" : "Select the archive again." }),
          valid && h(
            React.Fragment,
            null,
            h("strong", null, `${cn ? "历史标记" : "Archived stars"} ${result.old.count}/${result.old.total}`),
            result.old.items.map((r) => h("p", { key: r.id }, `★ #${r.id} ${clock(r.atMs)} · `, r.text, r.truncated ? "…" : "")),
            h("strong", null, `${cn ? "本场" : "Current"} ${result.current.count}/${result.size} (+${Math.max(0, rows.length - result.size)})`),
            result.current.hits.map((r) => h("p", { key: r.id }, button(`#${r.id} ${clock(r.atMs)}`, () => jump(r.id)), r.text.slice(0, 500), r.text.length > 500 ? "…" : ""))
          )
        );
      }
      function Transcript({ meeting, meetings, local, t, act, busy, revision, pinned }) {
        const { id, count } = meeting;
        const [data, setData] = useState({ rows: [], marks: /* @__PURE__ */ new Set(), loaded: false, revision: -1 });
        const [failure, fail] = useState("");
        const [retry, reload] = useState(0);
        const [query, search] = useState("");
        const [jumpId, setJumpId] = useState("");
        const [pairs, setPairs] = useState([]);
        const [reviewing, review2] = useState(false);
        const [minutes2, setMinutes] = useState(null);
        const minutesRequest = useRef(null);
        useEffect(() => () => minutesRequest.current?.abort(), [id]);
        async function generateMinutes() {
          if (minutesRequest.current) return;
          const req = minutesRequest.current = new AbortController();
          setMinutes({ pending: true });
          try {
            const signal = AbortSignal.any([req.signal, AbortSignal.timeout(8e3)]);
            const { items } = await local.call({ action: "minutes", id }, signal);
            if (!req.signal.aborted) setMinutes({ items });
          } catch {
            if (!req.signal.aborted) setMinutes({ error: true });
          } finally {
            minutesRequest.current = null;
          }
        }
        const [marked, onlyMarked] = useState(false);
        const [page, turn] = useState(null);
        const [feedback, report] = useState("");
        const list = useRef(null);
        const download = useRef(null);
        const { rows, marks } = data;
        const cn = t("title") === "会议中心";
        const [labels, label] = useState(/* @__PURE__ */ new Map()), [alias, typeAlias] = useState(""), [person, filterPerson] = useState(null);
        const groups = React.useMemo(() => participation(rows, labels), [rows, labels]);
        function tag(key, name) {
          const next = new Map(labels);
          if (name) next.set(key, name);
          else next.delete(key);
          label(next);
          filterPerson(null);
          turn(null);
        }
        useEffect(() => {
          if (!reviewing) return;
          const req = new AbortController();
          local.call({ action: "review", id }, AbortSignal.any([req.signal, AbortSignal.timeout(8e3)])).then((value) => {
            if (!req.signal.aborted) setPairs(value.items);
          }).catch(() => {
            if (!req.signal.aborted) report(t("failed"));
          });
          return () => req.abort();
        }, [reviewing, id, rows.length, local, t]);
        const behind = rows.length < count;
        useEffect(() => {
          if (!behind && data.revision === revision && !failure) return;
          const req = new AbortController();
          async function readPages() {
            const added = [];
            let result;
            do {
              result = await local.call({ action: "rows", id, offset: rows.length + added.length }, AbortSignal.any([req.signal, AbortSignal.timeout(1e4)]));
              if (req.signal.aborted) return;
              if (result.more && !result.rows.length) throw Error();
              added.push(...result.rows);
            } while (result.more && rows.length + added.length < count);
            setData({ rows: added.length ? rows.concat(added) : rows, marks: new Set(result.bookmarks), loaded: true, revision });
            fail("");
          }
          readPages().catch((err) => {
            if (!req.signal.aborted) fail(err.message || t("failed"));
          });
          return () => req.abort();
        }, [local, id, behind, behind ? rows.length : 0, revision, retry, t]);
        const needle = query.trim().toLowerCase();
        const matches = React.useMemo(() => !needle && !marked && person === null ? rows : rows.filter((r) => (!marked || marks.has(r.id)) && (person === null || (labels.get(r.id) ?? "") === person) && `${r.speaker} ${r.text}`.toLowerCase().includes(needle)), [needle, marked, rows, marks, labels, person]);
        const pages = Math.max(1, Math.ceil(matches.length / 80));
        const current = Math.min(page ?? pages, pages);
        const visible = matches.slice(80 * (current - 1), 80 * current);
        React.useLayoutEffect(() => {
          if (page == null) list.current.scrollTop = list.current.scrollHeight;
        }, [page, matches.length]);
        React.useLayoutEffect(() => {
          if (page != null) list.current.scrollTop = 0;
        }, [current, needle, marked]);
        async function transfer(copy) {
          const text = [
            meeting.title,
            new Date(meeting.startedAt).toLocaleString(),
            meeting.rehearsal ? t("sample") : meeting.source,
            "",
            ...rows.map((r) => `${marks.has(r.id) ? "★ " : ""}[${clock(r.atMs)}] ${r.speaker}: ${r.text}`)
          ].join("\r\n");
          try {
            if (copy) await navigator.clipboard.writeText(text);
            else {
              const href = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
              try {
                download.current.href = href;
                download.current.click();
              } finally {
                download.current.removeAttribute("href");
                setTimeout(() => URL.revokeObjectURL(href), 1e3);
              }
            }
            report(t(copy ? "copied" : "sent"));
          } catch {
            report(t("transferError"));
          }
        }
        const loading = !data.loaded || rows.length < count;
        const blocked = loading || !rows.length || !!failure || busy || data.revision !== revision;
        function rowFor(key) {
          const row = rows[Number(key) - 1];
          return row && row.id === key ? row : null;
        }
        function jump(key) {
          const row = rowFor(key);
          if (!row) return report(t("invalidId"));
          report("");
          setJumpId(key);
          search("");
          onlyMarked(false);
          filterPerson(null);
          turn(Math.ceil(Number(key) / 80));
          requestAnimationFrame(() => list.current?.querySelector(`[data-row="${row.id}"]`)?.scrollIntoView({ block: "center" }));
        }
        const citations = (meeting.citations ?? []).filter(rowFor);
        const prompt = meeting.prompt;
        const response = meeting.response;
        const phases = cn ? { asked: "已提问", reply: "有相关观点", supported: "有理由或例子", disputed: "有异议线索", acknowledged: "有人明确表示已获解答" } : { asked: "Question raised", reply: "Related position", supported: "Reason or example", disputed: "Possible disagreement", acknowledged: "An answer was acknowledged" };
        const hints = cn ? { criteria: "如果两份项目经历相当，学校不同会怎样影响初筛？能说说判断依据吗？", partnership: "学校和企业能否一起设计一个项目，让初筛时就能看出学生的工程能力？", practice: "如果学生只有一个学期准备，最值得练哪项能力？怎样在简历上展示出来？", stages: "初筛和录用可能是不同环节。能举个例子，什么样的项目能让候选人通过简历初筛？", premise: "如果把前提换成一样的条件，两种建议还会不同吗？", repeat: "这个问题又出现了。刚才的回应里，哪一点还需要一个具体例子？" } : { criteria: "With comparable projects, how would school background affect screening, and why?", partnership: "Could employers and schools design a project that demonstrates engineering skills at screening?", practice: "With one term to prepare, what skill should a student practise and show on a CV?", stages: "Screening and hiring may differ. What project would help an applicant pass the first screen?", premise: "Would these recommendations differ under the same assumptions?", repeat: "This question came up again. What still needs an example?" };
        return h(
          "section",
          { style: { marginTop: 14 } },
          !blocked && response && response.expires > Date.now() && response.ids.every(rowFor) && h(
            "div",
            { className: "friday-row" },
            h("small", null, response.inferred ? cn ? "可能相关 · 回应未指明议题" : "Possible link · topic not stated" : cn ? "最近问题 · 仅词面线索，不代表共识" : "Latest question · wording only, not consensus"),
            h("strong", null, phases[response.phase]),
            response.ids.map((id2) => h("button", { key: id2, onClick: () => jump(id2) }, `#${id2} ${clock(rowFor(id2).atMs)}`))
          ),
          !blocked && prompt && prompt.expires > Date.now() && prompt.ids.every(rowFor) && h(
            "article",
            null,
            h("small", null, cn ? "本地追问建议 · 请核对上下文" : "Local suggestion · check context"),
            h("strong", null, prompt.inferred && prompt.kind === "basis" ? cn ? "刚才提到的成本是指读研吗？如果是，能举例说明怎么算吗？" : "Was that cost about graduate study? If so, could you give an example?" : prompt.kind === "basis" ? cn ? "刚才的建议基于什么经历？能举一个具体例子吗？" : "What experience informed that view? Could you give an example?" : prompt.kind === "contrast" ? cn ? "刚才的异议针对哪一点？换个条件，判断会改变吗？" : "Which point do you disagree with? Would different conditions change your view?" : hints[prompt.kind]),
            h(
              "div",
              { className: "friday-row" },
              prompt.ids.map((id2) => h("button", { key: id2, onClick: () => jump(id2) }, `#${id2} ${clock(rowFor(id2).atMs)}`)),
              button(cn ? "略过" : "Dismiss", () => act({ action: "dismissPrompt", id: meeting.id, through: prompt.ids.at(-1) }))
            )
          ),
          h(Plan, { rows, t, jump, meeting, local, meetings, groups, busy }),
          h(Actions, { meeting, local, rowFor, jump, cn, act, busy, rows }),
          !busy && h(Compare, { meeting, meetings, local, rows, jump, cn }),
          h(
            "details",
            null,
            h("summary", null, cn ? "发言参与 · 手动标注" : "Participation · manual labels"),
            h("small", null, cn ? "输入代号后在下方逐条标注。按转写条数统计，不代表发言时长。仅当前面板有效，不导出或共享。" : "Enter a label then tag lines below. Counts are segments, not speaking time. Panel only; not exported or shared."),
            h(
              "div",
              { className: "friday-row" },
              h("input", { value: alias, maxLength: 24, placeholder: cn ? "例如 嘉宾甲" : "Guest A", onChange: (e) => typeAlias(e.target.value.replace(/[\u202a-\u202e\u2066-\u2069]/g, "")) }),
              button(cn ? "结束标注" : "Done tagging", () => typeAlias(""))
            ),
            groups.map((g) => h(
              "div",
              { key: g.alias, className: "friday-row" },
              button(`${g.alias || (cn ? "未标注" : "Unassigned")} · ${g.count}`, () => {
                filterPerson(g.alias);
                turn(null);
              }),
              button(`#${g.last.id} ${clock(g.last.atMs)}`, () => jump(g.last.id), false, "friday-cite"),
              g.alias && button(cn ? "用此代号" : "Reuse", () => typeAlias(g.alias))
            ))
          ),
          person !== null && button(`${person || (cn ? "未标注" : "Unassigned")} ×`, () => {
            filterPerson(null);
            turn(null);
          }),
          pinned && meeting.saved && meeting.granted && h(Strategy, { meeting, local, t, act, busy, jump }),
          h(
            "div",
            { className: "friday-row" },
            h("strong", null, t("transcript")),
            h("small", { className: "friday-grow" }, `${matches.length} / ${rows.length}`),
            button(t("copy"), () => transfer(true), blocked),
            button(t("download"), () => transfer(false), blocked),
            h("a", { ref: download, hidden: true, download: `Friday-${meeting.startedAt}.txt` })
          ),
          h(
            "div",
            { className: "friday-row" },
            h("input", {
              type: "search",
              value: query,
              placeholder: t("search"),
              "aria-label": t("search"),
              onChange: (e) => {
                search(e.target.value);
                turn(e.target.value ? 1 : null);
              }
            }),
            check(t("marked"), marked, (value) => {
              onlyMarked(value);
              turn(value ? 1 : null);
            }),
            check(t("follow"), page == null, (value) => turn(value ? null : current))
          ),
          h(
            "form",
            { className: "friday-row", onSubmit: (e) => {
              e.preventDefault();
              jump(jumpId.trim());
            } },
            h("input", {
              inputMode: "numeric",
              value: jumpId,
              placeholder: t("jumpId"),
              "aria-label": t("jumpId"),
              onChange: (e) => {
                setJumpId(e.target.value);
                report("");
              }
            }),
            h("button", { type: "submit", disabled: loading }, t("jump"))
          ),
          citations.length > 0 && h(
            "div",
            { className: "friday-row" },
            h("small", null, t("citations")),
            citations.map((key) => h("button", { key, type: "button", className: "friday-cite", onClick: () => jump(key) }, `#${key}`))
          ),
          h(
            "details",
            null,
            h("summary", null, t("minutes")),
            h("small", null, t("minutesHint")),
            h("div", { className: "friday-row" }, button(
              t(minutes2?.pending ? "generating" : minutes2?.items ? "regenerate" : "generate"),
              generateMinutes,
              blocked || !!minutes2?.pending
            )),
            h(Alert, { message: minutes2?.error && t("failed") }),
            minutes2?.items && (minutes2.items.length ? minutes2.items.map((item) => h(
              "article",
              { key: `${item.kind}-${item.id}` },
              h("strong", null, t(item.kind)),
              " ",
              button(`#${item.id}`, () => jump(String(item.id)), false, "friday-cite"),
              item.text
            )) : h("small", { role: "status" }, t("noClues")))
          ),
          h(
            "details",
            { onToggle: (e) => review2(e.currentTarget.open) },
            h("summary", null, t("notes")),
            h("small", null, t("reviewHint")),
            pairs.length ? pairs.map((pair) => h(
              "article",
              { key: pair.question },
              [pair.question, pair.response].map((key) => {
                const row = rowFor(key);
                return row && h("div", { key }, button(clock(row.atMs), () => jump(key), false, "friday-cite"), row.text);
              })
            )) : h("small", null, t("none"))
          ),
          feedback && h("small", { role: "status" }, feedback),
          failure ? h("div", null, h(Alert, { message: failure }), button(t("retry"), () => reload((n) => n + 1))) : loading && h("progress", { "aria-label": t("loading") }),
          h("div", { className: "friday-list", ref: list, onScroll: (e) => {
            const node = e.currentTarget;
            if (page == null && node.scrollHeight - node.scrollTop - node.clientHeight > 32) turn(current);
          } }, visible.length ? visible.map((row) => h(
            "article",
            { key: row.id, "data-row": row.id, "data-current": marks.has(row.id) ? "" : void 0 },
            h(
              "small",
              null,
              h("span", null, `#${row.id} · `, h("time", null, clock(row.atMs)), " · ", row.speaker),
              button(marks.has(row.id) ? `★ ${t("unmark")}` : `☆ ${t("mark")}`, () => act({ action: "bookmark", id, rowId: row.id }), busy, "friday-cite"),
              labels.has(row.id) && button(labels.get(row.id) + " ×", () => tag(row.id, "")),
              alias.trim() && alias.trim() !== labels.get(row.id) && button("+ " + alias.trim(), () => tag(row.id, alias.trim()))
            ),
            row.text
          )) : !loading && h("article", null, h("small", null, t(rows.length ? "noMatch" : inProgress(meeting) ? "waiting" : "emptyLocal")))),
          pages > 1 && h(
            "div",
            { className: "friday-row" },
            button(t("older"), () => turn(current - 1), current === 1),
            `${current} / ${pages}`,
            button(t("newer"), () => turn(current + 1), current === pages),
            button(t("latest"), () => turn(null), page == null)
          )
        );
      }
      function HistoryAccess({ meeting, meetings, act, busy, error, t, pinned }) {
        const [choice, choose] = useState("");
        const options = meetings.filter((m) => m.saved && m.id !== meeting.id && m.endedAt && m.markCount);
        const set = (historyId) => {
          choose("");
          return act({ action: "share", id: meeting.id, sessionId: meeting.sessionId, historyId });
        };
        const label = (m) => `${m.title} · ${new Date(m.startedAt).toLocaleString()}`;
        const source = options.find((m) => m.id === meeting.historyId);
        if (source) return h("div", { className: "friday-row" }, h("small", null, `${t("sharedFrom")} · ${label(source)} · ★ ${meeting.sharedCount}`), button(t("unshare"), () => set(null), busy));
        if (!pinned || !options.length) return null;
        return h(
          "details",
          null,
          h("summary", null, t("shareTitle")),
          h("small", null, t("shareHint")),
          h(
            "select",
            { value: choice, onChange: (e) => choose(e.target.value), "aria-label": t("chooseHistory") },
            h("option", { value: "" }, t("chooseHistory")),
            options.map((m) => h("option", { key: m.id, value: m.id }, `${label(m)} · ★ ${m.markCount}`))
          ),
          button(t("shareNow"), () => set(choice), busy || error || !options.some((m) => m.id === choice))
        );
      }
      function AgentAccess({ meeting, act, busy, error, t }) {
        const [confirming, confirm] = useState(false);
        const set = (enabled) => {
          confirm(false);
          return act({ action: "permission", id: meeting.id, sessionId: meeting.sessionId, enabled });
        };
        return h(
          "section",
          null,
          h(
            "div",
            { className: "friday-row" },
            h("strong", null, "Agent · ", t(meeting.granted ? "approved" : "denied")),
            meeting.granted ? button(t("revoke"), () => set(false), busy, "friday-danger") : !confirming && button(t("grant"), () => confirm(true), busy || error || meeting.reads >= 30)
          ),
          confirming && !meeting.granted && h(
            "div",
            { className: "friday-row" },
            h("small", null, t("disclosure")),
            button(t("cancel"), () => confirm(false)),
            button(t("grant"), () => set(true), busy || error, "friday-primary")
          ),
          h("small", null, `${t("usage")} ${meeting.reads}/30 · ${t("characters")} ${meeting.chars}`)
        );
      }
      function LocalCenter({ ctx, local, t, switchMode, pinned }) {
        const { meetings, podcast, busy: syncing, error, archiveError } = React.useSyncExternalStore(local.subscribe, local.getSnapshot);
        const [selected, select] = useState(null);
        const [creating, create] = useState(false);
        const [historyQuery, filterHistory] = useState("");
        const titleFilter = creating ? "" : historyQuery.trim().toLowerCase();
        const visibleMeetings = titleFilter ? meetings.filter((m) => inProgress(m) || m.title.toLowerCase().includes(titleFilter)) : meetings;
        const [busy, wait] = useState(false);
        const [message, show] = useState("");
        const [confirm, ask] = useState(false);
        const [revision, refresh] = useState(0);
        const request = useRef(null);
        const meeting = pinned ? meetings.find((m) => m.sessionId === pinned.sessionId && m.id === pinned.id) : meetings.find((m) => m.id === selected);
        const navigation = useRef(null);
        const [opening, setOpening] = useState(false);
        const active = meetings.filter(inProgress);
        const full = active.length >= 3;
        useEffect(() => {
          local.watch(true);
          return () => {
            local.watch(false);
            request.current?.abort();
            navigation.current?.abort();
          };
        }, [local]);
        function open(id) {
          navigation.current?.abort();
          navigation.current = null;
          setOpening(false);
          select(id);
          create(false);
          ask(false);
          show("");
        }
        async function act(args) {
          if (request.current) return;
          const req = request.current = new AbortController();
          wait(true);
          show("");
          try {
            const result = await local.call(args, AbortSignal.any([req.signal, AbortSignal.timeout(2e4)]));
            if (req.signal.aborted) return;
            if (args.action === "delete") open(null);
            if (args.action === "start" || args.action === "rehearse") {
              open(result.id);
              void navigate({ id: result.id, title: args.title });
            }
            refresh((n) => n + 1);
          } catch (err) {
            if (!req.signal.aborted) show(err.name === "Error" && err.message || t("syncError"));
          } finally {
            request.current = null;
            if (!req.signal.aborted) {
              wait(false);
              local.run();
            }
          }
        }
        function metadata(m) {
          return h(
            "small",
            null,
            new Date(m.startedAt).toLocaleString(),
            " · ",
            m.rehearsal ? t("sample") : m.source,
            m.mic ? ` + ${t("mic")}` : "",
            " · ",
            clock(Math.max(0, (m.endedAt ?? Date.now()) - m.startedAt))
          );
        }
        async function navigate(target) {
          if (navigation.current) return;
          const req = navigation.current = new AbortController();
          setOpening(true);
          show("");
          try {
            await openMeeting(ctx, local, target, req.signal);
          } catch {
            if (!req.signal.aborted) show(t("chatFailed"));
          } finally {
            if (!req.signal.aborted) {
              navigation.current = null;
              setOpening(false);
              local.run();
            }
          }
        }
        function control(action, label = action, className = "") {
          return button(t(label), () => act({ action, id: meeting.id }), busy || error && action === "resume", className);
        }
        return h(
          React.Fragment,
          null,
          h(
            "header",
            null,
            h(Icon, { size: 19, active: true }),
            h("strong", { className: "friday-grow" }, t("brand")),
            (syncing || busy) && h("progress", { style: { width: 42 }, "aria-label": t("loading") }),
            button(t("status"), () => {
              local.run();
              refresh((n) => n + 1);
            }, busy || syncing),
            archiveError && h(Alert, { message: t("archiveError") }),
            pinned ? button(t("title"), () => ctx.layout.selectPanel("friday")) : button(`← ${t(meeting || creating ? "title" : "back")}`, () => meeting || creating ? open(null) : ctx.layout.selectPanel(null), busy)
          ),
          h(Alert, { message: error && t("disconnected") }),
          h(Alert, { message }),
          h(Podcast, { key: `${podcast?.id || "new"}-${!!(pinned || meeting || creating)}`, local, t, act, busy, error, rec: podcast, canStart: !pinned && !meeting && !creating }),
          meeting ? h(
            React.Fragment,
            null,
            h(
              "nav",
              null,
              h("h1", { className: "friday-grow" }, meeting.title),
              h(State, { meeting, t }),
              !pinned && button(t(opening ? "loading" : "meetingChat"), () => navigate(meeting), opening || busy || error, "friday-primary"),
              meeting.state === "streaming" && control("pause"),
              meeting.state === "paused" && control("resume", "resume", "friday-primary"),
              inProgress(meeting) ? meeting.state !== "stopping" && control("stop", "stopLocal", "friday-danger") : !pinned && !confirm && button(t("remove"), () => ask(true), busy)
            ),
            confirm && h("div", { className: "friday-row" }, t("irreversible"), button(t("cancel"), () => ask(false), busy), control("delete", "confirm", "friday-danger")),
            h("div", { className: "friday-row" }, metadata(meeting)),
            meeting.rehearsal && Number.isFinite(meeting.progress) && h("label", { className: "friday-row" }, t("sampleProgress"), h("progress", { max: 1, value: meeting.progress }), `${Math.floor(meeting.progress * 100)}%`),
            inProgress(meeting) && !error && h(Levels, { meeting, t }),
            h(Alert, { message: meeting.notice }),
            h(LocalSaving, { key: `saving-${meeting.id}-${meeting.saved}`, meeting, t, act, busy: busy || error }),
            meeting.sessionId && (pinned || meeting.granted) && h(AgentAccess, { key: `access-${meeting.id}`, meeting, act, busy, error, t }),
            meeting.granted && h(HistoryAccess, { key: `history-${meeting.id}`, meeting, meetings, act, busy, error, t, pinned }),
            h(Transcript, { key: meeting.id, meeting, meetings, local, t, act, busy: busy || error, revision, pinned })
          ) : pinned ? h("p", { role: "status" }, t(syncing ? "loading" : "missingMeeting")) : h(
            React.Fragment,
            null,
            h(
              "nav",
              null,
              h("h1", { className: "friday-grow" }, t("local")),
              !creating && button(t("demo"), switchMode, busy),
              !creating && button(`＋ ${t("create")}`, () => {
                create(true);
                show("");
              }, full || busy || syncing || error, "friday-primary")
            ),
            full && h("small", null, t("limit")),
            !creating && h(Offline, { t }),
            creating && h("small", null, t("autoChat")),
            creating && h(NewMeeting, { local, t, act, busy, disabled: full || error, taken: active.some((m) => !m.rehearsal && m.mic), cancel: () => open(null) }),
            !creating && !meetings.length && !syncing && !error && h("p", null, t("noMeetings")),
            !creating && meetings.length > active.length && h(
              "div",
              { className: "friday-row" },
              h("input", { type: "search", value: historyQuery, placeholder: t("historySearch"), "aria-label": t("historySearch"), onChange: (e) => filterHistory(e.target.value) }),
              visibleMeetings.length === active.length && h("small", { role: "status" }, t("noHistory"))
            ),
            h("div", { className: "friday-cards" }, visibleMeetings.map((m) => h(
              "button",
              { key: m.id, type: "button", disabled: busy, className: "friday-card", onClick: () => open(m.id) },
              h("span", { className: "friday-row" }, h(State, { meeting: m, t }), h("small", null, `${t("lines")} ${m.count}`)),
              m.saveError ? h("small", { className: "friday-danger" }, t("saveError")) : m.saved && h("small", null, t(m.restored ? "restored" : "saved")),
              h("strong", null, m.title),
              metadata(m),
              m.openTasks > 0 && h("small", null, `${t("title") === "会议中心" ? "未完成待办" : "Open tasks"} · ${m.openTasks}`),
              m.notice && h("small", { className: "friday-danger" }, m.notice),
              h("span", { className: "friday-open" }, t("open"), h("span", { "aria-hidden": true }, "→"))
            )))
          ),
          h("p", null, h("small", null, t(pinned ? "privateNote" : "memory"), !pinned && meeting && inProgress(meeting) && !meeting.rehearsal ? ` ${t("newHint")}` : ""))
        );
      }
      function BackgroundNotice({ local, t, back }) {
        const { meetings, podcast, error } = React.useSyncExternalStore(local.subscribe, local.getSnapshot);
        if (!error && recording(podcast)) return h("p", { role: "status", className: "friday-row" }, podcastLabel(podcast, t), button(t("local"), back));
        if (!error && !meetings.some((m) => !m.rehearsal && inProgress(m))) return null;
        return h("p", { role: "status", className: "friday-row" }, t(error ? "disconnected" : "background"), button(t("local"), back));
      }
      function Center({ ctx, store, local, t }) {
        const { meetings, busy, error } = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const [selected, select] = useState(null);
        const [demo, rehearse] = useState(false);
        const meeting = meetings.find((m) => m.id === selected);
        if (!demo) return h("div", { className: "friday-panel" }, h("style", null, css), h(
          "div",
          { className: "friday-inner" },
          h(LocalCenter, { ctx, local, t, switchMode: () => rehearse(true) })
        ));
        return h("div", { className: "friday-panel" }, h("style", null, css), h(
          "div",
          { className: "friday-inner" },
          h(
            "header",
            null,
            h(Icon, { size: 19, active: true }),
            h("strong", { className: "friday-grow" }, t("brand")),
            busy && h("progress", { style: { width: 42 }, "aria-label": t("loading") }),
            h("button", { type: "button", disabled: busy, onClick: () => store.run("status") }, t("status")),
            h("button", { type: "button", onClick: () => meeting ? select(null) : rehearse(false) }, "← ", t(meeting ? "demo" : "local"))
          ),
          error && h("div", { role: "alert", className: "friday-error" }, t(meetings.length ? "stale" : "failed")),
          h(BackgroundNotice, { local, t, back: () => {
            select(null);
            rehearse(false);
          } }),
          !meeting && h("nav", null, h("h1", null, t("demo")), h("small", null, meetings.length)),
          h("small", { style: { display: "block", marginTop: 12 } }, t("privacy")),
          meeting ? h(Workspace, { key: meeting.id, meeting, store, t, busy, error }) : h("div", { className: "friday-cards" }, meetings.map((m) => h(
            "button",
            { key: m.id, type: "button", className: "friday-card", onClick: () => select(m.id) },
            h("span", { className: "friday-row" }, h("span", { className: "friday-grow" }, h(State, { meeting: m, t })), h(Elapsed, { meeting: m, error })),
            h("strong", null, m.title),
            h("small", null, `${t("lines")} ${m.rows.length} · ${t("links")} ${m.notes.length}`),
            h("span", { className: "friday-open" }, t("open"), h("span", { "aria-hidden": true }, "→"))
          )))
        ));
      }
      return {
        inject: ["slots", "locale", "layout", "connection", "sessions", "uiWorkspace", "sidebarRight", "sidebarRightTabs"],
        apply(ctx) {
          ctx.effect(() => ctx.locale.register(ns, { zh, en }));
          const t = ctx.locale.bind(ns);
          const store = createStore(ctx);
          const local = createStore(ctx, true);
          local.pendingNames = /* @__PURE__ */ new Set();
          const tabId = "@realjerryking/friday/meeting";
          ctx.effect(() => ctx.sidebarRightTabs.register({ id: tabId, kind, title: () => t("brand") }));
          ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({ name: "sidebar.right.pane.tab", key: tabId }, function MeetingTab({ sessionId }) {
            const { meetings } = React.useSyncExternalStore(local.subscribe, local.getSnapshot);
            const id = sessionId && meetings.find((m) => m.sessionId === sessionId)?.id;
            return h("div", { className: "friday-panel" }, h("style", null, css), h(
              "div",
              { className: "friday-inner" },
              h(LocalCenter, { key: sessionId, ctx, local, t, pinned: { sessionId, id } })
            ));
          }));
          ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
            name: "sidebar.panellist",
            id: "friday",
            order: 40,
            label: () => t("brand")
          }, Icon));
          ctx.slots.inject("sidebar.panellist.trailing", () => ctx.slots.register({
            name: "sidebar.panellist.trailing",
            id: "friday"
          }, ({ wide }) => h(Badge, { wide, store, local, t })));
          ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: "friday" }, () => h(Center, { ctx, store, local, t })));
          ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
            name: "conversation.composer.dock",
            id: "friday",
            order: 5,
            label: () => t("entry")
          }, () => h(
            React.Fragment,
            null,
            h("style", null, css),
            h(
              "button",
              { type: "button", className: "friday-entry", title: t("entry"), onClick: () => ctx.layout.selectPanel("friday") },
              h(Icon, { size: 15, active: true }),
              t("entry"),
              h(Badge, { store, local, t, wide: true })
            )
          )));
        }
      };
    }
  });
})();
