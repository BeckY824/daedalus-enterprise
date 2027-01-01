/**
 * 客户在公海时项目备注打码，页面把打码样子交回来绝不落库：就地改、转给、编辑弹窗都走 编辑项目，导入走 enterprise-import 改项目。
 * 顺带钉 公海码换回 的判法、改沟通标题 / 参与人 / 下一步的接线、客户页待办栏的下一步文字。号码、人名全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 我: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => {
  const 谁 = async () => ({ id: 桩.我, name: `名${桩.我}`, email: `${桩.我}@t`, role: "SALES", title: "", avatar: null });
  return { ...(await 原<object>()), requireUser: 谁, getCurrentUser: 谁 };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 改项目沟通 } from "@/app/(app)/projects/actions";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 改项目 as 导入改项目, 读项目 as 导入读项目 } from "@/lib/enterprise-import/project-target";
import { 客户页沟通两样, 跟进去处们 } from "@/lib/enterprise/customer-follow-feed";
import { 公海码换回, 打码不能存话 } from "@/lib/biz-core/pool-mask-restore";
import { 角色字典, 异常类别字典 } from "@/lib/project/db";
import { 写项目下一步, 读计划可选项目 } from "@/lib/agent/plan-to-project";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 北京日 } from "./helpers/beijing-date";
import { 可选原因们 } from "@/lib/biz-core/blocker";

const 现在 = new Date("2001-01-31T04:00:00.000Z");
const 刚才 = new Date(现在.getTime() - 600_000);
const 负责 = "pr_owner", 管理员 = "pr_admin", 原主 = "pr_prev";
const 号 = "13800001234", 码 = "138****1234";
const 文 = `改打 ${号}，座机 010-55551234`, 码文 = `改打 ${码}，座机 010-****`;

async function 造(客户在: boolean, 项目在 = false) {
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000021", salesOwnerId: 客户在 ? 原主 : 负责 } });
  const p = await prisma.project.create({ data: {
    name: "编造项目", customerId: c.id, ownerId: 项目在 ? "" : 负责, creatorId: 原主, phase: "线索", node: "潜客培育", remark: 文, nextStepText: 文,
    ...(项目在 ? { pooledAt: 刚才, poolPrevOwnerId: 原主 } : {}),
  } });
  if (客户在) await prisma.customerPool.create({ data: { customerId: c.id, userId: 原主, at: 刚才 } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: 文, participants: 文, content: "聊了报价", customerId: c.id, ownerId: 负责, occurredAt: 刚才, createdAt: 刚才, projectNode: { create: { projectId: p.id, node: "潜客培育" } } } });
  await prisma.auditLog.create({ data: { userId: 负责, userName: "编造", action: "create", entity: "FollowUp", entityId: f.id, summary: "记沟通", detail: JSON.stringify({ 写了下一步: true }) } });
  return { c, p, f };
}
const 用 = async <T,>(人: string, fn: () => Promise<T>) => { 桩.我 = 人; 忘掉企业版范围(); return 以谁的身份(人, fn); };
const 我 = (id: string) => ({ id, name: id, email: `${id}@t`, role: "SALES", title: "", avatar: null }) as never;
const 详情 = async (人: string, id: string) => {
  const r = await 用(人, () => 读项目详情(我(人), id));
  if (r.种 !== "有") throw new Error(`${人} 打不开`);
  return r.props.p;
};
const 备注 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).remark;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const [id, bizRole] of [[负责, "sales_mgr"], [管理员, "admin"], [原主, "sales"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  await 角色字典();
  await 异常类别字典();
  await 可选原因们();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("项目备注", () => {
  it.each([["负责人", 负责, true, false, 码文], ["系统管理员", 管理员, true, true, 码文], ["负责人", 负责, false, false, 文], ["系统管理员", 管理员, false, true, 文]] as const)("%s（%s）客户在公海 %s、项目在公海 %s", async (_名, 人, 客户在, 项目在, 要) => {
    const { p } = await 造(客户在, 项目在);
    expect((await 详情(人, p.id)).remark).toBe(要);
  });
  it("编辑弹窗、转给把打码样子原样带回：别的格照改，备注仍是原文", async () => {
    const { p } = await 造(true);
    const d = await 详情(负责, p.id);
    expect(await 用(负责, () => 编辑项目(p.id, { name: "换个名", ownerId: d.ownerId, amount: 5, currency: d.currency, remark: d.remark ?? "", contactId: null, 看到的: { name: d.name, amount: d.amount, currency: d.currency, remark: d.remark } }))).toMatchObject({ ok: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ name: "换个名", amount: 5, remark: 文 });
  });
  it("就地改：带打码段的拒存（客户刚被领走的旧页面也拒），整段重写的照存", async () => {
    const { p, c } = await 造(true);
    const 改 = (remark: string) => 用(负责, () => 编辑项目(p.id, { remark }));
    expect(await 改(`${码文}，急`)).toEqual({ ok: false, error: 打码不能存话 });
    expect(await 改("改打 138***，座机没人接")).toMatchObject({ ok: false });
    await prisma.customerPool.deleteMany({ where: { customerId: c.id } });
    expect(await 改(`${码文}，急`)).toMatchObject({ ok: false });
    expect(await 备注(p.id)).toBe(文);
    expect(await 改("只走邮件")).toMatchObject({ ok: true });
    expect(await 备注(p.id)).toBe("只走邮件");
  });
  it.each([["别人改成没号码的字", "对方已换号，走邮件"], ["别人清空了", null]] as const)("旧页面交回打码样子，库里备注已被%s：转给、弹窗、导入都不盖掉", async (_名, 现) => {
    const { p } = await 造(true);
    const d = await 详情(负责, p.id);
    await prisma.project.update({ where: { id: p.id }, data: { remark: 现 } });
    expect(await 用(负责, () => 编辑项目(p.id, { name: "换个名", ownerId: d.ownerId, amount: 5, currency: d.currency, remark: d.remark ?? "", contactId: null }))).toEqual({ ok: false, error: 打码不能存话 });
    await expect(prisma.$transaction(async (tx) => 导入改项目(tx as never, p.id, { remark: 码文 }, (await 导入读项目(tx as never, p.id))!, 现在.toISOString(), 负责, false))).rejects.toThrow("打码");
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ name: "编造项目", remark: 现 });
  });
  it("客户不在公海、原备注没号码：手写的打码样子照存", async () => {
    const { p } = await 造(false);
    await prisma.project.update({ where: { id: p.id }, data: { remark: "没号码" } });
    expect(await 用(负责, () => 编辑项目(p.id, { remark: `只记得 ${码}` }))).toMatchObject({ ok: true });
    expect(await 备注(p.id)).toBe(`只记得 ${码}`);
  });
  it("导入改备注：没动的换回，动过带码的不写，撤回导入照还原", async () => {
    const { p } = await 造(true);
    const 导 = (remark: string, 撤回 = false) => prisma.$transaction(async (tx) => 导入改项目(tx as never, p.id, { remark }, (await 导入读项目(tx as never, p.id))!, 现在.toISOString(), 负责, 撤回));
    await 导(码文);
    expect(await 备注(p.id)).toBe(文);
    await expect(导(`${码文}，急`)).rejects.toThrow("打码");
    expect(await 备注(p.id)).toBe(文);
    await 导(`${码文}，急`, true);
    expect(await 备注(p.id)).toBe(`${码文}，急`);
  });
});

describe("公海码换回", () => {
  const 换 = async (交回: string, 原: string) => 公海码换回(交回, 原, (await 造(true)).c.id);
  it("原文自己写着同样的打码段、又有同一个号的整号：改一个字就拒，不丢号", async () => {
    const 原 = `登记 ${码}，实打 ${号}`;
    expect(await 换(`登记 ${码}，实打 ${码}`, 原)).toBe(原);
    expect(await 换(`登记 ${码}，实打 ${码}。`, 原)).toBeNull();
    expect(await 换(`实打 ${码}`, 原)).toBeNull();
  });
  it("原文自己写的打码段、没有对应整号的：留着照存", async () => {
    expect(await 换(`老号 ${码}，新号作废`, `老号 ${码}，新号 13900005678`)).toBe(`老号 ${码}，新号作废`);
  });
  it.each(["**急** 明天回", "***重要*** 先发样", "**3天** 内回", "尺寸 5*8"])("不是号码打码段的星号照存：%s", async (s) => {
    expect(await 换(s, 文)).toBe(s);
  });
  it.each(["打 138***", "打 **1234", "打 13**12", "座机 010-**", "打 ****"])("改残了的打码段照样拒：%s", async (s) => {
    expect(await 换(s, 文)).toBeNull();
  });
  it.each([["没号码的字", "走邮件"], ["空", ""], ["没填过", null]] as const)("原文现在是%s：在公海时打码段拒、强调的星号照存，不在公海都照存", async (_名, 原) => {
    const 海 = (await 造(true)).c.id;
    for (const s of [码文, "座机 010-****", "改打 **急**"]) {
      expect.soft(await 公海码换回(s, 原, 海), s).toBe(s.includes("****") ? null : s);
      expect.soft(await 公海码换回(s, 原, async () => false), s).toBe(s);
    }
  });
  it("拒存的话告诉人怎么办", () => expect(打码不能存话).toContain("把带星号的地方删掉或重写"));
});

describe("改沟通的接线", () => {
  const 底 = { type: "PHONE", content: "聊了报价", occurredAt: 刚才.toISOString() };
  it("下一步：没动的换回原文只改时间，动过还带码的拒", async () => {
    const { p, f } = await 造(true);
    const 改 = (下一步: string) => 用(负责, () => 改项目沟通(p.id, f.id, { ...底, 下一步, 下一步时间: "2001-02-02 10:00" } as never));
    expect(await 改(`${码文}。`)).toEqual({ ok: false, error: 打码不能存话 });
    const r = await 改(码文);
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("提示");
    const 后 = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(后.nextStepText).toBe(文);
    expect(后.nextStepAt).not.toBeNull();
  });
  it("下一步、标题、正文、参与人：原文已被别人改成没号码的，旧页面交回的打码样子拒", async () => {
    const { p, c, f } = await 造(true);
    await prisma.project.update({ where: { id: p.id }, data: { nextStepText: "发样品" } });
    await prisma.followUp.update({ where: { id: f.id }, data: { title: "报价", participants: null } });
    expect(await 用(负责, () => 改项目沟通(p.id, f.id, { ...底, 下一步: 码文, 下一步时间: "2001-02-02 10:00" } as never))).toEqual({ ok: false, error: 打码不能存话 });
    for (const 格 of ["title", "content", "participants"]) {
      const r = await 用(负责, () => saveFollowUp({ id: f.id, customerId: c.id, type: "PHONE", content: "聊了报价", title: "报价", participants: null, status: "已完成", occurredAt: 刚才.toISOString(), [格]: 码文 } as never));
      expect.soft(r, 格).toEqual({ ok: false, error: 打码不能存话 });
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).nextStepText).toBe("发样品");
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ title: "报价", content: "聊了报价", participants: null });
  });
  it.each(["title", "participants"] as const)("%s：没动的换回原文，动过还带码的拒", async (格) => {
    const { c, f } = await 造(true);
    const 存 = (v: string) => 用(负责, () => saveFollowUp({ id: f.id, customerId: c.id, type: "PHONE", content: "聊了报价", title: 文, participants: 文, status: "已完成", occurredAt: 刚才.toISOString(), [格]: v } as never));
    expect(await 存(`${码文}。`)).toEqual({ ok: false, error: 打码不能存话 });
    expect(await 存(码文)).toMatchObject({ ok: true });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } }))[格]).toBe(文);
  });
});

it.each([[true, 码文], [false, 文]] as const)("客户页待办栏的下一步文字：客户在公海 %s", async (客户在, 要) => {
  const { c } = await 造(客户在);
  const [, 去处] = await 用(负责, () => 客户页沟通两样(我(负责), c.id));
  expect(去处.map((x) => x.下一步文字)).toEqual([要]);
  expect((await 用(负责, () => 跟进去处们(我(负责), c.id))).map((x) => x.下一步文字)).toEqual([要]);
});

describe("AI 这边的项目下一步", () => {
  const 某天 = (n: number) => 北京日(new Date(现在.getTime() + n * 86_400_000));
  const 写 = (id: string, 字: string) => 用(负责, () => 写项目下一步({ id: 负责, name: "编造", role: "SALES" }, id, 字, 某天(2), 现在));
  const 下一步 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).nextStepText;
  it.each([[true, 码文], [false, 文]] as const)("AI 列项目、计划卡「会替换现在的下一步」：客户在公海 %s", async (客户在, 要) => {
    const { c } = await 造(客户在);
    const r = await 用(负责, () => TOOLS.find((t) => t.name === "list_projects")!.run({}, { userId: 负责, userName: "编造", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
    expect.soft((r.data as { 项目: { 下一步: string | null }[] }).项目.map((x) => x.下一步)).toEqual([要]);
    expect.soft((await 用(负责, () => 读计划可选项目({ id: 负责, name: "编造", role: "SALES" }, c.id))).项目们.map((x) => x.原下一步文字)).toEqual([要]);
  });
  it("计划卡写下一步：没动的打码样子换回原文，动过还带码的拒，重写的照存", async () => {
    const { p } = await 造(true);
    expect(await 写(p.id, `${码文}，再约`)).toEqual({ ok: false, error: 打码不能存话 });
    expect(await 下一步(p.id)).toBe(文);
    expect(await 写(p.id, 码文)).toMatchObject({ ok: true });
    expect(await 下一步(p.id)).toBe(文);
    expect(await 写(p.id, "约见面")).toMatchObject({ ok: true });
    expect(await 写(p.id, 码文)).toEqual({ ok: false, error: 打码不能存话 });
    expect(await 下一步(p.id)).toBe("约见面");
  });
});
