// api.js — QML ⇄ Rust Bridge 桥接客户端（CONTRACT §2–§3）
//
// 契约：
//   backend.call(requestId, command, argsJson)     发送请求，无返回值
//   signal response(requestId, ok, payloadJson)    成功 ok=true + Ok(T) JSON；失败 ok=false + {"message": "..."}
//   signal event(name, payloadJson)                后端主动事件
//
// 用法（按所在目录换算相对路径）：
//   import "../../lib/api.js" as Api
//   Api.invoke("get_providers", { app: "claude" }).then(...) .catch(...)
//   var off = Api.onEvent("provider_switched", function (payload) { ... }); off();
//
// mock（仅当**明确**无 backend 时生效——即 QML 侧调过 Api.setBackend(null)，
// 如 qmllint / 独立预览；未调 setBackend 的调用一律挂起排队，不静默走 mock）：
//   Api.registerMock("get_providers", function (args) { return fixtures })
//
// 🔴 接线契约（2026-12-25 真缺陷修复，务必遵守）：本文件是 `.pragma library`，
// Qt 共享 JS 库**看不到导入方 QML 的上下文属性**，所以库内 `typeof backend`
// 恒为 undefined —— 必须由能看见 `backend` 的 QML 作用域显式注入：
//   App.qml / TrayPanel.qml 在组件创建期调 Api.setBackend(
//       typeof backend !== "undefined" ? backend : null)
// 顺序依据见 App.qml 的接线注释（宿主 register_object("backend") 早于 load_root，
// main.rs:1749 → :1761；页面首帧 invoke 不早于任何 onCompleted）。
.pragma library

// ==================== 内部状态 ====================
var _seq = 0;
var _pending = {};        // requestId -> {resolve, reject}
var _eventHandlers = {};  // name -> [handler, ...]
var _mocks = {};          // command -> handler(args)

var _backendProbeWarned = false; // mock 缺注册日志只打一次

// backend 引用（2026-12-25 真缺陷修复）。**为什么必须显式注入**：本文件是
// `.pragma library`，Qt 共享 JS 库的作用域里没有导入方 QML 的上下文属性——
// 旧实现 `typeof backend !== "undefined"` 在库内恒为 false（rust-host 实测
// route-smoke 全程 BRIDGE_CALL=0 即此因），于是所有页面一直静默走 mock。
// 修法＝由 QML 作用域的持有者（App.qml / TrayPanel.qml，二者都能看见上下文属性
// `backend`）在最早时机把对象显式交进来。
var _backend = null;      // setBackend 注入的 Bridge 对象；null=未注入
var _backendDeclared = false; // 是否已有人调过 setBackend（区分「确知无 backend」与「还没接线」）

// ==================== 公开 API：接线 ====================

/**
 * setBackend(obj)
 * 由 QML 侧（能看见上下文属性 backend 的地方）在组件创建早期调用。
 *   obj = backend 上下文对象；obj = null 表示**明确**无 backend（qmllint /
 *   独立预览），此后 invoke 走 mock 分支。
 * 传入非对象且非 null 的值会被拒（保留既有引用并 console.warn），防止半接线。
 */
function setBackend(obj) {
    if (obj === null || obj === undefined) {
        _backend = null;
        _backendDeclared = true;
        // 明确宣告无 backend ⇒ 挂起中的调用不必再等，立即按「无 backend」处理：
        // 有 mock 的补上结果，没有的 reject。不清就等于把 promise 悬到超时。
        var queued = _queue;
        _queue = [];
        for (var i = 0; i < queued.length; ++i) {
            var e = queued[i];
            var m = _mocks[e.command];
            if (m) {
                try {
                    e.resolve(m(e.args));
                } catch (err) {
                    e.reject(err instanceof Error ? err : new Error(String(err)));
                }
            } else {
                e.reject(new Error("命令 " + e.command
                                   + " 无 backend 且未注册 mock（registerMock 可用）"));
            }
        }
        return;
    }
    if (typeof obj !== "object") {
        console.warn("api.js: setBackend 收到非对象且非 null 的值（typeof="
                     + typeof obj + "），忽略；当前引用保持不变。");
        return;
    }
    _backend = obj;
    _backendDeclared = true;
    _drainQueue();
}

/** 当前是否已接到 backend（调试/断言用）。 */
function hasBackend() {
    return !!_backend;
}

// ==================== 内部函数 ====================

// 自增字符串 id："r1"/"r2"...，进程内不复用。
function _nextRequestId() {
    _seq += 1;
    return "r" + String(_seq);
}

// backend 探测（旧名保留为别名，兼容可能的外部调用）。
// 【历史教训】旧实现在库内做 `typeof backend` —— .pragma library 看不到导入方
// 的上下文属性，恒为 "undefined" ⇒ 真机全程走 mock、BRIDGE_CALL 恒 0。
// 现判据改为「是否有人显式 setBackend 注入了对象」。
function _hasBackend() {
    return !!_backend;
}

function _parsePayload(command, json) {
    if (json === undefined || json === null || json === "") return null;
    try {
        return JSON.parse(json);
    } catch (e) {
        return { __parseError: true, message: "命令 " + command + " 返回的 JSON 解析失败: " + e };
    }
}

// 把失败载荷归一成错误消息：ok=false 时约定为 {"message": "<错误字符串>"}。
function _errorFromPayload(command, payload) {
    if (payload && typeof payload.message === "string")
        return new Error(payload.message);
    var text = payload && payload.__parseError ? payload.message : String(payload);
    return new Error("命令 " + command + " 调用失败: " + text);
}

// backend 引用是否可用。setBackend 之后为 true。
// 【2026-12-25 更正】原注释称「QmlObject 无属性读取」有误：prism 有 property_bool
// （rootqml.rs:229），rust-host/main.rs 的 stack 断言正用它直读 visible。
// 本函数仍保留供探针与排错使用。
function _probeBackend() {
    return !!_backend;
}

// ==================== setBackend 之前调用的安全处理 ====================
// 判据：**不静默走 mock**。三种情形分别处理：
//   · 明确无 backend（setBackend(null)，即 qmllint / 独立预览）→ 正常走 mock；
//   · 尚未有人接线（_backendDeclared === false）→ 入队挂起，setBackend 时重放；
//     超过 _queueMaxAgeMs 仍未接线则 reject，绝不悄悄降级成 mock 假数据。
//   · 接线后又被人置回 null → 同「明确无 backend」。
var _queue = [];            // [{command, argsJson, resolve, reject, enqueuedAt}]
var _queueMaxAgeMs = 5000;  // 挂起上限：主窗启动到首帧远小于此，超时视为接线缺失
var _queueWarned = false;

function _enqueue(command, payloadArgs, callArgsJson, resolve, reject) {
    var entry = {
        command: command,
        args: payloadArgs,
        argsJson: callArgsJson,
        resolve: resolve,
        reject: reject,
        enqueuedAt: Date.now(),
    };
    _queue.push(entry);
    if (!_queueWarned) {
        _queueWarned = true;
        console.log("api.js: setBackend 尚未调用，命令 " + command
                    + " 已入队挂起（上限 " + _queueMaxAgeMs + "ms）；"
                    + "请在根组件最早时机调 Api.setBackend(backend)。");
    }
    return entry;
}

// setBackend(obj) 注入后重放挂起队列。
function _drainQueue() {
    if (!_backend || _queue.length === 0) return;
    var pendingQueue = _queue;
    _queue = [];
    for (var i = 0; i < pendingQueue.length; ++i) {
        var e = pendingQueue[i];
        var requestId = _nextRequestId();
        _pending[requestId] = { resolve: e.resolve, reject: e.reject, command: e.command };
        try {
            _backend.call(requestId, e.command, e.argsJson);
        } catch (err) {
            delete _pending[requestId];
            e.reject(new Error("命令 " + e.command + " 发送失败: " + err));
        }
    }
}

// 清理超期挂起项。**惰性触发**：只在 invoke / setBackend 时被调用——本模块没有
// 定时器（.pragma library 里放 Timer 需宿主 QML 侧配合），故纯静默场景下队列会
// 一直挂着，直到下一次任意 invoke 才被清算。这是有意的取舍：挂起的 promise
// 本来就没人 await 出结果，多等一轮不影响正确性；换来的是库内零新增依赖。
function _expireQueue() {
    if (_queue.length === 0) return;
    var now = Date.now();
    var keep = [];
    for (var i = 0; i < _queue.length; ++i) {
        var e = _queue[i];
        if (now - e.enqueuedAt > _queueMaxAgeMs) {
            e.reject(new Error("命令 " + e.command + " 在 setBackend 之前 "
                               + _queueMaxAgeMs + "ms 内未被接线，已放弃（不走 mock，"
                               + "避免假数据）"));
        } else {
            keep.push(e);
        }
    }
    _queue = keep;
}

// 分发一条 response。由 App.qml 的 Connections 调用。
function _dispatchResponse(requestId, ok, payloadJson) {
    var entry = _pending[requestId];
    if (!entry) return;
    delete _pending[requestId];
    var payload = _parsePayload(entry.command, payloadJson);
    if (!ok) {
        entry.reject(_errorFromPayload(entry.command, payload));
        return;
    }
    entry.resolve(payload);
}

// 分发一条 event。由 App.qml 的 Connections 调用。
function _dispatchEvent(name, payloadJson) {
    var handlers = _eventHandlers[name];
    if (!handlers) return;
    var payload = _parsePayload(name, payloadJson);
    for (var i = 0; i < handlers.length; i++) {
        try {
            handlers[i](payload);
        } catch (e) {
            console.warn("api.js: onEvent handler 抛出异常, event=" + name, e);
        }
    }
}

// ==================== 公开 API（CONTRACT §3） ====================

/**
 * invoke(command, args) → Promise
 * 成功 resolve(Ok(T) 的 JSON)；失败 reject(Error(message))。args 缺省 {}。
 * 三分支（顺序即优先级）：
 *   ① setBackend(obj) 已注入 ⇒ 直发 backend.call；
 *   ② 尚未 setBackend ⇒ 入队挂起，注入后重放；超 _queueMaxAgeMs 仍无则 reject；
 *   ③ setBackend(null)（明确无 backend）⇒ 走 registerMock；未注册则 reject。
 */
function invoke(command, args) {
    var payloadArgs = (args === undefined || args === null) ? {} : args;
    var callArgsJson;
    try {
        callArgsJson = JSON.stringify(payloadArgs);
    } catch (e) {
        return Promise.reject(new Error("命令 " + command + " 参数序列化失败: " + e));
    }

    // 惰性清算：无论走哪个分支，先把超期的挂起项结掉（否则未接线场景下
    // 队列只增不减，promise 永远悬着）。
    _expireQueue();

    // ① 已接到 backend ⇒ 直发。
    if (_backend) {
        var requestId = _nextRequestId();
        return new Promise(function (resolve, reject) {
            _pending[requestId] = { resolve: resolve, reject: reject, command: command };
            try {
                _backend.call(requestId, command, callArgsJson);
            } catch (e) {
                delete _pending[requestId];
                reject(new Error("命令 " + command + " 发送失败: " + e));
            }
        });
    }

    // ② 尚未有人 setBackend ⇒ **挂起入队**，不静默走 mock（真机事故的根因就是
    //    旧实现在这里悄悄降级）。setBackend 注入后由 _drainQueue 重放；
    //    超过 _queueMaxAgeMs 仍未接线 ⇒ reject，绝不拿假数据冒充真数据。
    if (!_backendDeclared) {
        return new Promise(function (resolve, reject) {
            _enqueue(command, payloadArgs, callArgsJson, resolve, reject);
        });
    }

    // ③ 明确无 backend（setBackend(null)：qmllint / 独立预览）⇒ 走 mock。
    var mock = _mocks[command];
    if (mock) {
        return new Promise(function (resolve, reject) {
            try {
                resolve(mock(payloadArgs));
            } catch (e) {
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        });
    }
    if (!_backendProbeWarned) {
        _backendProbeWarned = true;
        console.log("api.js: setBackend(null)——明确无 backend，走 mock；命令 " + command
                    + " 未注册 mock，将 reject。registerMock(\"" + command + "\", fn) 可覆盖。");
    }
    return Promise.reject(new Error(
        "命令 " + command + " 无 backend 且未注册 mock（registerMock 可用）"));
}

/**
 * onEvent(name, handler) → 取消函数
 * handler(payload) 收到事件 payload（JSON 对象）。重复调用多次返回各自的取消函数。
 */
function onEvent(name, handler) {
    if (!_eventHandlers[name]) _eventHandlers[name] = [];
    _eventHandlers[name].push(handler);
    return function unsubscribe() {
        var list = _eventHandlers[name];
        if (!list) return;
        var at = list.indexOf(handler);
        if (at >= 0) list.splice(at, 1);
    };
}

/**
 * registerMock(command, handler)
 * 仅在 setBackend(null)（明确无 backend：qmllint / 独立预览）时生效；
 * setBackend(obj) 之后 invoke 一律直发 backend，mock 不参与。
 * handler(args) 同步返回数据，或抛错。返回取消函数以移除该 mock。
 */
function registerMock(command, handler) {
    _mocks[command] = handler;
    return function unregisterMock() {
        if (_mocks[command] === handler) delete _mocks[command];
    };
}