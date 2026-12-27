.pragma library

// MCP 预设目录静态子集（V1.3 G6：条目「文档」链接的 docs/homepage 兜底来源）。
// 来源：shared/catalog/mcpPresets.json 的 mcpPresets（数据会话 tools/extract-catalog.mjs
// 自 cc-switch/src/config/mcpPresets.ts 导出，_meta.extractedAt 2026-12-22）。
// 生成方式：node 一次性抽取每条的 id/docs/homepage；上游 McpServer/McpServerPreset
// 其余字段（server/tags/name/description）与文档链接无关，不带。
// 裁决理由（为何内嵌而非异步读 JSON）：上游同款——config/mcpPresets.ts 是纯静态
// import（UnifiedMcpPanel.tsx:31、McpFormModal.tsx:18），无命令无异步；本仓已有
// 先例 providers/presets.js（同工具链导出的静态子集＋页面 import 即查）。I18n 用
// 同步 XHR 是因词典 5165 键必须整体装载；此处仅 5 条 3 字段，异步化只会把链接判定
// 变成「可能还没到」的时序问题。手工再生成时保持同样字段集。
var mcpPresets = [
    {"id":"fetch","docs":"https://github.com/modelcontextprotocol/servers/tree/main/src/fetch","homepage":"https://github.com/modelcontextprotocol/servers"},
    {"id":"time","docs":"https://github.com/modelcontextprotocol/servers/tree/main/src/time","homepage":"https://github.com/modelcontextprotocol/servers"},
    {"id":"memory","docs":"https://github.com/modelcontextprotocol/servers/tree/main/src/memory","homepage":"https://github.com/modelcontextprotocol/servers"},
    {"id":"sequential-thinking","docs":"https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking","homepage":"https://github.com/modelcontextprotocol/servers"},
    {"id":"context7","docs":"https://github.com/upstash/context7/blob/master/README.md","homepage":"https://context7.com"}
];

// openDocs 取值优先级照抄上游 UnifiedMcpPanel.tsx:595-605：
// server.docs ‖ preset.docs ‖ server.homepage ‖ preset.homepage；全空返回 ""。
function docsUrlOf(serverId, server) {
    var s = server || {};
    var preset = null;
    for (var i = 0; i < mcpPresets.length; ++i) {
        if (mcpPresets[i].id === serverId) { preset = mcpPresets[i]; break; }
    }
    var url = s.docs
        || (preset ? preset.docs : "")
        || s.homepage
        || (preset ? preset.homepage : "");
    return typeof url === "string" && url !== "" ? url : "";
}

// hasDocs 判定照抄上游 UnifiedMcpPanel.tsx:1001-1005：
// Boolean(server.docs || server.homepage || preset?.docs)——注意最后一项只看
// preset.docs（不含 preset.homepage），与 openDocs 的兜底链不完全对称，上游如此。
function hasDocs(serverId, server) {
    var s = server || {};
    for (var i = 0; i < mcpPresets.length; ++i) {
        if (mcpPresets[i].id === serverId && mcpPresets[i].docs)
            return true;
    }
    return !!(s.docs || s.homepage);
}