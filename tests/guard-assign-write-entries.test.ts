/**
 * 守门：每个建项目 / 改项目分配方式的入口都接了 项目变了 / 重算客户分配；读 assignWay 的文件清单。
 * 原在 ent-assign-write.test.ts 末尾；1214A-10 拆出来不连库，进 hooks/static-guards.txt 整档。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { 源文件们, 找写处 } from "./helpers/source-scan";

describe("守门：入口都调了 项目变了 / 重算客户分配", () => {
  const 文件们 = 源文件们();
  const 读 = (后缀: string) => fs.readFileSync(文件们.find((f) => f.endsWith(后缀))!, "utf8");

  it("建档向导（lib/project/wizard.ts 前端也引，不能直接 import 服务端）由调用方在 向导 之后调", () => {
    expect(读("app/(app)/projects/actions.ts")).toMatch(/await 向导\(tx, customerId\);\s*\n\s*await 项目变了\(tx, \[customerId\]\)/);
  });

  it("每一处 Project create 所在文件都调了 项目变了（导入撤回恢复的建回项目除外）", () => {
    const 写处 = 找写处(文件们, /\.project\.(create|createMany|upsert)\(/g).filter((w) => !(w.文件 === "lib/enterprise-import/project-target.ts" && w.函数 === "建回项目") && w.文件 !== "lib/project/wizard.ts");
    const 坏 = 写处.filter((w) => !/项目变了\(/.test(fs.readFileSync(文件们.find((f) => f.endsWith(w.文件))!, "utf8"))).map((w) => `${w.位置}（${w.函数}）`);
    expect(坏).toEqual([]);
  });

  it("改项目分配方式的几处都接了（分配线索 / 公海领旧项目 / 撤销自动分配 / 落新客户分配）", () => {
    expect(读("leads/assign-actions.ts")).toMatch(/改方式\) await 项目变了\(/);
    expect(读("customers/pool-actions.ts")).toMatch(/assignMode: a\.way \} \}\);\s*\n\s*await 项目变了\(/);
    expect(读("enterprise/auto-assign-undo.ts")).toMatch(/还了\.count\) await 项目变了\(/);
    expect(读("project/new-cust-assign.ts")).toMatch(/await 项目变了\(tx, \[x\.customerId\]\)/);
  });

  it("市场转销售不再一律补指定分配；撤销用 还原客户分配；导入一趟用 收集后重算；合并不取较早值", () => {
    const m = 读("enterprise/market-transfer.ts");
    expect(m).not.toMatch(/补客户分配\(/);
    expect(m).toMatch(/重算客户分配\(tx, \[customerId\]\)/);
    expect(m).toMatch(/还原客户分配\(tx, 带过来\.补分配/);
    expect(读("enterprise-import/apply.ts")).toMatch(/收集后重算\(tx, async \(\) => \{ for \(const w of 段\)/);
    const g = 读("enterprise/customer-merge.ts");
    expect(g).toMatch(/delete 要改\.客户分配/);
    expect(g).toMatch(/合并后客户分配\(tx, A\)/);
  });

  it("不改的入口还是原样：销售自己建档记个人自持（E-1230 六.4）、公海捞取照写、页面人工改照锁", () => {
    expect(读("customers/actions.ts")).toMatch(/if \(记自持\) await 补客户分配\(tx, created\.id, 客户分配序号\.个人自持\)/);
    expect(读("customers/pool-actions.ts")).toMatch(/await 写公海捞取\(tx, id\)/);
    expect(读("customers/actions.ts")).toMatch(/人工改分配方式的锁\(/);
  });

  it("读客户分配方式的地方只有这些文件（都读 Customer.assignWay 这一格）；新增读处要先过这里", () => {
    const 读处 = 文件们.filter((f) => /\bassignWay\b/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(path.join(__dirname, "..", "src"), f).split(path.sep).join("/")).sort();
    expect(读处).toEqual([
      "app/(app)/customers/CustomerForm.tsx", "app/(app)/customers/CustomersView.tsx", "app/(app)/customers/[id]/RecordView.tsx", "app/(app)/customers/[id]/page.tsx",
      "app/(app)/customers/actions.ts", "app/(app)/customers/query.ts", "app/(app)/projects/new/ProjectWizard.tsx", "lib/agent/query.ts", "lib/concurrency.ts",
      "lib/enterprise-import/apply.ts", "lib/enterprise-import/clean.ts", "lib/enterprise-import/mapping.ts", "lib/enterprise-import/revert.ts", "lib/enterprise-import/types.ts",
      "lib/enterprise/assign-derive.ts", "lib/enterprise/assign-lock.ts", "lib/enterprise/assign-write.ts", "lib/enterprise/customer-assign-way.ts", "lib/enterprise/customer-merge.ts",
      "lib/enterprise/dict-kinds.ts", "lib/enterprise/dict.ts", "lib/project/db.ts", "lib/project/new-cust-assign.ts", "lib/project/required-fill.ts", "lib/project/required.ts",
      "lib/team-scope.ts", // 兼教练建项目那笔事务放行「按项目重算」这一格，只认字段名、不读值
    ]);
  });
});
