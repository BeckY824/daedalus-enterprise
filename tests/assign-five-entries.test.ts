/**
 * T-0710：入口全表守卫（源码扫描）。每个写客户 Customer.assignWay 的口都得过 assign-five 的闸，新增入口漏接会红。
 * 项目 Project.assignMode 的写入口值都来自字典序号（是分配方式序号 → 分配方式叫法）或 五种分配方式 常量，不在这里扫。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const 读 = (p: string) => readFileSync(path.resolve(__dirname, "..", p), "utf8");

describe("客户分配方式的写入口都接了五值闸", () => {
  const actions = 读("src/app/(app)/customers/actions.ts");
  it("编辑页 / 保存（规整企业资料）与行内改都走 核分配方式落值，不再直接拿「可选项(assign)」比", () => {
    expect((actions.match(/核分配方式落值\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(actions).not.toMatch(/可选项\(\s*(字典|"assign")\s*\)\)\.includes\(v\)[^\n]*分配方式/);
    expect(actions).not.toContain('(await 可选项("assign")).includes(v)');
  });
  it("导入认值用五值可选名（不用整本 assign 字典的可选项）", () => {
    const 报 = 读("src/lib/enterprise-import/report.ts");
    expect(报).not.toContain('分配方式: await 可选项("assign")');
    expect(报).toContain("分配方式五值名");
  });
  it("页面下拉用五值（不列字典里多出来的第六项）", () => {
    for (const f of ["src/app/(app)/customers/page.tsx", "src/app/(app)/customers/[id]/page.tsx"]) expect(读(f), f).not.toContain('页面可选项("assign")');
  });
  it("系统推导写客户值（重算客户分配）落值前过五值", () => {
    expect(读("src/lib/enterprise/assign-write.ts")).toContain("是五值");
  });
});
