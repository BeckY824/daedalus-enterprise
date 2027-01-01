/**
 * T-0788：删沟通时，项目现在的下一步确实是这条带出来的、之后没人改过，就一并清空；拿不准的不动。
 * 数据全是编的；下一步时间按今天往后推，不写死日期。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "小王", email: "s1", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 改项目沟通, 改项目下一步时间, 删项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { undoProposal } from "@/app/(app)/dashboard/apply";
import { 恢复 } from "@/lib/enterprise/soft-delete";
import { 带出下一步, 删沟通带走下一步 } from "@/lib/biz-core/follow-next-step";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 明细文字 } from "@/lib/audit-detail";
import { 照数 } from "@/lib/enterprise/reminders-db";
import { 复盘项目下一步逾期of } from "@/packs/board/lib/board-project-next-db";
import { 到期提醒扫一遍 } from "@/lib/enterprise/due-notice";
import { 北京日期 } from "./helpers/beijing-date";

let 老板: string, 销售: string, 客户: string, 项目: string;
const 天 = 86_400_000;
const 后 = (n: number) => `${北京日期(n)} 10:00`;
const 记 = async (x: Record<string, unknown> = {}) => {
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: `聊了报价 ${Math.random()}`, occurredAt: `${北京日期(-1)} 10:00`, 阶段: "线索", 明确回复: true, 下一步: "发报价单", 下一步时间: 后(3), ...x } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  return r.followUpId;
};
const 下一步 = () => raw.project.findUniqueOrThrow({ where: { id: 项目 }, select: { nextStepText: true, nextStepAt: true } });
const 空 = { nextStepText: null, nextStepAt: null };
const 清空痕 = () => raw.auditLog.findMany({ where: { entity: "Project", entityId: 项目, summary: { contains: "随删除的沟通一起清空" } } });
const 删 = async (id: string) => expect(await 删项目沟通(项目, id)).toEqual({ ok: true });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, role: string, bizRole: string) => {
    const id = (await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 人("boss", "ADMIN", "director");
  销售 = await 人("s1", "SALES", "sales_mgr");
  mocks.user = { ...mocks.user, id: 销售 };
  客户 = (await raw.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "示例客户", phone: "13800000001", salesOwnerId: 销售 } })).id;
  项目 = (await raw.project.create({ data: { customerId: 客户, ownerId: 销售, creatorId: 销售, name: "示例项目", phase: "线索", node: "潜客培育" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("是这条带出来的：清空", () => {
  it("项目页删：文字、时间一起清，留一条写明是删沟通带走的操作记录；恢复沟通不带回", async () => {
    const id = await 记();
    const 原 = await 下一步();
    expect(原.nextStepAt).not.toBeNull();
    await 删(id);
    expect(await 下一步()).toEqual(空);
    const 痕 = await 清空痕();
    expect(痕).toHaveLength(1);
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 原因: "删沟通带走", 沟通id: id, 下一步时间: { 原: 原.nextStepAt!.toISOString(), 新: null } });
    expect(await 恢复({ id: 老板, role: "ADMIN" }, "FollowUp", id)).toMatchObject({ ok: true });
    expect(await 下一步()).toEqual(空);
  });
  it("客户页删、只写了文字没填时间：也清；不回填更早那条的", async () => {
    await 记({ 下一步: "更早的一步" });
    const id = await 记({ 下一步: "等对方回复", 下一步时间: null });
    expect(await deleteFollowUp(id, 客户)).toEqual({ ok: true });
    expect(await 下一步()).toEqual(空);
  });
  it("AI 卡撤销沟通：同一套", async () => {
    const id = await 记();
    await raw.auditLog.create({ data: { userId: 销售, userName: "s1", action: "ai_apply", entity: "Ai", entityId: "add_followup", summary: "确认 AI 建议", detail: JSON.stringify({ 跟进: id }) } });
    expect(await undoProposal({ kind: "add_followup", id, customerId: 客户 } as never)).toMatchObject({ ok: true });
    expect(await 下一步()).toEqual(空);
    expect(await 清空痕()).toHaveLength(1);
  });
  it("记录人自己改过这条的下一步：按改后的认", async () => {
    const id = await 记();
    expect(await 改项目沟通(项目, id, { type: "PHONE", content: "聊了报价", occurredAt: `${北京日期(-1)} 10:00`, 下一步: "改成上门", 下一步时间: 后(4) })).toEqual({ ok: true });
    expect((await 下一步()).nextStepText).toBe("改成上门");
    await 删(id);
    expect(await 下一步()).toEqual(空);
  });
  it("客户页新建项目带出的首条沟通", async () => {
    const r = await 给客户建项目({ customerId: 客户, 项目: { name: "新项目", ownerId: 销售 }, 跟进: { type: "PHONE", content: "聊了需求", occurredAt: `${北京日期(-1)} 10:00`, 节点: "潜客培育", 明确回复: true, 下一步: "寄样品", 下一步时间: 后(2) } } as never);
    if (!r.ok) throw new Error(r.error);
    项目 = r.projectId!;
    expect((await 下一步()).nextStepText).toBe("寄样品");
    await 删((await raw.followUpProject.findFirstOrThrow({ where: { projectId: 项目 } })).followUpId);
    expect(await 下一步()).toEqual(空);
  });
  it("计划页、角标、首页待办、到期提醒都不再有它", async () => {
    const id = await 记();
    const 到期后 = new Date((await 下一步()).nextStepAt!.getTime() + 2 * 3_600_000), 隔天 = new Date(到期后.getTime() + 天);
    const 看 = () => 以谁的身份(销售, async () => ({
      计划页: JSON.stringify(await 取计划页属性(mocks.user as never, {})).includes(`project:${项目}`),
      角标: (await 照数(销售, 隔天)).项目,
      首页逾期: (await 复盘项目下一步逾期of(销售, mocks.user, 隔天)).总数,
    }));
    expect(await 看()).toEqual({ 计划页: true, 角标: 1, 首页逾期: 1 });
    await 删(id);
    expect(await 看()).toEqual({ 计划页: false, 角标: 0, 首页逾期: 0 });
    await 到期提醒扫一遍(到期后);
    expect(await raw.entNotice.count({ where: { userId: 销售, dedupeKey: { contains: 项目 } } })).toBe(0);
  });
});

it("前面那条同一时间、但写的是别的事：照清", async () => {
  await 记({ 下一步: "更早的一步" });
  await 删(await 记());
  expect(await 下一步()).toEqual(空);
});

describe("日志里不留下一步原文", () => {
  it("记沟通、建项目带首条、删沟通带走：摘要和明细都没有原文，展开明细也不露一串码", async () => {
    const id = await 记({ 下一步: "独一份的下一步" });
    const r = await 给客户建项目({ customerId: 客户, 项目: { name: "新项目", ownerId: 销售 }, 跟进: { type: "PHONE", content: "聊了需求", occurredAt: `${北京日期(-1)} 10:00`, 节点: "潜客培育", 明确回复: true, 下一步: "独一份的下一步", 下一步时间: 后(2) } } as never);
    expect(r.ok).toBe(true);
    await 删(id);
    expect(await 清空痕()).toHaveLength(1);
    const 行们 = await raw.auditLog.findMany();
    expect(行们.filter((x) => x.detail?.includes('"带出下一步":'))).toHaveLength(2);
    for (const x of 行们) {
      expect(`${x.summary}${x.detail}`).not.toContain("独一份的下一步");
      expect(明细文字(x.detail)).not.toMatch(/带出下一步|指纹|[0-9a-f]{40}/);
    }
  });
  it("指纹：同一句话换项目、换时间都不同，同样的三样才相同", () => {
    const 时 = new Date(0), 码 = (p: string, t: Date | null) => JSON.stringify(带出下一步(p, { nextStepText: "发报价单", nextStepAt: t }).带出下一步?.指纹);
    expect(码("a", 时)).toBe(码("a", 时));
    expect(new Set([码("a", 时), 码("b", 时), 码("a", null)]).size).toBe(3);
  });
});

describe("拿不准的不动", () => {
  const 不动 = async (id: string) => {
    const 前 = await 下一步();
    expect(前).not.toEqual(空);
    await 删(id);
    expect(await 下一步()).toEqual(前);
    expect(await 清空痕()).toEqual([]);
  };
  it("后面又记了一条带下一步的：删前一条不动，哪怕两条写得一样", async () => {
    const 一 = await 记();
    const 二 = await 记({ 下一步: "约见面" });
    await 不动(一);
    await 记({ 下一步: "约见面" });
    await 不动(二);
  });
  it("同一条重复记了两遍：删后一条，前一条还写着同一份，不动（填没填时间都一样）", async () => {
    for (const 时间 of [后(3), null]) {
      const 一 = await 记({ 下一步: "等对方回复", 下一步时间: 时间 });
      const 二 = await 记({ 下一步: "等对方回复", 下一步时间: 时间 });
      await 不动(二);
      await raw.project.update({ where: { id: 项目 }, data: 空 });
      await raw.auditLog.deleteMany({});
    }
  });
  it.each(["项目建档日志", "客户建档日志"])("首条沟通写着同一份、没填时间：删后一条不动（%s）", async (在哪) => {
    const 首 = await 记({ 下一步: "等对方回复", 下一步时间: null });
    await raw.followUpProject.update({ where: { followUpId: 首 }, data: { withProjectCreate: true } });
    const 行 = await raw.auditLog.findFirstOrThrow({ where: { entity: "FollowUp", entityId: 首 } });
    const d = JSON.parse(行.detail!);
    delete d.带出下一步.沟通id;
    await raw.auditLog.update({ where: { id: 行.id }, data: { action: "create", detail: JSON.stringify({ 带出下一步: d.带出下一步 }), ...(在哪 === "项目建档日志" ? { entity: "Project", entityId: 项目 } : { entity: "Customer", entityId: 客户 }) } });
    await 不动(await 记({ 下一步: "等对方回复", 下一步时间: null }));
  });
  it("前面有条上线前记的、没填时间也写过下一步（不知道写的什么）：不动", async () => {
    const 老 = await 记({ 下一步时间: null });
    await raw.auditLog.updateMany({ where: { entity: "FollowUp", entityId: 老 }, data: { detail: JSON.stringify({ 写了下一步: true }) } });
    await 不动(await 记({ 下一步时间: null }));
  });
  it("前一条记完换过密钥，再重复记一条：旧指纹比不出，删后一条不动", async () => {
    for (const 时间 of [后(3), null]) {
      vi.stubEnv("AUTH_SECRET", "测".repeat(40));
      await 记({ 下一步: "等对方回复", 下一步时间: 时间 });
      vi.stubEnv("AUTH_SECRET", "试".repeat(40));
      await 不动(await 记({ 下一步: "等对方回复", 下一步时间: 时间 }));
      await raw.project.update({ where: { id: 项目 }, data: 空 });
      await raw.auditLog.deleteMany({});
    }
  });
  it.each([["线索转来的、没存过时间", 3, false], ["只写了文字", null, true]] as const)("首条沟通是上线前的、查不到记录（%s）：重复记后再删，不动", async (_, 几天, 留meta) => {
    const 时间 = 几天 === null ? null : 后(几天);
    const 首 = await 记({ 下一步: "等对方回复", 下一步时间: 时间 });
    await raw.followUpProject.update({ where: { followUpId: 首 }, data: { withProjectCreate: true } });
    await raw.auditLog.deleteMany({ where: { entity: "FollowUp", entityId: 首 } });
    if (!留meta) await raw.entFollowUpMeta.deleteMany({ where: { followUpId: 首 } });
    await 不动(await 记({ 下一步: "等对方回复", 下一步时间: 时间 }));
  });
  it("待办上改过时间的，改回原来的时间也一样", async () => {
    const id = await 记();
    expect(await 改项目下一步时间(项目, 后(5))).toEqual({ ok: true });
    expect(await 改项目下一步时间(项目, 后(3))).toEqual({ ok: true });
    await 不动(id);
  });
  it("没有「带出下一步」记录的老沟通", async () => {
    const id = await 记();
    await raw.auditLog.updateMany({ where: { entity: "FollowUp", entityId: id }, data: { detail: JSON.stringify({ 写了下一步: true }) } });
    await 不动(id);
  });
  it("删的同时别人刚改了下一步：以别人改的为准", async () => {
    const id = await 记();
    const f = await raw.followUp.findUniqueOrThrow({ where: { id } });
    const r = await raw.$transaction(async (tx) => {
      // 判断都读完、要写之前插进别人的改动
      const 插 = new Proxy(tx, { get(t, k) {
        if (k !== "project") return Reflect.get(t, k);
        return { findUnique: (a: Prisma.ProjectFindUniqueArgs) => t.project.findUnique(a), updateMany: async (a: Prisma.ProjectUpdateManyArgs) => {
          await t.project.update({ where: { id: 项目 }, data: { nextStepText: "别人刚写的" } });
          return t.project.updateMany(a);
        } };
      } });
      return 删沟通带走下一步(插 as Prisma.TransactionClient, mocks.user, f);
    });
    expect(r).toBeNull();
    expect((await 下一步()).nextStepText).toBe("别人刚写的");
    expect(await 清空痕()).toEqual([]);
  });
});
