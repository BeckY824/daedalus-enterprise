/**
 * T-0775 撤回客户合并：合并之后在项目上新记的，跟项目一起拆开。
 *   - 项目回被并方：新记的沟通、卡点、终止凭证、培育 / 回访计划（没做完、做完的）、重复咨询待办、异议都跟回去
 *   - 项目本来就是留下方的、只挂客户没挂项目的：不动
 *   - 项目被改过、整组留在留下方的：它的计划也留下，不和项目分开
 *   - 老的合并单（明细里没有后来加的几样）照样撤得回；和别人同时记、两人同时点撤回都不落单
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 现在 } from "./helpers/score-clock";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 记项目沟通 } from "@/lib/project/db";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 乙: 人, 丙: 人;
let 序 = 0;
const 后 = (秒: number) => new Date(现在.getTime() + 秒 * 1000);

async function 造人(email: string, name: string, role: string, bizRole: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role };
}
const 客户 = async () =>
  (await raw.customer.create({ data: { name: `测试客户${++序}`, phone: "", salesOwnerId: 乙.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
const 项目 = async (customerId: string, 补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "明确需求", ...补 } })).id;
const 沟通 = async (customerId: string, projectId: string | null, ownerId = 乙.id) => {
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "沟通", content: "x", customerId, ownerId, occurredAt: 后(5) } });
  if (projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "明确需求" } });
  return f.id;
};
const 卡点 = async (customerId: string, projectId: string, creatorId = 乙.id) =>
  (await raw.entBlocker.create({ data: { code: `BLK-${++序}`, projectId, customerId, phase: "商机", type: "轻度卡点", impact: "短期不影响", obstacle: "x", description: "x", dueDays: 3, dueAt: 后(9999), creatorId } })).id;
const 凭证 = async (customerId: string, projectId: string | null, createdById = 乙.id) => {
  const a = await raw.attachment.create({ data: { name: "终止.jpg", mime: "image/jpeg", size: 1, sha256: "c".repeat(64), tag: "终止凭证", userId: createdById } });
  return (await raw.entInvalidProof.create({ data: { customerId, projectId, attachmentId: a.id, createdById } })).id;
};
const 计划 = async (customerId: string, 补: Record<string, unknown> = {}) =>
  (await raw.followPlan.create({ data: { subject: "计划", plannedAt: 后(9999), customerId, ownerId: 乙.id, ...补 } })).id;
const 任务 = async (customerId: string, 补: Record<string, unknown> = {}) =>
  (await raw.task.create({ data: { title: "待办", customerId, ownerId: 乙.id, ...补 } })).id;
const 待办 = async (customerId: string, projectId: string, 补: Record<string, unknown> = {}) =>
  (await raw.entRepeatTodo.create({ data: { customerId, projectId, ownerId: 乙.id, triggerUserId: 丙.id, dueAt: 后(9999), createdAt: 后(-100), ...补 } })).id;
const 异议 = async (customerId: string, projectId: string | null, status = "待裁定") =>
  (await raw.entTransferObjection.create({ data: { ownerLogId: `log${++序}`, customerId, projectId, kind: projectId ? "项目" : "客户", targetKey: projectId ?? "customer", targetName: "对象", objectorUserId: 丙.id, operatorUserId: 老板.id, toOwnerId: 乙.id, status, expiresAt: 后(9999), createdAt: 后(-100) } })).id;

type 表名 = "task" | "followUp" | "entBlocker" | "entInvalidProof" | "followPlan" | "entRepeatTodo" | "entTransferObjection";
const 在谁 = async (表: 表名, id: string): Promise<string> =>
  (await (raw[表] as unknown as { findUniqueOrThrow(a: object): Promise<{ customerId: string }> }).findUniqueOrThrow({ where: { id }, select: { customerId: true } })).customerId;
/** 几样东西现在各在谁名下，拿名字比，红的时候一眼看得出漏了哪样 */
const 都在 = async (们: Record<string, [表名, string]>) =>
  Object.fromEntries(await Promise.all(Object.entries(们).map(async ([k, [t, id]]) => [k, await 在谁(t, id)] as const)));
const 全是 = (们: object, c: string) => Object.fromEntries(Object.keys(们).map((k) => [k, c]));/** b 并进 a，回合并单 id */
const 并 = async (a: string, b: string) => {
  const r = await 执行合并(prisma, a, b, 乙, { 已核对: true, 现在 });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};
const 撤 = (id: string) => 撤回合并(prisma, id, 乙, 后(10));
const 新 = { createdAt: 后(3) };
/** 合并之后（客户 = 留下方）在项目 p 上新记的一整套 */
const 新记一套 = async (a: string, p: string): Promise<Record<string, [表名, string]>> => {
  const 异 = async (status: string) => { const id = await 异议(a, p, status); await raw.entTransferObjection.update({ where: { id }, data: 新 }); return id; };
  return {
    沟通: ["followUp", await 沟通(a, p, 丙.id)], 卡点: ["entBlocker", await 卡点(a, p, 丙.id)], 凭证: ["entInvalidProof", await 凭证(a, p, 丙.id)],
    进行中培育计划: ["followPlan", await 计划(a, { projectId: p, autoBy: "mql-nurture", ownerId: 丙.id })], 已完成培育计划: ["followPlan", await 计划(a, { projectId: p, done: true, doneAt: 后(5) })],
    进行中回访计划: ["followPlan", await 计划(a, { afterSaleProjectId: p })], 已完成回访计划: ["followPlan", await 计划(a, { afterSaleProjectId: p, done: true, doneAt: 后(5) })],
    选了项目的计划: ["followPlan", await 计划(a, { tagProjectId: p })], 选了项目的待办: ["task", await 任务(a, { tagProjectId: p, ownerId: 丙.id })],
    待选待办: ["entRepeatTodo", await 待办(a, p, 新)], 选过的待办: ["entRepeatTodo", await 待办(a, p, { ...新, status: "自己继续跟" })],
    可提异议: ["entTransferObjection", await 异("可提")], 待裁定异议: ["entTransferObjection", await 异("待裁定")], 待手工退回异议: ["entTransferObjection", await 异("待手工退回")], 维持的异议: ["entTransferObjection", await 异("维持")],
  };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN", "director");
  乙 = await 造人("yi", "乙", "SALES", "sales");
  丙 = await 造人("bing", "丙", "SALES", "sales");
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  忘掉企业版范围();
  invalidateSettingsCache();
});
describe("撤回客户合并：合并后在项目上新记的跟项目走", () => {
  it("项目回被并方，新记的都跟回去；留下方自己的项目、只挂客户的不动", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [pa, pb] = [await 项目(a), await 项目(b)];
    const 单 = await 并(a, b);
    const 跟 = await 新记一套(a, pb);
    const 留 = await 新记一套(a, pa);
    const 只挂客户: Record<string, [表名, string]> = {
      沟通: ["followUp", await 沟通(a, null)], 凭证: ["entInvalidProof", await 凭证(a, null)], 待办: ["task", await 任务(a)], 计划: ["followPlan", await 计划(a)], 做完的计划: ["followPlan", await 计划(a, { done: true, doneAt: 后(5) })], 客户异议: ["entTransferObjection", await 异议(a, null, "可提")],
    };
    expect(await 撤(单)).toEqual({ ok: true, 没还原: [] });
    expect([(await raw.project.findUniqueOrThrow({ where: { id: pa } })).customerId, (await raw.project.findUniqueOrThrow({ where: { id: pb } })).customerId]).toEqual([a, b]);
    expect(await 都在(跟)).toEqual(全是(跟, b));
    expect(await 都在(留)).toEqual(全是(留, a));
    expect(await 都在(只挂客户)).toEqual(全是(只挂客户, a));
  });

  it("合并前就有的照旧各回各家：被并方项目的、只挂被并方的都回去，留下方的不动", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [pa, pb] = [await 项目(a), await 项目(b)];
    const 套 = async (c: string, p: string): Promise<Record<string, [表名, string]>> => ({
      沟通: ["followUp", await 沟通(c, p)], 凭证: ["entInvalidProof", await 凭证(c, p)], 计划: ["followPlan", await 计划(c, { projectId: p })], 做完的计划: ["followPlan", await 计划(c, { afterSaleProjectId: p, done: true })],
      选了项目的待办: ["task", await 任务(c, { tagProjectId: p })], 客户待办: ["task", await 任务(c)],
      待办: ["entRepeatTodo", await 待办(c, p)], 可提异议: ["entTransferObjection", await 异议(c, p, "可提")], 客户计划: ["followPlan", await 计划(c)], 客户凭证: ["entInvalidProof", await 凭证(c, null)],
    });
    const [甲的, 乙的] = [await 套(a, pa), await 套(b, pb)];
    expect(await 撤(await 并(a, b))).toEqual({ ok: true, 没还原: [] });
    expect(await 都在(甲的)).toEqual(全是(甲的, a));
    expect(await 都在(乙的)).toEqual(全是(乙的, b));
  });

  it("项目被改过、整组留在留下方：它的培育 / 回访计划也留下并写明，客户级计划照常回去", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [ch, ch2] = await Promise.all(["甲", "乙"].map((n) => raw.channel.create({ data: { name: `测试渠道|${n}`, channelOwnerId: 丙.id } })));
    await raw.customer.update({ where: { id: b }, data: { channelId: ch.id } });
    const pb = await 项目(b);
    const 随项目: Record<string, [表名, string]> = { 培育计划: ["followPlan", await 计划(b, { projectId: pb })], 回访计划: ["followPlan", await 计划(b, { afterSaleProjectId: pb })], 做完的: ["followPlan", await 计划(b, { projectId: pb, done: true })],
      选了项目的计划: ["followPlan", await 计划(b, { tagProjectId: pb })], 选了项目的待办: ["task", await 任务(b, { tagProjectId: pb })] };
    const 客户级: Record<string, [表名, string]> = { 客户计划: ["followPlan", await 计划(b)], 客户待办: ["task", await 任务(b)] };
    const 单 = await 并(a, b);
    await raw.project.update({ where: { id: pb }, data: { channelId: ch2.id } });
    const 新的 = await 新记一套(a, pb);
    const u = await 撤(单);
    if (!u.ok) throw new Error(u.error);
    expect((await raw.project.findUniqueOrThrow({ where: { id: pb } })).customerId).toBe(a);
    expect(await 都在(随项目)).toEqual(全是(随项目, a));
    expect(await 都在(新的)).toEqual(全是(新的, a));
    expect(await 都在(客户级)).toEqual(全是(客户级, b));
    for (const [, id] of Object.values(随项目)) expect(u.没还原.find((x) => x.id === id)?.原因).toBe("随项目留在原处");
  });

  it("老的合并单：明细里没有后来加的几样，照样撤得回，新记的也跟回去", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const pb = await 项目(b);
    const 单 = await 并(a, b);
    const 行 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: 单 } });
    const { 取早: _1, 改指, ...老 } = JSON.parse(行.detail) as Record<string, unknown> & { 改指: Record<string, string[]> };
    const { "entInvalidProof.customerId": _2, "entCustomerResearch.customerId": _3, ...老改指 } = 改指;
    await raw.entCustomerMerge.update({ where: { id: 单 }, data: { detail: JSON.stringify({ ...老, 改指: 老改指 }) } });
    const 跟 = await 新记一套(a, pb);
    expect(await 撤(单)).toEqual({ ok: true, 没还原: [] });
    expect(await 都在(跟)).toEqual(全是(跟, b));
  });

  it("两人同时：丙在项目上记沟通、乙点撤回，谁先都不落单；两人同时点撤回只成一次", async () => {
    for (const 次 of ["丙先点", "乙先点"]) {
      const [a, b] = [await 客户(), await 客户()];
      // 合并后留下的客户有两位联系人：项目要有主联系人，记项目沟通才默认带得上（T-0727）
      const pb = await 项目(b, { contactId: (await raw.contact.findFirstOrThrow({ where: { customerId: b } })).id });
      await raw.projectMember.create({ data: { projectId: pb, userId: 丙.id, inviteStatus: "JOINED" } });
      const 单 = await 并(a, b);
      const 跟 = await 新记一套(a, pb);
      const 记 = () => 记项目沟通({ id: 丙.id, role: 丙.role }, pb, { type: "PHONE", content: "客户确认了方案，下周给答复", occurredAt: 现在.toISOString(), 阶段: "商机" }, 后(5));
      const 撤们 = () => Promise.all([撤(单), 撤回合并(prisma, 单, 老板, 后(10))]);
      const [f, 两次] = 次 === "丙先点" ? await Promise.all([记(), 撤们()]) : await Promise.all([撤们(), 记()]).then(([u, f]) => [f, u] as const);
      expect(两次.filter((u) => u.ok), 次).toHaveLength(1);
      expect(f).toMatchObject({ ok: true });
      expect((await raw.project.findUniqueOrThrow({ where: { id: pb } })).customerId).toBe(b);
      跟.同时记的沟通 = ["followUp", f.followUpId!];
      expect(await 都在(跟), 次).toEqual(全是(跟, b));
    }
  });
});
