/**
 * 项目详情「结算」块的角色表（金额第一刀·界面，1212A-67D 审后修）：连库，逐个角色走真的 读项目详情，核详情数据里的
 *   结算金额、结算底价、确认人，以及四个按钮（填结算 / 确认 / 补结算底价 / 撤销确认）摆不摆。
 * 角色：负责人、建档人（市场管理 / 渠道运营，创建人只读视图）、销售教练、项目组员、虚线上级、只读管理员、两位财务、系统管理员；开关关着对照一列。
 * 测试数据都是编的；不依赖真实今天（项目、确认时刻都是造数里写死的相对关系，不比日期）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 能补底价 } from "@/packs/finance/lib/settle-view";

afterAll(async () => { await prisma.$disconnect(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string, extra: { managerId?: string; dottedManagerId?: string; deptId?: string } = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, ...extra } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};

const 原开票财务 = [...开票列表财务];
let 负责人: 人, 建档市场: 人, 建档渠道: 人, 教练: 人, 组员: 人, 虚线: 人, 只读: 人, 财务: 人, 系管: 人, 销管: 人;
let 待确认项目: string, 已确认项目: string, 没底价已确认: string, 市场建的: string, 渠道建的: string;

beforeEach(async () => {
  已热 = false;
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 销部 = await prisma.entDept.create({ data: { name: "编造销售部" } });
  const 市部 = await prisma.entDept.create({ data: { name: "编造市场部" } });
  系管 = await 造人("dir", "测试管", "ADMIN", "director");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr", { deptId: 销部.id });
  虚线 = await 造人("dl", "测试虚线上级", "SALES", "sales_mgr");
  负责人 = await 造人("own", "测试负责人", "SALES", "sales", { managerId: 销管.id, dottedManagerId: 虚线.id, deptId: 销部.id });
  建档市场 = await 造人("mk", "测试建档市场", "SALES", "marketing_mgr", { deptId: 市部.id });
  建档渠道 = await 造人("ch", "测试建档渠道", "SALES", "channel_ops", { deptId: 市部.id });
  教练 = await 造人("co", "测试教练", "SALES", "coach");
  组员 = await 造人("pm", "测试组员", "SALES", "project_ops");
  只读 = await 造人("ro", "测试只读管理", "SALES", "admin");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  const 客户 = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 负责人.id } });
  const 基时 = new Date(1_950_000_000_000);
  const 订单 = async (name: string, creatorId: string, 结算: object, 底价: number | null) => {
    const p = await prisma.project.create({ data: { name, customerId: 客户.id, ownerId: 负责人.id, creatorId, amount: 1000000, phase: "订单", node: "合同签订", settleAmount: 1341200, settleCurrency: "CNY", ...结算 } });
    if (底价 != null) await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 底价, basePriceCurrency: "CNY" } });
    return p.id;
  };
  待确认项目 = await 订单("编造订单甲", 负责人.id, { settleStatus: "待确认" }, 800000);
  已确认项目 = await 订单("编造订单乙", 负责人.id, { settleStatus: "已确认", settleConfirmedById: 财务.id, settleConfirmedAt: 基时 }, 800000);
  没底价已确认 = await 订单("编造订单丙", 负责人.id, { settleStatus: "已确认", settleConfirmedById: 财务.id, settleConfirmedAt: 基时 }, null);
  市场建的 = await 订单("编造订单丁", 建档市场.id, { settleStatus: "已确认", settleConfirmedById: 财务.id, settleConfirmedAt: 基时 }, 800000);
  渠道建的 = await 订单("编造订单戊", 建档渠道.id, { settleStatus: "待确认" }, 800000);
  for (const id of [待确认项目, 已确认项目, 没底价已确认]) await prisma.projectMember.create({ data: { projectId: id, userId: 组员.id, inviteStatus: "JOINED" } });
});
// 详情第一次读会补写原因字典（只读角色写不了）：先用负责人热一遍，后面各角色只读
async function 热字典() { mocks.user = { ...负责人 }; await 以谁的身份(负责人.id, () => 读项目详情(mocks.user as never, 待确认项目)); }
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); });

let 已热 = false;
const 读 = async (u: 人, 项目: string) => {
  if (!已热) { 已热 = true; await 热字典(); }
  mocks.user = { ...u };
  忘掉企业版范围();
  const 载 = await 以谁的身份(u.id, () => 读项目详情(mocks.user as never, 项目));
  if (载.种 !== "有") return { 种: 载.种 } as const;
  const p = 载.props.p;
  const 格 = p.结算;
  return {
    种: "有" as const,
    钱不给: !!p.钱不给,
    有结算: !!格,
    金额: 格?.金额 ?? null,
    底价: 格?.底价 ? 格.底价.值 : "不摆",
    确认人: 格?.确认人 ?? null,
    有提成卡: !!p.提成,
    按钮: 格 ? { 填结算: 格.能填 && 格.状态 !== "已确认", 确认: 格.能填 && 格.状态 === "待确认", 补底价: 能补底价(格), 撤销: 格.能撤销 && 格.状态 === "已确认" } : null,
  };
};

const 无钮 = { 填结算: false, 确认: false, 补底价: false, 撤销: false };
const 钮 = (x: Partial<typeof 无钮>) => ({ ...无钮, ...x });
/** 能看到底价和提成卡的一类（负责人、组员、虚线上级、销售管理、只读管理员）：只读，没有任何按钮 */
const 只读看全 = (项: [string, number | null, string | null]) => ({ 种: "有", 钱不给: false, 有结算: true, 金额: 1341200, 底价: 项[1], 确认人: 项[2], 有提成卡: true, 按钮: 无钮 });

describe("结算块角色表（「财务管理」开着）：待确认 A（底价已填）/ 已确认 B（底价已填）/ 已确认 C（没填底价）", () => {
  const 三项 = (): [string, number | null, string | null][] => [[待确认项目, 800000, null], [已确认项目, 800000, "测试财务"], [没底价已确认, null, "测试财务"]];
  it.each([["负责人"], ["组员"], ["虚线上级"], ["销售管理"], ["只读管理员"]])("%s：金额、底价、确认人都看得到、提成卡有，四个按钮都不摆", async (名) => {
    const u = { 负责人, 组员, 虚线上级: 虚线, 销售管理: 销管, 只读管理员: 只读 }[名 as "负责人"];
    for (const 项 of 三项()) expect(await 读(u, 项[0])).toEqual(只读看全(项));
  });

  it("销售教练：看得到结算金额、确认人，但不见底价（也没有提成卡）；没有按钮", async () => {
    for (const [id, , 人] of 三项()) expect(await 读(教练, id)).toEqual({ 种: "有", 钱不给: false, 有结算: true, 金额: 1341200, 底价: "不摆", 确认人: 人, 有提成卡: false, 按钮: 无钮 });
  });

  it("建档人（市场管理 / 渠道运营，创建人只读视图）：不给钱，没有结算块，没有按钮", async () => {
    for (const [u, id] of [[建档市场, 市场建的], [建档渠道, 渠道建的]] as const) {
      expect(await 读(u, id)).toEqual({ 种: "有", 钱不给: true, 有结算: false, 金额: null, 底价: "不摆", 确认人: null, 有提成卡: false, 按钮: null });
    }
  });

  it("两位财务：底价走读结算底价看得到、有提成卡（T-0723：财务能看提成，E-1513）；待确认能填 / 确认，已确认只在底价没填时能补；不能撤销", async () => {
    const [A, B, C] = 三项();
    expect(await 读(财务, A[0])).toEqual({ 种: "有", 钱不给: false, 有结算: true, 金额: 1341200, 底价: 800000, 确认人: null, 有提成卡: true, 按钮: 钮({ 填结算: true, 确认: true }) });
    expect(await 读(财务, B[0])).toEqual({ 种: "有", 钱不给: false, 有结算: true, 金额: 1341200, 底价: 800000, 确认人: "测试财务", 有提成卡: true, 按钮: 无钮 });
    expect(await 读(财务, C[0])).toEqual({ 种: "有", 钱不给: false, 有结算: true, 金额: 1341200, 底价: null, 确认人: "测试财务", 有提成卡: true, 按钮: 钮({ 补底价: true }) });
  });

  it("系统管理员：待确认能填 / 确认，已确认能撤销，没填底价的另有补底价；有提成卡", async () => {
    const [A, B, C] = 三项();
    expect(await 读(系管, A[0])).toMatchObject({ 底价: 800000, 确认人: null, 有提成卡: true, 按钮: 钮({ 填结算: true, 确认: true }) });
    expect(await 读(系管, B[0])).toMatchObject({ 底价: 800000, 确认人: "测试财务", 有提成卡: true, 按钮: 钮({ 撤销: true }) });
    expect(await 读(系管, C[0])).toMatchObject({ 底价: null, 确认人: "测试财务", 按钮: 钮({ 补底价: true, 撤销: true }) });
  });

  it("异常状态的项目：财务、系统管理员都不摆填结算 / 确认 / 补底价 / 撤销确认（撤销服务端本来就拒，不摆点了必失败的按钮）", async () => {
    await prisma.project.updateMany({ where: { id: { in: [待确认项目, 没底价已确认] } }, data: { result: "异常状态" } });
    expect((await 读(财务, 待确认项目)).按钮).toEqual(无钮);
    expect((await 读(财务, 没底价已确认)).按钮).toEqual(无钮);
    expect((await 读(系管, 待确认项目)).按钮).toEqual(无钮);
    expect((await 读(系管, 没底价已确认)).按钮).toEqual(无钮);
  });
});

describe("开关关着：所有角色详情里都没有结算块（和改前一样）", () => {
  it("每个能进详情的角色 有结算 = 假、确认人空", async () => {
    await 写能力开关("finance-mgmt", false);
    for (const u of [负责人, 组员, 虚线, 销管, 只读, 教练, 财务, 系管]) {
      for (const id of [待确认项目, 已确认项目, 没底价已确认]) {
        const r = await 读(u, id);
        expect(r, u.name).toMatchObject({ 种: "有", 有结算: false, 金额: null, 确认人: null, 按钮: null });
      }
    }
  });
});
