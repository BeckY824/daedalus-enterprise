/**
 * T-0784：新建时选「指定时间」，客户所在的线和项目的线对不上 = 到点一定分不出去，建前当场拒、一行都不写（原来能建成，到点没分出去、一直停在待分配）。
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
import { 规则 } from "@/lib/enterprise/rules";
import { 定时分配扫一遍 } from "@/lib/enterprise/scheduled-assign";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 建档向导 } from "@/app/(app)/projects/actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管理员: 人, 内渠: 人, 内市: 人, 内销: 人, 外销: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 定时 = () => `${北京日期(2)} 10:00`;
const 到点 = () => 定时分配扫一遍(北京时刻(`${北京日期(2)} 10:01`));
const 跟进 = () => ({ type: "PHONE", content: "电话聊了需求", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false });
const 造客 = async (名: string, 归: 人, bizLine: string | null) => (await prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 归.id, bizLine, creator: { create: { userId: 归.id } } } })).id;
const 加 = (u: 人, customerId: string, 项目: Record<string, unknown>) =>
  以(u, () => 给客户建项目({ customerId, 项目: { name: "加的项目", amount: 0, currency: "CNY", ownerId: u.id, ...项目 }, 跟进: 跟进() } as never));
const 错 = (r: unknown) => ((r as { ok?: boolean }).ok === false ? (r as { error?: string }).error ?? "" : `没拦：${JSON.stringify(r)}`);
const 成 = (r: unknown) => expect((r as { ok?: boolean }).ok, JSON.stringify(r)).toBe(true);
const 行数 = async () => [await prisma.customer.count(), await prisma.project.count(), await prisma.followUp.count(), await prisma.auditLog.count()];
const 说清 = (话: string, 客线: string, 项线: string) => {
  expect(话).toContain(`这位客户标的是${客线}线，项目选的是${项线}线`);
  expect(话).toContain("到点分不出去");
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  管理员 = await 造人("sysadm", "ADMIN", "director", null);
  内渠 = await 造人("n-ch", "SALES", "channel_ops", "内贸");
  内市 = await 造人("n-mkt", "SALES", "marketing_mgr", "内贸");
  内销 = await 造人("n-s", "SALES", "sales", "内贸");
  外销 = await 造人("w-s", "SALES", "sales", "外贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });
afterAll(() => prisma.$disconnect());

describe("给已有客户加项目，选了指定时间", () => {
  it("内贸客户加外贸项目、指定外贸销售：市场管理、渠道运营、系统管理员都当场拒，说清原因，一行不写", async () => {
    for (const u of [内市, 内渠, 管理员]) {
      const id = await 造客(`客-${u.name}`, u === 管理员 ? 内销 : u, "内贸");
      const 前 = await 行数();
      说清(错(await 加(u, id, { 分配方式: 0, ownerId: 外销.id, 业务线: "外贸", 定时分配: 定时() })), "内贸", "外贸");
      expect(await 行数(), u.name).toEqual(前);
    }
  });
  it("自动分配 + 指定时间：项目线手选得和客户相反也拒（系统管理员）", async () => {
    const id = await 造客("客自动", 内销, "内贸");
    const 前 = await 行数();
    说清(错(await 加(管理员, id, { 分配方式: 1, 业务线: "外贸", 定时分配: 定时() })), "内贸", "外贸");
    expect(await 行数()).toEqual(前);
  });
  it("项目线选暂不分配、客户标内贸又在市场手里，指定外贸销售：到点客户要一起转、转不过去，也拒", async () => {
    const id = await 造客("客暂", 内渠, "内贸");
    const 前 = await 行数();
    expect(错(await 加(内渠, id, { 分配方式: 0, ownerId: 外销.id, 业务线: "暂不分配", 定时分配: 定时() }))).toContain("这位客户是内贸线，接手人是外贸线");
    expect(await 行数()).toEqual(前);
  });
  it("分得出去的不误拦，到点真分给他：客户没标线 / 暂不分配 / 同线", async () => {
    for (const [线, 项线, 谁] of [[null, "外贸", 外销], ["暂不分配", "外贸", 外销], ["外贸", "外贸", 外销], ["内贸", "内贸", 内销]] as const) {
      const id = await 造客(`客${线}${项线}`, 内渠, 线);
      成(await 加(内渠, id, { 分配方式: 0, ownerId: 谁.id, 业务线: 项线, 定时分配: 定时() }));
      expect(await 到点(), `${线}→${项线}`).toMatchObject({ 执行: 1, 没分出去: 0 });
      expect(await prisma.customer.findUniqueOrThrow({ where: { id }, select: { salesOwnerId: true, projects: { select: { ownerId: true, creatorId: true } } } }))
        .toEqual({ salesOwnerId: 谁.id, projects: [{ ownerId: 谁.id, creatorId: 内渠.id }] });
    }
  });
  it("同一位客户两条分给不同的人：先到点的把客户带走，另一条也归 TA，告诉录入人；再扫不重发（T-1510）", async () => {
    const 乙 = await 造人("n-s2", "SALES", "sales", "内贸");
    const id = await 造客("客两条", 内渠, "内贸");
    for (const [name, 谁] of [["第一条", 内销], ["第二条", 乙]] as const) 成(await 加(内渠, id, { name, 分配方式: 0, ownerId: 谁.id, 业务线: "内贸", 定时分配: 定时() }));
    await 到点();
    await 到点();
    const 归 = (await prisma.project.findMany({ where: { customerId: id } })).map((p) => p.ownerId);
    expect(new Set(归).size).toBe(1);
    const 条 = await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "sched-moved:" } } });
    expect(条.map((n) => n.userId)).toEqual([内渠.id]);
    expect(条[0].title).toContain("定时分配没按原定的人分");
    expect(条[0].body).toMatch(/不再执行/);
  });
});

describe("别的建法同一套", () => {
  it("建档向导：客户标内贸、项目选外贸 + 指定时间，拒，客户也没建", async () => {
    const 输入 = (客线: string | null) => ({
      客户: { name: "示例向导客", phone: "+14155552001", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 内渠.id, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: 客线 } },
      联系人: { name: "王经理", position: "采购", phone: "" },
      项目: { name: "向导项目", amount: 0, currency: "CNY", 分配方式: 0, ownerId: 外销.id, 业务线: "外贸", 定时分配: 定时() }, 跟进: 跟进(),
    }) as never;
    const 前 = await 行数();
    说清(错(await 以(内渠, () => 建档向导(输入("内贸")))), "内贸", "外贸");
    expect(await 行数()).toEqual(前);
    成(await 以(内渠, () => 建档向导(输入(null))));
    expect(await 到点()).toMatchObject({ 执行: 1, 没分出去: 0 });
  });
  it("首页 AI 卡「记到这位客户上」：同样当场拒", async () => {
    await prisma.channel.create({ data: { name: "展会", channelOwnerId: 管理员.id } });
    const id = await 造客("卡已有", 内渠, "内贸");
    const 前 = await 行数();
    const 卡 = { id: "p1", kind: "add_lead", customerId: "", customerName: "", reason: "测试", name: "卡已有", contact: "周经理", phone: "+14155552002", source: "展会", status: "待跟进", remark: "", 业务线: "外贸", 节点: "潜客培育", 分配方式: 0, ownerId: 外销.id, 定时分配: 定时() } as never;
    说清(错(await 以(内渠, () => applyProposal(卡, { 记到客户: id }))), "内贸", "外贸");
    expect(await 行数()).toEqual(前);
  });
});
