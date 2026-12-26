/**
 * T-0899（P-线索-07 / 08）：代判人看不到项目，「待复核的线索」要列得出、判得了。每条都用本人的身份（可见范围）读和判。
 * 时刻都是注入的钟，按「基准周三」算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/** 量法同 ent-customer-list-queries：PrismaClient 换成带 query 事件的子类，开着时记下每一句 */
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() { 记.们.delete(this as never); return super.$disconnect(); }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => { throw new Error("不在请求里"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐 } from "./query-log";
import { 北京日, 北京日期 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 是工作日 } from "@/lib/enterprise/cn-workday";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 销售初判 } from "@/lib/project/lead-verify";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 有效类别们 } from "@/lib/enterprise/reason-class-read";
import { 创建人代判, 通知键头 } from "@/lib/project/lead-verify-creator";
import { 单已合并, 项目单 } from "@/lib/enterprise/merge-kinds";
import { 需附件的无效原因, 无效要附件话 } from "@/lib/enterprise/invalid-attach-texts";
import { 只读SQL } from "@/lib/read-pool";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 我能代判的, 有在等的代判句, 代判键段 } from "@/lib/project/lead-verify-proxy-list";
import { 验证时限扫一遍, 验证时限通知种类, 验证时限生效key, 初判计时生效key, 九十拍生效key, 补发生效key } from "@/lib/project/lead-verify-timeout";

const 日加 = (日: string, n: number) => 北京日(new Date(Date.parse(`${日}T12:00:00+08:00`) + n * 86400e3));
/** 从北京今天往后第一个周三，前后几天都没有法定假日 / 调休 */
const 基准周三 = (() => {
  for (let 日 = 北京日期(0), i = 0; i < 400; i++, 日 = 日加(日, 1)) {
    if (new Date(`${日}T00:00:00Z`).getUTCDay() !== 3) continue;
    if ([-2, -1, 0, 1, 2].every((n) => 是工作日(日加(日, n)))) return 日;
  }
  throw new Error("找不到符合条件的基准周三");
})();
const 点 = (hm: string) => new Date(`${基准周三}T${hm}:00+08:00`);
const 建于 = 点("10:00");

let 序 = 0;
let 系统管: string, 市管: string, 市场: string, 销管: string, 销售: string, 别的销售: string;
async function 人(name: string, bizRole: string, managerId: string | null = null, active = true) {
  const id = (await prisma.user.create({ data: { email: `${name}@t`, name, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
}
async function 线索(creatorId: string, 补: Record<string, unknown> = {}, 客户创建人: string = creatorId) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 销售, creator: { create: { userId: 客户创建人 } } } })).id;
  return (await prisma.project.create({ data: { name: `线索${序}`, customerId: c, ownerId: 销售, creatorId, phase: "线索", node: "线索验证", source: "repeat-inquiry", createdAt: 建于, ...补 } })).id;
}
/** 停在某一步、那一步从 10:00 起算 */
async function 等(id: string, 步: "市场复核" | "销售终验" | "总管理终判") {
  await prisma.entLeadVerify.create({ data: {
    projectId: id, pending: 步, verdict: "初验无效", invalidReason: "联系方式无效", verifiedById: 销售, verifiedAt: 建于,
    ...(步 === "销售终验" ? { reviewResult: "有效", reviewedAt: 建于 } : {}), ...(步 === "总管理终判" ? { salesAck: "提交异议", ackedAt: 建于 } : {}),
  } });
}
/** 走到那一刻：系统钟也拨过去（页面判 90 分钟用的是当下），新记的通知时刻改成那一刻 */
async function 扫到(hm: string) {
  for (const t of ["10:30", "11:00", "11:30", "11:31"]) {
    if (t > hm) break;
    vi.setSystemTime(点(t));
    const 旧 = (await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id);
    await 验证时限扫一遍(点(t));
    await prisma.entNotice.updateMany({ where: { id: { notIn: 旧 } }, data: { createdAt: 点(t) } });
  }
}
const 当 = <T,>(谁: string, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, id: 谁, name: 谁 }; 忘掉企业版范围(); return 以谁的身份(谁, fn); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(建于);
  await resetDb();
  invalidateSettingsCache();
  序 = 0;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 早 = new Date(建于.getTime() - 400 * 86400e3).toISOString();
  for (const k of [超时转生效key, 验证时限生效key, 初判计时生效key, 九十拍生效key, 补发生效key]) await setSetting(k, 早);
  await setSetting(规则.按组织看客户.key, true);
  系统管 = await 人("sys", "director");
  市管 = await 人("mm", "marketing_mgr");
  市场 = await 人("mk", "channel_ops", 市管);
  销管 = await 人("sm", "sales_mgr");
  销售 = await 人("sa", "sales", 销管);
  别的销售 = await 人("sb", "sales");
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

const 列 = (谁: string) => 当(谁, () => 我能代判的({ id: 谁, role: "SALES" }));
const 判 = (谁: string, id: string, 步: "销售初判" | "市场复核" | "销售终验", 选: Parameters<typeof 创建人代判>[3]) => 当(谁, () => 创建人代判({ id: 谁, role: "SALES" }, id, 步, 选));
const 状态 = (id: string) => prisma.entLeadVerify.findUnique({ where: { projectId: id } });
const 停用 = async (id: string) => { await prisma.user.update({ where: { id }, data: { active: false } }); invalidateSettingsCache(); 忘掉企业版范围(); };

describe("P-线索-07 / 08 我能代判的：看不到项目的代判人", () => {
  it("市场成员停用 → 直属市场管理列得出，打不开项目、名字里的号码打码，代判有效落库", async () => {
    const id = await 线索(市场, { demandStatus: "有需求", name: "线索 13900001234" });
    await 停用(市场);
    await 扫到("11:30");
    const { 们, 还有 } = await 列(市管);
    expect(还有).toBe(false);
    expect(们).toMatchObject([{ projectId: id, 步: "销售初判", 打不开: true, 代判: { 称: "直属上级", 选项: ["有效", "无效"], 缺项: [] } }]);
    expect(们[0].项目).not.toContain("13900001234");
    expect(们[0].项目去).toBeUndefined();
    expect(await 判(市管, id, "销售初判", { 有效: true })).toMatchObject({ ok: true });
    expect((await 状态(id))?.finalResult).toBe("有效线索");
    expect((await 列(市管)).们).toEqual([]);
  });
  it("打得开项目、看不到号的代判人：项目名照样打码", async () => {
    const id = await 线索(系统管, { demandStatus: "有需求", name: "线索 13900001234" });
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { director: "藏" } });
    invalidateSettingsCache(); 忘掉企业版范围();
    await 扫到("11:30");
    const { 们 } = await 列(系统管);
    expect(们).toMatchObject([{ projectId: id }]);
    expect(们[0].打不开).toBeUndefined();
    expect(们[0].项目).toBe("线索 139****1234");
  });
  it("线索转走 → 建线索的销售列得出；无效要写原因，写了落库", async () => {
    const id = await 线索(别的销售, { demandStatus: "有需求" });
    await 扫到("11:30");
    expect((await 列(别的销售)).们).toMatchObject([{ projectId: id, 打不开: true, 代判: { 称: "创建人" } }]);
    expect((await 判(别的销售, id, "销售初判", { 有效: false })).ok).toBe(false);
    expect(await 判(别的销售, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" })).toMatchObject({ ok: true });
    expect((await 状态(id))?.invalidReason).toBe("联系方式无效");
  });
  it("线索转走 → 建线索的销售代判有效、代判接受复核都落库", async () => {
    const 初 = await 线索(别的销售, { demandStatus: "有需求" });
    const 终 = await 线索(别的销售, { demandStatus: "有需求" });
    await 等(终, "销售终验");
    await 扫到("11:30");
    expect(await 判(别的销售, 初, "销售初判", { 有效: true })).toMatchObject({ ok: true });
    expect(await 判(别的销售, 终, "销售终验", { 接受: true })).toMatchObject({ ok: true });
    for (const id of [初, 终]) expect((await 状态(id))?.finalResult).toBe("有效线索");
  });
  it("没到 90 分钟不出现；到了只有代判人有，不相干的人一条都没有", async () => {
    await 线索(别的销售, { demandStatus: "有需求" });
    await 扫到("11:00");
    expect((await 列(别的销售)).们).toEqual([]);
    await 扫到("11:30");
    expect((await 列(别的销售)).们).toHaveLength(1);
    for (const 谁 of [销售, 销管, 市场, 市管]) expect((await 列(谁)).们).toEqual([]);
  });
  it("缺有效沟通：看不到项目的代判人也拿得到缺项，服务端照样拦有效和接受复核", async () => {
    const 初 = await 线索(别的销售, { demandStatus: null });
    const 终 = await 线索(别的销售, { demandStatus: null });
    await 等(终, "销售终验");
    await 扫到("11:30");
    const { 们 } = await 列(别的销售);
    expect(们.map((r) => r.projectId).sort()).toEqual([初, 终].sort());
    for (const r of 们) expect(r.代判.缺项.length).toBeGreaterThan(0);
    expect((await 判(别的销售, 初, "销售初判", { 有效: true })).ok).toBe(false);
    expect((await 判(别的销售, 终, "销售终验", { 接受: true })).ok).toBe(false);
  });
  it("负责人先判了：代判的后到，回已被别人判过，结果以先判的为准", async () => {
    const id = await 线索(别的销售, { demandStatus: "有需求" });
    await 扫到("11:30");
    expect((await 列(别的销售)).们).toHaveLength(1);
    expect(await 当(销售, () => 销售初判({ id: 销售, role: "SALES" }, id, "无效", { invalidReason: "联系方式无效" }))).toMatchObject({ ok: true });
    const 后 = await 判(别的销售, id, "销售初判", { 有效: true });
    expect(后.ok).toBe(false);
    expect((await 状态(id))?.invalidReason).toBe("联系方式无效");
    expect((await 列(别的销售)).们).toEqual([]);
  });
  it("要凭证的无效原因：负责人最近一条沟通带了附件，打不开客户的代判人也能判；没带的照旧要附件", async () => {
    await prisma.entDictItem.create({ data: { kind: "invalid", name: 需附件的无效原因, sort: 99 } });
    const [有, 没] = [await 线索(别的销售, { demandStatus: "有需求" }), await 线索(别的销售, { demandStatus: "有需求" })];
    const 复 = await 线索(别的销售, {}, 市场);
    await 等(复, "市场复核");
    for (const [id, 带] of [[有, true], [没, false], [复, true]] as const) {
      const { customerId } = await prisma.project.findUniqueOrThrow({ where: { id }, select: { customerId: true } });
      const f = await prisma.followUp.create({ data: { customerId, ownerId: 销售, type: "PHONE", title: "沟通", content: "客户说不做了", occurredAt: 建于 } });
      if (带) await prisma.attachment.create({ data: { followUpId: f.id, name: "a.png", mime: "image/png", size: 1, sha256: "a".repeat(64) } });
    }
    await 扫到("11:30");
    const 选 = { 有效: false, invalidReason: 需附件的无效原因 };
    expect(await 当(别的销售, () => prisma.followUp.count())).toBe(0);
    expect(await 判(别的销售, 有, "销售初判", 选)).toMatchObject({ ok: true });
    expect(await 判(别的销售, 复, "市场复核", 选)).toMatchObject({ ok: true });
    expect(await 判(别的销售, 没, "销售初判", 选)).toEqual({ ok: false, error: 无效要附件话 });
  });
  it("系统管理员：建线索的人在岗的不占名额，真该他判的排在后面也列得出；等得最久的在前；最多列 20 条", async () => {
    // 65 条建的人在岗（归别的销售自己判），等得更久
    for (let i = 0; i < 65; i++) await 线索(别的销售, { createdAt: new Date(建于.getTime() - 60_000) });
    const 走了 = await 人("gone", "sales");
    const 该判: string[] = [];
    for (let i = 0; i < 22; i++) 该判.push(await 线索(走了, { createdAt: new Date(建于.getTime() - i * 1000) }));
    await 停用(走了);
    vi.setSystemTime(点("11:40"));
    for (const p of await prisma.project.findMany({ select: { id: true, createdAt: true } }))
      await prisma.entNotice.create({ data: { userId: 系统管, kind: 验证时限通知种类, title: "代判", body: "", link: "/projects", dedupeKey: `${通知键头(p.id, p.createdAt)}:90`, createdAt: 点("11:35") } });
    const { 们, 还有 } = await 列(系统管);
    expect(们.map((r) => r.projectId)).toEqual([...该判].reverse().slice(0, 20));
    expect(还有).toBe(true);
  });
  it("已并走的、换手后重新起算没满 90 分钟的不占核资格的名额：排在它们后面真该判的列得出", async () => {
    const 早 = new Date(建于.getTime() - 60_000), 占: string[] = [];
    for (let i = 0; i < 64; i++) 占.push(await 线索(别的销售, { createdAt: 早 }));
    const 该判 = await 线索(别的销售);
    vi.setSystemTime(点("11:40"));
    for (const p of await prisma.project.findMany({ select: { id: true, createdAt: true } }))
      await prisma.entNotice.create({ data: { userId: 别的销售, kind: 验证时限通知种类, title: "代判", body: "", link: "/projects", dedupeKey: `${通知键头(p.id, p.createdAt)}:90`, createdAt: 点("11:35") } });
    for (const [i, id] of 占.entries()) {
      if (i % 2) await prisma.entCustomerMerge.create({ data: { kind: 项目单, status: 单已合并, fromId: id, intoId: 该判, fromName: "并走", detail: "{}", at: 点("11:36"), byUserId: 销售 } });
      else await prisma.projectNodeLog.create({ data: { projectId: id, userId: 销售, kind: "transfer", toPhase: "线索", toNode: "线索验证", at: 点("11:36") } });
    }
    const { 们, 还有 } = await 列(别的销售);
    expect(们.map((r) => r.projectId)).toEqual([该判]);
    expect(还有).toBe(false);
  });
  it("已并入别的项目的不列（点了也判不了）", async () => {
    const [并走, 留下] = [await 线索(别的销售), await 线索(别的销售)];
    await 扫到("11:30");
    expect((await 列(别的销售)).们).toHaveLength(2);
    await prisma.entCustomerMerge.create({ data: { kind: 项目单, status: 单已合并, fromId: 并走, intoId: 留下, fromName: "并走", detail: "{}", at: 点("11:30"), byUserId: 销售 } });
    expect((await 列(别的销售)).们.map((r) => r.projectId)).toEqual([留下]);
  });
  it("没有代判通知：管理员、销售都不查项目；创建人已停用时管理员照旧列得出，项目结束后又不查项目；那一句走索引", async () => {
    const id = await 线索(别的销售, { demandStatus: "有需求" }); // 没有直属上级，停用后轮到系统管理员
    await 停用(别的销售);
    await 扫到("11:00"); // 只发过 30 / 60 分钟的，没有 90
    /** 列一次，数「去 Project 取在等的线索」那几句（带 awaitAssignAt 条件的只有它） */
    const 列并数 = async (谁: string) => {
      记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
      try { const 出 = await 列(谁); await 都等齐(记.们, 记.句); return { ...出, 查项目: 记.句.filter((q) => /FROM `main`\.`Project` WHERE .*`awaitAssignAt` IS NULL/.test(q)).length }; } finally { 记.开 = false; }
    };
    for (const 谁 of [系统管, 销售]) expect(await 列并数(谁)).toEqual({ 们: [], 还有: false, 查项目: 0 });
    await 扫到("11:30");
    const 有 = await 列并数(系统管);
    expect(有.们).toMatchObject([{ projectId: id, 代判: { 称: "总管理" } }]);
    expect(有.查项目).toBeGreaterThan(0); // 对照：真查了这里认得出
    await prisma.project.update({ where: { id }, data: { result: "lost" } });
    expect(await 列并数(系统管)).toEqual({ 们: [], 还有: false, 查项目: 0 });
    const 计划 = (await prisma.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${有在等的代判句}`, ...代判键段, ":90", 验证时限通知种类, "repeat-inquiry")).map((r) => r.detail).join("\n");
    expect(计划).toMatch(/SEARCH n USING .*INDEX EntNotice_userId_dedupeKey_key \(userId=\? AND dedupeKey>\? AND dedupeKey<\?\)/);
    expect(计划).toMatch(/SEARCH p USING .*\(id=\?\)/);
    expect(只读SQL(有在等的代判句)).toBe(true); // 走只读通道，不排唯一的写连接
  });
});

describe("T-1086 代判无效的原因收手写整句", () => {
  const 句 = "打过三次电话确认对方今年没有这个需求了";
  const 备 = async () => {
    const id = await 线索(市场, { demandStatus: "有需求" });
    await 停用(市场);
    await 扫到("11:30");
    return id;
  };
  afterEach(() => 清能力缓存());
  it("开：字数不够拒；整句原样存、登待归类", async () => {
    const id = await 备();
    await 写能力开关(能力表.原因填写, true); await 载入能力开关();
    expect(await 判(市管, id, "销售初判", { 有效: false, invalidReason: "没需求" })).toMatchObject({ ok: false });
    expect(await prisma.entReasonClass.count()).toBe(0);
    expect(await 判(市管, id, "销售初判", { 有效: false, invalidReason: 句 })).toMatchObject({ ok: true });
    expect((await 状态(id))?.invalidReason).toBe(句);
    expect((await 有效类别们(prisma, "判无效", [{ sourceId: id, 原文: 句 }])).has(id)).toBe(true);
  });
  it("关：手写整句拒；字典项照记、不登类别行", async () => {
    const id = await 备();
    expect(await 判(市管, id, "销售初判", { 有效: false, invalidReason: 句 })).toMatchObject({ ok: false });
    expect(await 判(市管, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" })).toMatchObject({ ok: true });
    expect(await prisma.entReasonClass.count()).toBe(0);
  });
});
