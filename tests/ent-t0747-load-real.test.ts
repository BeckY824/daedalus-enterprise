/**
 * [T-0747] 打开项目详情按真实页面渲染量查询条数：同一次打开里 react 的 cache() 生效，两次打开之间不留。
 * 8 种打开方式各量总条数和最长先后条数（查询先攒着，上一波都回来、又安静一会儿才一起放行，波数就是先后条数，不靠耗时），不许涨回去。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-rd", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
const 闸 = vi.hoisted(() => {
  const s = { 记: null as null | string[], 开: false, 波: 0, 队: [] as (() => void)[], 在跑: 0, 钟: undefined as ReturnType<typeof setTimeout> | undefined };
  const 放 = () => { s.钟 = undefined; if (!s.队.length) return; s.波++; for (const 走 of s.队.splice(0)) 走(); };
  // 有在跑的就多等（事务占着唯一连接时不能死等，半秒兜底放行）
  const 约 = () => { clearTimeout(s.钟); s.钟 = setTimeout(放, s.在跑 ? 500 : 30); };
  const 过 = async (发: () => Promise<unknown>) => {
    if (!s.开) return 发();
    await new Promise<void>((走) => { s.队.push(() => { s.在跑++; 走(); }); 约(); });
    try { return await 发(); } finally { s.在跑--; if (s.队.length) 约(); }
  };
  return { s, 过 };
});
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  type 请求 = (p: { model?: string }) => Promise<unknown>;
  class 套 extends m.PrismaClient {
    constructor(o?: ConstructorParameters<typeof m.PrismaClient>[0]) {
      super(o);
      const 自 = this as unknown as { _request: 请求 };
      const 原请求 = 自._request;
      自._request = function (this: unknown, p) { const q = p as { model?: string; action?: string; args?: unknown; clientMethod?: string }; 闸.s.记?.push(`${q.model ?? q.clientMethod} ${q.action} ${JSON.stringify(q.args, (_k, v) => typeof v === "bigint" ? String(v) : v)}`); return 闸.过(() => 原请求.call(this, p)); };
    }
  }
  return { ...m, PrismaClient: 套 };
});
const 渲染 = vi.hoisted(() => ({ 表: new Map<unknown, unknown>() }));
vi.mock("react", async (原) => {
  const m = await 原<typeof import("react")>();
  const cache = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
    let 格 = 渲染.表;
    for (const k of [fn, a.length, ...a]) { let 下 = 格.get(k) as Map<unknown, unknown> | undefined; if (!下) 格.set(k, (下 = new Map())); 格 = 下; }
    const 值 = Symbol.for("v");
    if (!格.has(值)) 格.set(值, fn(...a));
    return 格.get(值) as R;
  };
  return { ...m, default: { ...m, cache }, cache };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";

const 此刻 = new Date(1_700_020_000_000);
const 天前 = (n: number) => new Date(此刻.getTime() - n * 86_400_000);
afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect(); });

type 身份 = "财务" | "负责人" | "只读同事" | "公海项目";
const 人 = {} as Record<"负责人" | "财务" | "只读同事" | "路人", string>;
let 项目 = "", 公海项目 = "";


beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  开票列表财务.clear();
  for (const [名, 业] of [["负责人", "sales"], ["财务", "admin"], ["只读同事", "admin"], ["路人", "director"]] as const) {
    人[名] = (await prisma.user.create({ data: { email: `rd-${业}-${名}`, name: `编造${名}`, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 人[名], bizRole: 业 } });
  }
  开票列表财务.add(人.财务);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [人.财务]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("multi-contract", true);

  const 客户 = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13800000003", salesOwnerId: 人.负责人 } })).id;
  await prisma.contact.create({ data: { name: "编造联系人", customerId: 客户 } });
  const 建项目 = (name: string, 多: object) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 人.负责人, creatorId: 人.负责人, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY", createdAt: 天前(30), ...多 } }).then((p) => p.id);
  项目 = await 建项目("编造订单丙", {});
  公海项目 = await 建项目("编造公海项目", { phase: "商机", node: "方案报价", pooledAt: 天前(2) });
  for (const id of [项目, 公海项目]) {
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "编造沟通", content: "聊了交期", customerId: 客户, ownerId: 人.负责人, createdAt: 天前(3) } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: id, node: "生产备货" } });
    await prisma.projectNodeLog.create({ data: { projectId: id, userId: 人.负责人, toPhase: "订单", toNode: "生产备货", at: 天前(5) } });
    await prisma.entProjectContract.create({ data: { projectId: id, kind: "主合同", amount: 120000, currency: "CNY", createdAt: 天前(4) } });
  }
  await prisma.projectNodeLog.create({ data: { projectId: 公海项目, userId: 人.负责人, kind: "pool-release", toPhase: "商机", toNode: "方案报价", at: 天前(2) } });
});

// 公海和下属项目：普通销售、主管、销售管理各打开一遍。号码全是编造的，客户在公海时整份返回里不许有整号
const 号 = "13900000021";
type 看的人 = "普通销售" | "主管" | "销售管理";
type 哪个 = "本线公海" | "别线公海" | "下属项目";

const 员 = {} as Record<看的人, string>;
const 案 = {} as Record<哪个, string>;

const 打开 = async (id: string, 项: string) => {
  mocks.user = { ...mocks.user, id, name: id };
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  渲染.表 = new Map(); // 一次打开一份渲染记忆
  return 以谁的身份(id, () => 读项目详情(mocks.user as never, 项));
};
const 量 = async (id: string, 项: string) => {
  await 打开(id, 项); // 先打开一次，进程级的缓存热起来
  const 表: string[] = [];
  Object.assign(闸.s, { 记: 表, 开: true, 波: 0 });
  try { const 载 = await 打开(id, 项); return { 载, 总: 表.length, 波: 闸.s.波, 表 }; } finally { Object.assign(闸.s, { 记: null, 开: false }); }
};

// [打开方式, 总条数上限, 先后条数上限]：按实量写
const 本项目: [身份, number, number][] = [["财务", 71, 21], ["负责人", 89, 33], ["只读同事", 71, 21], ["公海项目", 71, 19]];
const 分线: [看的人, 哪个, number, number][] = [["普通销售", "本线公海", 93, 33], ["主管", "本线公海", 93, 33], ["销售管理", "本线公海", 93, 33], ["主管", "下属项目", 79, 28]];

describe("[T-0747] 打开项目详情的查询条数", () => {
  it.each(本项目)("%s 打开：总条数不超过 %i、先后不超过 %i", async (谁, 总上限, 波上限) => {
    const { 载, 总, 波 } = await 量(人[谁 === "公海项目" ? "路人" : 谁], 谁 === "公海项目" ? 公海项目 : 项目);
    expect(载.种).toBe("有");
    expect(波).toBeGreaterThan(0);
    expect(总).toBeLessThanOrEqual(总上限);
    expect(波).toBeLessThanOrEqual(波上限);
  }, 90_000);
});

describe("[T-0747] 公海项目、下属项目打开的查询条数", () => {
  beforeEach(async () => {
    await setSetting("enterprise.pool_by_line.on", true);
    for (const [名, 业] of [["主管", "sales"], ["普通销售", "sales"], ["销售管理", "sales_mgr"]] as const) {
      员[名] = (await prisma.user.create({ data: { email: `rd-pool-${业}-${员.主管 ?? "头"}-${Object.keys(员).indexOf(名)}`, name: `编造${名}`, title: "", role: "SALES", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: 员[名], bizRole: 业, line: "内贸", managerId: 名 === "普通销售" ? 员.主管 : null } });
    }
    const 话 = `回电 ${号}`;
    for (const [名, 线, 公海, 负责] of [["本线公海", "内贸", true, 人.负责人], ["别线公海", "外贸", true, 人.负责人], ["下属项目", "内贸", false, 员.普通销售]] as const) {
      const 客户 = (await prisma.customer.create({ data: { name: `编造客户-${名}`, phone: 号, bizLine: 线, salesOwnerId: 负责 } })).id;
      if (公海) await prisma.customerPool.create({ data: { customerId: 客户, at: 天前(2) } });
      const id = (await prisma.project.create({ data: { name: `编造项目-${名} ${号}`, customerId: 客户, bizLine: 线, ownerId: 负责, creatorId: 人.负责人, phase: "商机", node: "方案报价", remark: 话, nextStepText: 话, exceptionReason: 话, painPoints: 话, dealDemand: 话, pooledAt: 公海 ? 天前(2) : null, createdAt: 天前(30) } })).id;
      案[名] = id;
      const f = await prisma.followUp.create({ data: { type: "PHONE", title: 话, content: 话, customerId: 客户, ownerId: 负责, createdAt: 天前(3) } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: id, node: "方案报价" } });
      await prisma.projectNodeLog.create({ data: { projectId: id, userId: 人.负责人, toPhase: "商机", toNode: "方案报价", reason: 话, at: 天前(5) } });
      if (公海) await prisma.projectNodeLog.create({ data: { projectId: id, userId: 人.负责人, kind: "pool-release", toPhase: "商机", toNode: "方案报价", reason: 话, at: 天前(2) } });
    }
  });

  it.each(分线)("%s 打开%s：总条数不超过 %i、先后不超过 %i", async (谁, 件, 总上限, 波上限) => {
    const { 载, 总, 波 } = await 量(员[谁], 案[件]);
    expect(载.种).toBe("有");
    expect(总).toBeLessThanOrEqual(总上限);
    expect(波).toBeLessThanOrEqual(波上限);
    if (件 === "本线公海") {
      const 全 = JSON.stringify(载);
      expect(全).not.toContain(号);
      expect(全).toContain("139****0021");
    }
  }, 90_000);
});
