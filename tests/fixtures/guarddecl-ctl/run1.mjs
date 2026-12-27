// 反向对照：脚本已自带 let __guardCount 声明与自增。
// add-smoke-guard 应跳过插入自增行；重跑不得出现第二个声明或第二次自增。
import { readFileSync } from "node:fs";
const SRC = readFileSync(new URL("./smoke-dupdecl.mjs", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"), "utf8");
let __guardCount = 0;
const check = (cond, msg) => { __guardCount++; console.log("ok:", msg); };
check(true, "a");
check(true, "b");
console.log("guard=" + __guardCount);
// --- 以下是「护栏」段（模拟已加过护栏的状态）---
console.log("DECL_COUNT=" + (SRC.match(/(?:let|var)\s+__guardCount\b/g) || []).length);
console.log("INCREMENT_COUNT=" + (SRC.match(/__guardCount\+\+/g) || []).length);
