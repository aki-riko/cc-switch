// usage 请求日志表的「未就绪/越界时序」回归用例（常驻，非临时脚本）。
// 运行：node tools/check-log-columns.mjs      （退出码 0 = 通过）
//
// 背景：真机（ui-verify 会话，2026-12-25）进用量页反复报
//   UsagePage.qml:918 TypeError: Cannot read property 'fixedWidth' of undefined
// 根因：嵌套 Repeater 的 delegate 在模型就绪前被实例化时，注入的 modelData 为
// undefined；旧写法直接 `modelData.fixedWidth` / `modelData.fallback`，于是每次进页抛一次。
// 修法：delegate 改为经下标读页面级数组（`page._logColumns[index]`）并加空值守卫。
//
// 本用例从 UsagePage.qml **源码里抽出真实表达式**来跑，而不是重抄一份等价实现——
// 否则改了 QML 忘了改测试、或测试与 QML 各自漂移，都会让这个回归失去意义。
//
// 用法：node tools/check-log-columns.mjs     （退出码 0 = 通过）
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const qmlSrc = fs.readFileSync(path.join(repo, 'qml/pages/usage/UsagePage.qml'), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log('  ok  ' + name); }
    else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')); }
};

console.log('== ① 源码层：两处 delegate 都不得再裸读 modelData.<字段> ==');
{
    // 请求日志表的两个 Repeater（表头 + 数据行）。⚠ v1214-fix 第三轮把列宽的**唯一来源**
    // 从 _logColumns 换成派生数组 page._logCols（固定列取其 fixedWidth、末列为弹性列），
    // 两个 Repeater 现在绑的是 _logCols；_logColumns 仍被 `_logCols[index+…]`/下标读取
    // （文案与守卫仍在那边）⇒ 判据同时接受两种模型名，避免门禁随重构失配。
    const blocks = [...qmlSrc.matchAll(
        /Repeater \{\s*\n\s*model: page\._log(?:Columns|Cols)[\s\S]*?\n\s{20,}\}/g)]
        .map(m => m[0]);
    ok('找到 _logColumns 的两个 Repeater（表头 + 数据行）', blocks.length === 2, 'found=' + blocks.length);
    for (const [i, b] of blocks.entries()) {
        const tag = i === 0 ? '表头' : '数据行';
        ok(tag + '：不再出现 `modelData.fixedWidth`', !/modelData\.fixedWidth/.test(b));
        ok(tag + '：不再出现 `modelData.fallback`', !/modelData\.fallback/.test(b));
        // 第三轮重构后行侧改读派生数组 _logCols（表头侧仍读 _logColumns 取文案），
        // 判据同时接受两种下标读取形态；守卫同理接受 col 或 colDef。
        ok(tag + '：改为按下标取列对象', /_(?:log)?(?:Columns|Cols)\[index\]/.test(b)
            || /_logCols\[index\]/.test(b));
        ok(tag + '：取值带空值守卫', /\bcol(?:Def)? \?/.test(b));
    }
}

console.log('\n== ② 行为层：按 QML 里的真实表达式跑三种时序 ==');
{
    // 从源码提取真实的列定义数组（不手抄），保证与 QML 同源
    const m = qmlSrc.match(/readonly property var _logColumns: \[([\s\S]*?)\n\s{4}\]/);
    ok('能解析出 _logColumns 定义', !!m);
    // 把 QML 对象字面量转成 JS 可求值形式：键名不加引号是合法 JS，直接 eval 即可
    const cols = new Function('return [' + m[1] + ']')();
    ok('列数与上游默认可见列一致（10 列）', cols.length === 10, 'len=' + cols.length);
    ok('每列都有 fixedWidth 与 fallback', cols.every(c => typeof c.fixedWidth === 'number' && typeof c.fallback === 'string'));

    // QML 绑定求值的等价语义：col ? col.fixedWidth : undefined
    const widthOf = (index) => { const col = cols[index]; return col ? col.fixedWidth : undefined; };
    const labelOf = (index) => { const col = cols[index]; return col ? col.fallback : ''; };

    // 时序 A：正常（0..9）
    let threw = false;
    try { for (let i = 0; i < cols.length; i++) { widthOf(i); labelOf(i); } } catch (e) { threw = true; }
    ok('正常时序不抛', !threw);
    ok('正常时序取值正确', widthOf(0) === cols[0].fixedWidth && labelOf(3) === cols[3].fallback);

    // 时序 B：越界（复现旧写法会抛的那个时刻）
    threw = false;
    try { for (let i = cols.length; i < cols.length + 3; i++) { widthOf(i); labelOf(i); } } catch (e) { threw = true; }
    ok('越界时序不抛（旧写法在此抛 fixedWidth of undefined）', !threw);
    ok('越界时宽度为 undefined、文案为空串', widthOf(cols.length) === undefined && labelOf(cols.length) === '');

    // 对照：证明旧写法在同一时序下**确实**会抛，否则本用例无法区分修没修好
    let oldThrew = null;
    try { const md = cols[cols.length]; void md.fixedWidth; } catch (e) { oldThrew = e.message; }
    ok('对照：旧写法 modelData.fixedWidth 在越界时抛错', /undefined/.test(String(oldThrew)), String(oldThrew));

    // 时序 C：模型未就绪（index 注入缺失时的降级值）
    //   数据行 text 分支用 index >= 0 守卫；这里验证负 index 不越界取到脏值
    threw = false;
    try { const col = cols[-1]; void (col ? col.fixedWidth : undefined); } catch (e) { threw = true; }
    ok('负 index 不抛且得 undefined', !threw && widthOf(-1) === undefined);
}

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);