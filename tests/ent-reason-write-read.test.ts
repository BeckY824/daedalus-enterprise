/**
 * T-1086 读法改认类别行（设计 3.4）和不许变松的三道挡。读类别行不受开关控制；没有类别行的老数据照旧按原文认。例句都是编造的
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "销售", email: "sa", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 指纹 } from "@/lib/enterprise/ai-judge";
import { 留痕号 } from "@/lib/enterprise/reason-class-read";
import { 重算客户状态, 重复线索名们, 重复线索id, 重复线索不算 } from "@/lib/enterprise/cust-status-auto-db";
import { 线索流失细分 } from "@/lib/enterprise/lost-split";
import { 读公海底数 } from "@/packs/channels/lib/channel-dash-db";
import { 核手填原因, 原因门槛of } from "@/lib/enterprise/reason-text";
import { 认放弃原因, 走判无效话, 认手填放弃 } from "@/lib/enterprise/lead-giveup-core";
import { 保留回收原因话, 已撤回收原因话 } from "@/lib/enterprise/dict-kinds";
import { 终止项目进程 } from "@/app/(app)/projects/actions";
import { TOOLS } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";
import { 以谁的身份 } from "@/lib/enterprise/visibility";

const 基 = 1_800_000_000_000; // 固定毫秒常量
let 销售: string, 客户: string;
let 序 = 0;
const 项目 = async (补: Record<string, unknown> = {}) => (await raw.project.create({ data: { name: `线索${++序}`, customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "线索", node: "潜客培育", ...补 } })).id;
const 结束项目 = (补: Record<string, unknown> = {}) => 项目({ node: "线索验证", result: "线索流失", closedAt: new Date(基), ...补 });
const 判死 = (projectId: string, invalidReason: string) => raw.entLeadVerify.create({ data: { projectId, verdict: "无效线索", finalResult: "无效线索", invalidReason, verifiedAt: new Date(基) } });
type 类 = { status: string; category?: string | null; categoryId?: string | null };
const 类别 = (source: string, sourceId: string, 原文: string, v: 类) => raw.entReasonClass.upsert({ where: { source_sourceId: { source, sourceId } }, create: { source, sourceId, hash: 指纹(原文), ...v }, update: v });
const 归成重复: 类 = { status: "已归", category: "重复线索", categoryId: 重复线索id };
const 状态 = async () => { await 重算客户状态(prisma, [客户]); return (await raw.customer.findUniqueOrThrow({ where: { id: 客户 } })).custStatus; };
const 列 = async (id: string) => (await 线索流失细分([await raw.project.findUniqueOrThrow({ where: { id }, select: { id: true, result: true, closedAt: true } })])).get(id);
const 开 = async (v = true) => { await 写能力开关(能力表.原因填写, v); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  销售 = (await raw.user.create({ data: { email: "sa", name: "销售", title: "", role: "SALES", password: "x" } })).id;
  await raw.entMember.create({ data: { userId: 销售, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id: 销售 };
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 销售, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); });

describe("重复线索认类别行", () => {
  const 句 = "和另一位客户留的是同一个需求，重复了";
  it("待确认时客户状态照常算，确认后才不算；看板那一列同", async () => {
    const p = await 结束项目();
    await 判死(p, 句);
    await 类别("判无效", p, 句, { status: "待确认", category: "重复线索", categoryId: 重复线索id });
    expect(await 状态()).toBe("流失");
    expect(await 列(p)).toBe("其他线索流失");
    await 类别("判无效", p, 句, 归成重复);
    expect(await 状态()).toBeNull();
    expect(await 列(p)).toBe("重复线索");
  });
  it("有类别行只认类别行：原文就叫「重复线索」但归成别的，照常算", async () => {
    const p = await 结束项目();
    await 判死(p, "重复线索");
    await 类别("判无效", p, "重复线索", { status: "已归", category: "需求不存在" });
    expect(await 重复线索不算(prisma, [p], await 重复线索名们())).toEqual(new Set());
    expect(await 列(p)).toBe("其他线索流失");
  });
  it("没有类别行的老数据照旧按原文认", async () => {
    const p = await 结束项目();
    await 判死(p, "重复线索");
    expect(await 状态()).toBeNull();
    expect(await 列(p)).toBe("重复线索");
  });
  it("人写「重复线索；和另一位……」：不直接生效，确认后才算", async () => {
    await 开();
    const 写 = "重复线索；和另一位客户是同一个需求";
    const p = await 项目({ node: "线索推进" }); // 潜客培育里终止等于判无效（F-079），类别登在项目编号上，走的是另一条
    expect(await 终止项目进程(p, { 备注: 写 })).toMatchObject({ ok: true });
    const 痕 = await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: p, toResult: "线索流失" } });
    expect(痕.reason!.split("\n")[0]).toBe(`无效说明：${写}`);
    await raw.projectNodeLog.update({ where: { id: 痕.id }, data: { at: new Date(基) } }); // at 是库默认值、不跟固定时钟走，对齐 closedAt（归列只认 2 分钟内的同一次结束）
    expect(await 列(p)).toBe("其他线索流失");
    expect(await 状态()).toBe("流失");
    await 开(false); // 读类别行不受开关控制
    await 类别("判无效", 留痕号(p, 痕.id), 写, 归成重复);
    expect(await 列(p)).toBe("重复线索");
  });
});

describe("X³ 查数的「原因类别」列", () => {
  it("手写的给归好的类别，没归好写「待归纳」，没有类别行的老数据不加这列", async () => {
    await raw.entMember.update({ where: { userId: 销售 }, data: { bizRole: "director" } });
    const 三 = ["客户今年没有预算了，明年再说", "对方一直联系不上，先结束掉", "需求不存在"];
    const ids: string[] = [];
    for (const s of 三) { const p = await 结束项目(); await 判死(p, s); ids.push(p); }
    await 类别("判无效", ids[0], 三[0], { status: "已归", category: "预算不足" });
    await 类别("判无效", ids[1], 三[1], { status: "待归纳" });
    const r = await 以谁的身份(销售, async () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "线索验证", 条件: [] }, { userId: 销售, userName: "销售", b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never)) as { data: { error?: string; 结果?: Record<string, unknown>[] } };
    expect(r.data.error).toBeUndefined();
    const 行 = r.data.结果 ?? [];
    expect(行).toHaveLength(3);
    const 列值 = (原: string) => 行.find((x) => Object.values(x).includes(原))!["原因类别"];
    expect(三.map(列值)).toEqual(["预算不足", "待归纳", undefined]);
  });
});

describe("渠道看板原因排行", () => {
  it("没归好的单列「待归纳」，归好了用类别；没有类别行的照旧按原文", async () => {
    const 市场 = (await raw.user.create({ data: { email: "mk", name: "市场", title: "", role: "MEMBER", password: "x" } })).id;
    const 渠道 = (await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 市场 } })).id;
    const 退 = async (原: string) => {
      const p = await 项目({ creatorId: 市场, channelId: 渠道, pooledAt: new Date(基) });
      const l = await raw.projectNodeLog.create({ data: { projectId: p, userId: 销售, at: new Date(基), toPhase: "线索", toNode: "潜客培育", kind: "pool-release", reason: `回收原因：${原}` } });
      return 留痕号(p, l.id);
    };
    await 退("预算不足");
    const 手写 = "客户今年没有预算了，明年再说";
    const s = await 退(手写);
    const 因 = async () => (await 读公海底数([渠道], [市场], new Date(基))).全部?.[渠道]?.[市场]?.退回因;
    await 类别("项目退公海", s, 手写, { status: "待归纳" });
    expect(await 因()).toEqual({ 预算不足: 1, 待归纳: 1 });
    await 类别("项目退公海", s, 手写, { status: "已归", category: "预算不足" });
    expect(await 因()).toEqual({ 预算不足: 2 });
  });
});

describe("三道挡：换标点、加空格也拦", () => {
  const 默认 = 原因门槛of(null);
  const 低 = { 字: 1, 词: 1 };
  it("「导入时没有负责人」：整句就是它拒，插空格、标点、带前缀也拒", () => {
    for (const s of ["导入时没有负责人", "导入时 没有负责人", "导入时，没有负责人。", "回收原因：导入时、没有 负责人！"]) {
      for (const 来源 of ["客户退公海", "项目退公海"] as const) expect(核手填原因(s, 低, 来源), s).toEqual({ ok: false, error: 保留回收原因话 });
    }
  });
  it("「客户主动终止」退公海不许用：句子里带着、插空格标点都拒", () => {
    for (const s of ["客户主动终止了合作，先放回公海", "是客户 主动、终止的，先放回公海吧"]) expect(核手填原因(s, 默认, "项目退公海"), s).toEqual({ ok: false, error: 已撤回收原因话 });
  });
  it("豁免的「像判无效」：手写插空格标点也拦；点选的补充说明和从前一样", () => {
    for (const s of ["这个是空 号", "对方停，机了"]) {
      expect(认放弃原因("其他", s), s).toMatchObject({ ok: true });
      expect(认手填放弃(s, 低), s).toEqual({ ok: false, error: 走判无效话 });
    }
  });
});
