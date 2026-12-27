.pragma library

// get_session_image 结果的进程内缓存（键 = mediaType|size|alt）。
// 对齐上游 lib/query/sessions.ts:308-330 的 imageCache + 代际失效：
// 上游用 Blob URL + 引用计数淘汰；QML 侧存 data URL 字符串，切会话时由
// SessionsPage.clearForSession() 清空对应前缀即可（简单且够用）。
var _cache = {};

function get(key) {
    return (_cache[key] !== undefined) ? _cache[key] : undefined;
}

function put(key, value) {
    _cache[key] = value;
}

function clearAll() {
    _cache = {};
}
