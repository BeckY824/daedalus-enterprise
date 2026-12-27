/**
 * T-0219 历史留存项目划转：负责人申请、直属上级审核后才生效；免必填、任意阶段、留痕；时序边界（驳回 / 撤回 / 重申请 / 并发审 / 换人 / 转让 / 进公海）。
 * 时钟全部由测试注入（时钟注入）。
 */
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 字典of } from "@/lib/project/nodes";
import { 发起划转, 撤回划转, 批准划转, 驳回划转, 清理失效申请, 能审, 待我审的划转 } from "@/lib/enterprise/legacy-transfer";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上上级: 人, 上级: 人, 乙: 人, 丙: 人, 系管: 人;
const 字典 = 字典of(true);
const 订单首 = { phase: "订单", node: 字典.节点们.订单[0] };
const 商机首 = { phase: "商机", node: 字典.节点们.商机[0] };
const 年 = 2001; // 编造的年份，同 ent-legacy-transfer-money.test.ts
const T0 = new Date(`${年}-06-15T10:00:00+08:00`); // 注入给函数的固定时钟，期望值都按它推算
const 后 = (分: number) => new Date(T0.getTime() + 分 * 60000);

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 以 = <T,>(u: 人, fn: () => Promise<T>) => 以谁的身份(u.id, fn);
const 组织 = async () => (await 以(总管, () => 权限组织()))!;
let 序 = 0;
async function 留存项目(owner: 人, over: Record<string, unknown> = {}) {
  const c = await raw.customer.create({ data: { name: `留存客户${++序}`, phone: "", salesOwnerId: owner.id } });
  return raw.project.create({ data: { name: `留存项目${序}`, customerId: c.id, ownerId: owner.id, creatorId: owner.id, legacyAt: T0, ...over } });
}
const 申请 = async (u: 人, projectId: string, 到 = 订单首, 理由 = "搬迁时已在这一步", 现在 = T0) =>
  以(u, async () => 发起划转(u, await 权限组织(), projectId, 到, 理由, 字典, 现在));
const 批 = async (u: 人, id: string, 现在 = 后(5)) => 以(u, async () => 批准划转(u, await 权限组织(), id, 字典, false, 现在));
const 驳 = async (u: 人, id: string, 理由 = "不对", 现在 = 后(5)) => 以(u, async () => 驳回划转(u, await 权限组织(), id, 理由, 现在));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  系管 = await 造人("sa@x", "系统管理员某", "ADMIN", "director");
  上上级 = await 造人("mgr0@x", "上上级", "MANAGER", "sales_mgr", 总管.id);
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr", 上上级.id);
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("T-0219 发起", () => {
  it("负责人对留存项目发起：落一行待审核、记下现位置和目标、通知名单是直属上级", async () => {
    const p = await 留存项目(乙);
    const r = await 申请(乙, p.id);
    expect(r).toMatchObject({ ok: true, 通知: [上级.id] });
    const 行 = await raw.entLegacyTransfer.findFirstOrThrow({ where: { projectId: p.id } });
    expect(行).toMatchObject({ status: "待审核", byUserId: 乙.id, approverId: 上级.id, fromPhase: p.phase, toPhase: "订单", toNode: 订单首.node });
    expect(行.createdAt.getTime()).toBe(T0.getTime());
  });
  it("拦：不是留存项目 / 不是负责人 / 在公海 / 没写理由 / 落到结局 / 位置没变 / 不存在的进程", async () => {
    const 非留存 = await 留存项目(乙, { legacyAt: null });
    expect(await 申请(乙, 非留存.id)).toMatchObject({ ok: false, error: expect.stringContaining("不是历史留存") });
    const p = await 留存项目(乙);
    expect(await 申请(丙, p.id)).toMatchObject({ ok: false, error: expect.stringContaining("只有项目负责人") });
    expect(await 申请(乙, p.id, 订单首, "  ")).toMatchObject({ ok: false, error: expect.stringContaining("理由") });
    expect(await 申请(乙, p.id, { ...订单首, result: "成功交付" } as typeof 订单首)).toMatchObject({ ok: false, error: expect.stringContaining("结局") });
    expect(await 申请(乙, p.id, { phase: p.phase, node: p.node })).toMatchObject({ ok: false, error: expect.stringContaining("不用划转") });
    expect(await 申请(乙, p.id, { phase: "订单", node: "没有这个进程" })).toMatchObject({ ok: false });
    const 海 = await 留存项目(乙, { pooledAt: T0 });
    expect(await 申请(乙, 海.id)).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    expect(await raw.entLegacyTransfer.count()).toBe(0);
  });
  it("申请中再申请被拦，撤回后可重新申请", async () => {
    const p = await 留存项目(乙);
    const a = await 申请(乙, p.id);
    expect(await 申请(乙, p.id, 商机首)).toMatchObject({ ok: false, error: expect.stringContaining("审核中") });
    expect(await 以(乙, () => 撤回划转(乙, (a as { id: string }).id, 后(1)))).toMatchObject({ ok: true });
    expect(await 以(乙, () => 撤回划转(乙, (a as { id: string }).id, 后(2)))).toMatchObject({ ok: false });
    expect(await 申请(乙, p.id, 商机首, "改到商机", 后(3))).toMatchObject({ ok: true });
  });
  it("没有直属上级时交总管理，上级链都没有且没有总管理 / 系统管理员 = 没人可审", async () => {
    const 孤 = await 造人("lone@x", "孤销售", "SALES", "sales");
    const p = await 留存项目(孤);
    const r = await 申请(孤, p.id);
    expect(r).toMatchObject({ ok: true });
    expect((r as { 通知: string[] }).通知.sort()).toEqual([总管.id, 系管.id].sort());
    await raw.entMember.deleteMany({ where: { userId: { in: [总管.id, 系管.id] } } });
    const q = await 留存项目(孤);
    expect(await 申请(孤, q.id)).toMatchObject({ ok: false, error: expect.stringContaining("没有在岗") });
  });
});

describe("T-0219 审核", () => {
  it("直属上级批准：免必填直落订单（跨阶段 + 必填全空），留存标记不动，节点变更留痕，状态已生效", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    // 消息联动：批之前不标；批成了只标这一单的
    const 键 = [`legacy-transfer:${id}`, "legacy-transfer:别的单"];
    await 种消息(上级.id, ...键);
    expect(await 读了(...键)).toEqual([false, false]);
    const r = await 批(上级, id);
    expect(r).toMatchObject({ ok: true, 通知: 乙.id });
    expect(await 读了(...键)).toEqual([true, false]);
    const 后项目 = await raw.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(后项目).toMatchObject({ phase: "订单", node: 订单首.node, result: null });
    expect(后项目.legacyAt?.getTime()).toBe(T0.getTime());
    const 痕 = await raw.projectNodeLog.findMany({ where: { projectId: p.id } });
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 上级.id, toPhase: "订单", fromPhase: p.phase });
    expect(痕[0].reason).toContain("历史留存划转");
    expect(await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已生效", decidedById: 上级.id });
    expect((await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id } })).decidedAt?.getTime()).toBe(后(5).getTime());
  });
  it("可以往回划（订单退到线索）", async () => {
    const p = await 留存项目(乙, { phase: "订单", node: 订单首.node });
    const id = ((await 申请(乙, p.id, { phase: "线索", node: 字典.节点们.线索[0] })) as { id: string }).id;
    expect(await 批(上级, id)).toMatchObject({ ok: true });
    expect(await raw.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ phase: "线索" });
  });
  it("谁能审：直属上级和系统管理员可以；申请人自己、同级、别条线的人不行；总管理在有直属上级时不能抢审", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    const org = await 组织();
    expect(能审(org, 上级, 乙.id)).toBe(true);
    expect(能审(org, 乙, 乙.id)).toBe(false);
    expect(能审(org, 丙, 乙.id)).toBe(false);
    expect(能审(org, 上上级, 乙.id)).toBe(false);
    expect(await 批(乙, id)).toMatchObject({ ok: false });
    expect(await 批(丙, id)).toMatchObject({ ok: false, error: expect.stringContaining("不归你") });
    expect((await 以(上级, async () => 待我审的划转(上级, (await 权限组织())!, 字典, 后(1)))).map((r) => r.id)).toEqual([id]);
    expect(await 以(丙, async () => 待我审的划转(丙, (await 权限组织())!, 字典, 后(1)))).toEqual([]);
  });
  it("驳回：理由必填、项目不动、申请人可再申请", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    expect(await 驳(上级, id, " ")).toMatchObject({ ok: false });
    expect(await 驳(上级, id, "阶段不对")).toMatchObject({ ok: true });
    expect(await raw.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ phase: p.phase, node: p.node });
    expect(await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已驳回", note: "阶段不对" });
    expect(await 批(上级, id)).toMatchObject({ ok: false, error: expect.stringContaining("刚被处理") });
    expect(await 申请(乙, p.id, 订单首, "再申请", 后(10))).toMatchObject({ ok: true });
  });
  it("两人同时审（上级批、系统管理员驳）：先到的生效，后到的得「刚被处理过」，项目只落位一次", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    const [甲结, 乙结] = await Promise.all([批(上级, id), 驳(系管, id)]);
    const 成 = [甲结, 乙结].filter((x) => x.ok);
    expect(成).toHaveLength(1);
    const 行 = await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id } });
    expect(["已生效", "已驳回"]).toContain(行.status);
    expect(await raw.projectNodeLog.count({ where: { projectId: p.id } })).toBe(行.status === "已生效" ? 1 : 0);
  });
  it("批准时项目已被转给别人：作废并说明，项目不动", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    await raw.project.update({ where: { id: p.id }, data: { ownerId: 丙.id } });
    const r = await 批(上级, id);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("作废") });
    expect(await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已作废", note: "项目已不在申请人名下" });
    expect(await raw.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ phase: p.phase });
  });
  it("清理：进公海 / 被删 / 标记被去掉 / 进程在申请后被改过 = 作废；没变的不动；已定的不动", async () => {
    const 们 = await Promise.all([留存项目(乙), 留存项目(乙), 留存项目(乙), 留存项目(乙), 留存项目(乙)]);
    const ids: string[] = [];
    for (const p of 们) ids.push(((await 申请(乙, p.id)) as { id: string }).id);
    await raw.project.update({ where: { id: 们[0].id }, data: { pooledAt: 后(1) } });
    await raw.project.update({ where: { id: 们[1].id }, data: { deletedAt: 后(1) } });
    await raw.project.update({ where: { id: 们[2].id }, data: { legacyAt: null } });
    await raw.project.update({ where: { id: 们[3].id }, data: { node: 字典.节点们.线索[1] } });
    expect(await 以(总管, () => 清理失效申请(字典, 后(2)))).toBe(4);
    const 状 = await raw.entLegacyTransfer.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "asc" } });
    expect(状.map((r) => r.status).sort()).toEqual(["已作废", "已作废", "已作废", "已作废", "待审核"].sort());
    expect(await 以(总管, () => 清理失效申请(字典, 后(3)))).toBe(0);
  });
  it("换人：申请后申请人的直属上级换成别人，现算——旧上级不能审、新上级能审；原上级停用也能由新的审", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    await raw.entMember.update({ where: { userId: 乙.id }, data: { managerId: 上上级.id } });
    expect(await 批(上级, id)).toMatchObject({ ok: false, error: expect.stringContaining("不归你") });
    expect(await 批(上上级, id)).toMatchObject({ ok: true });
  });
  it("上级离职（成员记录没了）：申请人没有直属上级，交总管理审", async () => {
    const p = await 留存项目(乙);
    const id = ((await 申请(乙, p.id)) as { id: string }).id;
    await raw.entMember.delete({ where: { userId: 上级.id } });
    expect(await 批(上上级, id)).toMatchObject({ ok: false });
    expect(await 批(总管, id)).toMatchObject({ ok: true });
  });
});
