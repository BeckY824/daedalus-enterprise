/**
 * E-1266（1213A-B6）项目金额遮盖判定：纯函数，不碰库。
 * ① 市场管理看直属下级建的项目：已由别人负责的遮，下级自己还负责的照常；
 * ② 公海里的项目：市场管理、渠道运营遮；下级建的进了公海也遮；销售、销售管理、总管理、管理员不变；兼了这些角色的不遮。
 * 另钉各入口都接了同一处判断（读源码），防止哪处漏接。
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织, type 组织 } from "@/lib/project-core/org-core";
import { 项目金额遮, 金额遮角色, 遮金额的下级们 } from "@/lib/project/amount-mask";
import { 停用可看集 } from "@/lib/enterprise/offboard-scope";
import type { 接任行 } from "@/lib/project-core/post-handover-core";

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

describe("①c 隔级 / 虚线下级停用后，他建的、别人负责的仍遮（T-0753；只放大遮，不放大看）", () => {
  type 停行 = 行 & { 停?: boolean; line?: string };
  const 建 = (们: 停行[], 接任?: 接任行[]): 组织 => 建组织(
    们.map((m) => ({ id: m.id, role: "SALES", active: !m.停 })),
    们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: m.line ?? null, managerId: m.managerId ?? null, dottedManagerId: m.dottedManagerId ?? null, noSettings: false })),
    [], 接任,
  );
  const A: 停行 = { id: "A", bizRole: "marketing_mgr" };
  const B: 停行 = { id: "B", bizRole: "market", managerId: "A" };
  const C: 停行 = { id: "C", bizRole: "market", managerId: "B" };
  const 另: 停行[] = [{ id: "sale", bizRole: "sales" }, { id: "别管", bizRole: "marketing_mgr" }, { id: "别下", bizRole: "market", managerId: "别管", 停: true }];
  const 停 = (m: 停行): 停行 => ({ ...m, 停: true });
  const 遮 = (o: 组织, 创: string, 负责 = "sale", 我 = "A", 加入: string[] = []) => 项目金额遮(现(我), o, 非公海(负责, 创, 加入));

  it("A→B→C，C 停用：停用前后都遮；看的范围（停用可看集）不变", () => {
    expect(遮(建([A, B, C, ...另]), "C"), "停用前").toBe(true);
    const 后 = 建([A, B, 停(C), ...另]);
    expect(遮(后, "C"), "停用后，负责人是别人").toBe(true);
    expect(遮(后, "C", "B"), "停用后，负责人是我圈内的 B").toBe(true);
    expect([...停用可看集(后, "A")], "看的口径仍只认直属一级").toEqual([]);
  });
  it("B、C 都停用：两位建的都遮；再往下多一级也遮", () => {
    const 后 = 建([A, 停(B), 停(C), { id: "D", bizRole: "market", managerId: "C", 停: true }, ...另]);
    for (const x of ["B", "C", "D"]) expect(遮(后, x), x).toBe(true);
  });
  it("停用者曾是我的虚线下属、虚线下属的下属、我下级的虚线下属：都遮", () => {
    const 后 = 建([A, B, { id: "虚", bizRole: "market", dottedManagerId: "A", managerId: "别管", 停: true }, { id: "虚下", bizRole: "market", managerId: "虚", 停: true }, { id: "B虚", bizRole: "market", dottedManagerId: "B", 停: true }, ...另]);
    for (const x of ["虚", "虚下", "B虚"]) expect(遮(后, x), x).toBe(true);
    expect(停用可看集(后, "A").has("虚"), "虚线停用下属不进看的范围").toBe(false);
  });
  it("停用者停用前兼了销售：照样遮（只看我的角色，不看建的人的角色）", () => {
    expect(遮(建([A, B, { ...停(C), bizRole: "market,sales" }, ...另]), "C")).toBe(true);
  });
  it("我兼了销售 / 销售管理 / 总管理：不遮（取并集，同原规则）", () => {
    for (const r of ["sales", "sales_mgr", "director"]) expect(遮(建([{ ...A, bizRole: `marketing_mgr,${r}` }, B, 停(C), ...另]), "C"), r).toBe(false);
  });
  it("接任者：快照里的停用人 B 的停用下属 C 也遮；没接任的市场管理不受影响", () => {
    const 后 = 建([停(A), { id: "A2", bizRole: "marketing_mgr" }, 停(B), 停(C), ...另], [{ fromUserId: "A", toUserId: "A2", snapshot: JSON.stringify(["B"]) }]);
    expect(遮(后, "B", "sale", "A2")).toBe(true);
    expect(遮(后, "C", "sale", "A2")).toBe(true);
    expect(停用可看集(后, "A2").has("C"), "看的范围不跟着放大").toBe(false);
    expect(遮(后, "C", "sale", "别管")).toBe(false);
  });
  it("不多遮：别的市场管理的停用下级、我负责的、我是组员的、停用者自己还挂着负责的", () => {
    const 后 = 建([A, B, 停(C), ...另]);
    expect(遮(后, "别下")).toBe(false);
    expect(遮(后, "C", "A")).toBe(false);
    expect(遮(后, "C", "sale", "A", ["A"])).toBe(false);
    expect(遮(后, "C", "C")).toBe(false);
  });
  it("上级互指成环也算得完，环外的人不进名单", () => {
    const 后 = 建([A, B, { id: "环1", bizRole: "market", managerId: "环2", 停: true }, { id: "环2", bizRole: "market", managerId: "环1", 停: true }, ...另]);
    expect(遮(后, "环1")).toBe(false);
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
  it("详情、列表、历史变更、首页 AI、复盘卡、报表签约额都引 amount-mask", () => {
    for (const p of [
      "src/app/(app)/projects/[id]/load.ts",
      "src/lib/project/list.ts",
      "src/app/(app)/customers/[id]/history-data.ts",
      "src/lib/agent/tools.ts",
      "src/packs/board/lib/review-card.ts",
      "src/lib/agent/report-run.ts",
    ]) expect(读(p), p).toContain("amount-mask");
  });
  it("客户页：遮罩在同目录 tab-money.ts 里算，page.tsx 把 能看钱的页签ids 交给 清看不到项目的金额", () => {
    const 算 = 读("src/app/(app)/customers/[id]/tab-money.ts");
    expect(算).toMatch(/import \{[^}]*金额遮的项目ids[^}]*\} from "@\/lib\/project\/amount-mask"/);
    expect(算).toMatch(/await 金额遮的项目ids\(me, ids\)/);
    const 页 = 读("src/app/(app)/customers/[id]/page.tsx");
    expect(页).toMatch(/import \{[^}]*能看钱的页签ids[^}]*\} from "\.\/tab-money"/);
    expect(页).toMatch(/项目们=\{清看不到项目的金额\(项目们, await 计\("能看钱页签", 能看钱的页签ids\(me, /);
  });
  it("列表界面金额格、看板卡片、aria 都认 金额遮", () => {
    const v = 读("src/app/(app)/projects/ProjectsView.tsx");
    expect((v.match(/r\.金额遮/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
