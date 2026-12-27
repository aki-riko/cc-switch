.pragma library

// 会话正文搜索的纯函数部分（V1.3 I 批）。可被 node 冒烟直接 import 测试，
// 不依赖 QML 运行时。
//
// 两个函数的上游出处：
//   mergeContentHits  ← components/sessions/SessionManagerPage.tsx:322-341
//     （元数据命中＋正文命中按 session key 去重，正文独有的追加在后，再统一排序；
//      key ＝ utils.ts:124 getSessionKey `${providerId}:${sessionId}:${sourcePath ?? ""}`）
//   highlightRanges / toStyledText ← components/sessions/utils.ts:386-430
//     highlightTextRanges（区间过滤→排序→合并重叠→分段包裹）
//
// **坐标单位已核实为 UTF-16 码元**（backend/src/session_manager/search.rs:198-211：
// append 闭包用 `utf16_at + c.len_utf16()` 累加），与 JS 的 string.length / substring
// 下标同构 ⇒ 中文（BMP 内 1 码元）与 emoji（代理对 2 码元）都对齐，无需换算。
// 上游 types.ts:640 注释「原文 UTF-16 坐标，左闭右开；不得切开代理对」同源。

/** 会话键（照 getSessionKey，utils.ts:124-125） */
function sessionKey(session) {
    var sp = (session && session.sourcePath !== undefined && session.sourcePath !== null)
             ? session.sourcePath : "";
    return String((session && session.providerId) || "") + ":"
         + String((session && session.sessionId) || "") + ":" + String(sp);
}

function sortByTime(list) {
    return list.slice().sort(function (a, b) {
        return (b.lastActiveAt || 0) - (a.lastActiveAt || 0);
    });
}

/**
 * 合并元数据命中与正文命中（上游 SessionManagerPage.tsx:322-341）。
 * @param metaMatches SessionMeta[]   前端本地过滤命中的会话
 * @param hits        ContentHit[]    后端正文命中
 * @param allSessions SessionMeta[]   当前作用域内全部会话（取正文独有项）
 * @param providerIds string[]|null   正文查询的应用作用域；**null／非数组＝不限**
 *        （见下方 scope 构造处的注释：与上游的差异及等价性依据）
 * @returns SessionMeta[]（元数据命中在前、正文独有为后，整体按 lastActiveAt 降序）
 */
function mergeContentHits(metaMatches, hits, allSessions, providerIds) {
    var meta = Array.isArray(metaMatches) ? metaMatches : [];
    var hitList = Array.isArray(hits) ? hits : [];
    if (hitList.length === 0) return sortByTime(meta);

    var seen = {};
    for (var i = 0; i < meta.length; ++i) seen[sessionKey(meta[i])] = true;

    // providerIds 为 null／非数组＝「不限 provider」（本仓与上游的差异，刻意如此）：
    //  · 上游 SessionManagerPage.tsx:295-297 在 appFilter==="all" 时传的是
    //    availableApps（settings.visibleApps ＋ SESSION_APP_IDS，同文件 :255-263），
    //    不是 null；本移植页没有那两个来源（无 visibleApps 持久化、无该常量表），
    //    调用方 SessionsPage.qml:326 因而直接传 null。
    //  · 若照抄上游那种「数组才建 scope」的写法，null 会被吞成空数组 ⇒ scope 为空
    //    ⇒ 下面每条 `!scope[s.providerId]` 都被跳过 ⇒ contentOnly 恒空 ⇒ 默认的
    //    appFilter="all" 下正文独有命中永远进不了列表（route-smoke 实测 _hitRowCount=0）。
    //  · 等价性：allSessions 已是按 appFilter 过滤过的 _scopedSessions
    //    （SessionsPage.qml:310-318），"all" 时它本就是全部会话 ⇒ 对这批会话不再做
    //    provider 限制，与"限制到可用应用集"结果相同（不可见的会话根本不在其中）。
    //  · 与后端一致：search.rs:480 注明「providers 为 None 时不按应用过滤」、
    //    :524 `if let Some(providers)` 的 else 分支不拼过滤条件 ⇒ 后端 null 即不限。
    var scopeUnlimited = !Array.isArray(providerIds);
    var scope = {};
    if (!scopeUnlimited) {
        for (var p = 0; p < providerIds.length; ++p) scope[providerIds[p]] = true;
    }

    // 命中索引：同一会话文件只有一个命中（getContentHitKey，useSessionContentSearch.ts:17-20）
    var hitKeys = {};
    for (var h = 0; h < hitList.length; ++h) {
        var hit = hitList[h];
        hitKeys[String(hit.providerId) + ":" + String(hit.sourcePath || "")] = hit;
    }

    var all = Array.isArray(allSessions) ? allSessions : [];
    var contentOnly = [];
    for (var j = 0; j < all.length; ++j) {
        var s = all[j];
        if (!scopeUnlimited && !scope[s.providerId]) continue;
        if (seen[sessionKey(s)]) continue;
        var hk = String(s.providerId) + ":" + String(s.sourcePath || "");
        if (hitKeys[hk] !== undefined) contentOnly.push(s);
    }
    return sortByTime(meta.concat(contentOnly));
}

/**
 * 过滤/排序/合并高亮区间（上游 highlightTextRanges :391-414 逐条对应）。
 * @param text  摘录原文
 * @param ranges [{start,end}]  UTF-16 半开区间
 * @returns 合法且互不重叠、按 start 升序的区间数组
 */
function highlightRanges(text, ranges) {
    if (!Array.isArray(ranges)) return [];
    var src = String(text);
    var valid = [];
    for (var i = 0; i < ranges.length; ++i) {
        var r = ranges[i];
        if (!r) continue;
        var start = Number(r.start), end = Number(r.end);
        if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
        if (start < 0 || start >= end || end > src.length) continue;
        // 不切开代理对（上游 utils.ts:400-401 用 codePointAt，跨码元读整对）：
        //   start>0 且 codePointAt(start-1) 是完整非 BMP 码点 ⇒ start 切在配对中间，丢弃；
        //   codePointAt(end-1) 同理。lone surrogate 的 codePointAt 返回其自身码元值
        //   （≤0xFFFF），故只有真正的代理对被跨越时才触发。
        var startCp = start > 0 ? src.codePointAt(start - 1) : -1;
        if (startCp > 0xffff) continue;
        var endCp = src.codePointAt(end - 1);
        if (endCp > 0xffff) continue;
        valid.push({ start: start, end: end });
    }
    valid.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    var merged = [];
    for (var k = 0; k < valid.length; ++k) {
        var previous = merged.length > 0 ? merged[merged.length - 1] : null;
        // 小写扩展中的不同匹配可能覆盖同一原文码点；合并避免重复显示（上游 :407-412）
        if (previous && valid[k].start < previous.end)
            previous.end = Math.max(previous.end, valid[k].end);
        else
            merged.push({ start: valid[k].start, end: valid[k].end });
    }
    return merged;
}

/** HTML 转义四字符（& < > "）——先转义再插标签，防摘录内容破坏 StyledText */
function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/**
 * 把摘录渲染成 Label 可直接吃的 StyledText：命中间隙原样转义，命中片段包 <b>。
 * 上游用 <mark>（带底色 class）；PrismQML Label 根元素是 Text（Label.qml:11），
 * StyledText 只支持 Qt 内置子集 ⇒ 按指挥官裁决用 <b> 表达"命中"语义。
 * @returns string（配 textFormat: Text.StyledText 使用）
 */
function toStyledText(text, ranges) {
    var src = String(text);
    var fixed = highlightRanges(src, ranges);
    if (fixed.length === 0) return escapeHtml(src);
    var out = "";
    var cursor = 0;
    for (var i = 0; i < fixed.length; ++i) {
        out += escapeHtml(src.slice(cursor, fixed[i].start));
        out += "<b>" + escapeHtml(src.slice(fixed[i].start, fixed[i].end)) + "</b>";
        cursor = fixed[i].end;
    }
    out += escapeHtml(src.slice(cursor));
    return out;
}
// ==================== V1.3 J 批：跳转坐标计算（纯函数，可 node 直测）====================
// 上游 SessionReader.tsx:321-323 用虚拟列表的 scrollToIndex(index,{align:"center"})；
// 本端无虚拟列表，改用 PrismQML ScrollArea.smoothScrollTo(y)（ScrollArea.qml:69）。
// 指挥官裁决②＝精确居中：目标 y ＝ 条目中心 − 视口高度/2，钳制交给 smoothScrollTo
// （其 helper 会把目标 clamp 到 [originY, originY+contentHeight-height]，
// PopupSmoothScroll.qml:37-42）。
//
// **itemY 必须是已经换算到「滚动内容根」坐标系后的值**：Repeater 子项的 .y 是相对其
// 直接父项（本端为 ColumnLayout）的，若该父项本身在滚动内容里有偏移（外边距、或它前面
// 还有标题块等），直接用 .y 会算短。故调用方先用 mapToItem(<滚动内容根>, 0, 0).y 取值
// （SessionsPage._jumpToIndex），这里只负责"给定已换算的 y 求居中目标"。

/**
 * @param itemY        条目在滚动内容坐标系里的 y（已由 mapToItem 换算）
 * @param itemHeight   条目高度
 * @param viewportHeight 视口（ScrollArea）高度
 * @returns 传给 smoothScrollTo 的目标 y（可为负——越界由调用方的 smoothScrollTo 钳制）
 */
function centeredScrollY(itemY, itemHeight, viewportHeight) {
    var centerY = Number(itemY) + Number(itemHeight) / 2;
    return centerY - Number(viewportHeight) / 2;
}
