#!/usr/bin/env node
/**
 * 重新生成 hooks/real-today-baseline.json（测试里「真实今天」存量基线，只许减不许增）。
 * 用法：node scripts/real-today-baseline.mjs   —— 只在存量减少后运行以压低基线，不要为了让新增过关而运行。
 */
import { writeFileSync } from "node:fs";
import { 统计 } from "./real-today-count.mjs";
const 表 = 统计();
writeFileSync(new URL("../hooks/real-today-baseline.json", import.meta.url), JSON.stringify(表, null, 1) + "\n");
console.log(`基线 ${Object.keys(表).length} 个文件`);
