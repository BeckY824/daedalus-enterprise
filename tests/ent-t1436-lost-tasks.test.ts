/**
 * T-1436：项目丢单（含线索流失）自动关负责人点名的待办和挂着的计划，改回在推带回（lib/project/lost-tasks.ts）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 改项目节点 } from "@/lib/project/node-write";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { getBusiness } from "@/lib/business";
import { 北京日 } from "./helpers/beijing-date";

const 尾 = "（项目丢单，自动关闭）";
const 到期 = 北京日(1_900_000_000_000 + 31 * 86_400_000);
const 刻 = (n: number) => new Date(1_900_000_000_000 + n * 3_600_000);
const 在推 = { phase: "商机", node: "方案敲定", result: null as string | null };
let 乙: string, 丙: string, 客户: string, 项: string;

const 造人 = async (email: string, name: string) => {
  const u = await raw.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return u.id;
};
const 造项目 = async (name: string) => (await raw.project.create({ data: { name, customerId: 客户, ownerId: 乙, creatorId: 乙, phase: 在推.phase, node: 在推.node } })).id;
const 待办 = async (title: string, 补: Record<string, unknown> = {}) => (await raw.task.create({ data: { title, customerId: 客户, ownerId: 乙, dueOn: 到期, ...补 } })).id;
const 计划 = async (subject: string, 补: Record<string, unknown> = {}) => (await raw.followPlan.create({ data: { subject, customerId: 客户, ownerId: 乙, plannedAt: 刻(100), ...补 } as never })).id;
const 看待办 = (id: string) => raw.task.findUniqueOrThrow({ where: { id } });
const 看计划 = (id: string) => raw.followPlan.findUniqueOrThrow({ where: { id } });
const 日志 = () => raw.auditLog.findMany({ where: { action: "lost-todo-close" }, orderBy: { at: "asc" } });

const 改 = (从: string | null, 到: string | null, n: number, 补: { 不关活?: boolean; id?: string } = {}) =>
  prisma.$transaction((tx) => 改项目节点(tx, {
    projectId: 补.id ?? 项, 从: { ...在推, result: 从 }, 到: { ...在推, result: 到 }, 操作人: { id: 乙 }, 另写: {}, 留痕: { userId: 乙, at: 刻(n) }, 不关活: 补.不关活,
  }));
const 丢 = (n = 1) => 改(null, "丢单", n);
const 回 = (n = 2) => 改("丢单", null, n);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  mocks.user.id = 乙;
  await setSetting("business", { projectMode: true });
  客户 = (await raw.customer.create({ data: { name: "样本客户甲", phone: "", salesOwnerId: 乙 } })).id;
  项 = await 造项目("样本项目一");
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("丢单关活", () => {
  it("点名待办、挂项目的计划都关，标题带尾巴，日志一行", async () => {
    const t = await 待办("跟进「样本项目一」报价");
    const x = await 计划("回访", { projectId: 项 });
    await 丢();
    expect(await 看待办(t)).toMatchObject({ done: true, doneAt: 刻(1), title: `跟进「样本项目一」报价${尾}` });
    expect(await 看计划(x)).toMatchObject({ done: true, doneAt: 刻(1), subject: `回访${尾}` });
    expect((await 日志()).map((l) => [l.entityId, JSON.parse(l.detail!)])).toEqual([[项, [[t], [x]]]]);
  });

  it("别的项目的、没点名的客户待办、同事名下的、系统培育计划都不动；早做完的改回也不打开", async () => {
    const 别 = await 造项目("样本项目二");
    const 们 = [await 待办("跟进「样本项目二」"), await 待办("打个电话"), await 待办("帮看「样本项目一」", { ownerId: 丙 })];
    const 划 = [await 计划("回访", { projectId: 别 }), await 计划("自动培育「样本项目一」", { projectId: 项, autoBy: "mql-nurture" })];
    const 早 = await 待办("「样本项目一」早做完", { done: true, doneAt: 刻(0) });
    await 丢();
    for (const id of 们) expect((await 看待办(id)).done).toBe(false);
    expect((await 看计划(划[0])).done).toBe(false);
    expect((await 看计划(划[1])).subject).not.toContain(尾);
    expect(await 日志()).toHaveLength(0);
    await 回();
    expect(await 看待办(早)).toMatchObject({ done: true, title: "「样本项目一」早做完" });
  });

  it("改回在推带回，到期日不变", async () => {
    const t = await 待办("「样本项目一」报价");
    const x = await 计划("回访", { afterSaleProjectId: 项 });
    await 丢();
    await 回();
    expect(await 看待办(t)).toMatchObject({ done: false, doneAt: null, dueOn: 到期, title: "「样本项目一」报价", ownerId: 乙, carriedFrom: null });
    expect(await 看计划(x)).toMatchObject({ done: false, doneAt: null, plannedAt: 刻(100), subject: "回访" });
  });

  it("丢单后换了负责人：带回给新负责人并标接手带来", async () => {
    const t = await 待办("「样本项目一」报价");
    const x = await 计划("回访", { projectId: 项 });
    await 丢();
    await raw.project.update({ where: { id: 项 }, data: { ownerId: 丙 } });
    await 回();
    expect(await 看待办(t)).toMatchObject({ done: false, ownerId: 丙, carriedFrom: "乙" });
    expect(await 看计划(x)).toMatchObject({ done: false, ownerId: 丙, carriedFrom: "乙" });
  });

  it("负责人停用：保持关着不报错", async () => {
    const t = await 待办("「样本项目一」报价");
    await 丢();
    await raw.user.update({ where: { id: 乙 }, data: { active: false } });
    await 回();
    expect((await 看待办(t)).done).toBe(true);
  });

  it("丢单与线索流失互换不再关、尾巴不叠", async () => {
    const t = await 待办("「样本项目一」报价");
    await 丢();
    const 后建 = await 待办("「样本项目一」复盘");
    await 改("丢单", "线索流失", 2);
    expect((await 看待办(后建)).done).toBe(false);
    expect((await 看待办(t)).title).toBe(`「样本项目一」报价${尾}`);
    expect(await 日志()).toHaveLength(1);
  });

  it("再丢单再改回：只带回最近那一批", async () => {
    const a = await 待办("「样本项目一」甲");
    await 丢(1);
    await 回(2);
    await raw.task.update({ where: { id: a }, data: { done: true, doneAt: 刻(3) } });
    const b = await 待办("「样本项目一」乙");
    await 丢(4);
    await 回(5);
    expect((await 看待办(a)).done).toBe(true);
    expect((await 看待办(b)).done).toBe(false);
  });

  it("重复点丢单只关一次", async () => {
    await 待办("「样本项目一」报价");
    await 丢(1);
    await 丢(2);
    expect(await 日志()).toHaveLength(1);
  });

  it("丢单后客户合并（待办换了客户）：按存下的 id 带回", async () => {
    const t = await 待办("「样本项目一」报价");
    await 丢();
    const 新客户 = (await raw.customer.create({ data: { name: "样本客户乙", phone: "", salesOwnerId: 乙 } })).id;
    await raw.task.update({ where: { id: t }, data: { customerId: 新客户 } });
    await 回();
    expect(await 看待办(t)).toMatchObject({ done: false, customerId: 新客户 });
  });

  it("项目合并传「不关活」：不关", async () => {
    const t = await 待办("「样本项目一」报价");
    await 改(null, "线索流失", 1, { 不关活: true });
    expect((await 看待办(t)).done).toBe(false);
  });

  it("开源版什么都不做", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    忘掉企业版范围();
    const t = await 待办("「样本项目一」报价");
    await 丢();
    expect((await 看待办(t)).done).toBe(false);
    expect(await 日志()).toHaveLength(0);
  });

  it("X³ 改节点丢单：落库一样关", async () => {
    const t = await 待办("「样本项目一」报价");
    const r = await 做项目卡({ id: "k", kind: "project_node", customerId: 客户, customerName: "样本客户甲", reason: "人说的", targetId: 项, targetName: "样本项目一", 目标: "丢单", 原因: "价格没谈拢", 异常类别: "", 到: { ...在推, result: "丢单" }, 从阶段: "商机" } as never, { ...mocks.user }, await getBusiness());
    expect(r).toMatchObject({ ok: true });
    expect((await 看待办(t)).done).toBe(true);
  });
});
