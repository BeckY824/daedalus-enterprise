/**
 * 新建客户给市场成员的「项目分配方式」（11-18 用户，lib/project/new-cust-assign.ts）：
 *   新建客户（没开项目：只建客户 + 自带潜客培育项目）时市场成员选 指定分配 / 自动分配 / 暂不分配，行为和建档向导一样
 *   - 指定分配：客户和潜客培育给选的销售（市场转一位），记 1 条指定分配
 *   - 自动分配：建好按分配方向分出去（没改按 区域 → 电话 → 本人事业部；改了按改的、存 assignDir），写分配记录
 *   - 暂不分配：记在自己名下、潜客培育记暂不分配，不待分配、不写分配记录
 *   - 销售交这一格、编辑时交、选项不在可选里、指定给不能接的人：服务端拒，什么都不建
 *   - 新建分配方式数据（建档向导、首页 AI 新线索卡的默认值）：市场默认自动分配，规则没开退回原默认；销售默认不变
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 市场成员key } from "@/lib/enterprise/market";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 建档只建客户, 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 页面可自动分配 } from "@/lib/enterprise/cust-auto-assign";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 市场判定开关key, 市场判定起点key, 市场判定步 } from "@/lib/enterprise/market-judge-core";
import { 判定还差 } from "@/lib/enterprise/market-judge-ui";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 新建分配方式数据 } from "@/lib/project/after-create-assign";
import { 新客户默认分配方式, 新客户分配方式们 } from "@/lib/enterprise/assign-line";

afterAll(() => prisma.$disconnect());

let 老板: string, 市场: string, 渠运: string, 部门市场: string, 乙: string, 丙: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 号 = 0;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  老板 = await 人("boss", "director");
  市场 = await 人("mkt", "marketing_mgr");
  渠运 = await 人("ops", "channel_ops");
  // 业务角色只是项目运营、逐人设成市场成员（读市场成员们 认）
  部门市场 = await 人("deptmkt", "project_ops");
  乙 = await 人("yi", "sales", "内贸");
  丙 = await 人("bing", "sales", "外贸");
  await setSetting(市场成员key, [部门市场]);
  await setSetting(规则.线索分配.key, true);
  // 老板不参与自动分配：内贸只剩乙、外贸只剩丙
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
  当(市场);
  // 1212A-70h：不统一补内贸线（把市场成员补成内贸，「市场新建外贸」被当成内贸人拦）；销售线在上面显式给
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

/** 新建客户弹窗没开项目交上来的（建档只建客户）：手机号大陆 = 电话判内贸 */
function 只建(负责人: string, 项目分配?: unknown, 补: Record<string, unknown> = {}) {
  号++;
  return {
    客户: {
      name: `新客户${号}`, phone: `1390000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
      ...(项目分配 === undefined ? {} : { 项目分配 }), ...补,
    },
    联系人: { name: "王经理", position: "采购", phone: "" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: "2026-10-20 10:00" },
  } as never;
}
/** 注入式时间：按当前时钟往前推一小时（不写死日历日期） */
const 固定时钟 = new Date(1_700_000_000_000); // 固定的一个过去毫秒时刻（只当基准，不代表哪一天；要早于真实现在，跟进时间不能在未来）
const 一小时前 = () => { const d = new Date(固定时钟.getTime() - 3600_000); const 二 = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${二(d.getMonth() + 1)}-${二(d.getDate())} ${二(d.getHours())}:${二(d.getMinutes())}`; };
const 培育of = (customerId: string) => prisma.project.findFirstOrThrow({ where: { customerId }, include: { customer: true } });
const 记录们 = () => prisma.entLeadAssign.findMany({ orderBy: { createdAt: "asc" } });

describe("新建客户（只建客户）：市场成员选项目分配方式", () => {
  it("指定分配：客户和潜客培育给选的销售（市场转一位，客户分配补非自持），记 1 条指定分配；回「已指派给」、转走", async () => {
    const r = await 建档只建客户(只建(乙, { 分配方式: 0 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    expect(r).toMatchObject({ 转走: true, 提示: "已指派给 yi" });
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.creatorId, p.customer.salesOwnerId, p.assignMode, p.awaitAssignAt]).toEqual([乙, 市场, 乙, "指定分配", null]);
    expect(p.customer.assignWay).toBe("指定分配");
    // 市场转一位：换负责人记录记「分配」（market-assign），不算转客户
    expect(await prisma.customerOwnerLog.findMany({ where: { customerId: r.customerId, toOwnerId: 乙 }, select: { fromOwnerId: true, kind: true } })).toEqual([{ fromOwnerId: 市场, kind: "market-assign" }]);
    expect(await 记录们()).toMatchObject([{ projectId: p.id, toUserId: 乙, byUserId: 市场, way: "指定分配", counted: true }]);
  });

  it("自动分配（没改方向）：大陆手机 → 内贸 → 分给乙，写分配记录；项目业务线补成内贸", async () => {
    const r = await 建档只建客户(只建(市场, { 分配方式: 1 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    expect(r).toMatchObject({ 转走: true });
    expect((r as { 提示?: string }).提示).toContain("分给 yi");
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.creatorId, p.customer.salesOwnerId, p.assignMode, p.awaitAssignAt, p.bizLine, p.assignDir]).toEqual([乙, 市场, 乙, "自动分配", null, "内贸", "内贸"]);
    expect(await 记录们()).toMatchObject([{ projectId: p.id, toUserId: 乙, byUserId: 市场, way: "自动分配" }]);
  });

  it("自动分配、手动改成外贸：分给丙，项目存手选方向 assignDir = 外贸", async () => {
    // 1212A-70h：旧写法客户标内贸（默认）+ 手选外贸；新规则（总控定）手选方向和客户标签相反不让选，所以客户标签用「暂不分配」，手选方向才算数
    const r = await 建档只建客户(只建(市场, { 分配方式: 1, 分配方向: "外贸" }, { 企业资料: { bizLine: "暂不分配" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.customer.salesOwnerId, p.assignMode, p.assignDir]).toEqual([丙, 丙, "自动分配", "外贸"]);
    expect(await 记录们()).toMatchObject([{ projectId: p.id, toUserId: 丙, way: "自动分配" }]);
  });

  it("F-063 渠道运营 + 业务线外贸 + 无地址无电话、没交分配方向：方向 = 业务线外贸，分给丙，assignDir 存外贸", async () => {
    当(渠运);
    // 没有电话的外贸客户：联系人留一个邮箱才建得成（电话必填的老规矩）
    const 入 = 只建(渠运, { 分配方式: 1 }, { phone: "", 企业资料: { bizLine: "外贸" } }) as unknown as { 联系人: Record<string, unknown> };
    入.联系人 = { ...入.联系人, 号码们: [{ kind: "email", value: "buyer063@example.com" }] };
    const r = await 建档只建客户(入 as never);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.customer.salesOwnerId, p.bizLine, p.assignDir]).toEqual([丙, 丙, "外贸", "外贸"]);
    expect(await 记录们()).toMatchObject([{ projectId: p.id, toUserId: 丙, way: "自动分配" }]);
  });

  it("F-063 业务线外贸 + 大陆手机号：业务线第一权重，仍分外贸（丙）", async () => {
    const r = await 建档只建客户(只建(市场, { 分配方式: 1 }, { 企业资料: { bizLine: "外贸" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.bizLine, p.assignDir]).toEqual([丙, "外贸", "外贸"]);
  });

  it("F-063 交了手选方向（老草稿）、方向和客户标的业务线相反：拒，什么都不写，提示写明原因（1212A-70：手选相反要拒，取代旧的「手选方向优先于业务线」）", async () => {
    const 前 = { 客户: await prisma.customer.count(), 项目: await prisma.project.count(), 记录: await prisma.entLeadAssign.count() };
    const r = await 建档只建客户(只建(市场, { 分配方式: 1, 分配方向: "外贸" }, { 企业资料: { bizLine: "内贸" } }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("这位客户标的是内贸线，分配方向不能选外贸");
    expect(await prisma.customer.count()).toBe(前.客户);
    expect(await prisma.project.count()).toBe(前.项目);
    expect(await prisma.entLeadAssign.count()).toBe(前.记录);
  });

  it("F-063 交了手选方向（老草稿）、方向和客户标的业务线相符：照旧能建，分给手选方向那条线的人", async () => {
    const r = await 建档只建客户(只建(市场, { 分配方式: 1, 分配方向: "外贸" }, { 企业资料: { bizLine: "外贸" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.customer.salesOwnerId, p.bizLine, p.assignDir]).toEqual([丙, 丙, "外贸", "外贸"]);
  });

  it("F-063 业务线是「暂不分配」：不当方向，建好后仍按 区域 → 电话 → 本人事业部 现算（大陆手机 → 内贸乙）", async () => {
    const r = await 建档只建客户(只建(市场, { 分配方式: 1 }, { 企业资料: { bizLine: "暂不分配" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    expect((await 培育of(r.customerId)).ownerId).toBe(乙);
  });

  it("渠运（业务角色认的市场成员）选自动分配：按客户业务线分（外贸 → 丙）；E-858 起逐人设的不再算", async () => {
    当(渠运);
    const r = await 建档只建客户(只建(渠运, { 分配方式: 1 }, { 企业资料: { bizLine: "外贸" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.assignMode, p.bizLine]).toEqual([丙, "自动分配", "外贸"]);
    expect(await 记录们()).toHaveLength(1);
  });

  it("暂不分配：记在自己名下，潜客培育记暂不分配、不待分配，不写分配记录", async () => {
    const r = await 建档只建客户(只建(乙, { 分配方式: 3 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    expect((r as { 转走?: boolean }).转走).toBeUndefined();
    const p = await 培育of(r.customerId);
    // 交的负责人是乙，选了暂不分配不认：落到自己
    expect([p.ownerId, p.customer.salesOwnerId, p.assignMode, p.awaitAssignAt]).toEqual([市场, 市场, "暂不分配", null]);
    expect(await 记录们()).toHaveLength(0);
  });

  it("渠道运营（新建客户平常只能记在自己名下）选指定分配：照样给选的销售", async () => {
    当(渠运);
    const r = await 建档只建客户(只建(丙, { 分配方式: 0 }, { 企业资料: { bizLine: "外贸" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.customer.salesOwnerId, p.assignMode]).toEqual([丙, 丙, "指定分配"]);
  });

  it("新建客户页（saveCustomer 直接新建）同样认：自动分配分出去", async () => {
    const r = await saveCustomer({
      name: "表单客户", phone: "13800000001", school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 市场, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
      项目分配: { 分配方式: 1 },
    } as Parameters<typeof saveCustomer>[0]);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.id);
    expect([p.ownerId, p.assignMode]).toEqual([乙, "自动分配"]);
    expect(await 记录们()).toHaveLength(1);
  });
});

describe("服务端拒：什么都不建", () => {
  const 空 = async () => {
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  };

  it("销售交项目分配方式：拒（只有市场成员能用）", async () => {
    当(乙);
    const r = await 建档只建客户(只建(乙, { 分配方式: 3 }));
    expect(r).toMatchObject({ ok: false, error: "只有市场成员新建客户时能选项目分配方式" });
    await 空();
  });

  it("总管理也不认（不算市场成员）", async () => {
    当(老板);
    expect(await 建档只建客户(只建(乙, { 分配方式: 0 }))).toMatchObject({ ok: false });
    await 空();
  });

  it("选项不在可选里（公海捞取、个人自持、乱填）：拒", async () => {
    for (const 分配方式 of [2, 4, 9, "1"]) {
      expect(await 建档只建客户(只建(市场, { 分配方式 }))).toMatchObject({ ok: false, error: "新建客户的项目分配方式只能选指定分配、自动分配或暂不分配" });
    }
    await 空();
  });

  it("「线索分配」规则没开：自动分配用不了，拒", async () => {
    await setSetting(规则.线索分配.key, false);
    invalidateSettingsCache();
    expect(await 建档只建客户(只建(市场, { 分配方式: 1 }))).toMatchObject({ ok: false });
    await 空();
  });

  it("指定给不能接的人（另一位市场成员）：拒", async () => {
    expect(await 建档只建客户(只建(渠运, { 分配方式: 0 }))).toMatchObject({ ok: false, error: "线索只能分给销售或销售管理" });
    await 空();
  });

  it("分配方向乱填：拒", async () => {
    expect(await 建档只建客户(只建(市场, { 分配方式: 1, 分配方向: "火星" }))).toMatchObject({ ok: false });
    await 空();
  });

  it("编辑客户时交：拒，客户不动", async () => {
    const c = await prisma.customer.create({ data: { name: "老客户", phone: "13900000011", salesOwnerId: 市场, bizLine: "内贸" } });
    const r = await saveCustomer({
      id: c.id, updatedAt: c.updatedAt.toISOString(), name: "老客户", phone: "13900000011", school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: "改个备注",
      salesOwnerId: 市场, channelId: null, referrerCustomerId: null, 项目分配: { 分配方式: 1 },
    } as Parameters<typeof saveCustomer>[0]);
    expect(r).toMatchObject({ ok: false, error: "项目分配方式只在新建客户时选" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).remark).toBeNull();
  });

  it("带项目的建档向导：客户上夹带的项目分配不认，照项目自己的分配方式走", async () => {
    const r = await 建档向导({
      ...(只建(市场, { 分配方式: 0 }) as unknown as 建档向导输入),
      项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 市场, 分配方式: 3, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false },
    } as 建档向导输入);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const 们 = await prisma.project.findMany({ where: { customerId: r.customerId } });
    expect(们.map((p) => [p.ownerId, p.assignMode])).toEqual([[市场, "暂不分配"]]);
  });
});

describe("F-083：市场成员选指定分配、负责人留着自己 = 按暂不分配记（P-转-32）", () => {
  const 转让框可自动分配 = async (customerId: string, 我: string) => {
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, select: { id: true, salesOwnerId: true, bizLine: true } });
    return 页面可自动分配({ id: 我, role: "SALES" }, { ...c, pool: null });
  };

  it("渠道运营新建客户选指定分配、负责人是自己：潜客培育记暂不分配，转让框能自动分配", async () => {
    当(渠运);
    const r = await 建档只建客户(只建(渠运, { 分配方式: 0 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.customer.salesOwnerId, p.assignMode]).toEqual([渠运, 渠运, "暂不分配"]);
    expect(await 记录们()).toHaveLength(0);
    expect(await 转让框可自动分配(r.customerId, 渠运)).toBe(true);
  });

  it("渠道运营指定给别的销售：仍记指定分配", async () => {
    当(渠运);
    const r = await 建档只建客户(只建(丙, { 分配方式: 0 }, { 企业资料: { bizLine: "外贸" } }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.assignMode]).toEqual([丙, "指定分配"]);
  });

  it("兼渠运和销售的人按销售算：指定给自己仍记指定分配、转让框不摆自动分配", async () => {
    await prisma.entMember.update({ where: { userId: 渠运 }, data: { bizRole: "channel_ops,sales" } });
    当(渠运);
    const r = await 建档只建客户(只建(渠运, { 分配方式: 0 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect(p.assignMode).toBe("指定分配");
    expect(await 转让框可自动分配(r.customerId, 渠运)).toBe(false);
  });

  it("带项目的建档向导：市场管理选指定分配、负责人是自己，项目记暂不分配", async () => {
    const r = await 建档向导({
      ...(只建(市场) as unknown as 建档向导输入),
      项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 市场, 分配方式: 0, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 一小时前(), 节点: "潜客培育", 明确回复: false },
    } as 建档向导输入);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const 们 = await prisma.project.findMany({ where: { customerId: r.customerId } });
    expect(们.map((p) => [p.ownerId, p.assignMode])).toEqual([[市场, "暂不分配"]]);
  });

  it("销售带项目向导自建（指定分配、负责人自己）：照旧不能用指定分配，明确拒", async () => {
    当(乙);
    const r = await 建档向导({
      ...(只建(乙) as unknown as 建档向导输入),
      项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 乙, 分配方式: 0, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 一小时前(), 节点: "潜客培育", 明确回复: false },
    } as 建档向导输入);
    // 销售用不了「指定分配」（字典：只有总管理、管理员和市场管理、销售管理、渠道运营、项目组员能用），F-083 的改法不碰销售：明确拒、什么都不建
    expect(r).toEqual({ ok: false, error: expect.stringContaining("「指定分配」只有") });
    expect(await prisma.customer.count()).toBe(0);
  });

  it("逐人设的「市场成员」（project_ops）不再算市场（E-858 起只认业务角色）：新建客户选项目分配方式被拒，不会被记成暂不分配", async () => {
    当(部门市场);
    const r = await 建档只建客户(只建(部门市场, { 分配方式: 0 }));
    expect(r).toEqual({ ok: false, error: "只有市场成员新建客户时能选项目分配方式" });
    expect(await prisma.customer.count()).toBe(0);
  });

  it("兼销售管理的市场人按销售算：指定给自己仍记指定分配", async () => {
    await prisma.entMember.update({ where: { userId: 渠运 }, data: { bizRole: "channel_ops,sales_mgr" } });
    当(渠运);
    const r = await 建档只建客户(只建(渠运, { 分配方式: 0 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    expect((await 培育of(r.customerId)).assignMode).toBe("指定分配");
  });

  it("客户页给自己名下客户建项目：渠运选指定分配、负责人自己 = 暂不分配，操作日志写原选", async () => {
    当(渠运);
    const c = await prisma.customer.create({ data: { name: "自己的客户", phone: "13700000001", salesOwnerId: 渠运, bizLine: "内贸" } });
    const r = await 给客户建项目({
      customerId: c.id, 项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: 渠运, 分配方式: 0, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 一小时前(), 节点: "潜客培育", 明确回复: false },
    } as never);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    const 们 = await prisma.project.findMany({ where: { customerId: c.id } });
    expect(们.map((p) => [p.ownerId, p.assignMode])).toEqual([[渠运, "暂不分配"]]);
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "Project", entityId: 们[0].id } });
    expect(JSON.stringify(日志.map((l) => l.detail))).toContain("原选");
  });

  it("指定自己又选了指定时间：服务端说暂不分配不用定时，什么都不建", async () => {
    当(渠运);
    const 前 = await prisma.customer.count();
    const r = await 建档向导({
      ...(只建(渠运) as unknown as 建档向导输入),
      项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 渠运, 分配方式: 0, 业务线: "内贸", 定时分配: new Date(固定时钟.getTime() + 3600_000 * 5).toISOString() },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 一小时前(), 节点: "潜客培育", 明确回复: false },
    } as 建档向导输入);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("暂不分配不用定时");
    expect(await prisma.customer.count()).toBe(前);
  });
});

describe("T-0549：市场判定开着，指定给自己 = 暂不分配 → 记不合格·潜客培育（不再拦、不交结论）", () => {
  const 判们 = () => prisma.entLeadVerifyLog.findMany({ where: { step: 市场判定步 } });
  const 带下一步 = (入: unknown, 下一步: string | null) => ({ ...(入 as object), 跟进: { ...((入 as { 跟进: object }).跟进), ...(下一步 ? { 下一步 } : {}) } }) as never;
  beforeEach(async () => {
    await setSetting(市场判定开关key, true);
    await setSetting(市场判定起点key, new Date(固定时钟.getTime() - 86400_000).toISOString());
  });

  it("只建客户入口：指定给自己（不交结论）→ 暂不分配、记不合格·潜客培育；没填下一步拦在下一步上", async () => {
    当(渠运);
    const 缺 = await 建档只建客户(带下一步(只建(渠运, { 分配方式: 0 }), null));
    expect(缺).toEqual({ ok: false, error: "负责人是你自己，按暂不分配记（潜客培育）：请写下一步计划；要交给销售请把负责人换成一位销售" });
    expect(await prisma.customer.count()).toBe(0);
    const r = await 建档只建客户(带下一步(只建(渠运, { 分配方式: 0 }), "三天后再电话确认预算"));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await 培育of(r.customerId);
    expect([p.ownerId, p.assignMode]).toEqual([渠运, "暂不分配"]);
    expect(await 判们()).toMatchObject([{ projectId: p.id, verdict: "不合格", reason: "潜客培育", userId: 渠运 }]);
  });

  it("老前端仍交 结论=合格 + 指定给自己：不报错，以推出的为准（不合格·潜客培育）", async () => {
    当(渠运);
    const r = await 建档只建客户(带下一步(只建(渠运, { 分配方式: 0, 市场判定: { 结论: "合格" } }), "三天后再电话确认预算"));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "不合格", reason: "潜客培育" }]);
  });

  it("建档向导入口：指定给自己 → 暂不分配、记不合格·潜客培育", async () => {
    当(渠运);
    const r = await 建档向导({
      ...(只建(渠运) as unknown as 建档向导输入),
      项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 渠运, 分配方式: 0, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 一小时前(), 节点: "潜客培育", 明确回复: false, 下一步: "三天后再电话确认预算" },
    } as 建档向导输入);
    expect((r as { ok: boolean; error?: string }).ok, (r as { error?: string }).error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "不合格", reason: "潜客培育", userId: 渠运 }]);
  });

  it("客户页建项目入口：指定给自己 → 暂不分配、记不合格·潜客培育", async () => {
    当(渠运);
    const c = await prisma.customer.create({ data: { name: "自己的客户", phone: "13700000002", salesOwnerId: 渠运, bizLine: "内贸" } });
    const r = await 给客户建项目({
      customerId: c.id, 项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: 渠运, 分配方式: 0, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 一小时前(), 节点: "潜客培育", 明确回复: false, 下一步: "三天后再电话确认预算" },
    } as never);
    expect((r as { ok: boolean; error?: string }).ok, (r as { error?: string }).error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "不合格", reason: "潜客培育" }]);
  });

  it("指定给销售照常放行 = 记合格；前端还差：指定给自己按暂不分配核下一步", async () => {
    当(渠运);
    const r = await 建档只建客户(只建(乙, { 分配方式: 0 }));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "合格", reason: null }]);
    expect(判定还差(undefined, { 分配方式: 0, 下一步已填: false })).toBeNull();
    expect(判定还差(undefined, { 分配方式: 3, 下一步已填: false })).toMatch(/下一步/);
  });
});

describe("默认值：建档向导、首页 AI 新线索卡（新建分配方式数据），新建客户的项目分配方式", () => {
  it("市场管理 / 渠运：默认自动分配，是市场（逐人设的 project_ops 不再算，E-858）", async () => {
    for (const id of [市场, 渠运]) {
      const 数 = await 新建分配方式数据({ ...mocks.user, id });
      expect([数.默认分配方式, 数.是市场, 数.是销售]).toEqual([1, true, false]);
      expect(新客户默认分配方式(新客户分配方式们(数.分配方式们).map((x) => x.i))).toBe(1);
    }
  });

  it("销售：默认个人自持不变，不算市场（新建客户不摆这一格）", async () => {
    const 数 = await 新建分配方式数据({ ...mocks.user, id: 乙 });
    expect([数.默认分配方式, 数.是市场, 数.是销售]).toEqual([4, false, true]);
  });

  it("「线索分配」规则没开（自动分配用不了）：向导退回原来的默认（能用的第一个），新建客户退回暂不分配", async () => {
    await setSetting(规则.线索分配.key, false);
    invalidateSettingsCache();
    const 数 = await 新建分配方式数据({ ...mocks.user, id: 市场 });
    expect(数.分配方式们.some((x) => x.i === 1)).toBe(false);
    expect(数.默认分配方式).toBe(数.分配方式们[0].i);
    expect(新客户默认分配方式(新客户分配方式们(数.分配方式们).map((x) => x.i))).toBe(3);
  });

  it("纯函数：只留指定 / 自动 / 暂不分配；都没有 = undefined", () => {
    expect(新客户分配方式们([{ i: 0 }, { i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }]).map((x) => x.i)).toEqual([0, 1, 3]);
    expect(新客户默认分配方式([0, 3])).toBe(3);
    expect(新客户默认分配方式([0])).toBe(0);
    expect(新客户默认分配方式([2, 4])).toBeUndefined();
  });
});
