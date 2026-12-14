/**
 * 1213A-small4 第 1 条：条线总管理转「本线、但不是自己下属」的客户 / 项目——真库 + 真 action，四处入口各走一遍。
 * 口径：条线总管理本线内能转让（P-转-01 ③）；别线的、别线虚线下属的照旧拦。
 *   - 客户页转让 / 列表批量转让：同一个 assignSalesOwner；
 *   - 项目页转让：改项目 换负责人；
 *   - 行内改负责人：patchCustomer（企业版换人一律走转让框，但提示要对：能转的人不能被说成「虚线下属只读」）。
 * 没有日期相关逻辑，不依赖真实今天。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 当前 = vi.hoisted(() => ({ 我: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 判完权限、真写库之前 assignSalesOwner 会调一次 钉住老签约：借它在这个缝里插一手（模拟别人刚把客户转走）
const 缝 = vi.hoisted(() => ({ 插: null as null | (() => Promise<void>), 改项目插: null as null | (() => Promise<void>) }));
vi.mock("@/lib/contract-owner", async (原) => {
  const m = await 原<typeof import("@/lib/contract-owner")>();
  return { ...m, 钉住老签约: async () => { const f = 缝.插; 缝.插 = null; if (f) await f(); return m.钉住老签约(); } };
});

// 改项目：预读之后、事务之前会查一次「接手人冷却」（项目冷却问题）——借它在这个缝里插一手（模拟别人刚把项目换了负责人）
vi.mock("@/lib/enterprise/return-cooldown-db", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/return-cooldown-db")>();
  return { ...m, 项目冷却问题: async (...a: Parameters<typeof m.项目冷却问题>) => { const f = 缝.改项目插; 缝.改项目插 = null; if (f) await f(); return m.项目冷却问题(...a); } };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 改项目 } from "@/lib/project/db";
import { 存本人接收, 不接收话 } from "@/lib/enterprise/receive-self";
import fs from "node:fs";
import path from "node:path";

const ID = { 总: "ld-dir", 下属: "ld-sub", 同线: "ld-peer", 接手: "ld-recv", 外虚: "ld-outv", 外无关: "ld-outn" } as const;
const 客户号 = { 下属: "ld-c-sub", 同线: "ld-c-peer", 外虚: "ld-c-outv", 外无关: "ld-c-outn" } as const;
const 项目号 = { 同线: "ld-p-peer", 外虚: "ld-p-outv", 外无关: "ld-p-outn" } as const;

const 造人 = async (id: string, role: string, bizRole: string, 额外: Record<string, unknown>) => {
  await prisma.user.create({ data: { id, email: `${id}@x`, name: id, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole, ...额外 } });
};
const 谁 = (id: string, role = "SALES") => ({ id, name: id, email: `${id}@x`, role, title: "", avatar: null });
const 以条线总 = <T,>(fn: () => Promise<T>): Promise<T> => { 当前.我 = 谁(ID.总, "ADMIN"); return 以谁的身份(ID.总, fn); };
const 负责人of = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { salesOwnerId: true } })).salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true); // 线上开着：按组织范围看 / 写，本线非下属的客户才会落进「只读」名单（不开这条，限定层不拦、用例白过）
  invalidateSettingsCache();
  await 造人(ID.总, "ADMIN", "director", { line: "内贸" });
  await 造人(ID.下属, "SALES", "sales", { line: "内贸", managerId: ID.总 });
  await 造人(ID.同线, "SALES", "sales", { line: "内贸" });
  await 造人(ID.接手, "SALES", "sales", { line: "内贸" });
  await 造人(ID.外虚, "SALES", "sales_mgr", { line: "外贸", dottedManagerId: ID.总 });
  await 造人(ID.外无关, "SALES", "sales", { line: "外贸" });
  for (const [k, 负责] of [["下属", ID.下属], ["同线", ID.同线], ["外虚", ID.外虚], ["外无关", ID.外无关]] as const) {
    await prisma.customer.create({ data: { id: 客户号[k], name: `线客户${k}`, phone: "", salesOwnerId: 负责, bizLine: k.startsWith("外") ? "外贸" : "内贸" } });
  }
  for (const [k, 负责] of [["同线", ID.同线], ["外虚", ID.外虚], ["外无关", ID.外无关]] as const) {
    await prisma.project.create({ data: { id: 项目号[k], name: `线项目${k}`, customerId: 客户号[k], ownerId: 负责, creatorId: 负责, phase: "需求确认" } });
  }
});
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe("条线总管理转本线、非下属的客户 / 项目", () => {
  it("客户页 / 列表批量（assignSalesOwner）：本线同事名下的客户能转；对照：实线下属照旧能转", async () => {
    const r1 = await 以条线总(() => assignSalesOwner([客户号.下属], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(r1, "实线下属").toMatchObject({ ok: true });
    expect(await 负责人of(客户号.下属)).toBe(ID.接手);
    const r2 = await 以条线总(() => assignSalesOwner([客户号.同线], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(r2, "本线非下属").toMatchObject({ ok: true });
    expect(await 负责人of(客户号.同线)).toBe(ID.接手);
  });

  it("批量里混着本线非下属 + 实线下属：一起转成", async () => {
    const r = await 以条线总(() => assignSalesOwner([客户号.下属, 客户号.同线], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { salesOwnerId: ID.接手 } })).toBe(2);
  });

  it("别线的 / 别线虚线下属名下的客户照旧拦、一位没动（含混在本线客户里整批拒）", async () => {
    for (const c of [客户号.外无关, 客户号.外虚]) {
      const r = await 以条线总(() => assignSalesOwner([c], ID.接手, null, undefined, { 说明: "测试原因" }));
      expect(r.ok, c).toBe(false);
      expect(await 负责人of(c)).not.toBe(ID.接手);
    }
    const 混 = await 以条线总(() => assignSalesOwner([客户号.同线, 客户号.外虚], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(混.ok).toBe(false);
    expect(await 负责人of(客户号.同线)).toBe(ID.同线);
  });

  it("项目页转让（改项目 换负责人）：本线同事的项目能转；别线的照旧拦", async () => {
    const 好 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { ownerId: ID.接手 }));
    expect(好).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目号.同线 } })).ownerId).toBe(ID.接手);
    for (const p of [项目号.外无关, 项目号.外虚]) {
      const 拦 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), p, { ownerId: ID.接手 }));
      expect(拦.ok, p).toBe(false);
    }
  });

  it("行内改负责人（patchCustomer）：企业版换人一律走转让框，但本线同事名下的不能说成「只读」，要说「请用转让」；别线的照旧拦", async () => {
    const 本线 = await 以条线总(() => patchCustomer(客户号.同线, "salesOwnerId", ID.接手));
    expect(本线.ok).toBe(false);
    if (!本线.ok) expect(本线.error).toContain("请用「转让」");
    expect(await 负责人of(客户号.同线)).toBe(ID.同线);
    const 别线 = await 以条线总(() => patchCustomer(客户号.外虚, "salesOwnerId", ID.接手));
    expect(别线.ok).toBe(false);
    if (!别线.ok) expect(别线.error).not.toContain("请用「转让」");
  });
});

describe("1213A-small4 审后修 1：条线总管理改项目只在「本线、非公海、真换人」时放开限定，公海回避不被一并放掉", () => {
  /** 条线总管理自己放回公海的项目：负责人清空、进公海时刻 = 现在，历史负责人记他自己（回避期内） */
  const 基 = 1_000_000_000_000; // 注入的固定时刻（只定「现在」，回避期按它算）
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基); });
  afterEach(() => { vi.useRealTimers(); });
  const 放回公海的 = async (id: string) => {
    await prisma.project.create({ data: { id, name: "放回的项目", customerId: 客户号.同线, ownerId: "", creatorId: ID.同线, phase: "需求确认", bizLine: "内贸", pooledAt: new Date(基), poolPrevOwnerId: ID.总 } });
  };
  const 现负责人 = async (p: string) => (await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId;

  it("自己放回公海的项目，改项目转给自己 / 转给本线同事：都被拦、没写库", async () => {
    await 放回公海的("ld-p-pool");
    for (const 给 of [ID.总, ID.同线, ID.接手]) {
      const r = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), "ld-p-pool", { ownerId: 给 }));
      expect(r.ok, `转给 ${给}`).toBe(false);
    }
    const p = await prisma.project.findUniqueOrThrow({ where: { id: "ld-p-pool" } });
    expect(p.ownerId).toBe("");
    expect(p.pooledAt).not.toBeNull();
  });

  it("只改别的字段（不换负责人）：不放开，本线非下属的项目照旧改不了", async () => {
    const r = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { name: "想改的名" }));
    expect(r.ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目号.同线 } })).name).toBe("线项目同线");
    const 带名 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { name: "想改的名", ownerId: ID.接手 }));
    expect(带名.ok).toBe(false);
    expect(await 现负责人(项目号.同线)).toBe(ID.同线);
  });

  it("负责人没变（传的就是现负责人）：不算真换人，不放开", async () => {
    const r = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { ownerId: ID.同线, name: "想改的名" }));
    expect(r.ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目号.同线 } })).name).toBe("线项目同线");
  });

  it("放开的条件写在 改项目 里：先看全部读一眼，真换人、不在公海、现负责人在转让人们里、能转让项目 四条同时满足才放开，事务里再核一次没被动过", () => {
    const 源 = fs.readFileSync(path.join(__dirname, "../src/lib/project/db.ts"), "utf8");
    expect(源).toContain("转让人们.includes(");
    expect(源).not.toContain("const 不加限定 = !!org && !!条线的线(org, me.id) ? 看全部");
  });
});

describe("1213A-small9：改项目 的顺序与事务内再核", () => {
  it("事务内再核：判权限之后、写库之前项目被别人换了负责人——整个不改，提示刷新（放开限定那条路）", async () => {
    缝.改项目插 = async () => { await raw.project.update({ where: { id: 项目号.同线 }, data: { ownerId: ID.外无关 } }); };
    try {
      const r = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { ownerId: ID.接手 }));
      expect(缝.改项目插, "缝里的那一手执行过（执行后清空）").toBeNull();
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("刷新");
      expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目号.同线 } })).ownerId).toBe(ID.外无关);
    } finally { 缝.改项目插 = null; }
  });

  it("接手人的接收开关关着：能转的项目照旧报「不接收」；没资格转的（别线项目）先是「不在了」，不透出接手人的状态", async () => {
    await 存本人接收(ID.接手, { 接收: false });
    const 能转 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { ownerId: ID.接手 }));
    expect(能转).toMatchObject({ ok: false, error: 不接收话("关了", ID.接手) });
    const 不能转 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.外无关, { ownerId: ID.接手 }));
    expect(不能转.ok).toBe(false);
    if (!不能转.ok) expect(不能转.error).not.toContain("不接收");
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目号.外无关 } })).ownerId).toBe(ID.外无关);
  });

  it("源码顺序：接手人回收 / 冷却检查带 能转让项目 门槛；事务里跨线检查在「只能转让负责人」权限判断之后", () => {
    const 源 = fs.readFileSync(path.join(__dirname, "../src/lib/project/db.ts"), "utf8");
    expect(源).toContain("现负责人 !== patch.ownerId && 能转让项目(me, 预读!, org)");
    const 权限 = 源.indexOf("只能转让负责人，项目内容只有负责人能改");
    const 跨线 = 源.indexOf("const 跨线 = await 项目跨线问题(好.ownerId, [p.id], tx, org");
    expect(权限).toBeGreaterThan(0);
    expect(跨线).toBeGreaterThan(权限);
  });
});

describe("1213A-small4 审后修 2：接待分配写在事务里再核一次负责人没变；混批只放开本线非下属那几位", () => {
  it("判权限之后、写库之前客户被别人转走：整批拒，提示刷新重来，谁都没动", async () => {
    缝.插 = async () => { await raw.customer.update({ where: { id: 客户号.同线 }, data: { salesOwnerId: ID.外无关 } }); };
    try {
      const r = await 以条线总(() => assignSalesOwner([客户号.下属, 客户号.同线], ID.接手, null, undefined, { 说明: "测试原因" }));
      expect(缝.插, "缝里的那一手执行过（执行后清空）").toBeNull();
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("刷新");
      expect(await 负责人of(客户号.下属)).toBe(ID.下属);
      expect(await 负责人of(客户号.同线)).toBe(ID.外无关);
    } finally { 缝.插 = null; }
  });

  it("写库那段不再整个套看全部：只有放行的那几位走看全部", () => {
    const 源 = fs.readFileSync(path.join(__dirname, "../src/app/(app)/customers/actions.ts"), "utf8");
    expect(源).not.toContain("await 看全部(() => 接待分配写(");
    expect(源).toContain("没被别人转走");
  });
});
