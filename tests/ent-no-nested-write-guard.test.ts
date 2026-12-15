/**
 * 守卫：Customer / CustomerPool / Project / ProjectMember / CustomerOwnerLog 不许嵌套写（1216 公海关键词提速）。
 * 公海各组数的短缓存按「写了哪张表」判作废（限定层 $allModels 里的写带模型名）；嵌套写（在 A 的 create / update 里用 create / connectOrCreate / upsert 顺手写 B）
 * 只会记在最外层那张表上，里面的表缓存不作废。现有 0 处；要写多张表就分开写。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const 模型 = ["customer", "customerPool", "project", "projectMember", "customerOwnerLog"];
const 写法 = ["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"];
const 调用 = new RegExp(`\\b(?:${模型.join("|")})\\.(?:${写法.join("|")})\\(`, "g");
const 嵌套 = /\b[A-Za-z]+\s*:\s*\{\s*(?:create|createMany|connectOrCreate|upsert|update|updateMany|delete|deleteMany)\s*[:(]/;

function 文件们(dir: string, 出: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) 文件们(p, 出);
    else if (/\.tsx?$/.test(n)) 出.push(p);
  }
  return 出;
}
/** 取调用括号里的整段（括号配平，字符串里的括号忽略不计的简化做法：够这个守卫用） */
function 括号内(s: string, 起: number): string {
  let 深 = 0;
  for (let i = 起; i < s.length; i++) {
    if (s[i] === "(") 深++;
    else if (s[i] === ")" && --深 === 0) return s.slice(起, i + 1);
  }
  return s.slice(起);
}
export function 找嵌套写(源: string): string[] {
  const 中: string[] = [];
  for (const m of 源.matchAll(调用)) {
    const 体 = 括号内(源, m.index! + m[0].length - 1);
    if (嵌套.test(体)) 中.push(m[0]);
  }
  return 中;
}

describe("公海五张表不许嵌套写", () => {
  it("扫描器认得出嵌套写（自检）", () => {
    expect(找嵌套写("await prisma.customer.create({ data: { name: 'a', ownerLogs: { create: { x: 1 } } } })")).toHaveLength(1);
    expect(找嵌套写("await prisma.customer.update({ where: { id }, data: { name: 'a' } })")).toHaveLength(0);
  });
  it("src 里 0 处", () => {
    const 中: string[] = [];
    for (const f of 文件们(join(process.cwd(), "src"))) {
      const 源 = readFileSync(f, "utf8");
      if (!/customer|project/i.test(源)) continue;
      for (const h of 找嵌套写(源)) 中.push(`${f.replace(process.cwd() + "/", "")}: ${h}`);
    }
    expect(中).toEqual([]);
  });
});
