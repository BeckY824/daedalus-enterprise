/**
 * T-0767 项目换客户 / 撤销 / 导入：跟着项目的东西不落单。
 *   - 换客户：培育计划、售后回访计划、待选的重复咨询待办、没了结的项目异议跟到新客户（原来只挪沟通、卡点、凭证）
 *   - 撤销：换完以后新记的（含别人记的）也跟项目回原客户；只挂客户的不动；目标客户的人补挂靠到原客户
 *   - 上线前换的、还在撤销时限内的：日志里没有新加的几样，照样撤得回
 *   - 导入：不改已有项目的所属客户，说明进「没写进去的」；撤回 / 恢复改过客户的老批次放行，挂着的跟着走
 *   - 守卫：表里既有项目列又有客户列的，都要登记「跟着挪」或「不挪 + 理由」
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 现在 } from "./helpers/score-clock";
import { 北京日 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 项目换客户, 项目换客户预览, 撤销换客户, 挂靠说明 } from "@/lib/enterprise/project-move-customer";
import { 记项目沟通 } from "@/lib/project/db";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 改项目, 读项目 } from "@/lib/enterprise-import/project-target";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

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
const 全是 = (们: object, c: string) => Object.fromEntries(Object.keys(们).map((k) => [k, c]));
const 换 = async (p: string, 到: string) => {
  const r = await 项目换客户(prisma, p, 到, 乙, 现在);
  if (!r.ok) throw new Error(r.error);
  return r.logId;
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

describe("项目换客户：跟着项目的都过去", () => {
  it("计划、待选待办、没了结的异议跟到新客户，撤销再跟回；了结的、只挂客户的不动", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [p, 旁] = [await 项目(a), await 项目(a)];
    const 跟: Record<string, [表名, string]> = {
      沟通: ["followUp", await 沟通(a, p)], 卡点: ["entBlocker", await 卡点(a, p)], 凭证: ["entInvalidProof", await 凭证(a, p)],
      培育计划: ["followPlan", await 计划(a, { projectId: p, autoBy: "mql-nurture" })], 回访计划: ["followPlan", await 计划(a, { afterSaleProjectId: p })],
      选了项目的计划: ["followPlan", await 计划(a, { tagProjectId: p })], 选了项目的待办: ["task", await 任务(a, { tagProjectId: p })], 办完的待办: ["task", await 任务(a, { tagProjectId: p, done: true })],
      待选待办: ["entRepeatTodo", await 待办(a, p)], 待裁定异议: ["entTransferObjection", await 异议(a, p)], 可提异议: ["entTransferObjection", await 异议(a, p, "可提")],
    };
    const 不跟: Record<string, [表名, string]> = {
      客户沟通: ["followUp", await 沟通(a, null)], 客户凭证: ["entInvalidProof", await 凭证(a, null)], 客户计划: ["followPlan", await 计划(a)], 别的项目的回访又选了它: ["followPlan", await 计划(a, { afterSaleProjectId: 旁, tagProjectId: p })], 没选项目的待办: ["task", await 任务(a)],
      选过的待办: ["entRepeatTodo", await 待办(a, p, { status: "自己继续跟" })], 维持的异议: ["entTransferObjection", await 异议(a, p, "维持")], 客户异议: ["entTransferObjection", await 异议(a, null)],
    };
    const log = await 换(p, b);
    expect(await 都在(跟)).toEqual(全是(跟, b));
    expect(await 都在(不跟)).toEqual(全是(不跟, a));
    // 挪过去之后才选的待办、才裁的异议，撤销照样带回
    await raw.entRepeatTodo.update({ where: { id: 跟.待选待办[1] }, data: { status: "自己继续跟" } });
    await raw.entTransferObjection.update({ where: { id: 跟.待裁定异议[1] }, data: { status: "维持" } });
    expect(await 撤销换客户(prisma, log, 乙, 后(10))).toEqual({ ok: true });
    expect(await 都在(跟)).toEqual(全是(跟, a));
    expect(await 都在(不跟)).toEqual(全是(不跟, a));
  });
});

describe("撤销换客户：换完以后新记的也跟项目回去", () => {
  it("别人记的沟通、卡点、凭证、计划、待办都回原客户；目标客户自己的（没挂项目 / 挂别的项目）不动", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const p = await 项目(a);
    const 别的 = await 项目(b);
    const log = await 换(p, b);
    const 新: Record<string, [表名, string]> = {
      沟通: ["followUp", await 沟通(b, p, 丙.id)], 卡点: ["entBlocker", await 卡点(b, p, 丙.id)], 凭证: ["entInvalidProof", await 凭证(b, p, 丙.id)],
      培育计划: ["followPlan", await 计划(b, { projectId: p, ownerId: 丙.id })], 回访计划: ["followPlan", await 计划(b, { afterSaleProjectId: p })], 选了项目的待办: ["task", await 任务(b, { tagProjectId: p, ownerId: 丙.id })],
      待办: ["entRepeatTodo", await 待办(b, p, { createdAt: 后(3) })], 记了又选的待办: ["entRepeatTodo", await 待办(b, p, { createdAt: 后(3), status: "自己继续跟" })],
    };
    const 不动: Record<string, [表名, string]> = {
      客户沟通: ["followUp", await 沟通(b, null, 丙.id)], 别的项目的沟通: ["followUp", await 沟通(b, 别的)], 别的项目的卡点: ["entBlocker", await 卡点(b, 别的)], 客户计划: ["followPlan", await 计划(b)],
    };
    expect(await 撤销换客户(prisma, log, 乙, 后(10))).toEqual({ ok: true });
    expect(await 都在(新)).toEqual(全是(新, a));
    expect(await 都在(不动)).toEqual(全是(不动, b));
  });

  it("换完把目标客户的人加进项目：撤销后挂靠到原客户，原客户页看得到；换客户时挂过去的那几行照旧删掉", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [a1, b1] = await Promise.all([a, b].map(async (c) => (await raw.contact.findFirstOrThrow({ where: { customerId: c } })).id));
    const p = await 项目(a, { contactId: a1 });
    const log = await 换(p, b);
    await raw.projectContact.create({ data: { projectId: p, contactId: b1 } });
    expect(await 撤销换客户(prisma, log, 乙, 后(10))).toEqual({ ok: true });
    expect(await raw.contactCustomer.findMany({ where: { contactId: { in: [a1, b1] } }, select: { contactId: true, customerId: true, note: true } })).toEqual([{ contactId: b1, customerId: a, note: 挂靠说明 }]);
  });

  it("换之前项目上就有目标客户的人：撤销后不多挂到原客户；老日志没记当时名单的，谁都不补挂", async () => {
    for (const 老日志 of [false, true]) {
      const [a, b] = [await 客户(), await 客户()];
      const [b1] = await raw.contact.findMany({ where: { customerId: b } });
      const b2 = await raw.contact.create({ data: { name: "后加的人", customerId: b } });
      const p = await 项目(a);
      await raw.projectContact.create({ data: { projectId: p, contactId: b1.id } });
      const log = await 换(p, b);
      await raw.projectContact.create({ data: { projectId: p, contactId: b2.id } });
      if (老日志) {
        const 行 = await raw.auditLog.findUniqueOrThrow({ where: { id: log } });
        const { 换时联系人: _, ...老 } = JSON.parse(行.detail!) as Record<string, unknown>;
        await raw.auditLog.update({ where: { id: log }, data: { detail: JSON.stringify(老) } });
      }
      expect(await 撤销换客户(prisma, log, 乙, 后(10))).toEqual({ ok: true });
      expect((await raw.contactCustomer.findMany({ where: { customerId: a } })).map((x) => x.contactId), 老日志 ? "老日志" : "新日志").toEqual(老日志 ? [] : [b2.id]);
    }
  });

  it("上线前换的、还在时限内：老日志没有计划 / 待办 / 异议，计划本来就没挪；撤销后全在原客户", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const p = await 项目(a);
    const 旧沟通 = await 沟通(a, p);
    const log = await 换(p, b);
    const 行 = await raw.auditLog.findUniqueOrThrow({ where: { id: log } });
    const { 计划们: _1, 待办们: _2, 异议们: _3, ...老 } = JSON.parse(行.detail!) as Record<string, unknown>;
    await raw.auditLog.update({ where: { id: log }, data: { detail: JSON.stringify(老) } });
    const 们: Record<string, [表名, string]> = {
      旧沟通: ["followUp", 旧沟通], 新沟通: ["followUp", await 沟通(b, p, 丙.id)], 没挪的计划: ["followPlan", await 计划(a, { projectId: p })], 没挪的待办: ["entRepeatTodo", await 待办(a, p)],
    };
    expect(await 撤销换客户(prisma, log, 乙, 后(10))).toEqual({ ok: true });
    expect(await 都在(们)).toEqual(全是(们, a));
  });

  it("两人同时：乙点撤销、组员丙在项目上记沟通，谁先提交都不落单", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const p = await 项目(a);
    await raw.projectMember.create({ data: { projectId: p, userId: 丙.id, inviteStatus: "JOINED" } });
    for (const 次 of ["丙先提交", "同时，丙先点", "同时，乙先点"]) {
      const log = await 换(p, b);
      const 记 = () => 记项目沟通({ id: 丙.id, role: 丙.role }, p, { type: "PHONE", content: "客户确认了方案，下周给答复", occurredAt: 现在.toISOString(), 阶段: "商机" }, 后(5));
      const 撤 = () => 撤销换客户(prisma, log, 乙, 后(10));
      let f: Awaited<ReturnType<typeof 记>>, u: Awaited<ReturnType<typeof 撤>>;
      if (次 === "丙先提交") { f = await 记(); u = await 撤(); }
      else if (次 === "同时，丙先点") [f, u] = await Promise.all([记(), 撤()]);
      else [u, f] = await Promise.all([撤(), 记()]);
      expect(u).toEqual({ ok: true });
      expect(f).toMatchObject({ ok: true });
      expect((await raw.project.findUniqueOrThrow({ where: { id: p } })).customerId).toBe(a);
      expect(await 在谁("followUp", f.followUpId!)).toBe(a);
      // 换客户日志按时刻认最近一条：下一轮前把这一轮的挪到更早
      await raw.auditLog.updateMany({ where: { entity: "Project", entityId: p }, data: { at: 后(-999) } });
    }
  });
});

describe("有没了结的跨负责人合并申请：换客户和撤销都拦", () => {
  const 申请 = async (from: string, into: string, customerId: string, 补: Record<string, unknown> = {}) =>
    (await raw.entProjectMergeRequest.create({ data: { fromProjectId: from, fromOwnerId: 丙.id, intoProjectId: into, intoOwnerId: 乙.id, customerId, byUserId: 乙.id, confirmerRole: "系统管理员", snapshot: "{}", at: 后(-100), expiresAt: 后(9999), ...补 } })).id;

  it("待确认的，被并、留下两头都拦，预览和当场都写明怎么办；执行中的也拦", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [p, q] = [await 项目(a), await 项目(a)];
    const id = await 申请(q, p, a);
    for (const x of [p, q]) {
      const 看 = await 项目换客户预览(prisma, x, b, 乙, 现在);
      expect(看.能换).toBe(false);
      expect(看.原因.join()).toMatch(/合并申请.*发起人撤回.*系统管理员作废/);
      expect(await 项目换客户(prisma, x, b, 乙, 现在)).toMatchObject({ ok: false, error: expect.stringContaining("系统管理员作废") });
    }
    await raw.entProjectMergeRequest.update({ where: { id }, data: { status: "执行中" } });
    expect(await 项目换客户(prisma, p, b, 乙, 现在)).toMatchObject({ ok: false, error: expect.stringContaining("正在执行") });
    expect((await raw.project.findUniqueOrThrow({ where: { id: p } })).customerId).toBe(a);
  });

  it("过了期的、已撤回的、别的项目的不拦", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [p, q, 别] = [await 项目(a), await 项目(a), await 项目(a)];
    await 申请(q, p, a, { expiresAt: 现在 });
    await 申请(q, p, a, { status: "已撤回" });
    await 申请(q, 别, a);
    expect(await 项目换客户(prisma, p, b, 乙, 现在)).toMatchObject({ ok: true });
  });

  it("换完以后才发起的：撤销也拦（同「已合并」），撤回申请后撤得了", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const [p, q] = [await 项目(a), await 项目(b)];
    const log = await 换(p, b);
    const id = await 申请(q, p, b);
    expect(await 撤销换客户(prisma, log, 乙, 后(10))).toMatchObject({ ok: false, error: expect.stringContaining("合并申请") });
    await raw.entProjectMergeRequest.update({ where: { id }, data: { status: "已撤回" } });
    expect(await 撤销换客户(prisma, log, 乙, 后(10))).toEqual({ ok: true });
  });
});

describe("导入不改已有项目的所属客户", () => {
  const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
  const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "测试甲公司", "13800000001", "乙"], ["C2", "测试丙公司", "13800000002", "乙"]]);
  const 商机表 = (c: string, 名 = "服务器采购") => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段"], [["O1", c, 名, "解决方案"]]);
  const 跟进表 = (c: string, 内容 = "聊了方案") => 表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [["F1", c, "O1", "电话", 内容, `${北京日(后(-86_400))} 10:00`]]);
  const 导 = async (表们: 读出的表[]) => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 老板.id, 表: 表们, 建议器: null });
    await 重新试跑(批次Id, { 默认负责人Id: 乙.id }, 老板.id);
    await 定这批业务线(批次Id, "外贸");
    const r = await 写一批(批次Id, 老板);
    expect(r.完了).toBe(true);
    return 批次Id;
  };
  const 说明 = async (批次Id: string) => (await raw.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note ?? "";
  const 对照 = (entity: string, externalId: string) => raw.entExternalRef.findUniqueOrThrow({ where: { source_entity_externalId: { source: "excel", entity, externalId } } });
  const 起手 = async () => {
    await 导([客户表(), 商机表("C1"), 跟进表("C1")]);
    const [c1, c2, p, f] = (await Promise.all([对照("customer", "C1"), 对照("customer", "C2"), 对照("opportunity", "O1"), 对照("followup", "F1")])).map((x) => x.targetId);
    return { c1, c2, p, f };
  };
  const 项 = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });

  it("再导一次、商机和跟进都改写成另一位客户：项目、沟通不动，别的格照写，明细写明；没到项目上换之前再导还会说", async () => {
    const { c1, p, f } = await 起手();
    const 手记 = await 沟通(c1, p);
    const 批 = await 导([客户表(), 商机表("C2", "服务器采购改名"), 跟进表("C2", "聊了方案和报价")]);
    expect(await 项(p)).toMatchObject({ customerId: c1, name: "服务器采购改名" });
    expect([await 在谁("followUp", f), await 在谁("followUp", 手记)]).toEqual([c1, c1]);
    expect(await raw.followUpProject.findUnique({ where: { followUpId: f } })).toMatchObject({ projectId: p });
    expect(await 说明(批)).toContain("所属客户没改");
    const 又 = await 导([客户表(), 商机表("C2", "服务器采购改名")]);
    expect(await 说明(又)).toContain("所属客户没改");
    expect((await 项(p)).customerId).toBe(c1);
  });

  it("已有商机和它的一条新跟进都写成另一位客户：新跟进挂到项目、落在项目现在的客户名下，明细写明；再导不重复", async () => {
    const { c1, c2, p } = await 起手();
    const 新跟进 = 表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [["F2", "C2", "O1", "电话", "约了下次看样", `${北京日(后(-86_400))} 10:00`]]);
    const 批 = await 导([客户表(), 商机表("C2"), 新跟进]);
    const f2 = (await 对照("followup", "F2")).targetId;
    expect((await 项(p)).customerId).toBe(c1);
    expect(await 在谁("followUp", f2)).toBe(c1);
    expect(await raw.followUpProject.findUnique({ where: { followUpId: f2 } })).toMatchObject({ projectId: p });
    expect(JSON.parse(await 说明(批))).toContainEqual(expect.objectContaining({ 实体: "followup", 外部ID: "F2", 原因: expect.stringContaining("跟着项目") }));
    await 导([客户表(), 商机表("C2"), 新跟进]);
    expect(await raw.followUp.count({ where: { customerId: { in: [c1, c2] } } })).toBe(2);
  });

  it("本地删了的跟进，冲突里点「采用原系统」建回：同样跟项目走、写说明", async () => {
    const { c1, p, f } = await 起手();
    await raw.followUp.delete({ where: { id: f } });
    await 导([客户表(), 商机表("C2"), 跟进表("C2", "聊了方案和报价")]);
    const 冲 = await raw.entConflict.findFirstOrThrow({ where: { targetId: f, status: "待定" } });
    const r = await 定冲突([冲.id], "采用原系统", 老板);
    expect(r).toMatchObject({ 定了: 1 });
    const 新 = (await 对照("followup", "F1")).targetId;
    expect(await 在谁("followUp", 新)).toBe(c1);
    expect(await raw.followUpProject.findUnique({ where: { followUpId: 新 } })).toMatchObject({ projectId: p });
    expect(await 说明(r.批次Id!)).toContain("跟着项目");
  });

  it("跟进和商机客户一致的新跟进：不多写说明", async () => {
    const { c1 } = await 起手();
    const 批 = await 导([客户表(), 表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [["F2", "C1", "O1", "电话", "约了下次看样", `${北京日(后(-86_400))} 10:00`]])]);
    expect(await 在谁("followUp", (await 对照("followup", "F2")).targetId)).toBe(c1);
    expect(await 说明(批)).not.toContain("跟着项目");
  });

  it("到项目上换了客户以后再导同一份：两边一样，不再提示，沟通留在项目上", async () => {
    const { c2, p, f } = await 起手();
    await 换(p, c2);
    const 批 = await 导([客户表(), 商机表("C2"), 跟进表("C1", "聊了方案和报价")]);
    expect((await 项(p)).customerId).toBe(c2);
    expect(await 在谁("followUp", f)).toBe(c2);
    expect(await raw.followUpProject.findUnique({ where: { followUpId: f } })).toMatchObject({ projectId: p });
    expect(await 说明(批)).not.toContain("所属客户没改");
  });

  it("老冲突里带着所属客户，点「采用原系统」：客户不改、写明，别的格照采用", async () => {
    const { c1, p } = await 起手();
    await raw.project.update({ where: { id: p }, data: { name: "我们改的名" } });
    await 导([客户表(), 商机表("C2", "原系统改的名")]);
    const 冲 = await raw.entConflict.findFirstOrThrow({ where: { targetId: p, status: "待定" } });
    const c2 = (await 对照("customer", "C2")).targetId;
    // 上线前记下的冲突还带着 customerId 这一格
    await raw.entConflict.update({ where: { id: 冲.id }, data: { fields: JSON.stringify({ ...JSON.parse(冲.fields), customerId: { 原系统: c2, 我们: c1, 上次: c1 } }) } });
    const r = await 定冲突([冲.id], "采用原系统", 老板);
    expect(r).toMatchObject({ 定了: 1 });
    expect(await 项(p)).toMatchObject({ customerId: c1, name: "原系统改的名" });
    expect(await 说明(r.批次Id!)).toContain("所属客户没改");
  });

  it("撤回老批次（上线前改过项目客户的）放行：项目和挂着的一起回去；恢复再一起过来", async () => {
    const { c1, c2, p } = await 起手();
    const 批 = await 导([客户表(), 商机表("C1", "服务器采购改名")]);
    // 造成上线前的样子：这一批把项目从 C1 改到了 C2，之后又在项目上记了东西
    const 行 = await raw.entImportRow.findFirstOrThrow({ where: { batchId: 批, entity: "opportunity" } });
    await raw.entImportRow.update({ where: { id: 行.id }, data: { before: JSON.stringify({ ...JSON.parse(行.before!), customerId: c1 }), written: JSON.stringify({ ...JSON.parse(行.written!), customerId: c2 }) } });
    await raw.project.update({ where: { id: p }, data: { customerId: c2 } });
    const 们: Record<string, [表名, string]> = { 沟通: ["followUp", await 沟通(c2, p)], 卡点: ["entBlocker", await 卡点(c2, p)], 计划: ["followPlan", await 计划(c2, { projectId: p })] };
    await 撤回一批(批, 老板);
    expect(await 项(p)).toMatchObject({ customerId: c1, name: "服务器采购" });
    expect(await 都在(们)).toEqual(全是(们, c1));
    await 恢复一批(批, 老板);
    expect(await 项(p)).toMatchObject({ customerId: c2, name: "服务器采购改名" });
    expect(await 都在(们)).toEqual(全是(们, c2));
  });

  it("老批次同时改过商机和跟进的客户：撤回再恢复，跟进的内容也恢复；撤回后人又改过的照旧不动", async () => {
    for (const 人改过 of [false, true]) {
      if (人改过) { await raw.entImportBatch.deleteMany(); await raw.entExternalRef.deleteMany(); await raw.entImportRow.deleteMany(); await raw.entTrash.deleteMany(); await raw.customer.deleteMany(); }
      const { c1, c2, p, f } = await 起手();
      const 批 = await 导([客户表(), 商机表("C1", "服务器采购改名"), 跟进表("C1", "聊了方案和报价")]);
      for (const entity of ["opportunity", "followup"]) {
        const 行 = await raw.entImportRow.findFirstOrThrow({ where: { batchId: 批, entity } });
        await raw.entImportRow.update({ where: { id: 行.id }, data: { before: JSON.stringify({ ...JSON.parse(行.before!), customerId: c1 }), written: JSON.stringify({ ...JSON.parse(行.written!), customerId: c2 }) } });
      }
      await raw.project.update({ where: { id: p }, data: { customerId: c2 } });
      await raw.followUp.update({ where: { id: f }, data: { customerId: c2 } });
      expect((await 撤回一批(批, 老板)).留下数).toBe(0);
      expect(await raw.followUp.findUniqueOrThrow({ where: { id: f } })).toMatchObject({ customerId: c1, content: "聊了方案" });
      if (人改过) await raw.followUp.update({ where: { id: f }, data: { content: "人又改了" } });
      expect((await 恢复一批(批, 老板)).留下数).toBe(人改过 ? 1 : 0);
      expect(await raw.followUp.findUniqueOrThrow({ where: { id: f } })).toMatchObject({ customerId: c2, content: 人改过 ? "人又改了" : "聊了方案和报价" });
      expect(await raw.followUpProject.findUnique({ where: { followUpId: f } })).toMatchObject({ projectId: p });
    }
  });

  it("兜底：直接调「改项目」带所属客户也不写，原来选的联系人不清", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const a1 = (await raw.contact.findFirstOrThrow({ where: { customerId: a } })).id;
    const p = await 项目(a, { contactId: a1 });
    await prisma.$transaction(async (tx) => 改项目(tx, p, { customerId: b }, (await 读项目(tx, p))!, 现在.toISOString(), 老板.id));
    expect(await 项(p)).toMatchObject({ customerId: a, contactId: a1 });
  });
});

it("守卫：表里既有项目列又有客户列的，都登记了「跟着挪」或「不挪 + 理由」", async () => {
  const { 项目附属登记 } = await import("@/lib/enterprise/project-attached");
  const 图 = readFileSync("prisma/schema.prisma", "utf8");
  const 有两列 = [...图.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
    .filter(([, , 体]) => /^\s+\w*project\w*Id\s+String/im.test(体) && /^\s+\w*customer\w*Id\s+String/im.test(体)).map((m) => m[1]);
  expect(有两列.length).toBeGreaterThan(5);
  expect(有两列.sort(), "新表同时记了项目和客户：在 project-attached.ts 项目附属登记 里写清换客户时挪不挪").toEqual(Object.keys(项目附属登记).sort());
  for (const [表, 怎么] of Object.entries(项目附属登记)) if (怎么 !== "跟着挪") expect(怎么.不挪.length, 表).toBeGreaterThan(5);
});
