/** 操作日志的动作都要有中文叫法：扫写日志处的字面量，AuditTab 查不到就会把英文代码原样摆给人看 */
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { 更多动作叫法 } from "@/app/(app)/settings/audit-words";

const 源 = path.resolve(__dirname, "../src");
const 文件们 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "generated" ? [] : 文件们(path.join(d, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
const 表 = fs.readFileSync(path.join(源, "app/(app)/settings/AuditTab.tsx"), "utf8");
const 有叫法 = (c: string) => c in 更多动作叫法 || new RegExp(`(?<![\\w-])"?${c}"?\\s*:`).test(表);

/** 动作写成常量（action: 忽略动作）时，去定义处取值；三元两边都算，比较用的字符串不算 */
const 全 = 文件们(源).map((f) => ({ f, s: fs.readFileSync(f, "utf8") }));
const 常量 = new Map(全.flatMap(({ s }) => [...s.matchAll(/const ([\w\u4e00-\u9fff]+)(?::[^=\n]+)? = "([a-z][a-z0-9_-]*)"/g)].map((m) => [m[1], m[2]] as const)));
const 代码们 = (式: string): string[] => {
  const 净 = 式.replace(/[!=]==?\s*"[^"]*"/g, "");
  const 名 = 净.trim().match(/^[\w\u4e00-\u9fff]+$/)?.[0];
  return 名 ? (常量.has(名) ? [常量.get(名)!] : []) : [...净.matchAll(/"([a-z][a-z0-9_-]*)"/g)].map((m) => m[1]);
};

it("写日志用的动作代码，设置 → 操作日志里都有中文叫法", () => {
  const 缺 = new Set<string>(), 见 = new Set<string>();
  for (const { f, s } of 全) {
    if (!/auditLog\.create|recordAudit|记日志/.test(s)) continue;
    for (const m of s.matchAll(/(?:recordAudit|auditLog\.create)\([^;]{0,300}?\baction:\s*([^,}\n]+)|记日志\([^;"]{0,60}("[a-z]+(?:-[a-z]+)+")/g))
      for (const c of 代码们(m[1] ?? m[2])) { 见.add(c); if (!有叫法(c)) 缺.add(`${c}（${path.relative(源, f)}）`); }
  }
  expect([...缺]).toEqual([]);
  // 常量那条路真的走到了，不是扫空
  expect([...见]).toContain("ai_profile_dismiss");
});
