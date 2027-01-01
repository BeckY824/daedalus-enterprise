/**
 * 撞上时另记的跟进计划认得是哪个项目的（T-1472 叠 T-1360）：撤回合并、换客户跟着走，丢单一起关（T-1436），删那条沟通收得走。
 * 数据全是编的；时钟固定注入。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 删项目沟通, 改项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 下一步版of } from "@/lib/biz-core/follow-next-step";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 项目换客户, 撤销换客户 } from "@/lib/enterprise/project-move-customer";
import { savePlan } from "@/app/(app)/customers/[id]/actions"; import { completePlan } from "@/actions/task-actions";
import { 改项目节点 } from "@/lib/biz-core/node-write";
import { 北京日 } from "./helpers/beijing-date";

const 天 = 86_400_000;
/** 随便一个北京上午 10 点，只当固定时钟用 */
const T0 = 20_000 * 天 + 2 * 3_600_000;
const 日 = (n: number) => 北京日(T0 + n * 天);
const 刻 = (n: number) => new Date(T0 + n * 天);
const 墙 = (n: number) => `${日(n)} 10:00`;
let 我: string, 同事: string, 客户: string, 项目: string;
const 当 = (id: string, name: string, role = "SALES") => { mocks.user = { ...mocks.user, id, name, role }; };
const 当我 = () => 当(我, "小王");
const 当同事 = () => 当(同事, "老周", "ADMIN");

const 下一步 = () => raw.project.findUniqueOrThrow({ where: { id: 项目 }, select: { nextStepText: true, nextStepAt: true } });
const 看到 = async () => 下一步版of(项目, await 下一步());
const 设 = (nextStepText: string | null, nextStepAt: Date | null) => raw.project.update({ where: { id: 项目 }, data: { nextStepText, nextStepAt } });
let 序 = 0;
const 记 = async (x: Record<string, unknown> = {}) => {
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: `聊了报价第 ${++序} 回`, occurredAt: 墙(-1), 阶段: "线索", 明确回复: true, 下一步: "丙：寄样品", 下一步时间: 墙(5), ...x } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  return r as typeof r & { followUpId: string; 撞上话?: string };
};
const 丙 = { nextStepText: "丙：寄样品", nextStepAt: 刻(5) };
const 删 = async (id: string) => expect(await 删项目沟通(项目, id)).toEqual({ ok: true });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (name: string, role: string, bizRole: string) => {
    const id = (await raw.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  同事 = await 人("老周", "ADMIN", "director");
  我 = await 人("小王", "SALES", "sales_mgr");
  当我();
  客户 = (await raw.customer.create({ data: { contacts: { create: { name: "编造联系人", isPrimary: true } }, name: "编造公司", phone: "13800000001", salesOwnerId: 我 } })).id;
  项目 = (await raw.project.create({ data: { customerId: 客户, ownerId: 我, creatorId: 我, name: "编造项目", phase: "线索", node: "潜客培育", nextStepText: "甲：发报价", nextStepAt: 刻(2) } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 同事走真入口记一条沟通，把下一步改成乙 */
const 同事改成乙 = async (x: Record<string, unknown> = {}) => { 当同事(); await 记({ 下一步: "乙：约见面", 下一步时间: 墙(3), ...x }); 当我(); };

const 撞 = async () => {
  const 人 = (await raw.contact.findFirstOrThrow({ where: { name: "编造联系人" } })).id;
  const 下一步版 = await 看到();
  await 同事改成乙({ contactId: 人 });
  const r = await 记({ 下一步版, contactId: 人 });
  const p = (await raw.followPlan.findMany({ where: { subject: "乙：约见面" } }))[0];
  expect(p).toBeTruthy();
  return { r, p };
};
const 并 = async () => {
  await raw.project.update({ where: { id: 项目 }, data: { contactId: (await raw.contact.findFirstOrThrow({ where: { customerId: 客户 } })).id } });
  const 甲 = (await raw.customer.create({ data: { name: "编造公司留下", phone: "13800000002", salesOwnerId: 同事, contacts: { create: { name: "编造留下人", isPrimary: true } }, extra: { create: { whatsapp: "+8613800000012" } } } })).id;
  await raw.customerExtra.create({ data: { customerId: 客户, whatsapp: "+8613800000011" } });
  const 管 = { id: 同事, name: "老周", role: "ADMIN" };
  当同事();
  const m = await 执行合并(raw as never, 甲, 客户, 管 as never, { 已核对: true, 现在: new Date(Date.now()) });
  if (!m.ok) throw new Error(JSON.stringify(m));
  vi.setSystemTime(new Date(Date.now() + 60_000)); 忘掉企业版范围(); 当我();
  return { 甲, 管, id: (await raw.entCustomerMerge.findFirstOrThrow({ where: { intoId: 甲 } })).id };
};

const 过一分 = () => vi.setSystemTime(new Date(Date.now() + 60_000));
const 计划 = (id: string) => raw.followPlan.findUnique({ where: { id } });
const 乙事 = { nextStepText: "乙：约见面", nextStepAt: 刻(3) };

describe("合并、换客户跟着项目走，删那条沟通仍收得走", () => {
  it.each([["合并后撞上", true], ["合并前撞上", false]])("%s，撤回合并：计划回乙家；再删沟通退回同事那件、计划 0 条", async (_, 后) => {
    let x: Awaited<ReturnType<typeof 撞>> | undefined;
    if (!后) { x = await 撞(); 过一分(); }
    const m = await 并();
    if (后) { await raw.project.update({ where: { id: 项目 }, data: { ownerId: 我 } }); x = await 撞(); }
    expect((await 计划(x!.p.id))?.customerId).toBe(m.甲);
    过一分(); 当同事();
    const 撤 = await 撤回合并(raw as never, m.id, m.管 as never, new Date(Date.now()));
    expect(撤.ok, JSON.stringify(撤)).toBe(true);
    expect(await 计划(x!.p.id)).toMatchObject({ customerId: 客户, tagProjectId: 项目 });
    过一分(); 忘掉企业版范围(); 当我();
    await 删(x!.r.followUpId);
    expect(await 下一步()).toEqual(乙事);
    expect(await raw.followPlan.count()).toBe(0);
  });

  const 换过去 = async () => {
    const 丁家 = (await raw.customer.create({ data: { name: "编造公司另一家", phone: "13800000003", salesOwnerId: 我, contacts: { create: { name: "编造另一人", isPrimary: true } } } })).id;
    const 管 = { id: 同事, name: "老周", role: "ADMIN" };
    过一分(); 当同事();
    const r = await 项目换客户(prisma, 项目, 丁家, 管 as never, new Date(Date.now()));
    if (!r.ok) throw new Error(JSON.stringify(r));
    过一分(); 忘掉企业版范围(); 当我();
    return { 丁家, 退: async () => { 当同事(); expect(await 撤销换客户(prisma, r.logId, 管 as never, new Date(Date.now()))).toEqual({ ok: true }); 过一分(); 忘掉企业版范围(); 当我(); } };
  };
  it.each([["换过去就删", false], ["撤销换客户再删", true]])("项目单独换客户，%s：计划跟着走，删完 0 条", async (_, 要退) => {
    const { r, p } = await 撞();
    const { 丁家, 退 } = await 换过去();
    expect((await 计划(p.id))?.customerId).toBe(丁家);
    if (要退) { await 退(); expect((await 计划(p.id))?.customerId).toBe(客户); }
    await 删(r.followUpId);
    expect(await 下一步()).toEqual(乙事);
    expect(await raw.followPlan.count()).toBe(0);
  });

  it("换客户后改沟通、写回同事那件：另记的计划也收得走", async () => {
    const { r, p } = await 撞();
    await 换过去();
    await raw.followUp.update({ where: { id: r.followUpId }, data: { contactId: null } }); // 选着原客户联系人的，换客户后改沟通本来就不让存
    const 改了 = await 改项目沟通(项目, r.followUpId, { type: "PHONE", content: "改过的内容", occurredAt: 墙(-1), 阶段: "线索", 明确回复: true, 下一步: "乙：约见面", 下一步时间: 墙(5) } as never);
    expect(改了.ok, JSON.stringify(改了)).toBe(true);
    expect((await 下一步()).nextStepText).toBe("乙：约见面");
    expect(await 计划(p.id)).toBeNull();
  });

  it.each(["日子", "事项", "方式", "负责人", "完成"])("同事改了计划的%s再删沟通：计划留着，下一步清空", async (哪格) => {
    const { r, p } = await 撞();
    过一分(); 当同事();
    if (哪格 === "完成") await completePlan(p.id);
    else if (哪格 === "负责人") await raw.followPlan.update({ where: { id: p.id }, data: { ownerId: 同事 } });
    else await savePlan({ id: p.id, customerId: 客户, subject: 哪格 === "事项" ? "乙：改成上门" : p.subject, plannedAt: 哪格 === "日子" ? 墙(8) : 墙(3), method: 哪格 === "方式" ? "微信" : p.method, updatedAt: p.updatedAt.toISOString() } as never);
    const 前 = await 计划(p.id);
    expect(前!.updatedAt).not.toEqual(p.updatedAt);
    过一分(); 当我();
    await 删(r.followUpId);
    expect(await 计划(p.id)).toEqual(前);
    expect(await 下一步()).toEqual({ nextStepText: null, nextStepAt: null });
  });
});

describe("丢单一起关、改回一起带回", () => {
  const 底 = { phase: "线索", node: "潜客培育" };
  const 转 = async (从: string | null, 到: string | null) => {
    过一分();
    await prisma.$transaction((tx) => 改项目节点(tx, { projectId: 项目, 从: { ...底, result: 从 }, 到: { ...底, result: 到 }, 操作人: { id: 我 }, 另写: {}, 留痕: { userId: 我, at: new Date(Date.now()) } } as never));
    过一分();
  };
  const 造 = (subject: string, 补: Record<string, unknown> = {}) => raw.followPlan.create({ data: { subject, plannedAt: 刻(4), customerId: 客户, ownerId: 我, ...补 } });
  const 全 = async () => Object.fromEntries((await raw.followPlan.findMany()).map((x) => [x.subject, x.done]));
  const 尾 = "（项目丢单，自动关闭）";

  it("三种计划都关、都带回，各一份；别的项目的、没标项目的不动；带回后删沟通照样收走", async () => {
    const { r } = await 撞();
    const 别 = (await raw.project.create({ data: { customerId: 客户, ownerId: 我, creatorId: 我, name: "编造项目二", ...底 } })).id;
    await 造("系统排的", { projectId: 项目 });
    await 造("人手选的", { tagProjectId: 项目 });
    await 造("别的项目的", { tagProjectId: 别 });
    await 造("系统给别的项目排的", { projectId: 别, tagProjectId: 项目 });
    await 造("没标项目的");
    const 前 = await 全();
    expect(Object.keys(前)).toHaveLength(6);
    await 转(null, "丢单");
    expect(await 全()).toEqual({
      [`乙：约见面${尾}`]: true, [`系统排的${尾}`]: true, [`人手选的${尾}`]: true, 别的项目的: false, 系统给别的项目排的: false, 没标项目的: false,
    });
    await 转("丢单", null);
    expect(await 全()).toEqual(前);
    await 删(r.followUpId);
    expect(await 下一步()).toEqual(乙事);
    expect(await raw.followPlan.count()).toBe(5);
  });

  it("异常状态（取消）：照旧不关", async () => {
    await 撞();
    await 转(null, "取消");
    expect(await 全()).toEqual({ "乙：约见面": false });
  });

  it("选了项目的待办也关、改回带回；别的项目、没选项目、系统提醒的不动", async () => {
    const 别 = (await raw.project.create({ data: { customerId: 客户, ownerId: 我, creatorId: 我, name: "编造项目二", ...底 } })).id;
    const 待 = (title: string, tagProjectId: string | null) => raw.task.create({ data: { title, customerId: 客户, ownerId: 我, tagProjectId } });
    await 待("寄样", 项目);
    await 待("别的项目的", 别);
    await 待("没选项目的", null);
    await 待("编造公司已回到线索公海", 项目);
    const 看 = async () => Object.fromEntries((await raw.task.findMany()).map((x) => [x.title, x.done]));
    const 前 = await 看();
    await 转(null, "丢单");
    const { 寄样: _, ...其余 } = 前;
    expect(await 看()).toEqual({ ...其余, [`寄样${尾}`]: true });
    await 转("丢单", null);
    expect(await 看()).toEqual(前);
  });

  it("丢单后人改了期、重开又勾完：改回时都不盖", async () => {
    const 改期 = await 造("要改期的", { tagProjectId: 项目 }), 勾完 = await 造("要勾完的", { tagProjectId: 项目 });
    const 办 = await raw.task.create({ data: { title: "跟进「编造项目」报价", customerId: 客户, ownerId: 我 } });
    await 转(null, "丢单");
    const 关着 = (await 计划(改期.id))!;
    expect(关着.done).toBe(true);
    await savePlan({ id: 改期.id, customerId: 客户, subject: 关着.subject, plannedAt: 墙(9), method: 关着.method, updatedAt: 关着.updatedAt.toISOString() } as never);
    await completePlan(勾完.id, false); await completePlan(勾完.id);
    await raw.task.update({ where: { id: 办.id }, data: { doneAt: new Date(Date.now()) } });
    const 人勾 = await 计划(勾完.id);
    expect(人勾!.done).toBe(true);
    await 转("丢单", null);
    expect(await 计划(改期.id)).toMatchObject({ subject: "要改期的", done: false, plannedAt: 刻(9) });
    expect(await 计划(勾完.id)).toEqual(人勾);
    expect((await raw.task.findUniqueOrThrow({ where: { id: 办.id } })).done).toBe(true);
  });
});
