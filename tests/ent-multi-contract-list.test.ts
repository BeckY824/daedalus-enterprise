/**
 * T-1058 前半：多合同开着时，项目列表按合同合计排序；列表行、看板卡、客户页带出别的币种。
 * 数据都是编的；时钟固定注入。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 客户页项目区读项目详情时按登录人认附件权限：测试里没有请求，给个当前人
const 登录 = vi.hoisted(() => ({ 人: null as unknown }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<typeof import("@/lib/auth")>()), getCurrentUser: async () => 登录.人, getSessionUser: async () => 登录.人 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 存组织规则 } from "@/lib/project-core/org-rules-store";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 新排序全序ids, 排序句 } from "@/lib/project/sort-extra";
import { 客户页项目列表, 清看不到项目的金额, 读项目区 } from "@/app/(app)/customers/[id]/project-zone";

type 人 = { id: string; name: string; role: string };
const 人们: Record<string, 人> = {};
const 现在 = 1.7e12;
let 客户id = "";
const 号: Record<string, string> = {};
type 同 = { amount: number; currency?: string; status?: string };

const 读 = (谁: 人, sp: Record<string, string>) => 以谁的身份(谁.id, () => 读项目列表(谁 as never, sp, 公海超时收回));
const 序 = async (谁: 人, sp: Record<string, string>) => (await 读(谁, { page: "1", pageSize: "100", ...sp })).行.map((r) => r.name);

async function 建(name: string, 项: { 格?: number | null; 合同们?: 同[]; 结算?: number } = {}) {
  const i = Object.keys(号).length;
  const { id } = await prisma.project.create({ data: {
    name, customerId: 客户id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: "订单", node: "生产备货",
    amount: 1, currency: "CNY", contractAmount: 项.格 ?? null, contractCurrency: 项.格 == null ? null : "CNY", createdAt: new Date(现在 - 100_000 + i * 1000), updatedAt: new Date(现在 - 100_000 + i * 1000),
    ...(项.结算 ? { settleAmount: 项.结算, settleCurrency: "CNY", settleStatus: "已确认" } : {}),
  } });
  for (const [n, c] of (项.合同们 ?? []).entries()) await prisma.entProjectContract.create({ data: { projectId: id, kind: n ? "补充协议" : "主合同", amount: c.amount, currency: c.currency ?? "CNY", status: c.status ?? "生效", createdAt: new Date(现在 - 50_000 + n * 1000) } });
  号[name] = id;
}

const 开多合同 = async (开: boolean) => { await 写能力开关("multi-contract", 开); 清能力缓存(); await 载入能力开关(); };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
    const id = (await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
    人们[名] = { id, name: 名, role };
  };
  await 建人("系统管理员", "ADMIN", "admin");
  await 建人("销售", "SALES", "sales");
  await 建人("市场管理", "SALES", "marketing_mgr");
  await 建人("市场员", "SALES", "market", 人们.市场管理.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await 存组织规则({ ...默认组织规则 });
  invalidateSettingsCache();
  忘掉企业版范围();
  await 写能力开关("finance-mgmt", true);
  await 开多合同(true);
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 人们.销售.id } })).id;
  // 项目格故意和合计反着放：按格排和按合计排结果不同
  await 建("合计130", { 格: 100, 合同们: [{ amount: 100 }, { amount: 30 }] });
  await 建("合计120", { 格: 120, 合同们: [{ amount: 120 }, { amount: 999, status: "作废" }] });
  await 建("合计110带外币", { 格: 110, 合同们: [{ amount: 110 }, { amount: 5000, currency: "EUR" }, { amount: 7, currency: "USD" }] });
  await 建("没有合同行125", { 格: 125 });
  await 建("结算115", { 格: 200, 结算: 115, 合同们: [{ amount: 200 }, { amount: 50, currency: "EUR" }] });
  await 建("美元单", { 格: 1, 合同们: [{ amount: 1, currency: "USD" }] });
});
afterAll(async () => { await prisma.$disconnect(); vi.unstubAllEnvs(); vi.useRealTimers(); });

const 升 = ["合计110带外币", "结算115", "合计120", "没有合同行125", "合计130", "美元单"];
const 降 = ["合计130", "没有合同行125", "合计120", "结算115", "合计110带外币", "美元单"];

describe("多合同开着", () => {
  it("金额升降：按合同合计（作废不算、别币不参与、结算按结算金额、币种字母序不随方向）", async () => {
    await 开多合同(true);
    expect(await 序(人们.系统管理员, { sort: "amount-asc" })).toEqual(升);
    expect(await 序(人们.系统管理员, { sort: "amount-desc" })).toEqual(降);
  });

  it("分页跨页不重不漏、次序对", async () => {
    expect((await 新排序全序ids("amount-desc", true, true))).toEqual(降.map((n) => 号[n]));
    // 每页最少 10 条：另建 17 个凑够三页；项目格和合计反着放
    const 填 = Array.from({ length: 17 }, (_, i) => `填${i}`);
    for (const [i, n] of 填.entries()) await 建(n, { 格: 500 - i, 合同们: [{ amount: 200 + i }] });
    try {
      const 页们: string[][] = [];
      for (const page of ["1", "2", "3"]) 页们.push(await 序(人们.系统管理员, { sort: "amount-desc", page, pageSize: "10" }));
      expect(页们.map((x) => x.length)).toEqual([10, 10, 3]);
      expect(页们.flat()).toEqual([...[...填].reverse(), ...降]);
    } finally {
      const ids = 填.map((n) => 号[n]);
      await prisma.entProjectContract.deleteMany({ where: { projectId: { in: ids } } });
      await prisma.project.deleteMany({ where: { id: { in: ids } } });
      for (const n of 填) delete 号[n];
    }
  });

  it("后筛那条路（收回次数）也按合计", async () => {
    // 收回次数只在项目公海（pool=1）认：全放进公海再筛
    await prisma.project.updateMany({ data: { pooledAt: new Date(现在), ownerId: "" } });
    try {
      const r = await 读(人们.系统管理员, { page: "1", pageSize: "100", pool: "1", sort: "amount-asc", recycled: "0" });
      expect(r.filters.recycled).toBe("0");
      expect(r.行.map((x) => x.name)).toEqual(升);
    } finally {
      await prisma.project.updateMany({ data: { pooledAt: null, ownerId: 人们.销售.id } });
    }
  });

  it("行里带别币；结算已确认的不带", async () => {
    const 行 = (await 读(人们.系统管理员, {})).行;
    const 别 = (n: string) => (行.find((r) => r.name === n) as { 别币?: unknown }).别币;
    expect(别("合计110带外币")).toEqual([{ 币种: "EUR", 数: 5000 }, { 币种: "USD", 数: 7 }]);
    expect(别("结算115")).toBeUndefined();
    expect(别("合计130")).toBeUndefined();
  });

  it("金额遮的人拿不到别币，也不能按金额排", async () => {
    await prisma.project.update({ where: { id: 号["合计110带外币"] }, data: { creatorId: 人们.市场员.id } });
    try {
      const r = await 读(人们.市场管理, { sort: "amount-asc" });
      expect(r.金额可排).toBe(false);
      expect(r.排序).toBe("");
      const 行 = r.行.find((x) => x.name === "合计110带外币") as { 金额遮?: boolean; 别币?: unknown } | undefined;
      expect(行).toBeDefined();
      expect(行!.金额遮).toBe(true);
      expect(行!.别币).toBeUndefined();
    } finally {
      await prisma.project.update({ where: { id: 号["合计110带外币"] }, data: { creatorId: 人们.销售.id } });
    }
  });

  it("客户页项目行带别币；清金额时一起清", async () => {
    const 行 = await 以谁的身份(人们.销售.id, () => 客户页项目列表(人们.销售 as never, 客户id));
    const 带 = 行.find((p) => p.id === 号["合计110带外币"])!;
    expect((带 as { 别币?: unknown }).别币).toEqual([{ 币种: "EUR", 数: 5000 }, { 币种: "USD", 数: 7 }]);
    expect((行.find((p) => p.id === 号["结算115"]) as { 别币?: unknown }).别币).toBeUndefined();
    expect("别币" in 清看不到项目的金额([带], new Set())![0]).toBe(false);
  });

  const 区 = (谁: 人, 名: string) => { 登录.人 = 谁; return 以谁的身份(谁.id, async () => 读项目区(谁 as never, 客户id, (await 客户页项目列表(谁 as never, 客户id)) as never, 号[名])); };
  const 区别币 = (d: Awaited<ReturnType<typeof 区>>) => (d.当前!.p.成交钱 as { 别币?: unknown }).别币;

  it("客户页项目区：合同金额那处带别币（结算确认了合同那格照样是合同合计）", async () => {
    const d = await 区(人们.销售, "合计110带外币");
    expect(d.当前!.p.id).toBe(号["合计110带外币"]);
    expect(区别币(d)).toEqual([{ 币种: "EUR", 数: 5000 }, { 币种: "USD", 数: 7 }]);
    expect(区别币(await 区(人们.销售, "结算115"))).toEqual([{ 币种: "EUR", 数: 50 }]);
    expect(区别币(await 区(人们.销售, "合计130"))).toBeUndefined();
  });

  it("客户页项目区：看不到金额的人不下发别币", async () => {
    await prisma.project.update({ where: { id: 号["合计110带外币"] }, data: { pooledAt: new Date(现在), ownerId: "" } });
    try {
      const d = await 区(人们.市场管理, "合计110带外币");
      expect(d.当前!.p.id).toBe(号["合计110带外币"]);
      expect(d.当前!.p.钱不给).toBe(true);
      expect(区别币(d)).toBeUndefined();
      const 漏: string[] = []; JSON.stringify(d.当前, (k, v) => { if (v === 5000 || (typeof v === "string" && /(^|[^0-9a-z])5,?000([^0-9a-z]|$)/i.test(v))) 漏.push(`${k}=${v}`); return v; }); expect(漏).toEqual([]);
    } finally {
      await prisma.project.update({ where: { id: 号["合计110带外币"] }, data: { pooledAt: null, ownerId: 人们.销售.id } });
    }
  });
});

describe("多合同关着", () => {
  it("顺序和改前一样（仍走原 SQL、不查合同表）、行里没有别币", async () => {
    await 开多合同(false);
    const { 句, 值 } = 排序句("amount-asc", true, true);
    const 原 = (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT p.id AS id FROM "Project" p WHERE p."deletedAt" IS NULL ${句}`, ...值)).map((r) => r.id);
    const 查 = vi.spyOn(prisma.project, "findMany");
    expect(await 新排序全序ids("amount-asc", true, true)).toEqual(原);
    expect(查).not.toHaveBeenCalled();
    查.mockRestore();
    expect((await 读(人们.系统管理员, {})).行.some((r) => "别币" in r)).toBe(false);
  });
});
