/**
 * T-1691 首页「可能性」的读数：查询条数不随候选数涨，关掉的类不查，出的东西不变。数据全是编的，时间按注入的「现在」往前后推。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.CRM_CROSS_REQ_CACHE = "0";
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>(), 缓存: new Map<unknown, Map<string, unknown>>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
// react 的 cache() 在测试里是直通的，换成「一次请求内记住」，和线上一样
vi.mock("react", async (原) => {
  const m = await 原<typeof import("react")>();
  const cache = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
    let 表 = 记.缓存.get(fn);
    if (!表) 记.缓存.set(fn, (表 = new Map()));
    const k = JSON.stringify(a);
    if (!表.has(k)) 表.set(k, fn(...a));
    return 表.get(k) as R;
  };
  return { ...m, default: { ...m, cache }, cache };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 权限项目选 } from "@/lib/enterprise/permissions";
import { 项目口 } from "@/packs/project-steps";
import { 读想法料 } from "@/lib/project/ideas-db";
import { 出想法, 北京日, 记看过, 想法类别, type 想法偏好 } from "@/lib/project-core/ideas-rules";

const 天 = 86_400_000;
const 现在 = new Date(20_005 * 天 + 2 * 3_600_000);
const 前 = (n: number) => new Date(现在.getTime() - n * 天);
const 空偏好: 想法偏好 = { 关: [], 看过: {} };

type 人 = { id: string; role: string };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, role: "SALES" };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 读 = (u: 人, 偏好 = 空偏好) => 以(u, async () => {
  记.缓存.clear();
  const 料 = await 读想法料(u, 现在, 偏好);
  return { 料: 料!, 出: 出想法(料!, 偏好, 现在) };
});
const 数句 = async (u: 人, 偏好 = 空偏好) => {
  忘掉企业版范围();
  记.句 = [];
  记.开 = true;
  await 都等齐(记.们, 记.句);
  记.句.length = 0;
  const r = await 读(u, 偏好);
  await 都等齐(记.们, 记.句);
  记.开 = false;
  return { ...r, 句: [...记.句] };
};

let 少: 人, 多: 人, 市管: 人, 下: 人, 客户: string;
const 订单们: string[] = [];

/** 名下 n 个报过价、静默 20 天的在推商机，每个带几条别的节点日志 */
const 造候选 = async (u: 人, n: number, 头: string) => {
  for (let i = 0; i < n; i++) {
    await prisma.project.create({ data: {
      customerId: 客户, name: `${头}${i}`, ownerId: u.id, creatorId: u.id, phase: "商机", node: "合同审批", currency: "CNY", createdAt: 前(90),
      logs: { create: [["方案报价", 60], ["成交推进", 50], ["成交推进", 30], ["合同审批", 25]].map(([toNode, d]) => ({ userId: u.id, kind: "node", toPhase: "商机", toNode: toNode as string, at: 前(d as number) })) },
    } });
  }
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  少 = await 造人("shao", "sales");
  多 = await 造人("duo", "sales");
  市管 = await 造人("shiguan", "marketing_mgr");
  下 = await 造人("xiaji", "market", 市管.id);
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 少.id } })).id;
  await 造候选(少, 3, "少候选");
  await 造候选(多, 100, "多候选");
  await 造候选(市管, 1, "市管候选");
  const 订 = { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY" };
  for (const u of [少, 多]) for (let i = 0; i < 30; i++) 订单们.push((await prisma.project.create({ data: { ...订, name: `订单${u.id}${i}`, ownerId: u.id, creatorId: u.id, amount: 1000 + i } })).id);
  // 市场管理自己的 3 单看得到；下级建、别人负责的 4 单看得到项目、遮金额
  for (let i = 0; i < 3; i++) 订单们.push((await prisma.project.create({ data: { ...订, name: `市管订单${i}`, ownerId: 市管.id, creatorId: 市管.id, amount: 5000 + i } })).id);
  for (let i = 0; i < 4; i++) 订单们.push((await prisma.project.create({ data: { ...订, name: `遮订单${i}`, ownerId: 少.id, creatorId: 下.id, amount: 9000 + i } })).id);
  忘掉企业版范围();
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("查询条数", () => {
  it("3 个候选和 100 个候选基本一样，不超过 25；日志不整批带回", async () => {
    const a = await 数句(少), b = await 数句(多);
    console.log(`[查询条数] 3 个候选 ${a.句.length}，100 个候选 ${b.句.length}`);
    expect(a.出.map((x) => x.类)).toEqual(["报价", "报价", "报价"]);
    expect(b.出).toHaveLength(3);
    expect(b.出[0].依据).toBe("报价后 30 天没有新沟通；你看得到的同类成交 30 单，CNY 1,000–1,029");
    expect(b.句.length).toBeLessThanOrEqual(25);
    expect(Math.abs(b.句.length - a.句.length)).toBeLessThanOrEqual(2);
    const 日志 = b.句.filter((q) => /FROM `main`\.`ProjectNodeLog`/.test(q));
    expect(日志.length).toBeGreaterThan(0);
    for (const q of 日志) expect(q).toContain("GROUP BY");
    for (const q of 日志) expect((q.match(/JOIN/g) ?? []).length).toBeLessThanOrEqual(1); // T-1774：只许软删那一层；再叠可见范围，正式库上报 at 列名重复，整块不出
  }, 120_000);

  it("关了报价类：不读同类单；三类全关：一条不查", async () => {
    const a = await 数句(多, { 关: ["报价"], 看过: {} });
    expect(a.料.报价).toEqual([]);
    expect(a.句.some((q) => q.includes("amountPending"))).toBe(false);
    const b = await 数句(多, { 关: [...想法类别], 看过: {} });
    expect(b.句).toEqual([]);
  }, 120_000);

  it("本周看过的去掉，后面的补上", async () => {
    const 头 = (await 读(多)).出.map((x) => x.键);
    const 后 = (await 读(多, 记看过(空偏好, 头, 现在))).出.map((x) => x.键);
    expect(后).toHaveLength(3);
    expect(后.filter((k) => 头.includes(k))).toEqual([]);
  }, 120_000);
});

describe("出什么不变", () => {
  it("遮金额的同类单不进范围，和财务包那把尺一致", async () => {
    const { 料 } = await 读(市管);
    const 尺 = await 以(市管, async () => {
      const org = await 权限组织();
      const 出: string[] = [];
      for (const id of 订单们) if (await 项目口.看得到金额(市管, org, id)) 出.push(id);
      return 出;
    });
    expect(料.报价[0].同类.length).toBe(尺.length);
    expect(料.报价[0].同类.sort()).toEqual([5000, 5001, 5002]);
  }, 120_000);

  it("节点停自取进当前节点最近那次", async () => {
    const 项 = await prisma.project.findFirst({ where: { name: "少候选0" } });
    for (const d of [9, 6, 3]) {
      const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 少.id, type: "微信沟通", title: "编造", content: "编造", occurredAt: 前(d) } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项!.id, node: "合同审批" } });
    }
    const { 出 } = await 读(少, { 关: ["报价"], 看过: {} });
    expect(出.map((x) => x.依据)).toEqual(["最近 3 次都是微信沟通，「合同审批」这一步停了 25 天"]);
  }, 120_000);

  it("计划挂着人手选的已结束项目：不出", async () => {
    await prisma.contact.create({ data: { customerId: 客户, name: "联系人甲", hobby: "钓鱼" } });
    const 完 = await prisma.project.create({ data: { customerId: 客户, name: "已结束项目", ownerId: 少.id, creatorId: 少.id, phase: "订单", node: "生产备货", result: "交付结清" } });
    const 计 = await prisma.followPlan.create({ data: { customerId: 客户, ownerId: 少.id, method: "线下拜访", subject: "编造", plannedAt: 现在, plannedOn: 北京日(现在), tagProjectId: 完.id } });
    expect((await 读(少)).出.some((x) => x.类 === "见面")).toBe(false);
    await prisma.followPlan.update({ where: { id: 计.id }, data: { tagProjectId: null } });
    expect((await 读(少)).出[0].键).toBe(`见面:${计.id}`);
  }, 120_000);
});

describe("看得到金额：批量版和逐个版同一个答案", () => {
  /** 先断言逐个版是预期的，再断言批量版（收项目行）相同 */
  const 对照 = async (me: 人, id: string, 期望: boolean) => {
    const 行们 = await prisma.project.findMany({ where: { id }, select: { ...权限项目选, id: true, poolPrevOwnerId: true } });
    expect(行们).toHaveLength(1);
    await 以(me, async () => {
      记.缓存.clear();
      const org = await 权限组织();
      expect(!!(await 项目口.看得到金额(me, org, id))).toBe(期望);
      expect([...(await 项目口.看得到金额的(me, org, 行们))]).toEqual(期望 ? [id] : []);
    });
  };
  const 订单 = async (ownerId: string, creatorId: string) => (await prisma.project.create({ data: { customerId: 客户, name: "对照订单", phase: "订单", node: "生产备货", currency: "CNY", amount: 7000, ownerId, creatorId } })).id;

  it("市场管理遮金额", async () => { await 对照(市管, await 订单(少.id, 下.id), false); }, 120_000);
  it("创建人只读：市场成员建、别人负责", async () => { await 对照(下, await 订单(少.id, 下.id), false); }, 120_000);
  it("普通销售本人", async () => { await 对照(少, await 订单(少.id, 少.id), true); }, 120_000);
  it("离职交接：停用下级建的项目交接走了，原上级不再看到", async () => {
    const 走 = await 造人("tingyong", "market", 市管.id);
    const id = await 订单(走.id, 走.id);
    await prisma.user.update({ where: { id: 走.id }, data: { active: false } });
    await 对照(市管, id, true);
    await prisma.project.update({ where: { id }, data: { ownerId: 少.id } });
    await prisma.projectNodeLog.create({ data: { projectId: id, userId: 市管.id, kind: "transfer", sysKind: "离职交接", toPhase: "订单", toNode: "生产备货", fromOwnerId: 走.id, toOwnerId: 少.id } });
    await 对照(市管, id, false);
  }, 120_000);

  it("没装财务包：批量版回空集合，首页不出报价类", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "财务");
    try {
      const 行们 = await prisma.project.findMany({ where: { ownerId: 少.id }, select: { ...权限项目选, id: true, poolPrevOwnerId: true } });
      await 以(少, async () => expect((await 项目口.看得到金额的(少, await 权限组织(), 行们)).size).toBe(0));
      expect((await 读(少)).料.报价).toEqual([]);
    } finally {
      vi.stubEnv("CRM_PACKS_OFF", "");
    }
  }, 120_000);
});

describe("进节点时间按节点分开读", () => {
  it("当前节点和报价节点各取各的最近一次", async () => {
    const 我 = await 造人("fenjiedian", "sales");
    const 订 = { customerId: 客户, ownerId: 我.id, creatorId: 我.id, currency: "CNY" };
    for (let i = 0; i < 5; i++) await prisma.project.create({ data: { ...订, name: `分节点订单${i}`, phase: "订单", node: "生产备货", amount: 2000 + i } });
    const 造 = (name: string, node: string, 记录: [string, number][]) => prisma.project.create({ data: {
      ...订, name, node, phase: "商机", createdAt: 前(90),
      logs: { create: 记录.map(([toNode, d]) => ({ userId: 我.id, kind: "node", toPhase: "商机", toNode, at: 前(d) })) },
    } });
    const 甲 = await 造("甲", "签订合同", [["成交推进", 40], ["成交推进", 30], ["签订合同", 20], ["签订合同", 8]]);
    const 乙 = await 造("乙", "成交推进", [["成交推进", 35], ["成交推进", 22]]);
    const 报价 = (await 读(我, { 关: ["换思路"], 看过: {} })).料.报价;
    expect(new Map(报价.map((x) => [x.id, x.报价于]))).toEqual(new Map([[甲.id, 前(30)], [乙.id, 前(22)]]));
    const 跟进 = (await 读(我, { 关: ["报价"], 看过: {} })).料.跟进;
    expect(new Map(跟进.filter((x) => x.id === 甲.id || x.id === 乙.id).map((x) => [x.id, x.节点停自]))).toEqual(new Map([[甲.id, 前(8)], [乙.id, 前(22)]]));
  }, 120_000);
});

