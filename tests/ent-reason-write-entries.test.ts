/**
 * T-1086（E-1602）：退回公海、判无效、终止、丢单、标无效的原因收手写整句。每个入口开关开 / 关各一条：
 * 开 = 整句原样存、同一事务登待归类、字数不够拒；关 = 和从前一样（认字典、不登类别行）。例句都是编造的
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关, 读能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 注入开关读取 } from "@/lib/capability";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 冷项目三选一开关 } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";
import { 写市场判定开关 } from "@/lib/enterprise/market-judge";
import { 有效类别们, 留痕号, 留痕原文 } from "@/lib/enterprise/reason-class-read";
import { 拆退回原因 } from "@/lib/enterprise/unified-pool";
import { 回收原因前缀 } from "@/lib/project/timeout";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { beijingDay } from "@/lib/business-clock";
import { 放进公海, 批准放回, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海, 终止项目进程, 改项目节点, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 冷项目三选一 } from "@/app/(app)/projects/cold-choice-actions";
import { 标无效客户, 恢复有效客户 } from "@/app/(app)/pool/actions";
import { 销售初判, 销售认领 } from "@/lib/project/lead-verify";

const 句 = "客户今年预算没批下来，明年再联系看看";
const 短 = "不要了";
const 基 = 1_800_000_000_000; // 固定毫秒常量
const 天 = 86_400_000;

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 销售: 人, 市场: 人;
let 序 = 0;
async function 造人(email: string, role: string, bizRole: string, managerId: string | null = null): Promise<人> {
  const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  // 总管理不设业务线 = 系统管理员（恢复无效客户要它）
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name: email, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
const 客户 = async (ownerId = 销售.id) => (await raw.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: ownerId, createdAt: new Date(基 - 60 * 天), contacts: { create: { name: "联系人甲", phone: `139${String(10000000 + 序)}`, isPrimary: true } } } })).id;
const 项目 = async (补: Record<string, unknown> = {}) => {
  const customerId = await 客户();
  return (await raw.project.create({ data: { name: `线索${序}`, customerId, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育", ...补 } })).id;
};
const 开 = async (v = true) => { await 写能力开关(能力表.原因填写, v); await 载入能力开关(); };
const 类别行 = () => raw.entReasonClass.findMany({ orderBy: [{ source: "asc" }, { sourceId: "asc" }] });
const 放回痕 = async (projectId: string) => (await raw.projectNodeLog.findFirstOrThrow({ where: { projectId, kind: "pool-release" } }));
const 结束痕 = async (projectId: string) => (await raw.projectNodeLog.findFirstOrThrow({ where: { projectId, toResult: { not: null } } }));
/** 这条类别行按读法回原文对得上指纹（有 = Map 里有这个键） */
const 对得上 = async (来源: "判无效" | "终止或丢单" | "项目退公海" | "客户退公海", sourceId: string, 原文: string | null) => (await 有效类别们(raw, 来源, [{ sourceId, 原文 }])).has(sourceId);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  总管 = await 造人("dir@x", "ADMIN", "director");
  上级 = await 造人("mgr@x", "MANAGER", "sales_mgr");
  销售 = await 造人("sa@x", "SALES", "sales", 上级.id);
  市场 = await 造人("mkt@x", "SALES", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  当(销售);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });

describe("客户退公海（单个、批量）", () => {
  it("开：整句原样存、客户和项目各登一行待归类；字数不够拒", async () => {
    await 开();
    const [a, b] = [await 客户(), await 客户()];
    const p = (await raw.project.create({ data: { name: "一号", customerId: a, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育" } })).id;
    expect(await 以(销售, () => 放进公海([a, b], 短))).toMatchObject({ ok: false });
    expect(await raw.customerPool.count()).toBe(0);
    expect(await 以(销售, () => 放进公海([a, b], 句))).toMatchObject({ ok: true, updated: 2 });
    for (const id of [a, b]) {
      expect((await raw.customerPool.findUniqueOrThrow({ where: { customerId: id } })).reason).toBe(`${回收原因前缀}${句}`);
      expect(await 对得上("客户退公海", id, 句)).toBe(true);
    }
    expect(await 对得上("项目退公海", 留痕号(p, (await 放回痕(p)).id), 拆退回原因((await 放回痕(p)).reason))).toBe(true);
    expect((await 类别行()).map((r) => r.status)).toEqual(["待归纳", "待归纳", "待归纳"]);
  });
  it("关：手写整句照旧拒，字典项照存、不登类别行", async () => {
    const a = await 客户();
    expect(await 以(销售, () => 放进公海([a], 句))).toMatchObject({ ok: false });
    const 项 = (await 退回原因选项())[0];
    expect(await 以(销售, () => 放进公海([a], 项))).toMatchObject({ ok: true, updated: 1 });
    expect((await raw.customerPool.findUniqueOrThrow({ where: { customerId: a } })).reason).toBe(`${回收原因前缀}${项}`);
    expect(await 类别行()).toEqual([]);
  });
});

describe("挂着的退公海审批：开关从开改关", () => {
  const 垫满 = async () => {
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    await raw.entReleaseCap.create({ data: { userId: 销售.id, day: beijingDay(new Date()), kind: "customer", targetId: "垫", status: "已放回" } });
  };
  it("客户、项目两种：手写原因照原文通过，不按字典核、不作废", async () => {
    await 开();
    await 垫满();
    const a = await 客户();
    const p = await 项目();
    expect(await 以(销售, () => 放进公海([a], 句))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 放回项目公海(p, 句))).toMatchObject({ ok: false, 待审批: true });
    const 行 = await raw.entReleaseCap.findMany({ where: { status: "待审批" } });
    expect(行).toHaveLength(2);
    await 开(false);
    expect(await 以(上级, () => 批准放回(行.map((r) => r.id)))).toMatchObject({ ok: true });
    expect((await raw.entReleaseCap.findMany({ where: { id: { in: 行.map((r) => r.id) } } })).map((r) => r.status)).not.toContain("已作废");
    expect((await raw.customerPool.findUniqueOrThrow({ where: { customerId: a } })).reason).toBe(`${回收原因前缀}${句}`);
    expect((await 放回痕(p)).reason).toBe(`${回收原因前缀}${句}`);
  });
  it("开关从关改开：挂着的字典项审批照样能批，客户、项目都按字典核", async () => {
    await 垫满();
    const a = await 客户();
    const p = await 项目();
    const 项 = (await 退回原因选项())[0];
    expect(await 以(销售, () => 放进公海([a], 项))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 放回项目公海(p, 项))).toMatchObject({ ok: false, 待审批: true });
    const 行 = await raw.entReleaseCap.findMany({ where: { status: "待审批" } });
    expect(行).toHaveLength(2);
    expect(行.map((r) => r.opts ?? "").join()).not.toContain("手写原因");
    await 开();
    expect(await 以(上级, () => 批准放回(行.map((r) => r.id)))).toMatchObject({ ok: true });
    expect((await raw.entReleaseCap.findMany({ where: { id: { in: 行.map((r) => r.id) } } })).map((r) => r.status)).not.toContain("已作废");
    expect((await raw.customerPool.findUniqueOrThrow({ where: { customerId: a } })).reason).toBe(`${回收原因前缀}${项}`);
    expect((await 放回痕(p)).reason).toBe(`${回收原因前缀}${项}`);
    expect(await 类别行()).toEqual([]);
  });
  it("开关从关改开：提交时没填原因的挂起审批也照样能批", async () => {
    await 垫满();
    await 退回原因选项(); // 先让默认项建出来，再全部停用
    await raw.entDictItem.updateMany({ where: { kind: "recycle" }, data: { active: false } });
    const a = await 客户();
    const p = await 项目();
    expect(await 以(销售, () => 放进公海([a]))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 放回项目公海(p, null))).toMatchObject({ ok: false, 待审批: true });
    const 行 = await raw.entReleaseCap.findMany({ where: { status: "待审批" } });
    expect(行).toHaveLength(2);
    await 开();
    expect(await 以(上级, () => 批准放回(行.map((r) => r.id)))).toMatchObject({ ok: true });
    expect((await raw.entReleaseCap.findMany({ where: { id: { in: 行.map((r) => r.id) } } })).map((r) => r.status)).not.toContain("已作废");
    expect(await raw.customerPool.count({ where: { customerId: a } })).toBe(1);
    expect((await 放回痕(p)).reason).toBeNull();
  });
});

describe("项目退公海", () => {
  it("开：整句原样记进放回留痕、登待归类；字数不够拒", async () => {
    await 开();
    const p = await 项目();
    expect(await 以(销售, () => 放回项目公海(p, 短))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 放回项目公海(p, 句))).toMatchObject({ ok: true });
    const 痕 = await 放回痕(p);
    expect(痕.reason).toBe(`${回收原因前缀}${句}`);
    expect(await 对得上("项目退公海", 留痕号(p, 痕.id), 句)).toBe(true);
  });
  it("开：空着不写退不了，什么都不动", async () => {
    await 开();
    const p = await 项目();
    for (const 空 of [undefined, null, "  "]) expect(await 以(销售, () => 放回项目公海(p, 空))).toMatchObject({ ok: false, error: expect.stringContaining("请写明原因") });
    expect((await raw.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).toBeNull();
  });
  it("关：空着照样能退", async () => {
    const p = await 项目();
    expect(await 以(销售, () => 放回项目公海(p))).toMatchObject({ ok: true });
    expect((await 放回痕(p)).reason).toBeNull();
  });
  it("开：自己 90 天内退过 100 个以上，再退一个别人建的，仍登待归类", async () => {
    await 开();
    const c = await 客户(上级.id);
    await raw.project.createMany({ data: Array.from({ length: 101 }, (_, i) => ({ name: `垫${i}`, customerId: c, ownerId: "", creatorId: 上级.id, phase: "线索", node: "潜客培育", pooledAt: new Date(基 - 天), poolPrevOwnerId: 销售.id })) });
    const p = await 项目({ creatorId: 上级.id });
    expect(await 以(销售, () => 放回项目公海(p, 句))).toMatchObject({ ok: true });
    expect(await 对得上("项目退公海", 留痕号(p, (await 放回痕(p)).id), 句)).toBe(true);
  });
  it("关：手写整句拒；字典项照记、不登类别行", async () => {
    const p = await 项目();
    expect(await 以(销售, () => 放回项目公海(p, 句))).toMatchObject({ ok: false });
    const 项 = (await 退回原因选项())[0];
    expect(await 以(销售, () => 放回项目公海(p, 项))).toMatchObject({ ok: true });
    expect((await 放回痕(p)).reason).toBe(`${回收原因前缀}${项}`);
    expect(await 类别行()).toEqual([]);
  });
});

describe("线索验证「销售认领」里的退回公海", () => {
  const 待认领 = async () => {
    const p = await 项目({ node: "线索验证" });
    await raw.entLeadVerify.create({ data: { projectId: p, pending: "销售认领", verdict: "有效线索", finalResult: "有效线索" } });
    return p;
  };
  const 在公海 = async (p: string) => !!(await raw.project.findUniqueOrThrow({ where: { id: p } })).pooledAt;
  it("开：空着、全空格、字数不够都退不掉；写了进留痕、登待归类", async () => {
    await 开();
    const p = await 待认领();
    for (const 原因 of [undefined, "   ", 短]) expect(await 以(销售, () => 销售认领(销售, p, false, 原因)), String(原因)).toMatchObject({ ok: false });
    expect(await 在公海(p)).toBe(false);
    expect(await 以(销售, () => 销售认领(销售, p, false, 句))).toEqual({ ok: true });
    const 痕 = await 放回痕(p);
    expect(痕.reason).toBe(`${回收原因前缀}${句}`);
    expect(await 对得上("项目退公海", 留痕号(p, 痕.id), 句)).toBe(true);
  });
  it("关：照旧不问原因就退，不登类别行", async () => {
    const p = await 待认领();
    expect(await 以(销售, () => 销售认领(销售, p, false))).toEqual({ ok: true });
    expect(await 在公海(p)).toBe(true);
    expect(await 类别行()).toEqual([]);
  });
});

describe("冷项目三选一的放回", () => {
  let 还原: (() => void) | null = null;
  const 冷项目 = async (补: Record<string, unknown> = {}) => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(new Date(基 - 天)) }, 三态: { ...默认三态规则, 开: true } });
    const p = await 项目({ createdAt: new Date(基), ...补 });
    const c = (await raw.project.findUniqueOrThrow({ where: { id: p } })).customerId;
    await raw.entCustomerClock.create({ data: { customerId: c, state: "活跃", enteredDay: beijingDay(new Date(基 - 天)) } });
    还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? true : 读能力开关(k)));
    vi.setSystemTime(基 + 冷项目新天数.三选一 * 天);
    return p;
  };
  afterEach(() => { 还原?.(); 还原 = null; });
  it("开：整句原样记进留痕、登待归类", async () => {
    await 开();
    const p = await 冷项目();
    expect(await 以(销售, () => 冷项目三选一(p, "放回公海", { 原因: 短 }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 冷项目三选一(p, "放回公海", { 原因: 句 }))).toMatchObject({ ok: true });
    const 痕 = await 放回痕(p);
    expect(痕.reason).toBe(`${回收原因前缀}${句}`);
    expect(await 对得上("项目退公海", 留痕号(p, 痕.id), 句)).toBe(true);
  });
  it("开：空着不写放不回", async () => {
    await 开();
    const p = await 冷项目();
    expect(await 以(销售, () => 冷项目三选一(p, "放回公海", {}))).toMatchObject({ ok: false, error: expect.stringContaining("请写明原因") });
    expect((await raw.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).toBeNull();
  });
  it("开：商机阶段的冷项目结束，原因填一次（无效原因那格）就行", async () => {
    await 开();
    const p = await 冷项目({ phase: "商机", node: "明确需求" });
    expect(await 以(销售, () => 冷项目三选一(p, "结束项目", {}))).toEqual({ ok: false, error: "请写明原因" });
    expect(await 以(销售, () => 冷项目三选一(p, "结束项目", { 无效原因: 短 }))).toMatchObject({ ok: false });
    const r = await 以(销售, () => 冷项目三选一(p, "结束项目", { 无效原因: 句, 备注: "补一句" })) as { ok: boolean; error?: string };
    expect(r.ok, r.error).toBe(true);
    const 痕 = await 结束痕(p);
    expect(痕.toResult).toBe("丢单");
    expect(痕.reason!.split("\n").slice(0, 2)).toEqual([句, "补一句"]);
    expect(await 对得上("终止或丢单", 留痕号(p, 痕.id), 留痕原文(痕.reason))).toBe(true);
  });
  it("关：手写整句拒，字典项照记、不登类别行", async () => {
    const p = await 冷项目();
    expect(await 以(销售, () => 冷项目三选一(p, "放回公海", { 原因: 句 }))).toMatchObject({ ok: false });
    const 项 = (await 退回原因选项())[0];
    expect(await 以(销售, () => 冷项目三选一(p, "放回公海", { 原因: 项 }))).toMatchObject({ ok: true });
    expect((await 放回痕(p)).reason).toBe(`${回收原因前缀}${项}`);
    expect(await 类别行()).toEqual([]);
  });
});

describe("判无效（销售初判）", () => {
  it("开：整句存进验证行和「无效说明：」留痕、登待归类；字数不够拒", async () => {
    await 开();
    const p = await 项目({ node: "线索验证" });
    expect(await 以(销售, () => 销售初判(销售, p, "无效", { invalidReason: 短, verifyNote: "打了三次" }))).toMatchObject({ ok: false });
    expect(await raw.entLeadVerify.count()).toBe(0);
    expect(await 以(销售, () => 销售初判(销售, p, "无效", { invalidReason: 句, verifyNote: "打了三次" }))).toMatchObject({ ok: true });
    expect((await raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: p } })).invalidReason).toBe(句);
    expect((await 结束痕(p)).reason).toMatch(new RegExp(`^无效说明：${句}；`));
    expect(await 对得上("判无效", p, 句)).toBe(true);
  });
  it("关：手写整句拒；字典项照旧记「无效原因：」、不登类别行", async () => {
    const p = await 项目({ node: "线索验证" });
    expect(await 以(销售, () => 销售初判(销售, p, "无效", { invalidReason: 句, verifyNote: "打了三次" }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 销售初判(销售, p, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }))).toMatchObject({ ok: true });
    expect((await 结束痕(p)).reason).toMatch(/^无效原因：联系方式无效；/);
    expect(await 类别行()).toEqual([]);
  });
});

describe("终止进程 / 改成线索流失 / 丢单", () => {
  it("开：终止进程和改节点的整句都进「无效说明：」留痕、各登一行；字数不够拒", async () => {
    await 开();
    const [p, q] = [await 项目({ node: "线索推进" }), await 项目({ node: "线索推进" })];
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 短 }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 句 }))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目节点(q, { phase: "线索", node: "线索推进", result: "线索流失" }, { 无效原因: 句, 备注: "补一句" }))).toMatchObject({ ok: true });
    for (const id of [p, q]) {
      const 痕 = await 结束痕(id);
      expect(痕.reason!.split("\n")[0]).toBe(`无效说明：${句}`);
      expect(await 对得上("判无效", 留痕号(id, 痕.id), 留痕原文(痕.reason))).toBe(true);
    }
  });
  it("开：潜客培育里终止等于判无效，同一句进验证行和留痕、只登一行", async () => {
    await 开();
    const p = await 项目();
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 短 }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 句 }))).toMatchObject({ ok: true });
    expect((await raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: p } })).invalidReason).toBe(句);
    expect((await 结束痕(p)).reason).toMatch(new RegExp(`^无效说明：${句}；`));
    expect(await 对得上("判无效", p, 句)).toBe(true);
    expect(await 类别行()).toHaveLength(1);
  });
  it("开：丢单的整句原样记进留痕、登「终止或丢单」", async () => {
    await 开();
    const p = await 项目({ phase: "商机", node: "明确需求" });
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 短 }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 句 }))).toMatchObject({ ok: true });
    const 痕 = await 结束痕(p);
    expect(痕.toResult).toBe("丢单");
    expect(痕.reason!.split("\n")[0]).toBe(句);
    expect(await 对得上("终止或丢单", 留痕号(p, 痕.id), 留痕原文(痕.reason))).toBe(true);
  });
  it("关：备注原样记，线索流失点字典记「无效原因：」，都不登类别行", async () => {
    const [p, q, r] = [await 项目({ node: "线索推进" }), await 项目({ node: "线索推进" }), await 项目({ phase: "商机", node: "明确需求" })];
    expect(await 以(销售, () => 终止项目进程(p, { 备注: 短 }))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 终止项目进程(q, { 无效原因: "需求不存在" }))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 终止项目进程(r, { 备注: 短 }))).toMatchObject({ ok: true });
    expect((await 结束痕(p)).reason!.split("\n")[0]).toBe(短);
    expect((await 结束痕(q)).reason!.split("\n")[0]).toBe("无效原因：需求不存在");
    expect((await 结束痕(r)).reason!.split("\n")[0]).toBe(短);
    expect(await 类别行()).toEqual([]);
  });
});

describe("公海标无效", () => {
  it("开：恢复后马上撤销不再问原因，沿用原来那句；别人恢复的、隔久了的照样要写", async () => {
    await 开();
    const c = await 客户();
    await raw.customerPool.create({ data: { customerId: c, at: new Date(基), reason: "测试" } });
    const 志 = (action: string) => raw.auditLog.findFirstOrThrow({ where: { action, entityId: c }, orderBy: { at: "desc" } });
    const 定 = async (action: string, at: number) => raw.auditLog.update({ where: { id: (await 志(action)).id }, data: { at: new Date(at) } });
    expect(await 以(总管, () => 标无效客户([c], 句))).toMatchObject({ ok: true, updated: 1 });
    await 定("pool-invalid", 基 - 60_000);
    expect(await 以(总管, () => 恢复有效客户([c]))).toMatchObject({ ok: true, updated: 1 });
    await 定("pool-restore", 基 - 11 * 60_000);
    await 定("pool-invalid", 基 - 20 * 60_000);
    expect(await 以(总管, () => 标无效客户([c]))).toMatchObject({ ok: false }); // 隔久了
    const 复 = await 定("pool-restore", 基 - 5_000);
    await raw.auditLog.update({ where: { id: 复.id }, data: { userId: 销售.id } });
    expect(await 以(总管, () => 标无效客户([c]))).toMatchObject({ ok: false }); // 别人恢复的
    await raw.auditLog.update({ where: { id: 复.id }, data: { userId: 总管.id } });
    expect(await 以(总管, () => 标无效客户([c]))).toMatchObject({ ok: true, updated: 1 });
    expect((await raw.auditLog.findMany({ where: { action: "pool-invalid", entityId: c } })).map((r) => (JSON.parse(r.detail!) as { 原因?: string }).原因)).toEqual([句, 句]);
  });
  it("关：恢复后撤销照旧不用原因", async () => {
    const c = await 客户();
    await raw.customerPool.create({ data: { customerId: c, at: new Date(基), reason: "测试" } });
    expect(await 以(总管, () => 标无效客户([c], "联系方式无效"))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(总管, () => 恢复有效客户([c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(总管, () => 标无效客户([c]))).toMatchObject({ ok: true, updated: 1 });
  });
  const 进公海 = async () => { const c = await 客户(); await raw.customerPool.create({ data: { customerId: c, userId: 销售.id, reason: "手动" } }); return c; };
  it("开：整句记进操作记录、登待归类；没写、字数不够拒", async () => {
    await 开();
    const c = await 进公海();
    expect(await 以(总管, () => 标无效客户([c]))).toMatchObject({ ok: false });
    expect(await 以(总管, () => 标无效客户([c], 短))).toMatchObject({ ok: false });
    expect(await 以(总管, () => 标无效客户([c], 句))).toMatchObject({ ok: true, updated: 1 });
    const 记 = await raw.auditLog.findFirstOrThrow({ where: { action: "pool-invalid" } });
    expect(JSON.parse(记.detail!)).toMatchObject({ 原因: 句 });
    expect(await 对得上("判无效", `cust:${c}`, 句)).toBe(true);
  });
  it("关：手写整句拒；字典项照记、不登类别行", async () => {
    const c = await 进公海();
    expect(await 以(总管, () => 标无效客户([c], 句))).toMatchObject({ ok: false });
    expect(await 以(总管, () => 标无效客户([c], "联系方式无效"))).toMatchObject({ ok: true, updated: 1 });
    expect(await 类别行()).toEqual([]);
  });
});

describe("建线索时市场判定不合格直接终止", () => {
  const 建 = (原因: string) => 以(市场, () => 建档只建客户({
    客户: { name: `新客户${++序}`, phone: `1380000${String(1000 + 序)}`, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 市场.id, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" }, 项目分配: { 分配方式: 3, 市场判定: { 去向: "终止", 原因 } } },
    联系人: { name: "王经理", position: "采购", phone: "" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: new Date().toISOString() },
  } as never)) as Promise<{ ok: boolean; error?: string; customerId?: string }>;
  const 备好 = async () => {
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [上级.id]: "禁止" });
    await 写市场判定开关(true, new Date(基 - 天));
    invalidateSettingsCache();
  };
  it("开：字数不够在建档前拒；整句进「无效说明：」留痕、登待归类", async () => {
    await 备好();
    await 开();
    const 缺 = await 建(短);
    expect(缺.ok).toBe(false);
    expect(await raw.customer.count()).toBe(0);
    const r = await 建(句);
    expect(r.ok, r.error).toBe(true);
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
    const 痕 = await 结束痕(p.id);
    expect(痕.reason!.split("\n")[0]).toBe(`无效说明：${句}`);
    expect(await 对得上("判无效", 留痕号(p.id, 痕.id), 句)).toBe(true);
  });
  it("关：短原因照过、原样记、不登类别行", async () => {
    await 备好();
    const r = await 建(短);
    expect(r.ok, r.error).toBe(true);
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
    expect((await 结束痕(p.id)).reason!.split("\n")[0]).toBe(短);
    expect(await 类别行()).toEqual([]);
  });
});
