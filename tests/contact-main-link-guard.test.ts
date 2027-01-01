/**
 * T-0445：联系人主客户的挂靠行（ContactCustomer）不能漏写。
 * 守卫：src 下每个会新建联系人的入口（任意变量名的 contact.create / createMany / upsert，建客户时嵌套的 contacts: { create… }，单行多行都认），
 * 在同一个函数里（往后至多 80 行，不跨函数）必须有 记主客户挂靠(…)、contactCustomer 的 create / upsert / createMany 或嵌套 customerLinks 写入。新增入口漏写会红；认不准的写法进文件里的登记名单。
 * 改联系人主客户的入口（contact.update 里 customerId）见文末登记：各自说明挂靠行怎么跟着走。
 * 不连库，不依赖日期。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..", "src");
function 全部源码(dir: string, out: string[] = []): string[] {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) { if (n !== "generated") 全部源码(p, out); }
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}
/** 新建联系人的写法：任意变量名的 contact.create / createMany / createManyAndReturn / upsert，以及建客户时嵌套的 contacts: { create… }（单行、多行都认） */
const 直接新建 = /\b\w+\.contact\.(?:create|createMany|createManyAndReturn|upsert)\(/;
const 写了 = /记主客户挂靠\(|建回挂靠\(|\bcontactCustomer\.(?:create|upsert|createMany|createManyAndReturn)\(|\bcustomerLinks:\s*\{\s*(?:create|createMany|upsert)\b/;
/** 登记名单：认不准的写法（路径:行内关键字 → 为什么不用在这里写挂靠行）。没有就不登记 */
const 登记: Record<string, string> = {};

const 注释行 = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l);
/** 第 i 行所在的顶层函数 / 声明的收尾行（下一条 col 0 的 `}`；找不到就到文件尾）：窗口限在同一个函数里，不跨到下一个函数 */
function 函数收尾(行们: string[], i: number): number {
  for (let k = i + 1; k < 行们.length; k++) if (/^\}/.test(行们[k])) return k;
  return 行们.length - 1;
}
/** 回：漏写挂靠行的新建入口（行号从 1 起）和扫到的入口数 */
export function 查新建联系人(文: string, 文件名 = ""): { 数: number; 漏: number[] } {
  const 行们 = 文.split("\n");
  const 漏: number[] = [];
  let 数 = 0;
  行们.forEach((l, i) => {
    if (注释行(l)) return;
    let 是新建 = 直接新建.test(l);
    if (!是新建 && /\bcontacts:/.test(l)) {
      // 嵌套 contacts: 只有紧跟着 create / createMany / upsert 才算新建（其余是读：select / where / orderBy / include）
      const 近 = 行们.slice(i, i + 3).join(" ");
      是新建 = /\bcontacts:\s*(?:\[\s*)?\{?\s*(?:create|createMany|upsert)\b/.test(近);
    }
    if (!是新建) return;
    数++;
    if (Object.keys(登记).some((k) => k.startsWith(`${文件名}:`) && l.includes(k.slice(文件名.length + 1)))) return;
    const 窗 = 行们.slice(i, Math.min(函数收尾(行们, i), i + 80) + 1);
    if (!窗.some((x) => !注释行(x) && 写了.test(x))) 漏.push(i + 1);
  });
  return { 数, 漏 };
}

describe("新建联系人的入口都写了主客户挂靠行", () => {
  it("每个入口在同一个函数里（往后至多 80 行）有挂靠行写入", () => {
    const 漏: string[] = [];
    let 数 = 0;
    for (const f of 全部源码(根)) {
      const rel = path.relative(根, f).split(path.sep).join("/");
      if (/^lib\/agent\/tools\.ts$/.test(rel)) continue; // 读：嵌套 contacts 取数不是新建
      const r = 查新建联系人(fs.readFileSync(f, "utf8"), rel);
      数 += r.数;
      for (const n of r.漏) 漏.push(`${rel}:${n}`);
    }
    expect(数).toBeGreaterThanOrEqual(14); // 扫描没失灵
    expect(漏).toEqual([]);
  });

  it("探测器自测：单行嵌套 create、createMany、upsert、别的变量名都认；窗口不跨函数", () => {
    const 漏 = (代码: string) => 查新建联系人(代码).漏;
    expect(漏("async function f() {\n  await db.customer.create({ data: { contacts: { create: { name: 'x' } } } });\n}\n")).toEqual([2]);
    expect(漏("async function f() {\n  await trx.contact.createMany({ data: [] });\n}\n")).toEqual([2]);
    expect(漏("async function f() {\n  await t.contact.upsert({ where: {}, create: {}, update: {} });\n}\n")).toEqual([2]);
    expect(漏("async function f() {\n  await client.customer.create({ data: {\n    contacts: {\n      create: [{ name: 'x' }],\n    },\n  } });\n}\n")).toEqual([3]);
    expect(漏("async function f() {\n  await tx.contact.create({ data: {} });\n  await 记主客户挂靠(tx, id, c);\n}\n")).toEqual([]);
    expect(漏("async function f() {\n  await tx.contact.create({ data: {} });\n  await tx.contactCustomer.createMany({ data: [] });\n}\n")).toEqual([]);
    expect(漏("async function f() {\n  await tx.customer.create({ data: { contacts: { create: { name: 'x', customerLinks: { create: { customerId: 'c' } } } } } });\n}\n")).toEqual([]);
    // 下一个函数里写了挂靠行，不能算这个函数的
    expect(漏("async function f() {\n  await tx.contact.create({ data: {} });\n}\nasync function g() {\n  await 记主客户挂靠(tx, id, c);\n}\n")).toEqual([2]);
    // 读不算新建
    expect(漏("async function f() {\n  await prisma.customer.findMany({ select: { contacts: { select: { id: true } } } });\n}\n")).toEqual([]);
  });
});

/**
 * 改联系人主客户（contact.update 里写 customerId）的入口，挂靠行怎么跟着走：
 *  - switch-primary.ts 换主事务（换主客户调它）：同一处 upsert 新主客户的挂靠行
 *  - change-company.ts 换公司：写回同一个老客户 id，只为锁住这一行；真换主走 换主事务
 *  - customer-merge.ts 合并 / 撤销合并：挂靠行整批改指（改指(tx, "contactCustomer", …)）、撤销时按留的明细恢复
 */
describe("改联系人主客户的入口登记", () => {
  it("contact.update 里改 customerId 的只有登记过的这几处", () => {
    const 登记 = new Set(["lib/enterprise/switch-primary.ts", "lib/enterprise/customer-merge.ts", "lib/enterprise/change-company.ts"]);
    const 多: string[] = [];
    for (const f of 全部源码(根)) {
      const s = fs.readFileSync(f, "utf8");
      if (/\bcontact\.update(?:Many)?\([^\n]*data:\s*\{\s*customerId/.test(s) && !登记.has(path.relative(根, f).split(path.sep).join("/"))) 多.push(path.relative(根, f));
    }
    expect(多).toEqual([]);
  });
});
