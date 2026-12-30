/**
 * T-0723 财务能看提成（Even E-1513 第 1 条、我方 E-1514 第一.1：财务能看提成金额、分配和更正；覆盖 E-593、E-618 里「财务不看提成」那半；
 * E-593 里沟通正文不给财务的部分不变）。凡是看得到提成的地方一起放开：项目详情提成卡、金额卡「提成总额」、首页 AI 查提成 / 提成分配表。
 * 只放「看」：分配、更正、业务线三套比例、标线下结清、判待判定的写权限对财务照旧关着（每人比例另见 T-0697）。
 * 其他角色（销售非负责人、教练）看不看不变。测试数据都是编的；不写死日历日期（时间用固定基准毫秒）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读项目提成, 能看提成 } from "@/lib/project/commission-db";
import { 存提成分配, 更正实际提成, 改提成比例 } from "@/app/(app)/projects/commission-actions";
import { 标提成已线下结清, 判待判定提成 } from "@/lib/project/commission-offline";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 财务乙: 人, 只读: 人, 教练: 人;
let 项目id = "";
const 基 = 1_950_000_000_000; // 固定基准毫秒，不代表哪一天
const 时 = (分: number) => new Date(基 + 分 * 60_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); };
const 原开票财务 = [...开票列表财务];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  财务乙 = await 造人("fin2", "测试财务乙", "SALES", "admin");
  只读 = await 造人("ro", "测试只读", "SALES", "admin");
  教练 = await 造人("co", "测试教练", "SALES", "coach");
  开票列表财务.add(财务.id);
  开票列表财务.add(财务乙.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id, 财务乙.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({
    data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" },
  });
  项目id = p.id;
  await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, fixedAt: 时(-5), fixedDeal: 120000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 12000 } });
  await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 销售.id, percent: 100, setById: 管.id } });
  invalidateSettingsCache();
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

const 读全 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
const 读卡 = async (u: 人) => 读项目提成(u, await 读全(), [], await 权限组织(), () => "某人", prisma);

describe("一、财务看得到提成卡（金额、分配、更正）", () => {
  it("能看提成：两位财务都是真（别人负责的项目也看得到）；开「财务管理」开关与否一样", async () => {
    const 全 = await 读全();
    for (const 开着 of [true, false]) {
      await 开(开着);
      for (const u of [财务, 财务乙]) expect(能看提成(u, 全, new Set(), await 权限组织()), `${u.name} 开关 ${开着}`).toBe(true);
    }
  });

  it("提成卡：财务读到已固定的实际提成合计和每人分配；能改 / 能更正 / 能标线下结清 / 能判待判定一律假（只看不写）", async () => {
    for (const 开着 of [true, false]) {
      await 开(开着);
      const 卡 = await 读卡(财务);
      expect(卡, `开关 ${开着}`).not.toBeNull();
      expect(卡!.实际).toMatchObject({ 合计: 12000 });
      expect(卡!.每人.map((x) => x.name)).toEqual(["某人"]);
      expect({ 能改: 卡!.能改, 能更正: 卡!.能更正, 能标线下结清: 卡!.能标线下结清, 能判待判定: 卡!.能判待判定, 能填底价们: typeof 卡!.能填底价 }).toEqual({
        能改: false, 能更正: false, 能标线下结清: false, 能判待判定: false, 能填底价们: "boolean",
      });
    }
  });

  it("待判定的项目：财务读得到那张卡（不再被「两位财务一概没有提成卡」挡掉），但不能判", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { commissionOfflinePendingAt: 时(-1) } });
    const 卡 = await 读卡(财务);
    expect(卡).not.toBeNull();
    expect(卡!.待判定).not.toBeNull();
    expect(卡!.能判待判定).toBe(false);
  });

  it("没有变的：非负责人的销售、销售教练仍然看不到；负责人、系统管理员、只读管理员照旧看得到", async () => {
    const org = await 权限组织();
    const 全 = await 读全();
    expect(能看提成(别的销售, 全, new Set(), org), "别的销售").toBe(false);
    expect(能看提成(教练, 全, new Set(), org), "教练").toBe(false);
    for (const [名, u] of [["负责人", 销售], ["管", 管], ["只读管理员", 只读]] as const) expect(能看提成(u, 全, new Set(), org), 名).toBe(true);
  });
});

describe("二、AI 问数：财务查提成 / 提成分配表有行", () => {
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以谁的身份(me.id, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
  const 列 = async (表: string, u: 人) => {
    await 跑("list_projects", {}, u);
    const r = (await 跑("query_records", { 表 }, u)).data as { 结果?: Record<string, unknown>[] };
    return (r.结果 ?? []).map((x) => x["所属项目"]);
  };

  it("两位财务查提成、提成分配都能查到「编造订单一」（财务管理开 / 关都一样）；非负责人的销售仍然一行都没有", async () => {
    // 提成分配表只列组员那几行（负责人拿剩下的，T-1750）
    const 组员 = await 造人("m1", "测试组员", "SALES", "sales");
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 组员.id, inviteStatus: "JOINED" } });
    await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 组员.id, percent: 30, setById: 管.id } });
    invalidateSettingsCache();
    忘掉企业版范围();
    for (const 开着 of [true, false]) {
      await 开(开着);
      for (const 表 of ["提成", "提成分配"]) {
        expect(await 列(表, 财务), `财务 ${表} 开关 ${开着}`).toContain("编造订单一");
        expect(await 列(表, 财务乙), `财务乙 ${表} 开关 ${开着}`).toContain("编造订单一");
        expect(await 列(表, 别的销售), `别的销售 ${表} 开关 ${开着}`).toEqual([]);
      }
    }
  });
});

describe("三、只放看：财务的写权限不变", () => {
  it("存提成分配、更正实际提成、改业务线三套比例、标线下结清、判待判定：财务一律被拒，库里不变", async () => {
    mocks.user = { ...财务 };
    expect(await 以(财务, () => 存提成分配(项目id, { [销售.id]: 50 }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 更正实际提成(项目id, 1, "试"))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 改提成比例({ 内贸: { 底价比例: 3, 溢价比例: 20 } } as never))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 标提成已线下结清({ ...财务 }, 项目id, true, 时(1)))).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: 项目id }, data: { commissionOfflinePendingAt: 时(-1) } });
    expect(await 以(财务, () => 判待判定提成({ ...财务 }, 项目id, "系统算" as never, 时(2)))).toMatchObject({ ok: false });
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).fixedTotal).toBe(12000);
    expect((await prisma.entCommissionSplit.findMany({ where: { projectId: 项目id } })).map((x) => x.percent)).toEqual([100]);
    expect((await 读全()).commissionOfflineSettledAt).toBeNull();
  });
});

describe("四、没有别的入口留着旧开关", () => {
  it("permissions.ts 不再导出 是看不到提成的财务；commission-db.ts 不再引用它（别名入口也一并清）", () => {
    const 权限 = readFileSync("src/lib/enterprise/permissions.ts", "utf8");
    const 提成库 = readFileSync("src/lib/project/commission-db.ts", "utf8");
    expect(权限.includes("export function 是看不到提成的财务"), "permissions.ts 还导出旧开关").toBe(false);
    expect(提成库.includes("是看不到提成的财务"), "commission-db.ts 还在用旧开关").toBe(false);
  });
});
