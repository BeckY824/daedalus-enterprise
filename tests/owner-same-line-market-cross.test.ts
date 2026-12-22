/**
 * E-1535（选 A，取代 E-1247 B 对市场那一半）：市场管理、渠道运营可以录另一条线的线索 / 客户，但必须分出去（自动分配、指定给那条线的销售、指定时间）；
 * 会留在自己名下的（暂不分配、指定给自己、公海捞取）照旧拒。创建人一直是真实录入人。销售、销售管理、条线总管理、项目组员照旧不能跨线新建。
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 待分配占着 } from "@/lib/enterprise/await-assign";
import { 定时分配扫一遍 } from "@/lib/enterprise/scheduled-assign";
import { 算持有底 } from "@/lib/project/db";
import { 留自己名下话 } from "@/lib/enterprise/owner-same-line-core";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 取我的线锁 } from "@/app/(app)/customers/form-data-action";
import { 新建线锁of } from "@/app/(app)/customers/use-line-lock";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 分配线索, 自动分配线索, 撤销自动分配 } from "@/app/(app)/leads/assign-actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
type 线 = "内贸" | "外贸";
let 系统管理员: 人, 内渠: 人, 内市: 人, 外渠: 人, 内渠兼销: 人, 内市兼总管: 人, 内销: 人, 内销管: 人, 内组员: 人, 外销: 人;
let 号序 = 0;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 新号 = (l: 线) => (l === "外贸" ? `+1415555${String(2000 + ++号序)}` : `139001${String(++号序).padStart(5, "0")}`);
const 跟进 = () => ({ type: "PHONE", content: "电话聊了需求", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false });
/** 建档向导：页面带项目时不交客户业务线（null），客户线跟项目走 */
const 向导 = (u: 人, 名: string, l: 线, 项目: Record<string, unknown>) => ({
  客户: { name: 名, phone: 新号(l), school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: u.id, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: null } },
  联系人: { name: "王经理", position: "采购", phone: "" },
  项目: { name: 名, amount: 0, currency: "CNY", ownerId: u.id, ...项目 }, 跟进: 跟进(),
}) as never;
const 只建 = (u: 人, 名: string, l: 线, 分: Record<string, unknown>, 负责人 = u.id) => ({
  客户: { name: 名, phone: 新号(l), school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: l }, 项目分配: 分 },
  联系人: { name: "李经理", position: "采购", phone: "" }, 跟进: 跟进(),
}) as never;
const 错 = (r: unknown) => ((r as { ok?: boolean }).ok === false ? (r as { error?: string }).error : undefined);
const 成 = (r: unknown) => expect((r as { ok?: boolean }).ok, JSON.stringify(r)).toBe(true);
const 看客户 = (名: string) => prisma.customer.findFirstOrThrow({ where: { name: 名 }, include: { creator: true, projects: true } });
const 行数 = async () => [await prisma.customer.count(), await prisma.project.count()];
/** 客户和项目都到 to 名下、线对、创建人和操作日志还是 by */
const 到手 = async (名: string, to: 人, by: 人, l: 线) => {
  const c = await 看客户(名);
  expect(c.projects).toHaveLength(1);
  const p = c.projects[0];
  expect({ 客户负责人: c.salesOwnerId, 客户创建人: c.creator?.userId, 项目负责人: p.ownerId, 项目创建人: p.creatorId, 项目线: p.bizLine, 待分配: p.awaitAssignAt })
    .toEqual({ 客户负责人: to.id, 客户创建人: by.id, 项目负责人: to.id, 项目创建人: by.id, 项目线: l, 待分配: null });
  const 志 = await prisma.auditLog.findMany({ where: { action: "create", entityId: { in: [c.id, p.id] } }, select: { userId: true } });
  expect(志.length).toBeGreaterThan(0);
  expect(new Set(志.map((x) => x.userId))).toEqual(new Set([by.id]));
};
const 停掉 = (...们: 人[]) => setSetting(自动分配不参与key, Object.fromEntries([系统管理员, ...们].map((u) => [u.id, "禁止"])));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  系统管理员 = await 造人("sysadm", "ADMIN", "director", null);
  内渠 = await 造人("n-ch", "SALES", "channel_ops", "内贸");
  内市 = await 造人("n-mkt", "SALES", "marketing_mgr", "内贸");
  外渠 = await 造人("w-ch", "SALES", "channel_ops", "外贸");
  内渠兼销 = await 造人("n-chs", "SALES", "channel_ops,sales", "内贸");
  内市兼总管 = await 造人("n-mktd", "ADMIN", "marketing_mgr,director", "内贸");
  内销 = await 造人("n-s", "SALES", "sales", "内贸");
  内销管 = await 造人("n-sm", "MANAGER", "sales_mgr", "内贸");
  内组员 = await 造人("n-po", "SALES", "project_ops", "内贸");
  外销 = await 造人("w-s", "SALES", "sales", "外贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await 停掉(内渠兼销);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });
afterAll(() => prisma.$disconnect());

describe("建档向导：市场成员录另一条线，分得出去的都成", () => {
  it("自动分配：没改方向（按外贸手机号定线）、手动选外贸，都到外贸销售名下", async () => {
    成(await 以(内渠, () => 建档向导(向导(内渠, "自动甲", "外贸", { 分配方式: 1 }))));
    await 到手("自动甲", 外销, 内渠, "外贸");
    成(await 以(内市, () => 建档向导(向导(内市, "自动乙", "外贸", { 分配方式: 1, 分配方向: "外贸" }))));
    await 到手("自动乙", 外销, 内市, "外贸");
  });
  it("指定给外贸销售成；指定给内贸销售拒（线对不上）", async () => {
    成(await 以(内渠, () => 建档向导(向导(内渠, "指定甲", "外贸", { 分配方式: 0, ownerId: 外销.id, 业务线: "外贸" }))));
    await 到手("指定甲", 外销, 内渠, "外贸");
    const 前 = await 行数();
    expect(错(await 以(内渠, () => 建档向导(向导(内渠, "指定乙", "外贸", { 分配方式: 0, ownerId: 内销.id, 业务线: "外贸" }))))).toBeTruthy();
    expect(await 行数()).toEqual(前);
  });
  it("指定时间：到点前是待分配、不算录入人持有；到点后客户和项目都到外贸销售名下，创建人不变", async () => {
    成(await 以(内渠, () => 建档向导(向导(内渠, "定时甲", "外贸", { 分配方式: 0, ownerId: 外销.id, 业务线: "外贸", 定时分配: `${北京日期(2)} 10:00` }))));
    const p = (await 看客户("定时甲")).projects[0];
    expect(p).toMatchObject({ creatorId: 内渠.id, scheduledAssignTo: 外销.id, bizLine: "外贸" });
    expect(p.awaitAssignAt).not.toBeNull();
    expect(await prisma.project.count({ where: { ownerId: 内渠.id, ...算持有底 } })).toBe(0);
    expect(await 定时分配扫一遍(北京时刻(`${北京日期(2)} 10:01`))).toMatchObject({ 执行: 1, 没分出去: 0 });
    await 到手("定时甲", 外销, 内渠, "外贸");
  });
  it("反方向：外贸渠运录内贸，自动、指定都成，暂不分配拒", async () => {
    成(await 以(外渠, () => 建档向导(向导(外渠, "反甲", "内贸", { 分配方式: 1 }))));
    expect((await 看客户("反甲")).projects[0]).toMatchObject({ bizLine: "内贸", creatorId: 外渠.id });
    expect([内销.id, 内销管.id]).toContain((await 看客户("反甲")).salesOwnerId);
    成(await 以(外渠, () => 建档向导(向导(外渠, "反乙", "内贸", { 分配方式: 0, ownerId: 内销.id, 业务线: "内贸" }))));
    await 到手("反乙", 内销, 外渠, "内贸");
    expect(错(await 以(外渠, () => 建档向导(向导(外渠, "反丙", "内贸", { 分配方式: 3, 业务线: "内贸" }))))).toBe(留自己名下话("内贸"));
  });
});

describe("会留在自己名下的照旧拒，库里不多行", () => {
  it("向导 / 只建客户：暂不分配、指定给自己", async () => {
    const 前 = await 行数();
    for (const 项 of [{ 分配方式: 3 }, { 分配方式: 0 }]) {
      expect(错(await 以(内渠, () => 建档向导(向导(内渠, "留甲", "外贸", { ...项, 业务线: "外贸" }))))).toBe(留自己名下话("外贸"));
      expect(错(await 以(内渠, () => 建档只建客户(只建(内渠, "留乙", "外贸", 项))))).toBe(留自己名下话("外贸"));
    }
    expect(留自己名下话("外贸")).toBe("另一条线的线索不能留在自己名下，请选自动分配或指定给外贸的销售");
    expect(await 行数()).toEqual(前);
  });
  it("T-0820：自动分配没开时，服务端和下拉灰字都不提自动分配；开着原样", async () => {
    const 关话 = "另一条线的线索不能留在自己名下，请指定给外贸的销售";
    const 锁 = { 线: "内贸", 市场: true } as const;
    expect(新建线锁of(锁, 3, true).话).toBe(关话);
    expect(新建线锁of(锁, 3, false).话).toBe(留自己名下话("外贸"));
    expect(新建线锁of(锁, 0, true)).toEqual({ 锁: null, 话: null, 市场: true });
    await 写能力开关("auto-assign", false);
    try {
      expect(错(await 以(内渠, () => 建档只建客户(只建(内渠, "留丙", "外贸", { 分配方式: 3 }))))).toBe(关话);
    } finally { await prisma.setting.deleteMany({ where: { key: "enterprise.cap.auto-assign" } }); 清能力缓存(); }
  });
  it("销售、销售管理、项目组员、兼销售的渠运、兼条线总管理的市场管理：指定给外贸销售也不能新建外贸", async () => {
    await setSetting("enterprise.assign_use", { "dict-assign-0": ["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops", "director"] });
    const 前 = await 行数();
    for (const u of [内销, 内销管, 内组员, 内渠兼销, 内市兼总管]) {
      expect(错(await 以(u, () => 建档向导(向导(u, "拦", "外贸", { 分配方式: 0, ownerId: 外销.id, 业务线: "外贸" })))), u.name).toContain("不能新建外贸项目");
    }
    expect(await 行数()).toEqual(前);
  });
});

describe("只建客户 / 客户页新增项目 / 首页 AI 新线索卡", () => {
  it("只建客户：自动分配、指定给外贸销售都成", async () => {
    成(await 以(内渠, () => 建档只建客户(只建(内渠, "只建自动", "外贸", { 分配方式: 1 }))));
    await 到手("只建自动", 外销, 内渠, "外贸");
    成(await 以(内渠, () => 建档只建客户(只建(内渠, "只建指定", "外贸", { 分配方式: 0 }, 外销.id))));
    await 到手("只建指定", 外销, 内渠, "外贸");
  });
  it("给自己名下「暂不分配」的客户加外贸项目：自动、指定、指定时间成；暂不分配拒", async () => {
    const 造客 = async (名: string) => (await prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 内渠.id, bizLine: "暂不分配", addrCountry: "美国", creator: { create: { userId: 内渠.id } } } })).id;
    const 加 = async (名: string, 项目: Record<string, unknown>) => { const customerId = await 造客(名); return 以(内渠, () => 给客户建项目({ customerId, 项目: { name: 名, amount: 0, currency: "CNY", ownerId: 内渠.id, ...项目 }, 跟进: 跟进() } as never)); };
    成(await 加("加自动", { 分配方式: 1 }));
    成(await 加("加手选", { 分配方式: 1, 分配方向: "外贸" }));
    成(await 加("加指定", { 分配方式: 0, ownerId: 外销.id, 业务线: "外贸" }));
    成(await 加("加定时", { 分配方式: 0, ownerId: 外销.id, 业务线: "外贸", 定时分配: `${北京日期(2)} 10:00` }));
    for (const 名 of ["加自动", "加手选", "加指定"]) {
      const c = await 看客户(名);
      expect([c.salesOwnerId, c.creator?.userId, c.projects[0].ownerId, c.projects[0].creatorId], 名).toEqual([外销.id, 内渠.id, 外销.id, 内渠.id]);
    }
    expect((await 看客户("加定时")).projects[0].awaitAssignAt).not.toBeNull();
    expect(错(await 加("加留", { 分配方式: 3, 业务线: "外贸" }))).toBe(留自己名下话("外贸"));
  });
  it("首页 AI 卡：自动、指定成，暂不分配拒；「记到这位客户上」同一套", async () => {
    await prisma.channel.create({ data: { name: "展会", channelOwnerId: 系统管理员.id } });
    let 序 = 0;
    const 卡 = (名: string, 补: Record<string, unknown>) => ({ id: `p${++序}`, kind: "add_lead", customerId: "", customerName: "", reason: "测试", name: 名, contact: "周经理", phone: 新号("外贸"), source: "展会", status: "待跟进", remark: "", 业务线: "外贸", 节点: "潜客培育", ...补 }) as never;
    成(await 以(内渠, () => applyProposal(卡("卡自动", { 分配方式: 1 }))));
    await 到手("卡自动", 外销, 内渠, "外贸");
    成(await 以(内渠, () => applyProposal(卡("卡指定", { 分配方式: 0, ownerId: 外销.id }))));
    await 到手("卡指定", 外销, 内渠, "外贸");
    expect(错(await 以(内渠, () => applyProposal(卡("卡留", { 分配方式: 3 }))))).toContain(留自己名下话("外贸"));
    const c = await prisma.customer.create({ data: { name: "卡已有", phone: "", salesOwnerId: 内渠.id, bizLine: "暂不分配", creator: { create: { userId: 内渠.id } } } });
    expect(错(await 以(内渠, () => applyProposal(卡("卡已有", { 分配方式: 3 }), { 记到客户: c.id })))).toContain(留自己名下话("外贸"));
    成(await 以(内渠, () => applyProposal(卡("卡已有", { 分配方式: 0, ownerId: 外销.id }), { 记到客户: c.id })));
    await 到手("卡已有", 外销, 内渠, "外贸");
  });
  it("前端取的锁：市场成员带「市场」记号（分得出去时不置灰），销售不带", async () => {
    expect(await 以(内渠, () => 取我的线锁())).toEqual({ 线: "内贸", 市场: true });
    expect(await 以(内销, () => 取我的线锁())).toEqual({ 线: "内贸", 市场: false });
    expect(await 以(内渠兼销, () => 取我的线锁())).toEqual({ 线: "内贸", 市场: false });
    expect(await 以(系统管理员, () => 取我的线锁())).toBeNull();
  });
});

describe("当时挑不到人：停在待分配，不能绕回自己名下", () => {
  const 建待分配 = async (名: string) => {
    await 停掉(内渠兼销, 外销);
    const r = await 以(内渠, () => 建档向导(向导(内渠, 名, "外贸", { 分配方式: 1 })));
    成(r);
    expect((r as { 提示?: string }).提示).toContain("已留在新线索待分配");
    await 停掉(内渠兼销);
    const c = await 看客户(名);
    expect(c.projects[0].awaitAssignAt).not.toBeNull();
    return { c, p: c.projects[0] };
  };
  it("待分配期间：不算录入人持有、客户认作还没负责人；录入人不能借它给自己留别线项目；只能分给外贸销售", async () => {
    const { c, p } = await 建待分配("待甲");
    expect([c.bizLine, p.bizLine, p.creatorId, c.creator?.userId]).toEqual(["外贸", "外贸", 内渠.id, 内渠.id]);
    expect(await prisma.project.count({ where: { ownerId: 内渠.id, ...算持有底 } })).toBe(0);
    expect(await 待分配占着(prisma, c.id, c.salesOwnerId)).toEqual({ id: p.id });
    expect(错(await 以(内渠, () => 给客户建项目({ customerId: c.id, 项目: { name: "绕", amount: 0, currency: "CNY", ownerId: 内渠.id, 分配方式: 3, 业务线: "外贸" }, 跟进: 跟进() } as never)))).toBe(留自己名下话("外贸"));
    expect(错(await 以(系统管理员, () => 分配线索({ projectId: p.id, toUserId: 内销.id })))).toBeTruthy();
    expect(错(await 以(内市, () => 分配线索({ projectId: p.id, toUserId: 内市.id })))).toBeTruthy();
    成(await 以(系统管理员, () => 分配线索({ projectId: p.id, toUserId: 外销.id })));
    await 到手("待甲", 外销, 内渠, "外贸");
  });
  it("从待分配自动分出去再撤销：回到待分配，不是落回录入人长期持有；创建人不变", async () => {
    const { p } = await 建待分配("撤甲");
    const r = await 以(系统管理员, () => 自动分配线索(p.id, { 项目: true }));
    成(r);
    await 到手("撤甲", 外销, 内渠, "外贸");
    成(await 以(系统管理员, () => 撤销自动分配(p.id, (r as { 还原?: unknown }).还原)));
    const c = await 看客户("撤甲");
    expect(c.projects[0].awaitAssignAt?.getTime()).toBe(p.awaitAssignAt!.getTime());
    expect([c.projects[0].creatorId, c.creator?.userId]).toEqual([内渠.id, 内渠.id]);
  });
  it("已分给外贸销售的客户转不回内贸市场成员名下", async () => {
    成(await 以(内渠, () => 建档向导(向导(内渠, "转甲", "外贸", { 分配方式: 1 }))));
    const c = await 看客户("转甲");
    for (const u of [系统管理员, 内渠, 内市]) await 以(u, () => assignSalesOwner([c.id], 内渠.id, "测试"));
    await 到手("转甲", 外销, 内渠, "外贸");
  });
});
