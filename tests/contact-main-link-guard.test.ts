/**
 * T-0445：联系人主客户的挂靠行（ContactCustomer）不能漏写。
 * 守卫：src 下每个会新建联系人的入口（tx.contact.create / prisma.contact.create / 建客户时嵌套的 contacts: … create），
 * 往后 40 行内必须有 记主客户挂靠(…) 或自己直接写 contactCustomer 的 create / upsert / createMany。新增入口漏写会红。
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
const 新建 = /\b(?:tx|prisma|db)\.contact\.create\(|contacts:\s*[^\n]*\?\s*\{\s*$|contacts:\s*\{\s*$|contacts:\s*[^\s{:]+\s*$/;
const 写了 = /记主客户挂靠\(|contactCustomer\.(?:create|upsert|createMany|createManyAndReturn)\(/;

describe("新建联系人的入口都写了主客户挂靠行", () => {
  it("每个 contact.create 入口后 40 行内有挂靠行写入", () => {
    const 漏: string[] = [];
    let 数 = 0;
    for (const f of 全部源码(根)) {
      const 行们 = fs.readFileSync(f, "utf8").split("\n");
      行们.forEach((l, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(l) || !新建.test(l)) return;
        if (/agent\/tools\.ts$/.test(f)) return; // 读：嵌套 contacts 取数不是新建
        if (/^\s*contacts:/.test(l) && !行们.slice(i, i + 4).some((x) => /\bcreate\b/.test(x))) return; // 嵌套 contacts: 但不是 create（类型 / 读）
        数++;
        if (!行们.slice(i, i + 40).some((x) => 写了.test(x))) 漏.push(`${path.relative(根, f)}:${i + 1}`);
      });
    }
    expect(数).toBeGreaterThanOrEqual(14); // 扫描没失灵
    expect(漏).toEqual([]);
  });
});

/**
 * 改联系人主客户（contact.update 里写 customerId）的入口，挂靠行怎么跟着走：
 *  - contact-link-actions.ts：同一处 upsert 新主客户的挂靠行
 *  - customer-merge.ts 合并 / 撤销合并：挂靠行整批改指（改指(tx, "contactCustomer", …)）、撤销时按留的明细恢复
 */
describe("改联系人主客户的入口登记", () => {
  it("contact.update 里改 customerId 的只有登记过的这几处", () => {
    const 登记 = new Set(["app/(app)/customers/[id]/contact-link-actions.ts", "lib/enterprise/customer-merge.ts"]);
    const 多: string[] = [];
    for (const f of 全部源码(根)) {
      const s = fs.readFileSync(f, "utf8");
      if (/\bcontact\.update(?:Many)?\([^\n]*data:\s*\{\s*customerId/.test(s) && !登记.has(path.relative(根, f).split(path.sep).join("/"))) 多.push(path.relative(根, f));
    }
    expect(多).toEqual([]);
  });
});
