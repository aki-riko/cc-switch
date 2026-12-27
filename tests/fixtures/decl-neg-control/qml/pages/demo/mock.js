.pragma library

// 阴性对照：三种形态混在一起。
// A) 模块级 fixture（声明在后、读取在回调里）——**不应**被抓
var _fixtureError = "";
function usesFixture() {
    return function () { if (_fixtureError !== "") throw new Error(_fixtureError); };
}

// B) 函数体内的晚声明——**应**被抓
function mustCatch() {
    var used = makeValue();
    return used;
}
function makeValue() { return 1; }
var usedByFunction = 0;

// C) 嵌套重复声明（内层接管）——**不应**被抓
function nestedDup() {
    if (usedByFunction > 0) {
        var dup = 1;
        return dup;
    }
    var dup = 2;
    return dup;
}

// D) 函数体内晚声明（第二条独立用例，确保 B 类不是偶然通过）
function mustCatchToo() {
    var total = computeTotal(1, 2);
    return total;
}
var helperTotal = 0;
function computeTotal(a, b) { return a + b + helperTotal; }
