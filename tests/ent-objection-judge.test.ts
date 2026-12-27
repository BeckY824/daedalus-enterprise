import { 将回收提醒头 } from "@/lib/project/timeout";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 坏客户: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 逐位容错用例：设了 坏客户 时，整批调用和含这位客户的调用都抛错，别的照常
vi.mock("@/lib/enterprise/objection-guard", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/objection-guard")>();
  return {
    ...m,
    改回异议人记已退回: (async (...a: Parameters<typeof m.改回异议人记已退回>) => {
      const 对象 = a[3];
      if (mocks.坏客户 && (对象.customerId === mocks.坏客户 || (对象.customerIds ?? []).length > 1 || (对象.customerIds ?? []).includes(mocks.坏客户))) throw new Error("模拟甲的行有问题");
      return m.改回异议人记已退回(...a);
    }) as typeof m.改回异议人记已退回,
  };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, setSetting } from "@/lib/settings";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 提异议 as 提异议动作 } from "@/app/(app)/objections/actions";
import { 提异议 as 提异议核, 我的异议 } from "@/lib/enterprise/objection";
import { 裁定, 待我裁定, 全部待裁定, 待手工退回们, 评估退回, 标记已手工退回, 钟上特殊裁定月通知, 特殊裁定月通知水位键, 本人裁定标注, 特殊裁定台账 as 台账们 } from "@/lib/enterprise/objection-judge";
import { 客户有未裁定异议, 项目有未裁定异议 } from "@/lib/enterprise/objection-guard";

import { 项目换客户 } from "@/lib/enterprise/project-move-customer";
import { 裁定异议 } from "@/app/(app)/objections/actions";
import { 裁定说明上限, 台账满了, 台账条数上限 } from "@/lib/enterprise/objection-core";
import { 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; role: string; name: string };
let 老板: 人, 副管: 人, 线总管: 人, 组长: 人, 销售: 人, 接手: 人, 同事: 人, 同事二: 人;
let 号 = 0;
const 日 = 86_400_000;

async function 建(email: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email, name: `名${email}`, title: "", role, password: "x" } });
  return { id: u.id, role, name: u.name };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.name }; };
const 客户 = (salesOwnerId: string, extra: Record<string, unknown> = {}) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进", ...extra } });
const 项目 = (customerId: string, ownerId: string, extra: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId, phase: "线索", ...extra } });
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId } });
const 行们 = () => prisma.entTransferObjection.findMany({ orderBy: { createdAt: "asc" } });

async function beforeEachSetup() {
  号 = 0;
  老板 = await 建("boss", "ADMIN");
  副管 = await 建("boss2", "ADMIN");
  线总管 = await 建("linedir", "MANAGER");
  组长 = await 建("lead", "MANAGER");
  销售 = await 建("sales");
  接手 = await 建("taker");
  同事 = await 建("peer");
  同事二 = await 建("peer2");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 副管.id, bizRole: "director" },
      { userId: 线总管.id, bizRole: "director", line: "内贸" },
      { userId: 组长.id, bizRole: "sales_mgr", line: "内贸" },
      ...[销售, 接手, 同事, 同事二].map((u) => ({ userId: u.id, managerId: 组长.id, bizRole: "sales", line: "内贸" })),
    ],
  });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.handover_confirm", false);
}
beforeEach(async () => { await resetDb(); await beforeEachSetup(); });
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });


/**
 * 12-22 第 2 阶段 B 段：裁定、撤回、撤回边界、通知、未裁定拦再转并（判定页 #19 #20，E-414）。
 * 人名、客户名、项目名都是编造的。
 */

/** 组长把销售的客户转给接手人：销售自己有一个项目随客户走，同事在推两个，勾转其中一个（同事） */
async function 转一单() {
  const a = await 客户(销售.id, { bizLine: "内贸" });
  const 自己的 = await 项目(a.id, 销售.id);
  const 转的 = await 项目(a.id, 同事.id);
  当(组长);
  const r = await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [转的.id] });
  expect(r).toMatchObject({ ok: true, updated: 1 });
  const 行们 = await prisma.entTransferObjection.findMany();
  return { a, 自己的, 转的, 项目行: 行们.find((x) => x.kind === "项目")!, 客户行: 行们.find((x) => x.kind === "客户")! };
}
const 提 = async (行: { id: string }, 谁: 人) => { 当(谁); const r = await 提异议核(谁, 行.id, "这单我在跟"); expect(r.ok).toBe(true); };
const 项目现 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

describe("待我裁定 + 裁定的规矩", () => {
  it("只有裁定人看得到、裁得了；说明必填 ≤200；决定无默认；裁完不能再裁", async () => {
    const { 项目行 } = await 转一单();
    await 提(项目行, 同事);
    expect((await 待我裁定(线总管.id)).map((x) => x.id)).toEqual([项目行.id]);
    expect(await 待我裁定(老板.id)).toHaveLength(0);
    expect(await 待我裁定(同事.id)).toHaveLength(0);
    const 行 = (await 待我裁定(线总管.id))[0];
    expect(行).toMatchObject({ 类别: "项目", 异议人: 同事.name, 理由: "这单我在跟", 转让原因: "客户说连着两周没人回", 发起人: 组长.name, 接手人: 接手.name, 能自动退: true });
    // 不是裁定人：当没有
    expect(await 裁定(组长, 项目行.id, "维持", "x")).toMatchObject({ ok: false, error: expect.stringContaining("没找到") });
    expect(await 裁定(同事, 项目行.id, "撤回", "x")).toMatchObject({ ok: false });
    // 说明必填 / 超长 / 决定无默认
    expect(await 裁定(线总管, 项目行.id, "维持", "   ")).toMatchObject({ ok: false, error: expect.stringContaining("说明") });
    expect(await 裁定(线总管, 项目行.id, "维持", "字".repeat(裁定说明上限 + 1))).toMatchObject({ ok: false });
    expect(await 裁定(线总管, 项目行.id, "", "有说明")).toMatchObject({ ok: false, error: expect.stringContaining("维持或撤回") });
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 项目行.id } })).status).toBe("待裁定");
    // 经 server action 裁（requireUser 是替身）
    当(线总管);
    expect(await 裁定异议(项目行.id, "维持", "原转让合理")).toMatchObject({ ok: true });
    expect(await 裁定(线总管, 项目行.id, "撤回", "再来一次")).toMatchObject({ ok: false, error: expect.stringContaining("已经裁定") });
  });

  it("按线分流（守卫）：同一提交人两位不同条线客户各提异议，内贸线总管理只见内贸那条，系统管理员「全部待裁定」见两条", async () => {
    // 外贸线另有一套人：线总管理、销售管理、销售
    const 外总管 = await 建("linedir-w", "MANAGER");
    const 外组长 = await 建("lead-w", "MANAGER");
    const 外销售 = await 建("sales-w");
    await prisma.entMember.createMany({
      data: [
        { userId: 外总管.id, bizRole: "director", line: "外贸" },
        { userId: 外组长.id, bizRole: "sales_mgr", line: "外贸" },
        { userId: 外销售.id, managerId: 外组长.id, bizRole: "sales", line: "外贸" },
      ],
    });
    // 1212A-70h：外贸客户的接手人要是外贸线的人（旧写法接手人是内贸线的「接手」，新规则下跨线被拒）
    const 外接手 = await 建("taker-w");
    await prisma.entMember.create({ data: { userId: 外接手.id, managerId: 外组长.id, bizRole: "sales", line: "外贸" } });
    // 内贸那单
    const 内 = await 转一单();
    // 外贸那单：同一位提交人（同事）在外贸客户里也有项目，外贸销售管理转给接手人
    const 外客 = await 客户(外销售.id, { bizLine: "外贸" });
    await 项目(外客.id, 外销售.id);
    const 外转 = await 项目(外客.id, 同事.id, { bizLine: "外贸" }); // 1212A-70h：项目标外贸才跟着外贸客户走（没标按负责人的线 = 同事是内贸，会被当别线项目留下）
    当(外组长);
    const r = await assignSalesOwner([外客.id], 外接手.id, null, undefined, { 说明: "外贸线转让", 随转: [外转.id] });
    expect(r).toMatchObject({ ok: true, updated: 1 });
    const 外项目行 = (await prisma.entTransferObjection.findMany({ where: { customerId: 外客.id } })).find((x) => x.kind === "项目")!;
    expect(外项目行).toBeTruthy();
    await 提(内.项目行, 同事);
    await 提(外项目行, 同事);
    // 各线总管理只看到自己线的那条
    expect((await 待我裁定(线总管.id)).map((x) => x.id)).toEqual([内.项目行.id]);
    expect((await 待我裁定(外总管.id)).map((x) => x.id)).toEqual([外项目行.id]);
    // 内贸线总管理裁不了外贸那条
    expect(await 裁定(线总管, 外项目行.id, "维持", "越线")).toMatchObject({ ok: false });
    // 反方向：外贸线总管理也裁不了内贸那条，被拒后两条仍是待裁定
    expect(await 裁定(外总管, 内.项目行.id, "维持", "越线")).toMatchObject({ ok: false });
    expect((await prisma.entTransferObjection.findMany({ where: { id: { in: [内.项目行.id, 外项目行.id] } }, select: { status: true } })).map((x) => x.status)).toEqual(["待裁定", "待裁定"]);
    // 系统管理员：「待我裁定」不含（不是裁定人），「全部待裁定」两条都在
    expect(await 待我裁定(老板.id)).toEqual([]);
    expect((await 全部待裁定(老板.id, [])).map((x) => x.id).sort()).toEqual([内.项目行.id, 外项目行.id].sort());
  });

  it("维持：什么都不动，写 judgeNote / judgedAt / judgedById 和客户变更历史，通知异议人、发起人", async () => {
    const { a, 转的, 项目行 } = await 转一单();
    await 提(项目行, 同事);
    expect(await 裁定(线总管, 项目行.id, "维持", "客户指定新负责人")).toMatchObject({ ok: true, 结果: "维持" });
    const 新 = await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 项目行.id } });
    expect(新).toMatchObject({ status: "维持", judgeNote: "客户指定新负责人", judgedById: 线总管.id });
    expect(新.judgedAt).not.toBeNull();
    expect((await 项目现(转的.id)).ownerId).toBe(接手.id);
    const 审 = await prisma.auditLog.findMany({ where: { entity: "Customer", entityId: a.id, action: "update" } });
    expect(审).toHaveLength(1);
    expect(审[0].summary).toContain("客户指定新负责人");
    expect((await 通知们(同事.id)).filter((n) => n.title.includes("已裁定：维持"))).toHaveLength(1);
    expect((await 通知们(组长.id)).filter((n) => n.title.includes("已裁定：维持"))).toHaveLength(1);
    expect((await 通知们(接手.id)).filter((n) => n.title.includes("已裁定"))).toHaveLength(0);
    expect((await 我的异议(同事.id)).已提[0]).toMatchObject({ 状态: "维持", 裁定说明: "客户指定新负责人" });
  });
});

describe("撤回 = 退回原负责人", () => {
  it("项目异议：项目回同事，待办跟着回，转让痕以「手动转让 / 待办」开头（新线索验证钟从头）；通知四方；接手人期间的跟进留在项目上", async () => {
    const { a, 转的, 项目行 } = await 转一单();
    const 跟进 = await prisma.followUp.create({ data: { customerId: a.id, ownerId: 接手.id, title: "接手人期间的跟进", content: "接手人期间的跟进", type: "电话" } as never }).catch(() => null);
    if (跟进) await prisma.followUpProject.create({ data: { followUpId: 跟进.id, projectId: 转的.id, node: "潜客培育" } });
    const 待办 = await prisma.task.create({ data: { customerId: a.id, ownerId: 接手.id, title: `回访「${(await 项目现(转的.id)).name}」`, dueAt: new Date(Date.now() + 日) } as never }).catch(() => null);
    await 提(项目行, 同事);
    expect(await 裁定(线总管, 项目行.id, "撤回", "确实是同事在跟")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await 项目现(转的.id)).ownerId).toBe(同事.id);
    const 痕 = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 转的.id, kind: "transfer", toOwnerId: 同事.id } });
    expect(痕).toMatchObject({ fromOwnerId: 接手.id, userId: 线总管.id });
    expect(/^(手动转让|原负责人没做完的待办)/.test(痕.reason ?? "")).toBe(true);
    expect(痕.reason).toContain("确实是同事在跟");
    if (跟进) expect(await prisma.followUpProject.count({ where: { followUpId: 跟进.id, projectId: 转的.id } })).toBe(1);
    if (待办) expect((await prisma.task.findUniqueOrThrow({ where: { id: 待办.id } })).ownerId).toBe(同事.id);
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 项目行.id } })).status).toBe("撤回");
    expect((await 通知们(同事.id)).filter((n) => n.title.includes("已退回给你") || n.title.includes("退回给你"))).toHaveLength(1);
    expect((await 通知们(组长.id)).filter((n) => n.title.includes("已撤回"))).toHaveLength(1);
    expect((await 通知们(接手.id)).filter((n) => n.title.includes("不再归你"))).toHaveLength(1);
    // 客户现负责人（接手人）同一人只收一次不重复报；这里客户负责人就是接手人，已在上一行
  });

  it("客户异议：客户连同当次随转的项目一起退；同事的在推项目不在这一条里；换负责人记录写「撤销」+ 原因", async () => {
    const { a, 自己的, 转的, 客户行 } = await 转一单();
    expect((await 项目现(自己的.id)).ownerId).toBe(接手.id);
    await 提(客户行, 销售);
    const 评 = await 评估退回(prisma, 客户行);
    expect(评).toMatchObject({ 自动: true, 还给: 销售.id });
    if (评.自动) expect(评.项目.map((p) => p.id)).toEqual([自己的.id]);
    expect(await 裁定(线总管, 客户行.id, "撤回", "客户一直是我的")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(销售.id);
    expect((await 项目现(自己的.id)).ownerId).toBe(销售.id);
    expect((await 项目现(转的.id)).ownerId).toBe(接手.id);
    const 记 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: a.id, kind: "undo" } });
    expect(记).toMatchObject({ fromOwnerId: 接手.id, toOwnerId: 销售.id, userId: 线总管.id });
    expect(记.reason).toContain("客户一直是我的");
    expect((await 通知们(接手.id)).filter((n) => n.title.includes("不再归你"))).toHaveLength(1);
    expect((await 通知们(销售.id)).filter((n) => n.title.includes("退回给你"))).toHaveLength(1);
    // T-1269：原负责人就是客户负责人，同一件事只收说清结果的那一条
    expect((await 通知们(销售.id)).filter((n) => n.dedupeKey?.startsWith("objection-done:")).map((n) => n.dedupeKey!.split(":").pop())).toEqual(["objector"]);
  });

  it("客户异议（审查 M4）：转让带走的客户级未完成计划、待办一并退回原负责人；已完成的不动；接手人转让后自己新建的不动", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    await 项目(a.id, 销售.id);
    const 计划 = (ownerId: string, done = false) => prisma.followPlan.create({ data: { customerId: a.id, ownerId, subject: "回访", plannedAt: new Date(Date.now() + 日), done } });
    const 待办 = (ownerId: string, done = false) => prisma.task.create({ data: { customerId: a.id, ownerId, title: "寄样", dueAt: new Date(Date.now() + 日), done } });
    const 带计划 = await 计划(销售.id), 带待办 = await 待办(销售.id);
    const 完计划 = await 计划(销售.id, true), 完待办 = await 待办(销售.id, true);
    当(组长);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [] })).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: 带计划.id } })).ownerId).toBe(接手.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 带待办.id } })).ownerId).toBe(接手.id);
    await new Promise((r) => setTimeout(r, 20));
    const 新计划 = await 计划(接手.id), 新待办 = await 待办(接手.id);
    const 客户行 = (await prisma.entTransferObjection.findMany()).find((x) => x.kind === "客户")!;
    await 提(客户行, 销售);
    expect(await 裁定(线总管, 客户行.id, "撤回", "客户一直是我的")).toMatchObject({ ok: true, 结果: "撤回", 说: expect.stringContaining("1 条计划、1 条待办") });
    const 主 = async (id: string, t: "followPlan" | "task") => ((await (prisma[t] as never as { findUniqueOrThrow: (x: unknown) => Promise<{ ownerId: string }> }).findUniqueOrThrow({ where: { id } })).ownerId);
    expect(await 主(带计划.id, "followPlan")).toBe(销售.id);
    expect(await 主(带待办.id, "task")).toBe(销售.id);
    expect(await 主(完计划.id, "followPlan")).toBe(销售.id);
    expect(await 主(完待办.id, "task")).toBe(销售.id);
    expect(await 主(新计划.id, "followPlan")).toBe(接手.id);
    expect(await 主(新待办.id, "task")).toBe(接手.id);
  });

  it("客户异议（P-转-10）：接手人此刻是市场成员（有市场角色、没销售角色）时，撤回只退负责人，不搬他的计划、待办", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    await 项目(a.id, 销售.id);
    const 计划 = await prisma.followPlan.create({ data: { customerId: a.id, ownerId: 销售.id, subject: "回访", plannedAt: new Date(Date.now() + 日) } });
    const 待办 = await prisma.task.create({ data: { customerId: a.id, ownerId: 销售.id, title: "寄样", dueAt: new Date(Date.now() + 日) } });
    当(组长);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [] })).toMatchObject({ ok: true, updated: 1 });
    const 客户行 = (await prisma.entTransferObjection.findMany()).find((x) => x.kind === "客户")!;
    await 提(客户行, 销售);
    // 转让之后接手人调到市场（没销售角色）
    await prisma.entMember.update({ where: { userId: 接手.id }, data: { bizRole: "marketing_mgr", managerId: null } });
    expect(await 裁定(线总管, 客户行.id, "撤回", "客户一直是我的")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(销售.id);
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: 计划.id } })).ownerId).toBe(接手.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 待办.id } })).ownerId).toBe(接手.id);
  });

  it("项目异议（P-转-10）：随转项目，接手人之后改成市场成员，撤回只把项目退回原负责人，项目上的待办不搬", async () => {
    const { 转的, 项目行 } = await 转一单();
    const 待办 = await prisma.task.create({ data: { customerId: (await 项目现(转的.id)).customerId, ownerId: 接手.id, title: `回访「${(await 项目现(转的.id)).name}」`, dueAt: new Date(Date.now() + 日) } });
    await 提(项目行, 同事);
    await prisma.entMember.update({ where: { userId: 接手.id }, data: { bizRole: "marketing_mgr", managerId: null } });
    expect(await 裁定(线总管, 项目行.id, "撤回", "确实是同事在跟")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await 项目现(转的.id)).ownerId).toBe(同事.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 待办.id } })).ownerId).toBe(接手.id);
  });

  it("客户异议（r4 必改 2）：随转的同事项目带一条将回收提醒，客户异议撤回后这条仍归接手人（不退给原负责人）", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    await 项目(a.id, 销售.id);
    const 转的 = await 项目(a.id, 同事.id);
    const 提醒 = await prisma.task.create({ data: { customerId: a.id, ownerId: 同事.id, title: `${将回收提醒头(转的.name, 转的.node)}明天会自动回到项目公海`, dueAt: new Date(Date.now() + 日) } });
    当(组长);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [转的.id] })).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 提醒.id } })).ownerId).toBe(接手.id); // 前提：转让时随项目换了人
    const 客户行 = (await prisma.entTransferObjection.findMany()).find((x) => x.kind === "客户")!;
    await 提(客户行, 销售);
    expect(await 裁定(线总管, 客户行.id, "撤回", "客户一直是我的")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await 项目现(转的.id)).ownerId).toBe(接手.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 提醒.id } })).ownerId).toBe(接手.id);
  });

  it("客户异议（r4 必改 2）：接手人自己原有项目的待办，转让后被编辑过，客户异议撤回后仍归接手人", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    const 自己的 = await 项目(a.id, 销售.id);
    const 他的 = await 项目(a.id, 接手.id);
    const 他的待办 = await prisma.task.create({ data: { customerId: a.id, ownerId: 接手.id, title: `回访「${他的.name}」`, dueAt: new Date(Date.now() + 日) } });
    const 带待办 = await prisma.task.create({ data: { customerId: a.id, ownerId: 销售.id, title: `回访「${自己的.name}」`, dueAt: new Date(Date.now() + 日) } });
    当(组长);
    await new Promise((r) => setTimeout(r, 20));
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [] })).toMatchObject({ ok: true, updated: 1 });
    await prisma.task.update({ where: { id: 他的待办.id }, data: { dueAt: new Date(Date.now() + 2 * 日) } }); // 转让后编辑过：updatedAt ≥ 转让时刻
    const 客户行 = (await prisma.entTransferObjection.findMany()).find((x) => x.kind === "客户")!;
    await 提(客户行, 销售);
    expect(await 裁定(线总管, 客户行.id, "撤回", "客户一直是我的")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 他的待办.id } })).ownerId).toBe(接手.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 带待办.id } })).ownerId).toBe(销售.id); // 对照：转让带走的仍退回
  });

  it("客户异议（审查 M4）：多次转让只退当次——第二次转让的异议只把第二次带走的退回上一位，不动更早的", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(组长);
    const 早计划 = await prisma.followPlan.create({ data: { customerId: a.id, ownerId: 销售.id, subject: "早", plannedAt: new Date(Date.now() + 日) } });
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "第一次转", 随转: [] })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 20));
    const 中待办 = await prisma.task.create({ data: { customerId: a.id, ownerId: 接手.id, title: "接手人排的", dueAt: new Date(Date.now() + 日) } });
    await new Promise((r) => setTimeout(r, 20));
    expect(await assignSalesOwner([a.id], 同事二.id, null, undefined, { 说明: "第二次转", 随转: [] })).toMatchObject({ ok: true });
    const 第二行 = (await prisma.entTransferObjection.findMany({ where: { kind: "客户", objectorUserId: 接手.id } }))[0]!;
    await 提(第二行, 接手);
    expect(await 裁定(线总管, 第二行.id, "撤回", "第二次不对")).toMatchObject({ ok: true, 结果: "撤回" });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(接手.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 中待办.id } })).ownerId).toBe(接手.id);
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: 早计划.id } })).ownerId).toBe(接手.id);
    expect(await prisma.followPlan.count({ where: { customerId: a.id, ownerId: 销售.id } })).toBe(0);
  });

  it("撤回边界：已并 / 已结束 / 进公海 / 已再转 都不自动退，状态「待手工退回」，什么都没动，通知系统管理员，系统管理员手工退回后记「已退回」并通知各方", async () => {
    const 情形: [string, (id: string, a: string) => Promise<void>][] = [
      ["已并", async (id, a) => {
        const 留 = await 项目(a, 同事.id);
        await prisma.entCustomerMerge.create({ data: { kind: "项目", fromId: id, intoId: 留.id, status: "已合并", byUserId: 同事.id, fromName: "被并项目", detail: "{}" } });
      }],
      ["已结束", async (id) => { await prisma.project.update({ where: { id }, data: { result: "丢单", closedAt: new Date() } }); }],
      ["进公海", async (id) => { await prisma.project.update({ where: { id }, data: { pooledAt: new Date(), ownerId: "" } }); }],
      ["已再转", async (id) => { await prisma.project.update({ where: { id }, data: { ownerId: 同事二.id } }); }],
    ];
    for (const [名, 动] of 情形) {
      await resetDb();
      号 = 0;
      老板 = await 建(`b${名}`, "ADMIN");
      副管 = await 建(`c${名}`, "ADMIN");
      线总管 = await 建(`l${名}`, "MANAGER");
      组长 = await 建(`m${名}`, "MANAGER");
      销售 = await 建(`s${名}`); 接手 = await 建(`t${名}`); 同事 = await 建(`p${名}`); 同事二 = await 建(`q${名}`);
      await prisma.entMember.createMany({ data: [
        { userId: 老板.id, bizRole: "director" }, { userId: 副管.id, bizRole: "director" }, { userId: 线总管.id, bizRole: "director", line: "内贸" },
        { userId: 组长.id, bizRole: "sales_mgr", line: "内贸" },
        ...[销售, 接手, 同事, 同事二].map((u) => ({ userId: u.id, managerId: 组长.id, bizRole: "sales", line: "内贸" })),
      ] });
      const { a, 转的, 项目行 } = await 转一单();
      await 提(项目行, 同事);
      await 动(转的.id, a.id);
      const 前 = await 项目现(转的.id);
      const r = await 裁定(线总管, 项目行.id, "撤回", `撤回-${名}`);
      expect(r, 名).toMatchObject({ ok: true, 结果: "待手工退回" });
      expect(await 项目现(转的.id), 名).toMatchObject({ ownerId: 前.ownerId, pooledAt: 前.pooledAt, result: 前.result });
      expect(await prisma.projectNodeLog.count({ where: { projectId: 转的.id, reason: { contains: "异议撤回" } } }), 名).toBe(0);
      expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 项目行.id } })).status, 名).toBe("待手工退回");
      for (const 管 of [老板, 副管]) expect((await 通知们(管.id)).filter((n) => n.title.includes("待手工退回")), 名).toHaveLength(1);
      expect((await 通知们(同事.id)).filter((n) => n.title.includes("等系统管理员手工退回")), 名).toHaveLength(1);
      expect((await 通知们(组长.id)).filter((n) => n.title.includes("等系统管理员手工退回")), 名).toHaveLength(1);
      expect((await 待手工退回们()).map((x) => x.id), 名).toEqual([项目行.id]);
      // 非系统管理员不能记手工退回；说明必填；系统管理员记了才变已退回，并通知各方
      expect(await 标记已手工退回(线总管, 项目行.id, "x"), 名).toMatchObject({ ok: false });
      expect(await 标记已手工退回(老板, 项目行.id, " "), 名).toMatchObject({ ok: false });
      expect(await 标记已手工退回(老板, 项目行.id, "已在项目页改回同事"), 名).toMatchObject({ ok: true });
      expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 项目行.id } })).status, 名).toBe("已退回");
      expect((await 通知们(接手.id)).filter((n) => n.title.includes("不再归你")), 名).toHaveLength(1);
    }
  });
});

describe("未裁定的异议拦再转和合并", () => {
  it("提了异议没裁定：客户再转、项目再转、合并都拦，提示「这条有异议还没裁定」；裁定（维持）后放开；没提异议（可提）不拦", async () => {
    const { a, 转的, 项目行 } = await 转一单();
    // 还只是「可提」：不拦
    expect(await 客户有未裁定异议(prisma, [a.id])).toBeNull();
    await 提(项目行, 同事);
    expect(await 客户有未裁定异议(prisma, [a.id])).toContain("这条有异议还没裁定");
    expect(await 客户有未裁定异议(prisma, [a.id], "合并")).toContain("合并");
    expect(await 项目有未裁定异议(prisma, [{ id: 转的.id, customerId: a.id, ownerId: 接手.id }])).toContain("这条有异议还没裁定");
    // 同客户别的项目（不在这条异议里）不拦
    const 别的 = await 项目(a.id, 销售.id);
    expect(await 项目有未裁定异议(prisma, [{ id: 别的.id, customerId: a.id, ownerId: 销售.id }])).toBeNull();
    // 真入口：客户批量转让被拦，客户没动
    当(组长);
    const r = await assignSalesOwner([a.id], 同事二.id, null, undefined, { 说明: "再转一次" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("这条有异议还没裁定") });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(接手.id);
    // 裁定维持后放开
    expect(await 裁定(线总管, 项目行.id, "维持", "合理")).toMatchObject({ ok: true });
    expect(await 客户有未裁定异议(prisma, [a.id])).toBeNull();
    当(组长);
    expect(await assignSalesOwner([a.id], 同事二.id, null, undefined, { 说明: "再转一次" })).toMatchObject({ ok: true, updated: 1 });
  });
});

describe("待手工退回不死锁（审查 M1）", () => {
  it("撤回→已再转→待手工退回后：系统管理员能把客户改回异议人，异议记成已退回；待裁定仍拦", async () => {
    const { a, 客户行 } = await 转一单();
    // 可提期间客户被再转给同事二
    当(组长);
    expect(await assignSalesOwner([a.id], 同事二.id, null, undefined, { 说明: "再转一次" })).toMatchObject({ ok: true, updated: 1 });
    await 提(客户行, 销售);
    // 待裁定：改负责人仍被拦
    当(老板);
    expect(await assignSalesOwner([a.id], 销售.id, null, undefined, { 说明: "退回" })).toMatchObject({ ok: false, error: expect.stringContaining("这条有异议还没裁定") });
    const r = await 裁定(线总管, 客户行.id, "撤回", "撤回");
    expect(r).toMatchObject({ ok: true, 结果: "待手工退回" });
    expect(await 客户有未裁定异议(prisma, [a.id])).toBeNull();
    // 系统管理员改回异议人：不再被拦，异议顺带记成已退回
    当(老板);
    expect(await assignSalesOwner([a.id], 销售.id, null, undefined, { 说明: "手工退回" })).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(销售.id);
    const 后 = await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 客户行.id } });
    expect(后.status).toBe("已退回");
    expect(后.judgeNote).toContain("手工退回");
    // 审查 必改 1：自动记已退回也补通知（异议人、发起人、接手人、现负责人）和留痕，同「已手工退回」按钮
    expect((await 通知们(销售.id)).some((n) => n.dedupeKey === `objection-done:${客户行.id}:objector:hand`), "异议人").toBe(true);
    expect((await 通知们(组长.id)).some((n) => n.dedupeKey === `objection-done:${客户行.id}:operator:hand`), "发起人").toBe(true);
    expect((await 通知们(接手.id)).some((n) => n.dedupeKey === `objection-done:${客户行.id}:taker:hand`), "接手人").toBe(true);
    // 裁定类通知都带异议编号，点开落到那一条（待手工退回那一轮和退回完成那一轮）
    for (const 人 of [销售, 组长, 接手]) {
      for (const n of (await 通知们(人.id)).filter((x) => x.dedupeKey?.startsWith(`objection-done:${客户行.id}:`))) expect(n.link, n.dedupeKey!).toBe(`/objections?o=${客户行.id}`);
    }
    expect((await prisma.auditLog.findMany({ where: { entityId: a.id, summary: { contains: "手工退回" } } })).length).toBeGreaterThan(0);
    // 审查 必改 3：手工退回走转让，被换掉的同事二不生成新的异议入口
    expect((await 行们()).filter((x) => x.objectorUserId === 同事二.id)).toHaveLength(0);
    expect((await 通知们(同事二.id)).some((n) => n.link === "/objections" && n.title.includes("提异议"))).toBe(false);
  });
});

describe("改回异议人批量记已退回的逐位容错", () => {
  it("整批查失败时逐位再试：某位客户的行有问题，不连累同批别的客户记成已退回，转让本身照成", async () => {
    // 两位客户都走到待手工退回
    const 单 = async () => {
      const x = await 客户(销售.id, { bizLine: "内贸" });
      当(组长);
      expect(await assignSalesOwner([x.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回" })).toMatchObject({ ok: true, updated: 1 });
      const 行 = (await 行们()).find((r) => r.kind === "客户" && r.customerId === x.id)!;
      // 可提期间客户被再转给同事二，撤回后才是待手工退回
      expect(await assignSalesOwner([x.id], 同事二.id, null, undefined, { 说明: "再转一次" })).toMatchObject({ ok: true, updated: 1 });
      await 提(行, 销售);
      expect(await 裁定(线总管, 行.id, "撤回", "撤回")).toMatchObject({ ok: true, 结果: "待手工退回" });
      return { x, 行 };
    };
    const 甲 = await 单();
    const 乙 = await 单();
    // 系统管理员把两位一起改回异议人；只有甲这位的逐位查询出错（整批查也出错，触发降级）
    当(老板);
    mocks.坏客户 = 甲.x.id;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await assignSalesOwner([甲.x.id, 乙.x.id], 销售.id, null, undefined, { 说明: "手工退回" })).toMatchObject({ ok: true, updated: 2 });
    } finally { mocks.坏客户 = ""; warn.mockRestore(); }
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 甲.x.id } })).salesOwnerId).toBe(销售.id);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 乙.x.id } })).salesOwnerId).toBe(销售.id);
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 乙.行.id } })).status).toBe("已退回");
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 甲.行.id } })).status).toBe("待手工退回");
  });

  it("整批写到第 2 行才抛错：第 1 行已记成已退回的照补留痕和通知，也不再给这位客户新记异议入口（审查必改）", async () => {
    const 单 = async () => {
      const x = await 客户(销售.id, { bizLine: "内贸" });
      当(组长);
      expect(await assignSalesOwner([x.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回" })).toMatchObject({ ok: true, updated: 1 });
      const 行 = (await 行们()).find((r) => r.kind === "客户" && r.customerId === x.id)!;
      expect(await assignSalesOwner([x.id], 同事二.id, null, undefined, { 说明: "再转一次" })).toMatchObject({ ok: true, updated: 1 });
      await 提(行, 销售);
      expect(await 裁定(线总管, 行.id, "撤回", "撤回")).toMatchObject({ ok: true, 结果: "待手工退回" });
      return { x, 行 };
    };
    const 甲 = await 单();
    const 乙 = await 单();
    当(老板);
    // 整批的逐行写：第 1 行写成、第 2 行抛错（只抛一次，降级逐位重试照常）
    const 原 = prisma.entTransferObjection.updateMany.bind(prisma.entTransferObjection);
    let 写次 = 0;
    const spy = vi.spyOn(prisma.entTransferObjection, "updateMany").mockImplementation(((args: { where?: { status?: string } }) => {
      if (args?.where?.status === "待手工退回" && ++写次 === 2) return Promise.reject(new Error("模拟写到第 2 行出错"));
      return 原(args as never);
    }) as never);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await assignSalesOwner([甲.x.id, 乙.x.id], 销售.id, null, undefined, { 说明: "手工退回" })).toMatchObject({ ok: true, updated: 2 });
    } finally { spy.mockRestore(); warn.mockRestore(); }
    expect(写次).toBeGreaterThanOrEqual(2);
    for (const { x, 行 } of [甲, 乙]) {
      expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).status, x.name).toBe("已退回");
      // 每一位（含第 1 行已写成的那位）都有留痕和通知
      expect((await 通知们(销售.id)).some((n) => n.dedupeKey === `objection-done:${行.id}:objector:hand`), `${x.name}通知`).toBe(true);
      expect((await prisma.auditLog.findMany({ where: { entityId: x.id, summary: { contains: "手工退回" } } })).length, `${x.name}留痕`).toBeGreaterThan(0);
    }
    // 被换掉的同事二不生成新的异议入口
    expect((await 行们()).filter((r) => r.objectorUserId === 同事二.id)).toHaveLength(0);
  });
});

describe("撤销改负责人带走异议行（审查 M2）", () => {
  it("可提的异议撤销后变已撤销、不再挡再转；已提（待裁定）的撤销照常放行并标已撤销", async () => {
    for (const 先提 of [false, true]) {
      await resetDb();
      await beforeEachSetup();
      const a = await 客户(销售.id, { bizLine: "内贸" });
      当(组长);
      const r = await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回" });
      expect(r).toMatchObject({ ok: true, updated: 1 });
      const 行 = (await 行们()).find((x) => x.kind === "客户")!;
      if (先提) { await 提(行, 销售); 当(组长); }
      const u = await 撤销改负责人(r.ok ? (r.原值 ?? []) : [], 接手.id, r.ok ? r.带过来 : undefined);
      expect(u, String(先提)).toMatchObject({ ok: true, updated: 1 });
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(销售.id);
      expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).status, String(先提)).toBe("已撤销");
      expect(await 客户有未裁定异议(prisma, [a.id]), String(先提)).toBeNull();
      expect(await assignSalesOwner([a.id], 同事二.id, null, undefined, { 说明: "再转" }), String(先提)).toMatchObject({ ok: true, updated: 1 });
      expect((await 我的异议(销售.id)).已提.map((x) => x.id), String(先提)).not.toContain(行.id);
      // 审查 必改 2（口径 A8）：待裁定的撤销作废要通知异议人和裁定人；可提的不用
      const 作废通知 = async (id: string) => (await 通知们(id)).filter((n) => n.dedupeKey.startsWith(`objection-void:${行.id}`));
      if (先提) {
        const 异议人收 = await 作废通知(销售.id);
        expect(异议人收).toHaveLength(1);
        expect(异议人收[0].title).toContain("转让已撤销");
        expect(异议人收[0].body).toContain("客户已回到你名下，无需裁定");
        expect(异议人收[0].link).toBe(`/objections?o=${行.id}`);
        const 裁定人们 = JSON.parse((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).judgeIds!) as string[];
        expect(裁定人们.length).toBeGreaterThan(0);
        for (const id of 裁定人们) expect((await 作废通知(id)).length, "裁定人").toBe(1);
      } else {
        expect(await 作废通知(销售.id)).toHaveLength(0);
      }
    }
  });

  it("只作废这一次转让的异议：同一个人之前转给同一位的那次，异议不动（T-0767）", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(组长);
    const r = await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回" });
    const { id: _, ...行 } = (await 行们()).find((x) => x.kind === "客户")!;
    const 早 = await prisma.entTransferObjection.create({ data: { ...行, ownerLogId: "早先那次转让" } });
    expect(await 撤销改负责人(r.ok ? (r.原值 ?? []) : [], 接手.id, r.ok ? r.带过来 : undefined)).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 早.id } })).status).toBe("可提");
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: _ } })).status).toBe("已撤销");
  });

  it("随转的项目之后换到了别的客户，再撤这次转让：它的异议不作废，客户和没换走的项目的照作废（T-0775）", async () => {
    const [a, 别家] = [await 客户(销售.id, { bizLine: "内贸" }), await 客户(接手.id, { bizLine: "内贸" })];
    const [换走的, 没换的] = [await 项目(a.id, 同事.id), await 项目(a.id, 同事.id)];
    当(组长);
    const r = await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [换走的.id, 没换的.id] });
    expect(await 项目换客户(prisma, 换走的.id, 别家.id, 老板)).toMatchObject({ ok: true });
    当(组长);
    // 页面上的撤销会把 带过来 一起传：随转的项目已不在这位客户名下，整批拒、什么都不改；不传才往下走
    const 异议前 = (await 行们()).map((x) => [x.targetKey, x.status]);
    expect(await 撤销改负责人(r.ok ? (r.原值 ?? []) : [], 接手.id, r.ok ? r.带过来 : undefined)).toMatchObject({ ok: false, error: expect.stringContaining("有 1 条已经被改过") });
    expect((await 行们()).map((x) => [x.targetKey, x.status])).toEqual(异议前);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(接手.id);
    expect(await 撤销改负责人(r.ok ? (r.原值 ?? []) : [], 接手.id)).toMatchObject({ ok: true, updated: 1 });
    const 态 = Object.fromEntries((await 行们()).map((x) => [x.targetKey, x.status]));
    expect(态).toEqual({ customer: "已撤销", [没换的.id]: "已撤销", [换走的.id]: "可提" });
    expect((await 项目现(换走的.id)).ownerId).toBe(接手.id);
  });

  it("项目异议被撤销作废：通知标题写「转让已撤销」、正文按类别写「项目已回到…名下」，不写成客户", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    const 转的 = await 项目(a.id, 同事.id);
    当(组长);
    const r = await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回", 随转: [转的.id] });
    const 行 = (await 行们()).find((x) => x.kind === "项目")!;
    await 提(行, 同事);
    当(组长);
    expect(await 撤销改负责人(r.ok ? (r.原值 ?? []) : [], 接手.id, r.ok ? r.带过来 : undefined)).toMatchObject({ ok: true });
    expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).status).toBe("已撤销");
    const 作废 = async (id: string) => (await 通知们(id)).filter((n) => n.dedupeKey.startsWith(`objection-void:${行.id}`));
    const 异议人收 = await 作废(同事.id);
    expect(异议人收).toHaveLength(1);
    expect(异议人收[0].title).toContain("转让已撤销");
    expect(异议人收[0].body).toBe("项目已回到你名下，无需裁定");
    const 裁人 = JSON.parse((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).judgeIds!) as string[];
    const 裁收 = await 作废(裁人[0]);
    expect(裁收).toHaveLength(1);
    expect(裁收[0].body).toContain(`项目已回到${同事.name}名下`);
    expect(裁收[0].body).not.toContain("客户已回到");
  });

  it("已撤销的异议再提 / 再裁定：提示这次转让已被撤销（审查 必改 4）", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(组长);
    const r = await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "客户说连着两周没人回" });
    const 行 = (await 行们()).find((x) => x.kind === "客户")!;
    await 提(行, 销售);
    当(组长);
    await 撤销改负责人(r.ok ? (r.原值 ?? []) : [], 接手.id, r.ok ? r.带过来 : undefined);
    const 裁人 = JSON.parse((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).judgeIds!) as string[];
    当(销售);
    expect(await 提异议核(销售, 行.id, "再提")).toMatchObject({ ok: false, error: "这次转让已被撤销，不用再提异议" });
    const 裁 = [老板, 副管, 线总管, 组长].find((p) => 裁人.includes(p.id))!;
    expect(await 裁定(裁, 行.id, "维持", "x")).toMatchObject({ ok: false, error: "这次转让已被撤销，异议已作废" });
  });
});



describe("裁定人按当前组织重算（审查 M3，口径 A2 / B1）", () => {
  it("提交时的裁定人停用了：不再算他，改由别的人裁（系统管理员），通知也发给重算后的人", async () => {
    const { 项目行 } = await 转一单();
    await 提(项目行, 同事);
    expect((await 待我裁定(线总管.id)).map((r) => r.id)).toEqual([项目行.id]);
    await prisma.user.update({ where: { id: 线总管.id }, data: { active: false } });
    expect(await 待我裁定(线总管.id)).toEqual([]);
    const 老板的 = await 待我裁定(老板.id);
    expect(老板的.map((r) => r.id)).toEqual([项目行.id]);
    expect(老板的[0].现裁定人).toContain(副管.name);
    当(线总管);
    expect(await 裁定(线总管, 项目行.id, "维持", "我已停用")).toMatchObject({ ok: false });
    当(老板);
    expect(await 裁定(老板, 项目行.id, "维持", "按现状")).toMatchObject({ ok: true });
  });

  it("系统管理员任何时候都能裁（兜底），不在裁定人里的普通人不行；全部待裁定只有系统管理员看得到", async () => {
    const { 项目行 } = await 转一单();
    await 提(项目行, 同事);
    expect((await 待我裁定(老板.id))).toEqual([]);
    expect((await 全部待裁定(老板.id)).map((r) => r.id)).toEqual([项目行.id]);
    expect((await 全部待裁定(副管.id)).map((r) => r.id)).toEqual([项目行.id]);
    for (const 非管 of [线总管, 组长, 销售, 接手, 同事]) expect(await 全部待裁定(非管.id)).toEqual([]);
    当(组长);
    expect(await 裁定(组长, 项目行.id, "维持", "我不是裁定人")).toMatchObject({ ok: false });
    当(老板);
    expect(await 裁定(老板, 项目行.id, "维持", "兜底裁定")).toMatchObject({ ok: true, 结果: "维持" });
    expect((await 全部待裁定(老板.id))).toEqual([]);
  });

  it("发起人、接手人不当裁定人：系统管理员亲自转的，由其他系统管理员裁，发起人自己不能插手", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(老板);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "老板直接转" })).toMatchObject({ ok: true });
    const 行 = (await 行们()).find((r) => r.kind === "客户")!;
    await 提(行, 销售);
    expect(await 待我裁定(老板.id)).toEqual([]);
    expect((await 待我裁定(副管.id)).map((r) => r.id)).toEqual([行.id]);
    当(老板);
    expect(await 裁定(老板, 行.id, "维持", "我是发起人")).toMatchObject({ ok: false });
    当(副管);
    expect(await 裁定(副管, 行.id, "维持", "其他系统管理员裁")).toMatchObject({ ok: true });
  });

  it("只剩发起人自己一位系统管理员：仍由他裁，页面标「本人发起」并在留痕里写明", async () => {
    await prisma.entMember.delete({ where: { userId: 副管.id } });
    await prisma.user.update({ where: { id: 副管.id }, data: { role: "SALES" } });
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(老板);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "只有我一个管理员" })).toMatchObject({ ok: true });
    const 行 = (await 行们()).find((r) => r.kind === "客户")!;
    await 提(行, 销售);
    const 待 = await 待我裁定(老板.id);
    expect(待).toHaveLength(1);
    expect(待[0].本人发起).toBe(true);
    当(老板);
    expect(await 裁定(老板, 行.id, "维持", "本人发起的")).toMatchObject({ ok: true });
    const 审 = await prisma.auditLog.findMany({ where: { entityId: a.id } });
    expect(审.some((x) => x.summary.includes("本人发起"))).toBe(true);
  });

  it("接手人是唯一系统管理员、发起人不是：接手人自己裁，页面和留痕写「本人接手、本人裁定」", async () => {
    await prisma.entMember.delete({ where: { userId: 副管.id } });
    await prisma.user.update({ where: { id: 副管.id }, data: { role: "SALES" } });
    await prisma.entMember.update({ where: { userId: 线总管.id }, data: { line: "外贸" } });
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(组长);
    // 1212A-70：新规则（E-1246：接手人没设业务线也拒，系统管理员也不例外）下，没设线的系统管理员接不了有线的客户 → 直接转给他被拒，客户不动、不写异议行
    const 转 = await assignSalesOwner([a.id], 老板.id, null, undefined, { 说明: "转给唯一的管理员" });
    expect(转).toMatchObject({ ok: false, error: expect.stringContaining("接手人还没设业务线") });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: a.id } })).salesOwnerId).toBe(销售.id);
    expect(await 行们()).toHaveLength(0);
    // 「本人接手、本人裁定」现在没有入口能走到（存量数据里的接手人可能是没设线的系统管理员）：先正常转给同线接手人，再直接改库把接手人造成唯一系统管理员，保留原来的覆盖
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "转给唯一的管理员" })).toMatchObject({ ok: true });
    const 行0 = (await 行们()).find((r) => r.kind === "客户")!;
    await prisma.entTransferObjection.update({ where: { id: 行0.id }, data: { toOwnerId: 老板.id } });
    await prisma.customerOwnerLog.updateMany({ where: { id: 行0.ownerLogId ?? "" }, data: { toOwnerId: 老板.id } });
    await prisma.customer.update({ where: { id: a.id }, data: { salesOwnerId: 老板.id } });
    const 行 = (await 行们()).find((r) => r.kind === "客户")!;
    await 提(行, 销售);
    const 待 = await 待我裁定(老板.id);
    expect(待).toHaveLength(1);
    expect(待[0]).toMatchObject({ 本人接手: true, 能裁: true });
    expect(待[0].本人发起).toBeUndefined();
    当(老板);
    expect(await 裁定(老板, 行.id, "维持", "本人接手的")).toMatchObject({ ok: true });
    const 审 = await prisma.auditLog.findMany({ where: { entityId: a.id } });
    expect(审.some((x) => x.summary.includes("本人接手、本人裁定"))).toBe(true);
    const 详 = JSON.parse(审.find((x) => x.summary.startsWith("转让异议裁定") && x.summary.includes("本人接手、本人裁定"))!.detail as string);
    expect(详).toMatchObject({ 类型: "本人接手", 本人接手: true, 本人裁定: true });
    // 进特殊裁定台账：类型写「本人接手」，裁定人 = 接手人，时间是北京时间字符串
    const { 特殊裁定台账 } = await import("@/lib/enterprise/objection-judge");
    const 台 = await 特殊裁定台账(老板.id);
    expect(台).toHaveLength(1);
    expect(台[0]).toMatchObject({ id: 行.id, 类型: "本人接手", 裁定人: 老板.name, 接手人: 老板.name, 结果: "维持" });
    expect(台[0].裁定于).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it("全部待裁定每行带「能裁」：发起人是系统管理员、还有别的系统管理员可裁时，发起人那行不能裁（页上不出维持 / 撤回），别的系统管理员能裁", async () => {
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(老板);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "老板直接转" })).toMatchObject({ ok: true });
    const 行 = (await 行们()).find((r) => r.kind === "客户")!;
    await 提(行, 销售);
    const 老板看 = await 全部待裁定(老板.id);
    expect(老板看.map((r) => r.id)).toEqual([行.id]);
    expect(老板看[0]).toMatchObject({ 能裁: false, 现裁定人: 副管.name });
    expect(await 裁定(老板, 行.id, "维持", "我是发起人")).toMatchObject({ ok: false });
    expect((await 全部待裁定(副管.id))[0]).toMatchObject({ 能裁: true });
    expect((await 待我裁定(副管.id))[0]).toMatchObject({ 能裁: true });
  });
});

describe("特殊裁定台账（E-436）：本人发起、本人裁定", () => {
  async function 本人裁一条(结果: "维持" | "撤回") {
    await prisma.entMember.delete({ where: { userId: 副管.id } });
    await prisma.user.update({ where: { id: 副管.id }, data: { role: "SALES" } });
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(老板);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "只有我一个管理员" })).toMatchObject({ ok: true });
    const 行 = (await 行们()).find((r) => r.kind === "客户")!;
    await 提(行, 销售);
    当(老板);
    expect(await 裁定(老板, 行.id, 结果, "本人裁")).toMatchObject({ ok: true });
    return { a, 行 };
  }

  it("留痕写「本人发起、本人裁定」并带标记；台账只给系统管理员，列出这条", async () => {
    const { a, 行 } = await 本人裁一条("维持");
    const 审 = await prisma.auditLog.findMany({ where: { entityId: a.id } });
    expect(审.some((x) => x.summary.includes("本人发起、本人裁定"))).toBe(true);
    const { 特殊裁定台账 } = await import("@/lib/enterprise/objection-judge");
    const 台 = await 特殊裁定台账(老板.id);
    expect(台).toHaveLength(1);
    expect(台[0]).toMatchObject({ id: 行.id, 类型: "本人发起", 发起人: 老板.name, 结果: "维持", 裁定说明: "本人裁", 异议人: 销售.name });
    expect(台[0].异议理由).toBeTruthy();
    expect(台[0].客户名).toBe(a.name);
    expect(台[0].客户编号).toBeTruthy();
    expect(审.some((x) => x.summary.includes("本人发起、本人裁定；无人回避"))).toBe(true);
    const 月 = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7); // 北京月，和台账切月一致
    expect(await 特殊裁定台账(老板.id, 月)).toHaveLength(1);
    expect(await 特殊裁定台账(老板.id, "2001-01")).toEqual([]);
  });

  it("读通道开着（#523）：台账和月条数读得出，内容和关读通道时一致（不用字段引用）", async () => {
    const { 读通道开着 } = await import("@/lib/read-pool");
    const { 本月特殊裁定条数 } = await import("@/lib/enterprise/objection-judge");
    await 本人裁一条("维持");
    const 月 = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);
    vi.stubEnv("CRM_READ_POOL", "0");
    expect(读通道开着()).toBe(false);
    const 关 = await 台账们(老板.id), 关数 = await 本月特殊裁定条数(月);
    vi.stubEnv("CRM_READ_POOL", "");
    expect(读通道开着()).toBe(true);
    const 开 = await 台账们(老板.id), 开数 = await 本月特殊裁定条数(月);
    expect(关).toHaveLength(1);
    expect(开).toEqual(关);
    expect(开数).toBe(关数);
    expect(开数).toBe(1);
  });

  it("非系统管理员拿不到台账；别人裁的（裁定人不是发起人）不进台账", async () => {
    const { 特殊裁定台账 } = await import("@/lib/enterprise/objection-judge");
    await 本人裁一条("撤回");
    expect(await 特殊裁定台账(组长.id)).toEqual([]);
    expect(await 特殊裁定台账(销售.id)).toEqual([]);
    // 另一条：组长转的，老板（非发起人）裁，不进台账
    const b = await 客户(销售.id, { bizLine: "内贸" });
    当(组长);
    expect(await assignSalesOwner([b.id], 同事.id, null, undefined, { 说明: "组长转" })).toMatchObject({ ok: true });
    const 行B = (await 行们()).find((r) => r.customerId === b.id && r.kind === "客户")!;
    await 提(行B, 销售);
    当(老板);
    expect(await 裁定(老板, 行B.id, "维持", "老板裁")).toMatchObject({ ok: true });
    expect(await 特殊裁定台账(老板.id)).toHaveLength(1);
  });
});

describe("特殊裁定台账（E-436）：留痕文案、结果细分、条数上限、月通知", () => {
  async function 本人裁(结果: "维持" | "撤回") {
    await prisma.entMember.delete({ where: { userId: 副管.id } });
    await prisma.user.update({ where: { id: 副管.id }, data: { role: "SALES" } });
    const a = await 客户(销售.id, { bizLine: "内贸" });
    当(老板);
    expect(await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "只有我一个管理员" })).toMatchObject({ ok: true });
    const 行 = (await 行们()).find((r) => r.kind === "客户")!;
    await 提(行, 销售);
    当(老板);
    expect(await 裁定(老板, 行.id, 结果, "本人裁")).toMatchObject({ ok: true });
    return 行;
  }
  const 北京 = (s: string) => 北京时刻(s);

  it("本人裁定标注：有「本人发起 / 接手」标志才写「无人回避」；兜底（没标志）只写本人裁定，不带无人回避", () => {
    expect(本人裁定标注(true, false, { 本人发起: true })).toBe("（本人发起、本人裁定；无人回避）");
    expect(本人裁定标注(true, false, undefined)).toBe("（本人发起、本人裁定）");
    expect(本人裁定标注(false, true, { 本人接手: true })).toBe("（本人接手、本人裁定；无人回避）");
    // 兜底：系统管理员裁别人发起的、自己是接手人，算裁定人没打标志
    const 兜底 = 本人裁定标注(false, true, {});
    expect(兜底).toBe("（本人接手、本人裁定）");
    expect(兜底).not.toContain("无人回避");
    expect(本人裁定标注(false, false, {})).toBe("");
  });

  it("台账结果细分：自动退回 / 待手工退回 / 已退回，维持不带括号", async () => {
    const 行 = await 本人裁("维持");
    expect((await 台账们(老板.id))[0].结果).toBe("维持");
    await prisma.entTransferObjection.update({ where: { id: 行.id }, data: { status: "待手工退回" } });
    expect((await 台账们(老板.id))[0].结果).toBe("撤回（待手工退回）");
    await prisma.entTransferObjection.update({ where: { id: 行.id }, data: { status: "已退回" } });
    expect((await 台账们(老板.id))[0].结果).toBe("撤回（已退回）");
  });

  it("满 500 条：台账只列 500 条、台账满了 为真；499 条不提示", async () => {
    const 行 = await 本人裁("维持");
    const 原 = (await prisma.entTransferObjection.findUnique({ where: { id: 行.id } }))!;
    const 批 = Array.from({ length: 499 }, (_, i) => ({
      ownerLogId: `log-${i}`, customerId: 原.customerId, kind: "客户", targetKey: `customer-${i}`, targetName: "批量", objectorUserId: 原.objectorUserId,
      operatorUserId: 原.operatorUserId, toOwnerId: 原.toOwnerId, status: "维持", expiresAt: new Date(), judgedAt: new Date(), judgedById: 原.operatorUserId,
    }));
    await prisma.entTransferObjection.createMany({ data: 批 });
    const 满前 = await 台账们(老板.id);
    expect(满前).toHaveLength(台账条数上限);
    expect(台账满了(满前.length)).toBe(true);
    expect(台账满了(台账条数上限 - 1)).toBe(false);
  });

  describe("每月 1 日的上月台账通知", () => {
    async function 上月有一条() {
      const 行 = await 本人裁("维持");
      await prisma.entTransferObjection.update({ where: { id: 行.id }, data: { judgedAt: 北京("2026-11-15T10:00:00") } });
      return 行;
    }
    const 管理员收到 = (id: string) => prisma.entNotice.findMany({ where: { userId: id, kind: "异议", link: { startsWith: "/objections?tab=special" } } });

    it("上月有记录：1 日 08:30 后发给全部系统管理员，链到上月台账；文案带条数", async () => {
      await 上月有一条();
      // 把副管恢复成系统管理员，验证「全部」系统管理员都收
      await prisma.user.update({ where: { id: 副管.id }, data: { role: "ADMIN" } });
      await prisma.entMember.create({ data: { userId: 副管.id, bizRole: "director" } });
      await 钟上特殊裁定月通知(北京("2026-12-01T09:00:00"));
      for (const a of [老板, 副管]) {
        const n = await 管理员收到(a.id);
        expect(n).toHaveLength(1);
        expect(n[0].link).toBe("/objections?tab=special&month=2026-11");
        expect(n[0].title).toContain("上月有 1 条特殊裁定");
        expect(n[0].title).toContain("本人发起 / 本人接手、本人裁定");
      }
    });

    it("上月 0 条不发；1 日 08:30 前也不发", async () => {
      await 钟上特殊裁定月通知(北京("2026-12-01T09:00:00"));
      expect(await 管理员收到(老板.id)).toHaveLength(0);
      await setSetting("entObjSpecialMonthNotice", "");
      await 上月有一条();
      await 钟上特殊裁定月通知(北京("2026-12-01T07:59:00"));
      expect(await 管理员收到(老板.id)).toHaveLength(0);
    });

    // T-0673：固定月份 + 注入时钟（不读真实今天）：本月取 1 月，顺带覆盖跨年「上月 = 去年 12 月」；上月那条按上月落在台账里
    const 本月 = "2027-01";
    const 上月 = "2026-12";
    const 一日 = (hm: string) => 北京(`${本月}-01T${hm}`);
    const 二日 = (hm: string) => 北京(`${本月}-02T${hm}`);
    async function 上月有一条真 () {
      const 行 = await 本人裁("维持");
      await prisma.entTransferObjection.update({ where: { id: 行.id }, data: { judgedAt: 北京(`${上月}-15T10:00:00`) } });
      return 行;
    }

    it("T-0673 边界对照（早间提醒时刻 08:30）：1 日 07:59 / 08:00 / 08:29 不发，08:30 整点发一遍，同一刻再触发不重发", async () => {
      await 上月有一条真();
      for (const 钟 of ["07:59:00", "08:00:00", "08:29:59"]) {
        expect(await 钟上特殊裁定月通知(一日(钟)), `1 日 ${钟} 期望不发（0）`).toBe(0);
      }
      expect(await 管理员收到(老板.id), "08:30 前期望 0 条").toHaveLength(0);
      expect(await getSetting<string>(特殊裁定月通知水位键), "08:30 前不写水位").not.toBe(本月);
      expect(await 钟上特殊裁定月通知(一日("08:30:00")), "08:30 整点期望发给至少 1 位管理员").toBeGreaterThan(0);
      expect(await 钟上特殊裁定月通知(一日("08:30:00")), "同一刻第二次触发期望不发").toBe(0);
      expect(await 管理员收到(老板.id), "两次触发合计期望 1 条").toHaveLength(1);
    });

    it("T-0673 在途：改动前 1 日 08:00 已发过（水位 = 本月）→ 08:30 不重发；没发过的 08:30 才发；错过 1 日的 2 日也卡 08:30（08:00 不发、08:30 补发）", async () => {
      await 上月有一条真();
      await setSetting("entObjSpecialMonthNotice", 本月); // 上线前 08:00 已发：水位 = 本月
      await 钟上特殊裁定月通知(一日("08:30:00"));
      expect(await 管理员收到(老板.id), "水位已是本月，08:30 期望不再发").toHaveLength(0);
      await setSetting("entObjSpecialMonthNotice", 上月); // 没发过的
      await 钟上特殊裁定月通知(一日("08:15:00"));
      expect(await 管理员收到(老板.id), "08:15 期望仍不发").toHaveLength(0);
      await 钟上特殊裁定月通知(一日("08:30:00"));
      expect(await 管理员收到(老板.id), "08:30 期望发 1 条").toHaveLength(1);
      await setSetting("entObjSpecialMonthNotice", 上月);
      await prisma.entNotice.deleteMany({ where: { userId: 老板.id, link: { startsWith: "/objections?tab=special" } } });
      await 钟上特殊裁定月通知(二日("08:00:00"));
      expect(await 管理员收到(老板.id), "2 日 08:00 期望不发（每天都卡 08:30，夜间免打扰）").toHaveLength(0);
      await 钟上特殊裁定月通知(二日("08:30:00"));
      expect(await 管理员收到(老板.id), "2 日 08:30 期望补发 1 条").toHaveLength(1);
    });

    it("1 日没跑成：2 日水位不是本月就补发", async () => {
      await 上月有一条();
      await 钟上特殊裁定月通知(北京("2026-12-02T09:00:00"));
      const n = await 管理员收到(老板.id);
      expect(n).toHaveLength(1);
      expect(n[0].link).toBe("/objections?tab=special&month=2026-11");
    });

    it("本月水位已写，2 日不重发", async () => {
      await 上月有一条();
      await 钟上特殊裁定月通知(北京("2026-12-01T09:00:00"));
      await 钟上特殊裁定月通知(北京("2026-12-02T09:00:00"));
      expect(await 管理员收到(老板.id)).toHaveLength(1);
    });

    it("停用的系统管理员不收", async () => {
      await 上月有一条();
      await prisma.user.update({ where: { id: 副管.id }, data: { role: "ADMIN", active: false } });
      await prisma.entMember.create({ data: { userId: 副管.id, bizRole: "director" } });
      await 钟上特殊裁定月通知(北京("2026-12-01T09:00:00"));
      expect(await 管理员收到(老板.id)).toHaveLength(1);
      expect(await 管理员收到(副管.id)).toHaveLength(0);
    });

    it("同一月重复跑不重发（水位 + 去重键）；清掉水位再跑也只有一行", async () => {
      await 上月有一条();
      await 钟上特殊裁定月通知(北京("2026-12-01T09:00:00"));
      await 钟上特殊裁定月通知(北京("2026-12-01T09:01:00"));
      expect(await 管理员收到(老板.id)).toHaveLength(1);
      await setSetting("entObjSpecialMonthNotice", "");
      await 钟上特殊裁定月通知(北京("2026-12-01T10:00:00"));
      expect(await 管理员收到(老板.id)).toHaveLength(1);
    });

    it("非系统管理员不收（组长、销售、条线总管理）", async () => {
      await 上月有一条();
      await 钟上特殊裁定月通知(北京("2026-12-01T09:00:00"));
      for (const p of [组长, 销售, 线总管, 接手]) expect(await 管理员收到(p.id)).toHaveLength(0);
    });

    it("1 月 1 日发的是上一年 12 月", async () => {
      const 行 = await 本人裁("维持");
      await prisma.entTransferObjection.update({ where: { id: 行.id }, data: { judgedAt: 北京("2026-12-31T23:30:00") } });
      await 钟上特殊裁定月通知(北京("2027-01-01T09:00:00"));
      expect((await 管理员收到(老板.id))[0].link).toBe("/objections?tab=special&month=2026-12");
    });
  });
});
