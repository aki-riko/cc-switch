// ============================================================================
// exportMarkdown.js — 上游 markdown 导出最小子集移植（V1.3 A 批，2026-12-24）。
// 只移植 buildTurns→transcriptToMarkdown 链路实际依赖的函数；TOC/搜索/虚拟列表行模型
// 不移植。函数体逐字照抄上游（仅去 TS 类型标注与纯类型声明），注释指回上游行号。
// 上游源（cc-switch/src/components/sessions/）：utils.ts、reader/{agentStyles,i18n,
// toolSummary,turns,SessionEventRow,exportMarkdown}.ts(x)
// ============================================================================
.pragma library

// ---- agentStyles.ts:54-57（generic 动词 i18n 前缀）----
const READER_VERB_I18N_PREFIX = "sessionManager.reader.verb.";

const verbKey = (name) => `${READER_VERB_I18N_PREFIX}${name}`;

// ---- agentStyles.ts:195-227 generic 风格配置（本链路只用 generic）----
const generic= {
  id: "generic",
  accentVar: "--agent-generic",
  assistantGlyph: "•",
  userGlyph: "",
  step: { success: "•", error: "•", pending: "•", interrupted: "•" },
  resultFrame: "tree",
  resultConnector: "└",
  thinkingGlyph: "•",
  thinkingLabelKey: "sessionManager.reader.thinking.generic",
  titleFormat: "verb",
  verbs: {
    shell: verbKey("run"),
    read: verbKey("read"),
    search: verbKey("search"),
    edit: verbKey("edit"),
    write: verbKey("write"),
    web: verbKey("web"),
    mcp: verbKey("mcp"),
    agent: verbKey("agent"),
    ask: verbKey("ask"),
    todo: verbKey("todo"),
    other: verbKey("other"),
  },
  merge: { readSearchRuns: false, mcpSameServerRuns: false },
  showDiffCounts: true,
  showStepCost: false,
  showExitCode: "nonzero",
  monoTitles: true,
};

// ---- agentStyles.ts:226-228 注册表：本移植只带 generic（其余五家不在链路里），
//      buildTurns 的 options.style 缺省即取它，与上游 generic 分支同值。----
var AGENT_READER_STYLES = { generic: generic };

// 导出名与上游一致，便于对拍脚本按同名取用
const _AGENT_READER_STYLES_EXPORT = AGENT_READER_STYLES;

// ---- utils.ts:165-178 formatMessageTime ----
/** 阅读页里单条消息的时间：月日 + 时分，不是今年的再带上年份（如「10月1日 16:29」） */
const formatMessageTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  // QML JS 引擎不支持对象展开 ⇒ 先建基础选项，再按需并入 year。
  var opts = { month: "short", day: "numeric",
               hour: "2-digit", minute: "2-digit" };
  if (date.getFullYear() !== new Date().getFullYear())
      opts.year = "numeric";
  return date.toLocaleString(undefined, opts);
};

// ---- i18n.ts:12-133 READER_DEFAULTS（裁到链路可达键）+ :143-152 rt 语义 ----
var READER_I18N_PREFIX = "sessionManager.reader.";

// 值与上游 i18n.ts READER_DEFAULTS 逐字一致（生成时程序核对，缺键即断言失败）
var READER_DEFAULTS = {
  "status.success": "成功",
  "status.error": "失败",
  "status.interrupted": "已中断",
  "status.pending": "进行中",
  "status.unknown": "未知",
  "exitCode": "exit {{code}}",
  "summaryTokens": "{{tokens}} tok",
  "image.alt": "图 {{index}}",
  "turnAborted": "已中断",
  "event.compaction": "上下文已压缩",
  "event.modelChange": "模型切换为 {{model}}",
  "event.thinkingLevel": "思考强度：{{level}}",
  "event.hookError": "Hook 执行出错",
  "event.prLink": "已关联 PR #{{number}}",
  "event.prLinkPlain": "已关联 PR",
  "event.slashCommand": "运行了 {{command}}",
  "event.subAgent": "子代理 {{name}}",
  "event.goal": "目标 · {{status}}",
  "event.coldStorage": "对话内容已被 OpenClaw 归档，请在 OpenClaw 中查看",
  "event.goalPlain": "目标",
  "event.goalStatus.active": "进行中",
  "event.goalStatus.paused": "已暂停",
  "event.goalStatus.blocked": "受阻",
  "event.goalStatus.usageLimited": "额度已用尽",
  "event.goalStatus.budgetLimited": "已达预算",
  "event.goalStatus.complete": "已完成",
  "thinking.claude": "思考中…",
  "thinking.codex": "推理",
  "thinking.gemini": "想法",
  "thinking.opencode": "Thought",
  "thinking.pi": "Thinking…",
  "thinking.generic": "思考",
  "verb.run": "运行",
  "verb.read": "读取",
  "verb.search": "搜索",
  "verb.edit": "修改",
  "verb.write": "写入",
  "verb.web": "网页",
  "verb.mcp": "MCP",
  "verb.agent": "子代理",
  "verb.ask": "提问",
  "verb.todo": "待办",
  "verb.other": "工具",
  "verb.output": "工具输出",
};

function defaultFor(key) {
  return key.startsWith(READER_I18N_PREFIX)
      ? READER_DEFAULTS[key.slice(READER_I18N_PREFIX.length)]
      : undefined;
}

// i18next t() 的最小子集：defaultValue 回落 + {{var}} 替换（对齐 useReaderT i18n.ts:143-152）
function makeReaderT() {
  return function (key, options) {
    var full = String(key).indexOf("sessionManager.") === 0
        ? String(key)
        : READER_I18N_PREFIX + String(key);
    var d = defaultFor(full);
    var text = (options && options.defaultValue !== undefined)
        ? String(options.defaultValue)
        : (d !== undefined ? String(d) : full);
    if (!options) return text;
    for (var name in options) {
      if (name === "defaultValue") continue;
      text = text.split("{{" + name + "}}").join(String(options[name]));
    }
    return text;
  };
}

// ---- toolSummary.ts:28-35 状态判定 ----
const isFailureStatus = (status) =>
  status === "error" || status === "interrupted";

const isFailureStep = (step) =>
  (step.kind === "tool" || step.kind === "merged") &&
  isFailureStatus(step.status);

// ─── 合并 ─────────────────────────────────────────────────────────────────

// ---- toolSummary.ts:37-95 合并规则（mergeKeyOf + mergeSteps）----
const mergeKeyOf = (step, style)=> {
  if (step.kind !== "tool" || step.status !== "success" || !step.call) {
    return "";
  }
  const { kind, server } = step.call;
  if (style.merge.readSearchRuns && (kind === "read" || kind === "search")) {
    return "explored";
  }
  if (style.merge.mcpSameServerRuns && kind === "mcp" && server) {
    return `mcp:${server}`;
  }
  return "";
};

/**
 * 按风格配置合并连续步骤：Codex 连续成功的 read/search → Explored；
 * Claude 连续成功的同一 MCP 服务器调用 → Called X N times。
 * 只合并成功的步骤（失败要单独常显），且至少 2 步才合并。
 */
const mergeSteps = (
  steps,
  style,
)=> {
  const merged= [];
  let run= [];
  let runKey = "";
  const flush = () => {
    if (run.length >= 2) {
      merged.push({
        kind: "merged",
        id: `${run[0].id}+merged`,
        mergeKind: runKey === "explored" ? "explored" : "mcp",
        server: runKey === "explored" ? undefined : run[0].call?.server,
        children: run,
        status: "success",
      });
    } else {
      for (var mi = 0; mi < run.length; ++mi) merged.push(run[mi]);
    }
    run = [];
    runKey = "";
  };
  steps.forEach((step) => {
    const key = mergeKeyOf(step, style);
    if (key && key === runKey) {
      run.push(step);
      return;
    }
    flush();
    if (key) {
      run = [step];
      runKey = key;
    } else {
      merged.push(step);
    }
  });
  flush();
  return merged;
};

// ---- toolSummary.ts:100-143 格式化小工具 ----
const formatDuration = (ms)=> {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 10) return `${Number(seconds.toFixed(1))}s`;
  const totalSeconds = Math.round(seconds);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  if (totalSeconds < 3600) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return s ? `${m}m${s}s` : `${m}m`;
  }
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return m ? `${h}h${m}m` : `${h}h`;
};

/** 980 / 28.5k / 1.2M */
const formatTokens = (tokens)=> {
  if (tokens < 1000) return String(tokens);
  if (tokens < 1_000_000) return `${Number((tokens / 1000).toFixed(1))}k`;
  return `${Number((tokens / 1_000_000).toFixed(1))}M`;
};

const escapeRegExp = (text) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const HOME_PREFIX = /(^|[\s"'(])\/(?:Users|home)\/[^/\s"']+(?=\/)/g;

/**
 * 路径缩短：projectDir 之下显示相对路径（projectDir 本身显示为 `.`），
 * 其余家目录下的路径显示为 `~/…`。对整段文本替换，搜索标题里的 `in <path>` 也适用。
 */
const shortenPath = (text, projectDir) => {
  let result = text;
  const root = projectDir?.replace(/\/+$/, "");
  if (root) {
    const escaped = escapeRegExp(root);
    result = result
      .replace(new RegExp(`${escaped}/`, "g"), "")
      .replace(new RegExp(`${escaped}(?![\\w.-])`, "g"), ".");
  }
  return result.replace(HOME_PREFIX, "$1~");
};


// ---- toolSummary.ts:166-304 步骤标题（interface 声明略去）----
const TOOL_OUTPUT_VERB_KEY = `${READER_VERB_I18N_PREFIX}output`;

/** 风格自带动词之外、按原始工具名覆盖的叫法 */
const RAW_NAME_VERBS= {
  // Claude Code CLI 把 Edit 显示为 Update
  claude: { Edit: "Update", MultiEdit: "Update" },
  gemini: { google_web_search: "GoogleSearch" },
  opencode: { glob: "Glob", list: "List", websearch: "WebSearch" },
};

/** OpenCode TUI 的工具前缀符号 */
const OPENCODE_ICONS= {
  shell: "$",
  read: "→",
  search: "✱",
  edit: "←",
  write: "←",
  web: "%",
  mcp: "⚙",
  agent: "│",
  ask: "→",
  todo: "⚙",
  other: "⚙",
};

const PATH_KINDS= new Set([
  "read",
  "search",
  "edit",
  "write",
]);

const translate = (text, t) =>
  t && text.startsWith(READER_VERB_I18N_PREFIX) ? t(text) : text;

const verbFor = (
  call,
  style,
  t,
) => {
  const alias = RAW_NAME_VERBS[style.id]?.[call.rawName];
  if (alias) return alias;
  const verb = style.verbs[call.kind];
  return verb === undefined ? call.rawName : translate(verb, t);
};

/** Codex 的文件改动动词：全是新增 Added、全是删除 Deleted，多文件显示「N files」 */
const codexDiffTitle = (call, verb, target) => {
  const files = call.diff?.files ?? [];
  if (files.length === 0) return { verb, target };
  const ops = new Set(files.map((file) => file.op));
  const onlyOp = ops.size === 1 ? files[0].op : undefined;
  return {
    verb:
      onlyOp === "add" ? "Added" : onlyOp === "delete" ? "Deleted" : "Edited",
    target: files.length > 1 ? `${files.length} files` : target,
  };
};

/**
 * 步骤标题（动作 + 对象）。
 * - call（Claude）：`Bash(cargo build)`、`Read(src/a.ts:1-40)`、`Update(path)`、MCP `server.tool(arg)`
 * - verb（Codex / Gemini / Pi / generic）：`Ran cargo build`、`Edited 2 files`、`Called server.tool(arg)`
 * - icon（OpenCode）：`$ cargo build`、`→ Read path`、`✱ Grep "p" in dir`
 */
const formatStepTitle = (
  step,
  style,
  options= {},
)=> {
  const { call } = step;
  if (!call) {
    const verb = translate(TOOL_OUTPUT_VERB_KEY, options.t);
    return { icon: "", verb, target: "", text: verb };
  }
  let verb = verbFor(call, style, options.t);
  let target = PATH_KINDS.has(call.kind)
    ? shortenPath(call.title, options.projectDir)
    : call.title;
  let detail = call.detail;
  if (call.kind === "read" && detail?.startsWith(":")) {
    target += detail;
    detail = undefined;
  }
  if (call.kind === "mcp" && style.titleFormat !== "icon") {
    // MCP 的对象是 server.tool，参数首个字段放进括号
    if (style.titleFormat === "call") {
      verb = call.title;
      target = detail ?? "";
    } else {
      target = `${call.title}(${detail ?? ""})`;
    }
    detail = undefined;
  }
  if (style.id === "codex" && (call.kind === "edit" || call.kind === "write")) {
    ({ verb, target } = codexDiffTitle(call, verb, target));
  }
  if (target === verb) target = "";

  let icon = "";
  let text;
  if (style.titleFormat === "call") {
    text = target ? `${verb}(${target})` : verb;
  } else if (style.titleFormat === "icon") {
    icon = call.rawName === "websearch" ? "◈" : OPENCODE_ICONS[call.kind];
    text = [icon, verb, target].filter(Boolean).join(" ");
  } else {
    text = target ? `${verb} ${target}` : verb;
  }
  return { icon, verb, target, detail, text };
};

/** 合并步骤标题：Codex `Explored`；Claude `Called {server} {N} times`（品牌固定字面） */
const formatMergedTitle = (step)=> {
  const count = step.children.length;
  const reads = new Set(
    step.children
      .filter((child) => child.call?.kind === "read")
      .map((child) => child.call?.title),
  ).size;
  const searches = step.children.filter(
    (child) => child.call?.kind === "search",
  ).length;
  const verb =
    step.mergeKind === "explored"
      ? "Explored"
      : `Called ${step.server} ${count} times`;
  return { icon: "", verb, target: "", text: verb, count, reads, searches };
};

// ─── 步骤元信息 ───────────────────────────────────────────────────────────

// ---- toolSummary.ts:308-378 步骤元信息 ----
const STATUS_TONE= {
  success: "success",
  error: "danger",
  interrupted: "warning",
  pending: "muted",
  unknown: "neutral",
};

const statusGlyph = (status, style) =>
  status === "unknown" ? style.step.success : style.step[status];

/** 步骤一行的状态与元信息：状态符 + exit + 耗时 + 行数 / +x −y + tokens/费用 */
const formatStepMeta = (
  step,
  style,
)=> {
  const meta= {
    status: step.status,
    glyph: statusGlyph(step.status, style),
    tone: STATUS_TONE[step.status],
  };
  if (step.kind === "merged") {
    const total = step.children.reduce(
      (sum, child) => sum + (child.result?.durationMs ?? 0),
      0,
    );
    if (total > 0) meta.durationMs = total;
    return meta;
  }
  const { call, result, cost } = step;
  const exitCode = result?.exitCode;
  if (
    exitCode !== undefined &&
    (style.showExitCode === "always" || exitCode !== 0)
  ) {
    meta.exitCode = exitCode;
  }
  meta.durationMs = result?.durationMs;
  const diff = call?.diff;
  if (style.showDiffCounts && diff && diff.added + diff.removed > 0) {
    meta.diff = {
      added: diff.added,
      removed: diff.removed,
      files: diff.files.length,
    };
  } else if (result && result.lineCount > 0) {
    meta.lineCount = result.lineCount;
  }
  if (style.showStepCost && cost) {
    meta.tokens = cost.tokens;
    meta.costUsd = cost.costUsd;
  }
  return meta;
};


// ---- turns.ts:170-329 常量与消息解析 ----
const LEGACY_CALL_PREFIX = "legacy:";

/** 章节标记的 MCP 工具名（完整名形如 `mcp__ccd_session__mark_chapter`），与后端 claude.rs 一致 */
const MARK_CHAPTER_TOOL = "mark_chapter";

/**
 * 是不是章节标记调用。只认工具名、不认 server（桌面端内部名可能改）；
 * 后端拿不到章节标题时 title 会退回 `server.tool`，那种按普通 MCP 调用显示。
 */
const isChapterCall = (block)=> {
  if (block.kind !== "mcp" || !block.rawName.startsWith("mcp__")) return false;
  if (!block.rawName.endsWith(`__${MARK_CHAPTER_TOOL}`)) return false;
  const title = block.title.trim();
  return title.length > 0 && !title.endsWith(`.${MARK_CHAPTER_TOOL}`);
};

const LEGACY_TOOL_LINE = /^\[Tool(?::\s*([^\]]+))?\](?:\s+(.*))?$/;

const hasText = (block) =>
  block.type === "text" && block.text.trim().length > 0;

/**
 * 消息的有效块：有 blocks 用 blocks；旧后端（blocks 缺失）按 content 兜底——
 * tool 角色整段当无配对输出，assistant 的 `[Tool: X] title` 行当调用。
 */
const effectiveBlocks = (
  message,
  messageIndex,
)=> {
  if (message.blocks && message.blocks.length > 0) return message.blocks;
  const content = message.content ?? "";
  if (!content.trim()) return [];
  if (message.role === "tool") {
    return [
      {
        type: "tool_result",
        callId: "",
        status: "unknown",
        preview: content,
        totalLen: content.length,
        lineCount: content.split("\n").length,
        truncated: false,
      },
    ];
  }
  if (message.role !== "assistant") return [{ type: "text", text: content }];

  const blocks= [];
  let pending= [];
  const flush = () => {
    const text = pending.join("\n").trim();
    if (text) blocks.push({ type: "text", text });
    pending = [];
  };
  content.split(/\r?\n/).forEach((line) => {
    const match = LEGACY_TOOL_LINE.exec(line.trim());
    if (!match) {
      pending.push(line);
      return;
    }
    flush();
    const rawName = match[1]?.trim() || "Tool";
    blocks.push({
      type: "tool_call",
      id: `${LEGACY_CALL_PREFIX}${messageIndex}:${blocks.length}`,
      rawName,
      kind: "other",
      title: match[2]?.trim() || rawName,
      inputPreview: "",
      inputTotalLen: 0,
    });
  });
  flush();
  return blocks;
};

/**
 * 消息的纯文本：有 blocks 时拼接 Text 块（后端不再下发 content 投影），
 * 旧后端没有 blocks 时用 content。带 full 的 Text 只含预览，全文按需取。
 */
const messageText = (message)=>
  message.blocks && message.blocks.length > 0
    ? message.blocks
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n\n")
    : (message.content ?? "");

/** 真人提问：非注入的 user 消息，含非空文本或图片 */
const isQuestionMessage = (message, index) =>
  message.role === "user" &&
  !message.injected &&
  effectiveBlocks(message, index).some(
    (block) => hasText(block) || block.type === "image",
  );

/** 按 turnId 把连续消息分组；旧数据没有 turnId 时按提问递增 */
const groupMessages = (messages) => {
  const groups= [];
  const seen = new Map();
  let autoTurn = 0;
  let lastId;
  messages.forEach((message, index) => {
    let id = message.turnId;
    if (!id) {
      if (isQuestionMessage(message, index)) autoTurn += 1;
      id = `auto-${autoTurn}`;
    }
    const last = groups[groups.length - 1];
    if (last && lastId === id) {
      last.end = index;
      return;
    }
    lastId = id;
    const times = seen.get(id) ?? 0;
    seen.set(id, times + 1);
    groups.push({
      key: times === 0 ? id : `${id}#${times}`,
      start: index,
      end: index,
    });
  });
  return groups;
};

const joinTexts = (blocks) =>
  blocks
    .filter(hasText)
    .map((block) => (block).text)
    .join("\n\n");

/**
 * 最终回复：turn 内最后一条含非空 Text 的 assistant 消息里、位于本轮最后一个 tool_call
 * 之后的 Text 块。最后一个 tool_call 在这些 Text 之后 → 本轮没有最终回复。
 * 返回 [消息下标, 起始块下标]。
 */
const locateFinal = (
  messages,
  blocksOf,
  start,
  end,
)=> {
  let lastCall= [-1, -1];
  for (let i = start; i <= end; i += 1) {
    if (messages[i].injected) continue;
    blocksOf(i).forEach((block, j) => {
      // 章节标记不是执行步骤：它跟在回复后面时，前面的文本仍是最终回复
      if (block.type === "tool_call" && !isChapterCall(block)) {
        lastCall = [i, j];
      }
    });
  }
  for (let i = end; i >= start; i -= 1) {
    const message = messages[i];
    if (message.role !== "assistant" || message.injected) continue;
    if (i < lastCall[0]) return undefined;
    const from = i === lastCall[0] ? lastCall[1] + 1 : 0;
    if (blocksOf(i).slice(from).some(hasText)) return [i, from];
  }
  return undefined;
};

// ---- turns.ts:331-611 buildTurn + buildTurns ----
const buildTurn = (
  messages,
  group,
  turnIndex,
  style,
)=> {
  const { key, start, end } = group;
  const blockCache = new Map();
  const blocksOf = (index) => {
    let blocks = blockCache.get(index);
    if (!blocks) {
      blocks = effectiveBlocks(messages[index], index);
      blockCache.set(index, blocks);
    }
    return blocks;
  };

  let questionIndex = -1;
  for (let i = start; i <= end; i += 1) {
    if (isQuestionMessage(messages[i], i)) {
      questionIndex = i;
      break;
    }
  }
  const finalAt = locateFinal(messages, blocksOf, start, end);

  const turn= {
    key,
    index: turnIndex,
    firstMessageIndex: start,
    lastMessageIndex: end,
    leadingEvents: [],
    steps: [],
    chapters: [],
    trailingEvents: [],
    injected: [],
    stepCosts: [],
    aborted: false,
  };

  const steps= [];
  // 章节及其在原始步骤序列里的位置（合并步骤后再换算成 beforeStepId）
  const chapters= [];
  const chapterCalls = new Set();
  const callSteps = new Map();
  // 本轮所有调用 id：Claude Code 偶尔先写结果、后写调用记录（异步子代理启动时），
  // 这种「早到」的结果先挂起，等调用出现再配上，而不是当成孤儿输出
  const laterCalls = new Set();
  for (let i = start; i <= end; i += 1) {
    if (messages[i].injected) continue;
    blocksOf(i).forEach((block) => {
      if (block.type === "tool_call" && block.id) laterCalls.add(block.id);
    });
  }
  const earlyResults = new Map();
  let finalCost;
  let segmentStart = 0;
  const finalImages= [];
  const finalTexts= [];

  for (let i = start; i <= end; i += 1) {
    const message = messages[i];
    if (message.ts !== undefined) {
      // QML JS 引擎不支持逻辑赋值 ??=（实测 :676 "Unexpected token `=`"）⇒ 等价展开。
      if (turn.ts === undefined || turn.ts === null) turn.ts = message.ts;
      turn.endTs = message.ts;
    }
    if (message.injected) {
      turn.injected.push(i);
      continue;
    }
    let lastEventInMessage;
    blocksOf(i).forEach((block, j) => {
      const id = `${key}:${i}:${j}`;
      const inFinal =
        finalAt !== undefined && i === finalAt[0] && j >= finalAt[1];
      switch (block.type) {
        case "text": {
          if (inFinal) {
            finalTexts.push(block);
            return;
          }
          if (i === questionIndex || !block.text.trim()) return;
          // system 消息里跟在事件后的正文并入该事件
          if (message.role === "system" && lastEventInMessage) {
            lastEventInMessage.body = block.text;
            return;
          }
          steps.push({ kind: "note", id, messageIndex: i, text: block.text });
          return;
        }
        case "image": {
          if (i === questionIndex) return;
          if (inFinal) {
            finalImages.push(block.image);
            return;
          }
          steps.push({
            kind: "image",
            id,
            messageIndex: i,
            image: block.image,
          });
          return;
        }
        case "thinking": {
          if (!block.text && !block.summary && !block.redacted) return;
          steps.push({ kind: "thinking", id, messageIndex: i, block });
          return;
        }
        case "tool_call": {
          if (isChapterCall(block)) {
            if (block.id) chapterCalls.add(block.id);
            chapters.push({
              chapter: {
                id,
                messageIndex: i,
                title: block.title.trim(),
                summary: block.detail?.trim() || undefined,
              },
              at: steps.length,
            });
            return;
          }
          const step= {
            kind: "tool",
            id,
            messageIndex: i,
            call: block,
            status: block.id.startsWith(LEGACY_CALL_PREFIX)
              ? "unknown"
              : "pending",
          };
          if (block.id && !callSteps.has(block.id)) {
            callSteps.set(block.id, step);
            const early = earlyResults.get(block.id);
            if (early) {
              earlyResults.delete(block.id);
              step.result = early.block;
              step.resultMessageIndex = early.messageIndex;
              step.status = early.block.status;
            }
          }
          steps.push(step);
          return;
        }
        case "tool_result": {
          // 章节标记的返回值没有信息量，不显示
          if (block.callId && chapterCalls.has(block.callId)) return;
          const owner = block.callId ? callSteps.get(block.callId) : undefined;
          if (owner && !owner.result) {
            owner.result = block;
            owner.resultMessageIndex = i;
            owner.status = block.status;
            return;
          }
          if (
            !owner &&
            laterCalls.has(block.callId) &&
            !earlyResults.has(block.callId)
          ) {
            earlyResults.set(block.callId, { block, messageIndex: i });
            return;
          }
          steps.push({
            kind: "tool",
            id,
            messageIndex: i,
            result: block,
            resultMessageIndex: i,
            status: block.status,
          });
          return;
        }
        case "event": {
          if (block.kind === "aborted") turn.aborted = true;
          const beforeQuestion =
            questionIndex >= 0
              ? i <= questionIndex
              : !steps.some((step) => step.kind !== "event");
          if (beforeQuestion) {
            // 轮首事件（如 Codex 目标）同样收下后面的正文
            lastEventInMessage = { id, messageIndex: i, block };
            turn.leadingEvents.push(lastEventInMessage);
            return;
          }
          lastEventInMessage = { kind: "event", id, messageIndex: i, block };
          steps.push(lastEventInMessage);
          return;
        }
        case "step": {
          if (block.phase === "start") {
            segmentStart = steps.length;
            return;
          }
          const cost= {
            tokens: block.tokens,
            costUsd: block.costUsd,
            reason: block.reason,
          };
          turn.stepCosts.push(cost);
          if (steps.length > segmentStart) {
            steps[steps.length - 1].cost = cost;
          } else {
            finalCost = cost;
          }
          segmentStart = steps.length;
          return;
        }
      }
    });
  }

  // 事件之后再没有别的步骤 → 不算过程中的事件，移到最终回复之后
  let lastWorkStep = -1;
  steps.forEach((step, index) => {
    if (step.kind !== "event") lastWorkStep = index;
  });
  const trailing = steps.splice(lastWorkStep + 1);
  turn.trailingEvents = trailing.map(({ id, messageIndex, block, body }) => ({
    id,
    messageIndex,
    block,
    body,
  }));

  if (questionIndex >= 0) {
    const question = messages[questionIndex];
    const blocks = blocksOf(questionIndex);
    turn.question = {
      messageIndex: questionIndex,
      text: joinTexts(blocks),
      images: blocks.flatMap((block) =>
        block.type === "image" ? [block.image] : [],
      ),
      ts: question.ts,
    };
  }
  if (finalAt) {
    const message = messages[finalAt[0]];
    turn.final = {
      messageIndex: finalAt[0],
      text: joinTexts(finalTexts),
      images: finalImages,
      ts: message.ts,
      model: message.meta?.model,
      cost: finalCost,
    };
  }
  turn.steps = mergeSteps(steps, style);
  turn.chapters = chapters.map(({ chapter, at }) => {
    // 事件移到回复之后时 steps 会变短，at 越界即「排在所有步骤之后」
    const next = steps[at];
    const top =
      next &&
      turn.steps.find(
        (step) =>
          step === next ||
          (step.kind === "merged" && step.children.includes(next)),
      );
    return top
      ? Object.assign({}, chapter, { beforeStepId: top.id })
      : chapter;
  });
  return turn;
};

/**
 * SessionMessage[] → SessionTurn[]。
 * 分组按 turnId（后端：Codex 原生 turn_id，其余按真人提问递增 `t{n}`）；旧数据缺 turnId 时按提问自行递增。
 * 配对在 turn 内按 callId 做：无结果 → pending；无调用的结果 → 通用「工具输出」步骤。
 */
const buildTurns = (
  messages,
  options= {},
)=> {
  const style = options.style ?? AGENT_READER_STYLES.generic;
  return groupMessages(messages).map((group, index) =>
    buildTurn(messages, group, index, style),
  );
};

// ---- turns.ts:924-928 isChangeStep ----
const isChangeStep = (step)=>
  step.kind === "tool" &&
  (step.call?.kind === "edit" ||
    step.call?.kind === "write" ||
    Boolean(step.call?.diff));

// ---- SessionEventRow.tsx:17-19 prNumber + :34-112 describeEvent ----
const prNumber = (block) =>
  /#(\d+)/.exec(block.text ?? "")?.[1] ??
  /\/pull\/(\d+)/.exec(block.url ?? "")?.[1];

const describeEvent = (
  block,
  rt,
  body,
)=> {
  const text = block.text?.trim() ?? "";
  const extra = [body?.trim()].filter(Boolean).join("\n\n");
  switch (block.kind) {
    case "aborted":
      return { label: rt("turnAborted"), tone: "muted" };
    case "compaction":
      return {
        label: rt("event.compaction"),
        detail: [text, extra].filter(Boolean).join("\n\n") || undefined,
        tone: "muted",
      };
    case "model_change":
      return { label: rt("event.modelChange", { model: text }), tone: "muted" };
    case "thinking_level":
      return {
        label: rt("event.thinkingLevel", { level: text }),
        tone: "muted",
      };
    case "hook":
      return {
        label: rt("event.hookError"),
        detail: text || undefined,
        tone: "danger",
      };
    case "pr_link": {
      const number = prNumber(block);
      return {
        label: number
          ? rt("event.prLink", { number })
          : rt("event.prLinkPlain"),
        tone: "muted",
      };
    }
    case "slash_command":
      return {
        label: rt("event.slashCommand", { command: text }),
        detail: extra || undefined,
        tone: "muted",
      };
    case "sub_agent": {
      const { name, rest } = splitSubAgent(text);
      return {
        label: rt("event.subAgent", { name }),
        detail: [rest, extra].filter(Boolean).join("\n\n") || undefined,
        tone: "muted",
      };
    }
    case "goal": {
      // text 是 Codex 的目标状态（active / complete…），正文是完整目标
      const statusKey = `event.goalStatus.${text}`;
      return {
        label: text
          ? rt("event.goal", {
              // 不认识的新状态原样显示
              status: rt(
                statusKey,
                statusKey in READER_DEFAULTS
                  ? undefined
                  : { defaultValue: text },
              ),
            })
          : rt("event.goalPlain"),
        detail: extra || undefined,
        tone: "muted",
      };
    }
    case "cold_storage":
      return { label: rt("event.coldStorage"), tone: "muted" };
    case "error":
      return { label: text, detail: extra || undefined, tone: "danger" };
    default:
      return { label: text, detail: extra || undefined, tone: "muted" };
  }
};

// ---- exportMarkdown.ts:44-195 metaText..transcriptToMarkdown ----
const metaText = (meta, { t, formatCost }) => {
  const parts= [];
  if (isFailureStatus(meta.status)) parts.push(t(`status.${meta.status}`));
  if (meta.exitCode !== undefined) {
    parts.push(t("exitCode", { code: meta.exitCode }));
  }
  if (meta.diff) parts.push(`+${meta.diff.added} −${meta.diff.removed}`);
  if (meta.durationMs) parts.push(formatDuration(meta.durationMs));
  if (meta.tokens !== undefined) {
    parts.push(t("summaryTokens", { tokens: formatTokens(meta.tokens) }));
  }
  if (meta.costUsd !== undefined) parts.push(formatCost(meta.costUsd));
  return parts.length ? ` — ${parts.join(" · ")}` : "";
};

/** 列表项里的多行文本：续行缩进两格 */
const indentBody = (text, prefix = "  ") =>
  text
    .trim()
    .split("\n")
    .map((line, index) => (index === 0 ? line : `${prefix}${line}`))
    .join("\n");

const stepLines = (
  step,
  options,
  depth = 0,
)=> {
  const { style, t, projectDir } = options;
  const pad = "  ".repeat(depth);
  switch (step.kind) {
    case "tool": {
      const title = formatStepTitle(step, style, { projectDir, t });
      const meta = formatStepMeta(step, style);
      return [`${pad}- ${meta.glyph} ${title.text}${metaText(meta, options)}`];
    }
    case "merged": {
      const title = formatMergedTitle(step);
      const meta = formatStepMeta(step, style);
      var childLines = step.children.flatMap((child) =>
        stepLines(child, options, depth + 1),
      );
      return [
        `${pad}- ${meta.glyph} ${title.text}${metaText(meta, options)}`,
      ].concat(childLines);
    }
    case "thinking": {
      if (!options.includeThinking) return [];
      const label = t(style.thinkingLabelKey);
      const body = step.block.text || step.block.summary || "";
      const glyph = style.thinkingGlyph ? `${style.thinkingGlyph} ` : "";
      return [
        `${pad}- ${glyph}${label}${body ? `: ${indentBody(body, `${pad}  `)}` : ""}`,
      ];
    }
    case "note":
      return [`${pad}- ${indentBody(step.text, `${pad}  `)}`];
    case "image":
      return [`${pad}- [${step.image.alt || t("image.alt", { index: 1 })}]`];
    case "event": {
      const { label, detail } = describeEvent(step.block, t, step.body);
      return [`${pad}- ${label}${detail ? `: ${indentBody(detail)}` : ""}`];
    }
  }
};

const eventLine = (event, t) => {
  const { label, detail } = describeEvent(event.block, t, event.body);
  const url = event.block.kind === "pr_link" && event.block.url;
  return `> ${label}${url ? ` (${url})` : ""}${detail ? `\n>\n> ${detail.replace(/\n/g, "\n> ")}` : ""}`;
};

/** 章节写成小标题，摘要作为引用跟在后面 */
const chapterSection = (chapter) =>
  `### ${chapter.title}${chapter.summary ? `\n\n> ${chapter.summary}` : ""}`;

const heading = (label, ts) =>
  `**${label}**${ts ? ` ${formatMessageTime(ts)}` : ""}`;

const messageSection = (
  label,
  message,
  t,
) => {
  const images = message.images.map(
    (image, index) => `[${image.alt || t("image.alt", { index: index + 1 })}]`,
  );
  return [heading(label, message.ts), message.text, images.join(" ")]
    .filter(Boolean)
    .join("\n\n");
};

const turnToMarkdown = (
  turn,
  options,
)=> {
  const { t, filter = "all" } = options;
  const question = turn.question
    ? [messageSection(options.youLabel, turn.question, t)]
    : [];
  const final = turn.final
    ? [messageSection(options.appName, turn.final, t)]
    : [];
  if (filter === "conversation") {
    return question
      .concat(turn.chapters.map(chapterSection))
      .concat(final)
      .join("\n\n");
  }
  if (filter === "changes") {
    const changes = turn.steps.filter(isChangeStep);
    if (changes.length === 0) return "";
    const lines = changes.flatMap((step) => stepLines(step, options));
    return question.concat([lines.join("\n")]).join("\n\n");
  }

  const sections = turn.leadingEvents.map((event) => eventLine(event, t));
  for (var qi = 0; qi < question.length; ++qi) sections.push(question[qi]);
  // 步骤列表在章节处断开：章节小标题插在它后面第一个步骤之前
  let lines= [];
  const flush = () => {
    if (lines.length) sections.push(lines.join("\n"));
    lines = [];
  };
  const pushChapters = (stepId) =>
    turn.chapters
      .filter((chapter) => chapter.beforeStepId === stepId)
      .forEach((chapter) => {
        flush();
        sections.push(chapterSection(chapter));
      });
  turn.steps.forEach((step) => {
    pushChapters(step.id);
    var oneStepLines = stepLines(step, options);
    for (var li = 0; li < oneStepLines.length; ++li)
      lines.push(oneStepLines[li]);
  });
  pushChapters();
  flush();
  for (var fi = 0; fi < final.length; ++fi) sections.push(final[fi]);
  turn.trailingEvents.forEach((event) => sections.push(eventLine(event, t)));
  return sections.join("\n\n");
};

const transcriptToMarkdown = (
  title,
  turns,
  options,
)=> {
  const body = turns
    .map((turn) => turnToMarkdown(turn, options))
    .filter(Boolean)
    .join("\n\n---\n\n");
  return `# ${title}\n\n${body}\n`;
};

// V4 无 export 关键字语义差异：QML .pragma library 里顶层 const 即模块内可见；
// 为便于 node 对拍，这里显式导出两个入口。
