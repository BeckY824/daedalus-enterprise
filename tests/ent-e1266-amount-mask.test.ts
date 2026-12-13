/**
 * E-1266（1213A-B6）项目金额遮盖判定：纯函数，不碰库。
 * ① 市场管理看直属下级建的项目：已由别人负责的遮，下级自己还负责的照常；
 * ② 公海里的项目：市场管理、渠道运营遮；下级建的进了公海也遮；销售、销售管理、总管理、管理员不变；兼了这些角色的不遮。
 * 另钉各入口都接了同一处判断（读源码），防止哪处漏接。
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织, type 组织 } from "@/lib/enterprise/org-core";
import { 项目金额遮, 金额遮角色, 遮金额的下级们 } from "@/lib/project/amount-mask";

type 行 = { id: string; bizRole: string; managerId?: string | null; dottedManagerId?: string | null };
const 组织of = (们: 行[]): 组织 => 建组织(
  们.map((m) => ({ id: m.id, role: "SALES", active: true })),
  们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: null, managerId: m.managerId ?? null, dottedManagerId: m.dottedManagerId ?? null, noSettings: false })),
  [],
);
const org = 组织of([
  { id: "mm", bizRole: "marketing_mgr" },
  { id: "mm2", bizRole: "marketing_mgr" },
  { id: "sub", bizRole: "market", managerId: "mm" },
  { id: "sub2", bizRole: "market", managerId: "sub" },
  { id: "dot", bizRole: "market", dottedManagerId: "mm" },
  { id: "dot2", bizRole: "market", managerId: "dot" },
  { id: "chan", bizRole: "channel_ops" },
  { id: "sale", bizRole: "sales" },
  { id: "smgr", bizRole: "sales_mgr" },
  { id: "dir", bizRole: "director" },
  { id: "adm", bizRole: "admin" },
  { id: "mmsale", bizRole: "marketing_mgr,sales" },
  { id: "chansale", bizRole: "channel_ops,sales_mgr" },
]);
const 现 = (id: string) => ({ id });
const 海 = new Date(0); // 只看有没有值，不依赖真实今天
const 非公海 = (负责: string, 创: string, 加入: string[] = []) => ({ ownerId: 负责, creatorId: 创, pooledAt: null, 已加入: 加入 });
const 公海项目 = (创: string) => ({ ownerId: "", creatorId: 创, pooledAt: 海 });

beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("① 市场管理看直属下级建的项目", () => {
  it("下级建、别人（销售）负责：金额遮", () => {
    expect(项目金额遮(现("mm"), org, 非公海("sale", "sub"))).toBe(true);
  });
  it("下级建、下级自己还负责：照常", () => {
    expect(项目金额遮(现("mm"), org, 非公海("sub", "sub"))).toBe(false);
  });
  it("别人（非直属上级）建的、别人负责：不是这条，不遮（照现有可见范围，本来就看不到）", () => {
    expect(项目金额遮(现("mm2"), org, 非公海("sale", "sub"))).toBe(false);
  });
  it("自己是负责人 / 项目组员：照常", () => {
    expect(项目金额遮(现("mm"), org, 非公海("mm", "sub"))).toBe(false);
    expect(项目金额遮(现("mm"), org, 非公海("sale", "sub", ["mm"]))).toBe(false);
  });
});

describe("①b 看的范围放大到逐级含虚线，遮金额跟着放大（E-1226 第二步，只多遮不多露）", () => {
  it.each(["sub2", "dot", "dot2"])("%s（隔级 / 虚线 / 虚线的下属）建、别人负责：遮", (创) => {
    expect(项目金额遮(现("mm"), org, 非公海("sale", 创))).toBe(true);
  });
  it.each(["sub2", "dot", "dot2"])("%s 建、自己负责 / 我负责 / 我是组员：照常", (创) => {
    expect(项目金额遮(现("mm"), org, 非公海(创, 创))).toBe(false);
    expect(项目金额遮(现("mm"), org, 非公海("mm", 创))).toBe(false);
    expect(项目金额遮(现("mm"), org, 非公海("sale", 创, ["mm"]))).toBe(false);
  });
  it("遮金额的下级们 ⊇ 直属下级 + 隔级 + 虚线；不含别的市场管理的下级", () => {
    const 名单 = 遮金额的下级们(org, "mm");
    for (const x of ["sub", "sub2", "dot", "dot2"]) expect(名单.has(x), x).toBe(true);
    expect(名单.has("mm")).toBe(false);
    expect(遮金额的下级们(org, "mm2").size).toBe(0);
  });
});

describe("② 公海里的项目", () => {
  it.each(["mm", "chan"])("%s：公海项目遮（下级建的进公海也遮）", (人) => {
    expect(项目金额遮(现(人), org, 公海项目("sale"))).toBe(true);
    expect(项目金额遮(现(人), org, 公海项目("sub"))).toBe(true);
  });
  it.each(["sale", "smgr", "dir", "adm"])("%s：销售、销售管理、总管理、管理员不变", (人) => {
    expect(项目金额遮(现(人), org, 公海项目("sub"))).toBe(false);
    expect(项目金额遮(现(人), org, 非公海("sale", "sub"))).toBe(false);
  });
  it.each(["mmsale", "chansale"])("%s 兼了销售 / 销售管理：取并集，不遮", (人) => {
    expect(项目金额遮(现(人), org, 公海项目("sub"))).toBe(false);
  });
  it("渠道运营看别人负责的非公海项目：不属于这两条，不遮", () => {
    expect(项目金额遮(现("chan"), org, 非公海("sale", "sub"))).toBe(false);
  });
  it("没组织（读不到）：不遮（无角色可判；调用方本来就拒读）", () => {
    expect(金额遮角色(null, "mm")).toBeNull();
  });
});

describe("各入口接了同一处判断（读源码）", () => {
  const 读 = (p: string) => readFileSync(p, "utf8");
  it("详情、列表、客户页、历史变更、首页 AI、复盘卡、报表签约额都引 amount-mask", () => {
    for (const p of [
      "src/app/(app)/projects/[id]/load.ts",
      "src/lib/project/list.ts",
      "src/app/(app)/customers/[id]/page.tsx",
      "src/app/(app)/customers/[id]/history-data.ts",
      "src/lib/agent/tools.ts",
      "src/lib/project/review-card.ts",
      "src/lib/report-run.ts",
    ]) expect(读(p), p).toContain("amount-mask");
  });
  it("列表界面金额格、看板卡片、aria 都认 金额遮", () => {
    const v = 读("src/app/(app)/projects/ProjectsView.tsx");
    expect((v.match(/r\.金额遮/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
