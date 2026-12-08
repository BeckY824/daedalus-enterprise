/**
 * E-864 历史沟通按新尺子：到沉睡 / 即将回收节点，拨钟那天的沟通若写在新门槛启用之前、按新尺子一条都不够格，打「历史·新尺子不算」标记；
 * 计时起点、节点日一律不动（不倒推）。提醒、客户详情状态段、状态留痕带同一句原因。附件认有效（E-848 前后端同一套）。
 * 日子全是固定远期基准 + 相对天数，启用时刻靠注入 Setting（不读真实日期）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const mocks = vi.hoisted(() => ({ uid: "" }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: mocks.uid, name: "u", email: "u", role: "SALES", title: "", avatar: null }), requireUser: async () => ({ id: mocks.uid, name: "u", email: "u", role: "SALES", title: "", avatar: null }) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫, 收三态客户, 存沟通后重算三态, 历史留痕标记, 有效历史标记 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒, 汇总文字 } from "@/lib/enterprise/tri-state-notice";
import { 拼三态条, 读客户三态 } from "@/lib/enterprise/tri-state-detail";
import { 首条起键, 二期起键, 历史不算话 } from "@/lib/enterprise/tri-state-quota";
import { 读组织, type 组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天, 算三态 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";

const 基 = "2090-01-01";
const 日 = (n: number) => 加天(基, n);
const 时 = (n: number, hm = "10:00") => new Date(`${日(n)}T${hm}:00+08:00`);
const 开三态: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true } };

let 乙: string, 甲: string, 客户: string;
const 记 = (内容: string, 写: Date) => prisma.followUp.create({ data: { type: "PHONE", content: 内容, occurredAt: 写, createdAt: 写, title: "", status: "已完成", customerId: 客户, ownerId: 乙 } });
const 启用于 = (n: number, hm = "00:00") => setSetting(首条起键, 时(n, hm).toISOString());
const 读 = async (现在: Date, 规则: 组织规则 = 开三态) => (await 收三态客户(prisma, [客户], 规则, await 读组织(), 现在)).get(客户)!;
const 有标记 = async (现在: Date, 规则: 组织规则 = 开三态) => { const c = await 读(现在, 规则); const r = 算三态(c.事实, 规则.三态, beijingDay(现在)); if (!r.计时) throw new Error("应在计时"); return 有效历史标记(c, r); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  甲 = (await prisma.user.create({ data: { email: "甲", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 乙, bizRole: "sales", line: "内贸", managerId: 甲 }, { userId: 甲, bizRole: "sales_mgr", line: "内贸" }] });
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙, createdAt: 时(-10) } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 开三态);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("标记判定", () => {
  it("启用前写的 5 个字：老尺子拨钟、新尺子不够格 = 标「太短」，拨钟日不动", async () => {
    await 记("今天电话了", 时(5)); // 5 字：老门槛 4 字够，新门槛 10 字不够
    await 启用于(20);
    const c = await 读(时(100));
    expect(c.事实.最近沟通日).toBe(日(5));
    expect(c.历史不算).toEqual({ 原因: "太短", 字: 10 });
  });

  it("启用前写的够 10 字：按新尺子也有效，不标", async () => {
    await 记("今天电话沟通了报价和交期安排", 时(5));
    await 启用于(20);
    expect((await 读(时(100))).历史不算).toBeUndefined();
  });

  it("没启用新门槛（没存启用时刻）：不标", async () => {
    await 记("今天电话了", 时(5));
    const c = await 读(时(100));
    expect(c.事实.最近沟通日).toBe(日(5));
    expect(c.历史不算).toBeUndefined();
  });

  it("同一天有一条启用后写的有效沟通：不标（拨钟日是同一天）", async () => {
    await 记("今天电话了", 时(5, "09:00"));
    await 启用于(5, "12:00");
    await 记("下午又电话沟通了报价和交期安排", 时(5, "15:00"));
    const c = await 读(时(100));
    expect(c.事实.最近沟通日).toBe(日(5));
    expect(c.历史不算).toBeUndefined();
  });

  it("同一天启用前两条都不够格：标，原因取最晚那条", async () => {
    await 记("好的", 时(5, "09:00"));
    await 记("今天电话了", 时(5, "11:00"));
    await 启用于(20);
    const c = await 读(时(100));
    expect(c.历史不算).toEqual({ 原因: "太短", 字: 10 });
  });

  it("拨钟那天是启用后的有效沟通（更晚一天）：不标", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(10);
    await 记("后来补了一条完整的沟通记录内容", 时(30));
    expect((await 读(时(100))).历史不算).toBeUndefined();
  });
});

describe("标记只在这条沟通是计时起点时才带（审查必改 1）", () => {
  const 起算于 = (n: number): 组织规则 => ({ ...开三态, 超时回收: { ...开三态.超时回收, 起算日: 日(n) } });
  it("启用前短句沟通、起算日更晚：不标", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(20);
    expect(await 有标记(时(100), 起算于(30))).toBeUndefined();
  });
  it("起算日和沟通同一天：不标；起算日更早：标", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(20);
    expect(await 有标记(时(100), 起算于(5))).toBeUndefined();
    expect(await 有标记(时(100), 起算于(2))).toEqual({ 原因: "太短", 字: 10 });
  });
  it("最近推进日 / 换负责人日更晚或同一天：不标", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(20);
    const c = await 读(时(100));
    const 算 = (事实: typeof c.事实) => { const r = 算三态(事实, 开三态.三态, 日(100)); if (!r.计时) throw new Error("应在计时"); return 有效历史标记({ 事实, 历史不算: c.历史不算 }, r); };
    expect(算(c.事实)).toEqual({ 原因: "太短", 字: 10 });
    expect(算({ ...c.事实, 最近推进日: 日(8) })).toBeUndefined();
    expect(算({ ...c.事实, 最近推进日: 日(5) })).toBeUndefined();
    expect(算({ ...c.事实, 换负责人们: [{ 日: 日(9), 方式: "分走" as never, 归零: true } as never] })).toBeUndefined();
  });
});

describe("判历史只按首条新门槛，不带二期规则（顺带改 b）", () => {
  it("启用前写的「好的好的…」够 10 字：二期敷衍短句规则不回溯，不标", async () => {
    await 记("好的好的好的好的好的好的", 时(5));
    await 启用于(20);
    await setSetting(二期起键, 时(50).toISOString());
    const c = await 读(时(100));
    expect(c.事实.最近沟通日).toBe(日(5));
    expect(c.历史不算).toBeUndefined();
  });
});

describe("启用时刻在将来：不标（顺带改 c）", () => {
  it("现在早于启用时刻：不标", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(300);
    expect((await 读(时(100))).历史不算).toBeUndefined();
  });
});

describe("不倒推起点（回归：节点日不变）", () => {
  it("有无标记（启用与否）归零日、沉睡 / 待回收节点日完全一样", async () => {
    await 记("今天电话了", 时(5));
    const 算 = async () => { const c = await 读(时(100)); const r = 算三态(c.事实, 开三态.三态, 日(100)); if (!r.计时) throw new Error("应在计时"); return { 归零日: r.归零日, 节点: r.节点, 标: c.历史不算 }; };
    const 前 = await 算();
    await 启用于(20);
    const 后 = await 算();
    expect(前.标).toBeUndefined();
    expect(后.标).toEqual({ 原因: "太短", 字: 10 });
    expect(后.归零日).toBe(前.归零日);
    expect(后.归零日).toBe(日(5));
    expect(后.节点).toEqual(前.节点);
    expect(后.节点.沉睡).toBe(日(5 + 开三态.三态.内贸.沉睡));
  });
});

describe("提醒、详情、留痕带原因", () => {
  it("汇总文字：有标记的那行带「你上次记的沟通达不到有效沟通记录的标准（不足 10 个字），补一条即可」，没标的不带", () => {
    const { body } = 汇总文字([
      { 客户: "a", 名: "甲客户", 负责人: "u", 事由: "进入沉睡", 历史不算: { 原因: "太短", 字: 10 } },
      { 客户: "b", 名: "乙客户", 负责人: "u", 事由: "待回收提醒", 第几次: 1 },
    ], () => "张三");
    const 行们 = body.split("\n");
    expect(行们[0]).toContain("你上次记的沟通达不到有效沟通记录的标准（不足 10 个字），补一条即可");
    expect(行们[0]).toContain(历史不算话({ 原因: "太短", 字: 10 }));
    expect(行们[1]).not.toContain("达不到有效沟通记录的标准");
  });

  it("提醒措辞按收件人：负责人本人「你上次…」，上级「负责人上次…」", () => {
    const 条 = [{ 客户: "a", 名: "甲客户", 负责人: "u1", 事由: "进入沉睡" as const, 历史不算: { 原因: "太短" as const, 字: 10 } }];
    expect(汇总文字(条, () => "张三", "u1").body).toContain("你上次记的沟通");
    const 上级 = 汇总文字(条, () => "张三", "boss").body;
    expect(上级).toContain("负责人上次记的沟通达不到有效沟通记录的标准（不足 10 个字），需补一条");
    expect(上级).not.toContain("你上次");
  });

  it("夜扫 + 08:00 提醒：进沉睡那天，留痕理由带标记，飞书 / 站内正文带同一句", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(20);
    const 沉睡日 = 5 + 开三态.三态.内贸.沉睡;
    await 三态夜扫(时(10, "00:10")); // 先建钟（活跃）
    await 三态夜扫(时(沉睡日, "00:10"));
    await 钟上三态提醒(时(沉睡日, "08:10"));
    const 痕 = await prisma.entCustomerStateLog.findMany({ where: { customerId: 客户, toState: "沉睡" } });
    expect(痕).toHaveLength(1);
    expect(痕[0].reason).toContain(历史留痕标记);
    expect(痕[0].reason).toContain("不足 10 个字");
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 乙 }, select: { body: true } });
    expect(通知.map((n) => n.body).join("\n")).toContain("你上次记的沟通达不到有效沟通记录的标准（不足 10 个字），补一条即可");
  });

  it("没标记的客户：留痕、提醒都不带", async () => {
    await 记("今天电话沟通了报价和交期安排", 时(5));
    await 启用于(20);
    const 沉睡日 = 5 + 开三态.三态.内贸.沉睡;
    await 三态夜扫(时(10, "00:10")); // 先建钟（活跃）
    await 三态夜扫(时(沉睡日, "00:10"));
    await 钟上三态提醒(时(沉睡日, "08:10"));
    const 痕 = await prisma.entCustomerStateLog.findMany({ where: { customerId: 客户, toState: "沉睡" } });
    expect(痕[0].reason).not.toContain(历史留痕标记);
    expect((await prisma.entNotice.findMany({ where: { userId: 乙 }, select: { body: true } })).map((n) => n.body).join("\n")).not.toContain("达不到有效沟通记录的标准");
  });

  it("客户详情状态段：沉睡 / 待回收的悬停带同一句、原因句单独给；没标记不带", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(20);
    const 沉睡日 = 5 + 开三态.三态.内贸.沉睡;
    const c = await 读(时(沉睡日 + 1));
    const r = 算三态(c.事实, 开三态.三态, 日(沉睡日 + 1));
    if (!r.计时) throw new Error("应在计时");
    const org: 组织 = await 读组织();
    const 我 = { id: 乙, name: "乙", role: "SALES" } as never;
    const 条 = 拼三态条(我, c, r, org, 开三态, 日(沉睡日 + 1));
    expect(条?.状态).toBe("沉睡");
    expect(条?.悬停).toContain(历史不算话({ 原因: "太短", 字: 10 }));
    expect(条?.原因句).toBe(历史不算话({ 原因: "太短", 字: 10 }));
    expect(条?.旁注 ?? "").not.toContain("达不到有效沟通记录的标准");
    const 上级条 = 拼三态条({ id: 甲, name: "甲", role: "SALES" } as never, c, r, org, 开三态, 日(沉睡日 + 1));
    expect(上级条?.悬停).toContain("负责人上次记的沟通");
    const 无 = 拼三态条(我, { ...c, 历史不算: undefined }, r, org, 开三态, 日(沉睡日 + 1));
    expect(无?.悬停 ?? "").not.toContain("达不到有效沟通记录的标准");
    expect(无?.原因句 ?? null).toBeNull();
  });
});

describe("详情页真实调用链（读客户三态，占位词走页面缓存读）", () => {
  const 页面客户行 = async () => (await prisma.customer.findUnique({ where: { id: 客户 }, select: { id: true, name: true, salesOwnerId: true, bizLine: true, poolInvalidAt: true, pool: { select: { customerId: true } }, entClock: true } }))!;

  it("启用前写的短沟通：详情页状态条悬停带原因句（原先页面占位词不带首条，标记永远不出）", async () => {
    await 记("今天电话了", 时(5));
    await 启用于(20);
    const 沉睡日 = 5 + 开三态.三态.内贸.沉睡;
    await 三态夜扫(时(沉睡日 + 1, "00:10"));
    const t = await 读客户三态({ id: 乙, name: "乙", role: "SALES" } as never, await 页面客户行(), 时(沉睡日 + 1));
    expect(t?.条?.状态).toBe("沉睡");
    expect(t?.条?.悬停).toContain(历史不算话({ 原因: "太短", 字: 10 }));
  });

  it("没启用新门槛：详情页不带原因句", async () => {
    await 记("今天电话了", 时(5));
    const 沉睡日 = 5 + 开三态.三态.内贸.沉睡;
    await 三态夜扫(时(沉睡日 + 1, "00:10"));
    const t = await 读客户三态({ id: 乙, name: "乙", role: "SALES" } as never, await 页面客户行(), 时(沉睡日 + 1));
    expect(t?.条?.状态).toBe("沉睡");
    expect(t?.条?.悬停 ?? "").not.toContain("达不到有效沟通记录的标准");
  });

  it("新门槛启用后只带录音的沟通：详情链上也算有效沟通，没动静天数从那天起算", async () => {
    await 启用于(1);
    const f = await 记("", 时(8));
    await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "b", userId: 乙 } });
    await 三态夜扫(时(100, "00:10"));
    const t = await 读客户三态({ id: 乙, name: "乙", role: "SALES" } as never, await 页面客户行(), 时(100));
    expect(t?.条?.状态).toBe("沉睡");
    expect(t?.条?.文字).toContain(`已 ${100 - 8} 天没有动静`);
  });
});

describe("附件认有效（E-848 前后端同一套）", () => {
  it("启用后只带录音、没有文字的沟通：拨钟认；删了附件不认", async () => {
    await 启用于(1);
    const f = await 记("", 时(8));
    expect((await 读(时(100))).事实.最近沟通日).toBeNull();
    const a = await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "b", userId: 乙 } });
    expect((await 读(时(100))).事实.最近沟通日).toBe(日(8));
    await prisma.attachment.delete({ where: { id: a.id } });
    expect((await 读(时(100))).事实.最近沟通日).toBeNull();
  });

  it("文字不足 10 字 + 聊天记录文件：认；只配一张图片：不认", async () => {
    await 启用于(1);
    const f = await 记("看附件", 时(8));
    await prisma.attachment.create({ data: { followUpId: f.id, name: "x.jpg", mime: "image/jpeg", size: 1, sha256: "i", userId: 乙 } });
    expect((await 读(时(100))).事实.最近沟通日).toBeNull();
    await prisma.attachment.create({ data: { followUpId: f.id, name: "聊天.txt", mime: "text/plain", tag: "聊天记录", size: 1, sha256: "t", userId: 乙 } });
    expect((await 读(时(100))).事实.最近沟通日).toBe(日(8));
  });

  it("上传附件后重算：钟从沉睡回到活跃", async () => {
    await 启用于(1);
    const f = await 记("", 时(95)); // 没文字：沟通不拨钟，起点是起算日，第 100 天已满沉睡天数
    await 三态夜扫(时(1, "00:10"));
    await 三态夜扫(时(100, "00:10"));
    expect((await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } }))?.state).toBe("沉睡");
    await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "b", userId: 乙 } });
    await 存沟通后重算三态(客户, 时(100, "09:00"));
    expect((await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } }))?.state).toBe("活跃");
  });

  it("附件上传接口：落库后重算该客户三态钟（静态守卫）", () => {
    const 源 = readFileSync("src/app/api/attachments/route.ts", "utf8");
    expect(源).toMatch(/await 附件后重算三态钟\(String\(挂在\.followUpId\)\)/);
    expect(源).toMatch(/存沟通后重算三态\(f\?\.customerId\)/);
  });
});

describe("读沟通附件们走传入的 db（审查必改 2）", () => {
  it("在 prisma.$transaction 里收三态客户：附件认有效，不另占连接", async () => {
    await 启用于(1);
    const f = await 记("", 时(8));
    await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "tx", userId: 乙 } });
    const 出 = await prisma.$transaction(async (tx) => (await 收三态客户(tx, [客户], 开三态, await 读组织(), 时(100))).get(客户)!);
    expect(出.事实.最近沟通日).toBe(日(8));
  });
});

describe("删沟通附件后重算三态钟（顺带改 a）", () => {
  it("删掉唯一的录音：钟从活跃回到沉睡", async () => {
    const 夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-e864-"));
    vi.stubEnv("CRM_DATA_DIR", 夹);
    mocks.uid = 乙;
    const { DELETE: 删 } = await import("@/app/api/attachments/[id]/route");
    await 启用于(1);
    const f = await 记("", 时(95));
    const 项目 = await prisma.project.create({ data: { customerId: 客户, ownerId: 乙, creatorId: 乙, name: "测试项目", phase: "线索", node: "潜客培育" } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: "潜客培育" } });
    await 三态夜扫(时(1, "00:10"));
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(时(100, "09:00"));
      const a = await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "d", userId: 乙, createdAt: 时(100, "09:00") } });
      await 存沟通后重算三态(客户);
      expect((await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } }))?.state).toBe("活跃");
      const r = await 删(new Request(`http://x/api/attachments/${a.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: a.id }) });
      expect(await r.clone().text()).toContain("ok");
      expect((await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } }))?.state).toBe("沉睡");
    } finally {
      vi.useRealTimers();
      fs.rmSync(夹, { recursive: true, force: true });
    }
  });

  it("删附件接口：删完调重算三态（静态守卫）", () => {
    const 源 = readFileSync("src/app/api/attachments/[id]/route.ts", "utf8");
    expect(源).toMatch(/select: \{ customerId: true \}[\s\S]*存沟通后重算三态\(f\?\.customerId\)/);
  });
});

describe("状态条窄屏排版（E-864）：原因句独立一行，不和主句抢位", () => {
  const 读 = (p: string) => readFileSync(p, "utf8");
  it("原因句节点在 .tri-row 外、单独一行省略号；.tri-row 保持不换行", () => {
    const tsx = 读("src/app/(app)/customers/[id]/TriStateBar.tsx");
    expect(tsx).toMatch(/<\/div>\s*\n(\s*\{条\.旁注 &&[^\n]*\n)?\s*\{条\.原因句 && <div className="tri-why"[^>]*title=\{条\.原因句\}/);
    const css = 读("src/app/globals.css");
    expect(css).toMatch(/\.tri-row \{[^}]*flex-wrap: nowrap/);
    expect(css).toMatch(/\.tri-why[^{]*\{[^}]*white-space: nowrap[^}]*text-overflow: ellipsis/);
    expect(css).toMatch(/\.tri-bar \{[^}]*flex-direction: column/);
  });
});
