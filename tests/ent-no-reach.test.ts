/**
 * 首次跟进「没联系上」（T-1372 甲一）：开关和次数上限、存表、勾了的沟通在首次跟进链里不算有效沟通。计时（甲二）在文件末尾；保存校验见下。
 * 时刻一律按基准周五的偏移算（同 ent-reply-overdue.test.ts），不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SignJWT } from "jose";
import { DatabaseSync } from "node:sqlite";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; role: string } }));
// 默认当「不在请求里」（和没 mock 一样，老用例不按会话圈范围）；只有切换视图那条把 开 打开
const 罐 = vi.hoisted(() => ({ 开: false, 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => { if (!罐.开) throw new Error("不在请求里"); return { get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined), set: (n: string, v: string) => void 罐.票.set(n, v), delete: (n: string) => void 罐.票.delete(n) }; },
  headers: async () => { if (!罐.开) throw new Error("不在请求里"); return new Headers(); },
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ COOKIE: "crm_session", COOKIE_SECURE: false, requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user, getSessionUser: async () => { if (!罐.开) throw new Error("不在请求里"); return mocks.user; } }));
// 短句送 AI 那几条要「AI 配好了」；其余用例照原样读设置
const 假AI = vi.hoisted(() => ({ 开: false }));
vi.mock("@/lib/llm", async (原) => { const m = await 原<typeof import("@/lib/llm")>(); return { ...m, getLlmConfig: async () => (假AI.开 ? ({ model: "假" } as never) : m.getLlmConfig()) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 自动分配不参与key } from "@/lib/biz-core/lead-assign";
import { 规则, 规则开着 } from "@/lib/biz-core/rules";
import { 转满汇总前缀, 忘掉已提醒转满, 超时转扫一遍, 起链截止们, 超时通知种类, 超时转生效key, 负责人跟过的, 分配后沟通过的, 超时短沟通提示, 附件落库后重算停表, 超时时限们, 我超时未跟进们, 盘点超时链 } from "@/lib/enterprise/reply-overdue";
import { 已回复的 } from "@/lib/enterprise/reply-notice"; import { 是有效沟通 } from "@/lib/biz-core/effective-follow";
import { 系统, 超时自动转理由 } from "@/lib/project-core/timeout";
import { 读沟通附件们 } from "@/lib/enterprise/tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 顺延次数key, 认顺延次数 } from "@/lib/enterprise/no-reach-core";
import { 设顺延次数 } from "@/app/(app)/settings/no-reach-actions";
import { 北京日 as 时刻北京日, 北京日期 } from "./helpers/beijing-date";
import { 是工作日, 节假日表, 设公司自定日 } from "@/lib/biz-core/cn-workday";
import { 补内贸线 } from "./helpers/seed-line";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 记到现有项目 } from "@/app/(app)/projects/new/wizard-t1214";
import { randomUUID } from "node:crypto";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 写能力开关 } from "@/lib/capability-store";
import { 设停表开关, 存停表设置 } from "@/lib/enterprise/stop-clock-settings";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 开始视图 } from "@/app/(app)/view-as-actions";
import { readSecret } from "@/lib/secret";
import { 设AI复核调度, AI复核并重判 } from "@/lib/enterprise/ai-judge-run";
import { 短句起键 } from "@/lib/biz-core/short-judge-keys";
import { 二期起键, 整词起键, 首条起键 } from "@/lib/biz-core/tri-state-quota";
import { 不是负责人话, 过了线索话, 没在计时话, 没凭据话, 读没联系上 } from "@/lib/enterprise/no-reach-save";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
// 这几条用例测的是内置节假日表（cn-workday）里的固定日子（国庆 / 调休 / 春节），没法换远年份；年份取自内置节假日表的最早一年，不写成数字、不拼死日历日期
const 表年 = Math.min(...Object.keys(节假日表).map(Number));

/**
 * 基准日（不写死年月日）：用例里的日期都按「基准周五」F 的偏移算（F 对应原用例的「周五、第一天」，F-19 ～ F+15 覆盖原来整个 11 月到 12 月初）。
 * F 从北京「今天往前 14 天」起向前找一个周五，要求 F-19 ～ F+15 里每一天 是工作日 都等于「周一到周五」（窗口里没有法定假日、调休），
 * 这样偏移出来的周几、工作日、周末跟原用例一致（按 cn-workday.是工作日 现算，表录到哪年都行，表外年份兜底周一到周五）。
 * 国庆、春节、元旦等「表里的固定假日」那几条（时间线纯函数里的节假日表用例、国庆扫描用例）本来就是断言表本身，保留原写法，不在此列。
 */
const 日加 = (日: string, n: number) => 时刻北京日(new Date(Date.parse(`${日}T00:00:00Z`) + n * 86400e3));
const 基准周五 = (() => {
  let 日 = 日加(北京日期(-14), 0);
  while (new Date(`${日}T00:00:00Z`).getUTCDay() !== 5) 日 = 日加(日, -1);
  for (let i = 0; i < 300; i++, 日 = 日加(日, -7)) {
    let 整齐 = true;
    for (let n = -19; n <= 15 && 整齐; n++) {
      const d = 日加(日, n);
      const 周几 = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (是工作日(d) !== (周几 >= 1 && 周几 <= 5)) 整齐 = false;
    }
    if (整齐) return 日;
  }
  throw new Error("找不到符合条件的基准周五");
})();
const 距基准 = (n: number) => 日加(基准周五, n);
const 基月 = 基准周五.slice(0, 7);

type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
/**
 * 一位客户 + 一条线索阶段的项目，都在 owner 名下；replyEnd = 指定回复时间（只填结束）。
 * 默认是「分出去的」线索：老板建的、分给 owner（11-18 第 1 题 B：只转分出去的）；自留 / 自持的用例另传 creatorId。
 * 别人建给 owner 的按真实入口（新建时直接指定，direct-assign.ts）记一条分配记录、时刻 = 建档那一刻（不计数，不影响轮转）：
 * 11-20 起按时的也要分配基准不早于生效时刻（B1）。不分配 = 只有项目、没有分配记录（导入改负责人、老数据那种）；分于 = 分配记录的时刻（默认建档那一刻）
 */
async function 建线索(owner: 人, 补: Record<string, unknown> = {}, customerId?: string, o: { 不分配?: boolean; 分于?: Date } = {}) {
  序++;
  // 企业版客户没有电话（E-260）：号记在主要联系人上
  const cid = customerId ?? (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", ...补 } });
  if (!o.不分配 && p.creatorId !== owner.id) {
    await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: owner.id, fromUserId: p.creatorId, byUserId: p.creatorId, month: `${基月}`, counted: false, createdAt: o.分于 ?? p.createdAt } });
  }
  return { id: p.id, customerId: cid };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲.id, bizRole: "sales", line: "内贸" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  // 生效时刻（11-20 事故后）：下面老用例都按「早就生效了」算；生效范围的用例自己改
  await setSetting(超时转生效key, 京(`${距基准(-323)} 00:00`).toISOString());
  invalidateSettingsCache();
  await 补内贸线();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); 设公司自定日([]); });
afterAll(async () => { await prisma.$disconnect(); });

const 话 = "打了三次电话都没接通"; // 写满 10 个字
const 开 = async (v: boolean) => { await setSetting(规则.没联系上顺延.key, v); invalidateSettingsCache(); };
const 建时 = () => 京(`${距基准(0)} 10:00`);
/** 一条分出去的线索 + 负责人写的一条沟通（附通话录音），没通 = 勾了「没联系上」 */
async function 造(o: { 没通: boolean; content?: string; replyEndAt?: Date }) {
  const p = await 建线索(甲, { createdAt: 建时(), ...(o.replyEndAt ? { replyEndAt: o.replyEndAt } : {}) });
  const at = o.replyEndAt ? new Date(o.replyEndAt.getTime() + 60_000) : 京(`${距基准(0)} 10:05`);
  const f = await prisma.followUp.create({ data: { type: "PHONE", content: o.content ?? 话, occurredAt: at, createdAt: at, title: "", status: "已完成", customerId: p.customerId, ownerId: 甲.id } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "潜客培育" } });
  await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
  if (o.没通) await prisma.entNoReach.create({ data: { followUpId: f.id, projectId: p.id, ownerId: 甲.id, callbackAt: new Date(at.getTime() + 3600_000), deferred: false, createdAt: at } });
  return { id: p.id, customerId: p.customerId, f: f.id, ownerId: 甲.id, creatorId: 老板.id, createdAt: 建时(), 基: 建时() };
}

describe("开关和次数上限", () => {
  it("默认关；上限默认 1", async () => {
    expect(await 规则开着("没联系上顺延")).toBe(false);
    expect(认顺延次数(await getSetting<unknown>(顺延次数key))).toBe(1);
  });
  it("上限只有能管设置的人能改，只收 1–5，改了记操作日志", async () => {
    mocks.user = { ...甲, role: "SALES" };
    expect(await 设顺延次数(3, 1)).toMatchObject({ ok: false });
    mocks.user = { ...老板, role: "OWNER" };
    for (const 坏 of [0, 6, 1.5]) expect(await 设顺延次数(坏, 1), String(坏)).toMatchObject({ ok: false });
    expect(await 设顺延次数(3, 1)).toEqual({ ok: true });
    expect(await 设顺延次数(4, 1)).toMatchObject({ ok: false }); // 基于旧值
    expect(认顺延次数(await getSetting<unknown>(顺延次数key))).toBe(3);
    const 日志 = await prisma.auditLog.findMany({ where: { entityId: 顺延次数key } });
    expect(日志.map((l) => l.summary)).toEqual(["没联系上多给半小时的次数从 1 次改成 3 次"]);
  });
});

describe("勾了「没联系上」的沟通在首次跟进链里不算有效沟通", () => {
  it("开关关着：和现在一样，这条沟通让链停下", async () => {
    const a = await 造({ 没通: true });
    expect((await 负责人跟过的([a])).has(a.id)).toBe(true);
    expect((await 分配后沟通过的([a])).has(a.id)).toBe(true);
    expect(await 超时转扫一遍(京(`${距基准(0)} 10:31`))).toMatchObject({ 提醒: 0, 停: 1 });
  });
  it("开着：写满 10 个字、附了通话记录，首次跟进仍不停表（分配起算）；传附件那一下也不停", async () => {
    await 开(true);
    const a = await 造({ 没通: true });
    expect((await 负责人跟过的([a])).size).toBe(0);
    expect((await 分配后沟通过的([a])).size).toBe(0);
    expect(await 超时转扫一遍(京(`${距基准(0)} 10:31`))).toMatchObject({ 提醒: 1, 停: 0 });
    expect(await 附件落库后重算停表(a.f, 京(`${距基准(0)} 10:32`))).toBe(false);
    expect(await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: a.id } })).toMatchObject({ stoppedAt: null });
    expect(await prisma.entNotice.count({ where: { userId: 甲.id, kind: 超时通知种类 } })).toBe(1);
  });
  it("开着：按指定回复时间起算的也不停表", async () => {
    await 开(true);
    await 造({ 没通: true, replyEndAt: 京(`${距基准(0)} 15:00`) });
    expect(await 超时转扫一遍(京(`${距基准(0)} 16:00`))).toMatchObject({ 提醒: 1, 停: 0 });
  });
  it("开着：没勾的沟通照旧停表", async () => {
    await 开(true);
    await 造({ 没通: false });
    await 造({ 没通: false, replyEndAt: 京(`${距基准(0)} 15:00`) });
    expect(await 超时转扫一遍(京(`${距基准(0)} 16:00`))).toMatchObject({ 提醒: 0, 停: 2 });
  });
  it("开着：勾了的写得短也不弹「计时不会停」那句；没勾的照旧提示", async () => {
    await 开(true);
    const 勾 = await 造({ 没通: true, content: "嗯" });
    const 没勾 = await 造({ 没通: false, content: "嗯" });
    await prisma.attachment.deleteMany({});
    const 现在 = 京(`${距基准(0)} 10:06`);
    expect(await 超时短沟通提示(没勾.f, 现在)).not.toBeNull();
    expect(await 超时短沟通提示(勾.f, 现在)).toBeNull();
  });
  it("只有首次跟进链（只认负责人）不认它；指定回复时间提醒、首页待办、通知现况照原来算已回复", async () => {
    await 开(true);
    const 约 = 京(`${距基准(0)} 15:00`);
    const a = await 造({ 没通: true, replyEndAt: 约 });
    const 问 = [{ id: a.id, ownerId: 甲.id, replyStartAt: null, replyEndAt: 约 }];
    expect((await 已回复的(问, true)).has(a.id)).toBe(false);
    expect((await 已回复的(问)).has(a.id)).toBe(true);
  });
  it("这条沟通本身照现在算有效（公海天数、统计不受影响），不打全局无效标记", async () => {
    await 开(true);
    const a = await 造({ 没通: true });
    const 词 = await 读占位词();
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: a.f } });
    expect(是有效沟通({ ...f, 附件: (await 读沟通附件们([a.f], 词)).get(a.f) }, "潜客培育", 词)).toBe(true);
    await 超时转扫一遍(京(`${距基准(0)} 10:31`));
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
  });
});

describe("迁移", () => {
  it("跑两遍不报错；一条沟通只能有一行", () => {
    const sql = readFileSync(path.join(__dirname, "..", "migrations", "20261227100000-ent-no-reach.sql"), "utf8");
    const db = new DatabaseSync(":memory:");
    db.exec(sql);
    db.exec(sql);
    const 插 = db.prepare('INSERT INTO "EntNoReach" ("id","followUpId","projectId","ownerId","callbackAt") VALUES (?, ?, ?, ?, ?)');
    插.run("1", "f", "p", "u", 0);
    expect(() => 插.run("2", "f", "p", "u", 0)).toThrow();
    db.close();
  });
});

/**
 * 计时（T-1372 甲二）：周一是基准周五的下一个工作日（基准 +3）。分出去的线索周五 10:00，负责人 10:05 打电话没通、约了再联系时间。
 */
describe("顺延着的首次跟进链", () => {
  const 天 = (t: string, n = 0) => 京(`${距基准(n)} ${t}`);
  const 扫 = (t: string, n = 0) => 超时转扫一遍(天(t, n));
  const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
  const 提醒文 = async () => (await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } })).map((n) => n.body);
  /** 约在 回 那一刻；凭据 = 附不附通话录音 */
  async function 约(o: { 回?: Date; 凭据?: boolean; content?: string } = {}) {
    await 开(true);
    const a = await 造({ 没通: true, content: o.content });
    await prisma.entNoReach.updateMany({ where: { followUpId: a.f }, data: { deferred: true, callbackAt: o.回 ?? 天("11:30"), createdAt: 天("10:05") } });
    if (o.凭据 === false) await prisma.attachment.deleteMany({ where: { followUpId: a.f } });
    return a;
  }
  const 行 = (fid: string) => prisma.entNoReach.findUniqueOrThrow({ where: { followUpId: fid } });

  it("30、60 分钟照常提醒；第 90 分钟改提醒一次、多给半小时，再过 30 分钟还没记有效沟通才转", async () => {
    const a = await 约();
    for (const t of ["10:30", "11:00"]) expect(await 扫(t), t).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 扫("11:29")).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫("11:30")).toMatchObject({ 提醒: 1, 转出: 0 });
    expect((await 行(a.f)).remindedAt).toEqual(天("11:30"));
    expect((await 提醒文()).at(-1)).toContain("多给的半小时从现在算");
    // 链行自己的起点和前两次提醒记号不动
    expect(await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: a.id } })).toMatchObject({ overdueAt: 天("10:30"), overdue2At: 天("11:00"), stoppedAt: null });
    expect(await 扫("11:59")).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫("12:00")).toMatchObject({ 转出: 1 });
    expect((await 项目(a.id)).ownerId).not.toBe(甲.id);
    expect((await 提醒文()).at(-1)).toContain("多给的半小时过后");
  });
  for (const [名, 回复, 收回, 普通扫, 加时, 转走] of [
    ["按分配", undefined, "11:30", ["10:30", "11:00"], "11:30", "12:00"],
    ["约了回复时间", "15:00", "16:30", ["16:00"], "16:30", "17:00"],
  ] as const) {
    it(`提醒正文（${名}）：普通提醒只写「最晚」，多给半小时那次和收回通知写明多给了`, async () => {
      await 开(true);
      const a = await 造({ 没通: true, ...(回复 ? { replyEndAt: 天(回复) } : {}) });
      await prisma.entNoReach.updateMany({ where: { followUpId: a.f }, data: { deferred: true, callbackAt: 天(收回), createdAt: 天("10:05") } });
      for (const t of 普通扫) {
        expect(await 扫(t), t).toMatchObject({ 提醒: 1, 转出: 0 });
        expect((await 提醒文()).at(-1), t).toContain("最晚 ");
        expect((await 提醒文()).at(-1), t).not.toContain("多给的半小时");
      }
      expect(await 扫(加时)).toMatchObject({ 提醒: 1, 转出: 0 });
      const 文 = (await 提醒文()).at(-1)!;
      expect(文).toContain("没联系上、多给的半小时从现在算，还没记有效沟通");
      expect(文).toContain("最晚 ");
      expect(文).toContain(转走);
      expect(await 扫(转走)).toMatchObject({ 转出: 1 });
      expect((await 提醒文()).at(-1)).toContain("没联系上、多给的半小时过后");
    });
  }
  it("勾了没附凭据：当没勾，第 90 分钟收回", async () => {
    const a = await 约({ 凭据: false });
    expect(await 扫("10:09")).toMatchObject({ 提醒: 0 });
    for (const t of ["10:30", "11:00"]) expect(await 扫(t), t).toMatchObject({ 提醒: 1, 转出: 0 });
    expect((await 提醒文()).join()).not.toContain("没联系上");
    expect(await 扫("11:30")).toMatchObject({ 提醒: 0, 转出: 1 });
    expect((await 项目(a.id)).ownerId).not.toBe(甲.id);
  });
  it("没附凭据、几分钟内补上：算数，第 90 分钟提醒、不收回", async () => {
    const a = await 约({ 凭据: false });
    expect(await 扫("10:08")).toMatchObject({ 提醒: 0 });
    await prisma.attachment.create({ data: { followUpId: a.f, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
    await 扫("10:30"); await 扫("11:00");
    expect(await 扫("11:30")).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 扫("12:00")).toMatchObject({ 转出: 1 });
  });
  for (const [名, 结束] of [
    ["记了有效沟通", async (a: Awaited<ReturnType<typeof 约>>) => {
      const at = 天("11:40");
      const f = await prisma.followUp.create({ data: { type: "PHONE", content: "客户回电聊了报价和交期安排", occurredAt: at, createdAt: at, title: "", status: "已完成", customerId: a.customerId, ownerId: 甲.id } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: a.id, node: "潜客培育" } });
    }],
    ["判无效", (a: { id: string }) => prisma.project.update({ where: { id: a.id }, data: { result: "LOST" } })],
    ["退公海", (a: { id: string }) => prisma.project.update({ where: { id: a.id }, data: { pooledAt: 天("11:40") } })],
  ] as const) {
    it(`加时里${名}：到点不再转`, async () => {
      const a = await 约();
      await 扫("10:30"); await 扫("11:00");
      expect(await 扫("11:30")).toMatchObject({ 提醒: 1, 转出: 0 });
      await 结束(a);
      await 扫("11:41");
      expect((await 行(a.f)).endedAt).toEqual(天("11:41"));
      expect(await 扫("12:00")).toMatchObject({ 提醒: 0, 转出: 0 });
      expect((await 项目(a.id)).ownerId).toBe(甲.id);
    });
  }
  const 转给 = (projectId: string, toOwnerId: string, at: Date) => prisma.projectNodeLog.create({ data: { projectId, kind: "transfer", toOwnerId, userId: 老板.id, reason: "分配方式：自动分配", at, toPhase: "线索", toNode: "潜客培育" } });
  it("转走又转回：旧顺延作废，从接手那刻按原来的钟算", async () => {
    const a = await 约();
    await 转给(a.id, 乙.id, 天("10:10"));
    await 转给(a.id, 甲.id, 天("10:20"));
    expect(await 扫("10:50")).toMatchObject({ 提醒: 1 });
    expect((await 提醒文())[0]).not.toContain("没联系上");
  });
  it("进公海、判输：顺延结束，拿回来不接着算；次数照样数得到", async () => {
    const a = await 约();
    await prisma.project.update({ where: { id: a.id }, data: { result: "LOST" } });
    await 扫("10:31");
    expect((await 行(a.f)).endedAt).not.toBeNull();
    expect(await prisma.entNoReach.count({ where: { projectId: a.id, ownerId: 甲.id, deferred: true } })).toBe(1);
  });
  it("删了那条沟通或删了凭据：顺延作废", async () => {
    const a = await 约();
    await prisma.followUp.update({ where: { id: a.f }, data: { deletedAt: 天("10:20") } });
    expect(await 扫("10:30")).toMatchObject({ 提醒: 1 });
    const b = await 约();
    await prisma.attachment.deleteMany({ where: { followUpId: b.f } });
    expect(await 扫("10:30")).toMatchObject({ 提醒: 1 });
    await 扫("11:00");
    expect(await 扫("11:30")).toMatchObject({ 提醒: 0, 转出: 2 });
  });
  it("途中关开关：不一起转走，原来就超时的从现在起再给 30 分钟", async () => {
    // 正文写得短、没凭据以外的东西：关了开关它也不算有效沟通
    const a = await 约({ content: "嗯", 回: 天("12:30") });
    await prisma.attachment.updateMany({ where: { followUpId: a.f }, data: { mime: "image/png", name: "截图.png" } });
    await 扫("10:31");
    await 开(false);
    expect(await 扫("14:00")).toMatchObject({ 提醒: 0, 转出: 0, 停: 0 });
    expect((await 行(a.f)).endedAt).toEqual(天("14:00"));
    expect(await 扫("14:29")).toMatchObject({ 转出: 0 });
    expect(await 扫("14:30")).toMatchObject({ 转出: 1 });
  });
  it("约了回复时间、还没到就记了没联系上：顺延不会比原来早", async () => {
    await 开(true);
    const a = await 造({ 没通: true, replyEndAt: 天("15:00") });
    await prisma.entNoReach.updateMany({ where: { followUpId: a.f }, data: { deferred: true, callbackAt: 天("11:00") } });
    expect(await 扫("15:59")).toMatchObject({ 提醒: 0 });
    expect(await 扫("16:00")).toMatchObject({ 提醒: 1 });
  });
  /** 首页倒计时、盘点、首页已超时在 t 这一刻：原来的钟（还没提醒），下次提醒到期 = 提醒 */
  async function 按原钟(id: string, t: Date, 起: Date, 提醒: Date) {
    expect((await 超时时限们([{ id, 接手于: 建时() }], t)).get(id)).toEqual({ 种: "超时", 截止: 提醒 });
    expect((await 盘点超时链(t))[0]).toMatchObject({ since: 起, 下一步: null });
    vi.setSystemTime(t);
    expect((await 我超时未跟进们([甲.id])).get(甲.id)).toBeUndefined();
    vi.useRealTimers();
  }
  /** 约在 15:00、16:00 已提醒 */
  async function 提醒过() { const a = await 约(); await 扫("10:30"); await 扫("11:00"); expect(await 扫("11:30")).toMatchObject({ 提醒: 1 }); return a; }
  it("顺延提醒过以后改了指定回复时间：按新时间先提醒、再过 30 分钟转", async () => {
    const a = await 提醒过();
    await prisma.project.update({ where: { id: a.id }, data: { replyEndAt: 天("10:00", 3) } });
    // 下一遍扫描以前首页就按新时间
    expect((await 超时时限们([{ id: a.id, 接手于: 建时() }], 天("11:40"))).get(a.id)).toEqual({ 种: "超时", 截止: 天("11:00", 3) });
    expect(await 扫("12:01")).toMatchObject({ 提醒: 0, 转出: 0 });
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(天("12:02"));
    expect((await 我超时未跟进们([甲.id])).get(甲.id)).toBeUndefined();
    vi.useRealTimers();
    expect((await 超时时限们([{ id: a.id, 接手于: 建时() }], 天("12:10"))).get(a.id)).toEqual({ 种: "超时", 截止: 天("11:00", 3) });
    expect(await 扫("10:59", 3)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫("11:00", 3)).toMatchObject({ 提醒: 1, 转出: 0 });
    // 提醒发出以后首页、盘点、首页已超时是同一套时刻
    expect((await 超时时限们([{ id: a.id, 接手于: 建时() }], 天("11:05", 3))).get(a.id)).toEqual({ 种: "转走", 截止: 天("11:30", 3) });
    expect((await 盘点超时链(天("11:05", 3)))[0]).toMatchObject({ since: 天("10:00", 3), 下一步: null });
    vi.setSystemTime(天("11:05", 3));
    expect((await 我超时未跟进们([甲.id])).get(甲.id)).toMatchObject([{ 转走于: 天("11:30", 3) }]);
    vi.useRealTimers();
    expect(await 扫("11:30", 3)).toMatchObject({ 转出: 1 });
  });
  it("顺延提醒过、申请放回公海被驳回：从驳回那刻重新计时，不马上转", async () => {
    const a = await 提醒过();
    await prisma.entReleaseCap.create({ data: { userId: 甲.id, kind: "project", day: 距基准(0), targetId: a.id, status: "已驳回", decidedAt: 天("12:30"), createdAt: 天("11:40") } as never });
    expect((await 超时时限们([{ id: a.id, 接手于: 建时() }], 天("12:30"))).get(a.id)).toEqual({ 种: "超时", 截止: 天("13:00") });
    expect(await 扫("12:31")).toMatchObject({ 提醒: 0, 转出: 0 });
    await 按原钟(a.id, 天("12:32"), 天("12:30"), 天("13:00"));
    expect(await 扫("13:00")).toMatchObject({ 提醒: 1, 转出: 0 });
  });
  it("顺延提醒过、录音传上停了表（顺延结束）、又删录音：从头计时，不马上转", async () => {
    await setSetting((await import("@/lib/biz-core/tri-state-quota")).首条起键, 天("08:00").toISOString());
    const a = await 提醒过();
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "录音", ownerId: 甲.id, customerId: a.customerId, status: "已完成", occurredAt: 天("11:40"), createdAt: 天("11:40") } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: a.id, node: "潜客培育" } });
    const 新 = await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
    expect(await 附件落库后重算停表(f.id, 天("11:41"))).toBe(true);
    expect((await 行(a.f)).endedAt).toEqual(天("11:41"));
    await prisma.attachment.delete({ where: { id: 新.id } });
    expect(await 附件落库后重算停表(f.id, 天("12:30"), true)).toBe(true);
    expect(await 扫("12:31")).toMatchObject({ 提醒: 0, 转出: 0 });
    await 按原钟(a.id, 天("12:32"), 天("12:30"), 天("13:00"));
    expect(await 扫("13:00")).toMatchObject({ 提醒: 1, 转出: 0 });
  });
  for (const [名, 删] of [["删凭据", (fid: string) => prisma.attachment.deleteMany({ where: { followUpId: fid } })], ["删那条沟通", (fid: string) => prisma.followUp.update({ where: { id: fid }, data: { deletedAt: 天("11:55") } })]] as const) {
    it(`顺延提醒过以后${名}：仍按那次提醒再过 30 分钟转，不重新提醒`, async () => {
      const a = await 提醒过();
      await 删(a.f);
      expect(await 扫("11:55")).toMatchObject({ 提醒: 0, 转出: 0 });
      expect((await 超时时限们([{ id: a.id, 接手于: 建时() }], 天("11:56"))).get(a.id)).toEqual({ 种: "转走", 截止: 天("12:00") });
      expect((await 盘点超时链(天("11:56")))[0]).toMatchObject({ since: 天("10:00"), 下一步: null });
      expect(await 扫("12:00")).toMatchObject({ 提醒: 0, 转出: 1 });
    });
  }
  it("顺延提醒过，改了指定回复时间又清空：不许不提醒直接转", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30");
    await prisma.project.update({ where: { id: a.id }, data: { replyEndAt: 天("10:00", 3) } });
    const r0 = await 扫("12:01");
    await prisma.project.update({ where: { id: a.id }, data: { replyEndAt: null } });
    const r = await 扫("12:31");
    expect(r).toMatchObject({ 转出: 0 });
  });
  it("对照：没有顺延，同样改了又清空：先提醒", async () => {
    const a = await 约(); await prisma.entNoReach.deleteMany({}); await prisma.followUp.deleteMany({}); await 扫("10:31");
    await prisma.project.update({ where: { id: a.id }, data: { replyEndAt: 天("10:00", 3) } });
    const r0 = await 扫("12:01");
    await prisma.project.update({ where: { id: a.id }, data: { replyEndAt: null } });
    const r = await 扫("12:31");
    expect(r).toMatchObject({ 转出: 0 });
  });
  it("顺延提醒过、别人手动换了负责人：新负责人从接手起算", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30");
    await prisma.project.update({ where: { id: a.id }, data: { ownerId: 乙.id } });
    await prisma.projectNodeLog.create({ data: { projectId: a.id, kind: "transfer", toPhase: "线索", toNode: "潜客培育", userId: 老板.id, toOwnerId: 乙.id, at: 天("11:40") } as never });
    const r = await 扫("12:01");
    expect(r).toMatchObject({ 转出: 0 });
    for (const t of ["12:10", "12:40"]) expect(await 扫(t), t).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 扫("13:09")).toMatchObject({ 转出: 0 });
    expect(await 扫("13:10")).toMatchObject({ 转出: 1 });
  });
  it("指定回复时间改到比约的时间早：顺延仍算，时刻不变", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30");
    await prisma.project.update({ where: { id: a.id }, data: { replyEndAt: 天("11:00") } });
    expect(await 扫("11:59")).toMatchObject({ 提醒: 0, 转出: 0 });
    expect((await 行(a.f)).endedAt).toBeNull();
    expect(await 扫("12:00")).toMatchObject({ 转出: 1 });
  });
  const 设 = (id: string, d: Date | null) => prisma.project.update({ where: { id }, data: { replyEndAt: d } });
  const 跑 = async (名: string, ts: string[]) => { const o = []; for (const t of ts) { const r = await 扫(t); o.push([t, r.提醒, r.转出, r.没转成]); } console.log("探", 名, JSON.stringify(o)); return o; };
  const 后 = ["12:31", "12:32", "13:00", "13:01", "13:30", "13:31"];
  it("审三A 改到以后再清空的整串", async () => {
    const a = await 约();
    await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 设(a.id, 天("10:00", 3)); await 扫("11:31"); await 设(a.id, null);
    const o = await 跑("A", 后); expect(o[0].slice(1, 3)).toEqual([1, 0]);
  });
  it("审三B 改早再清空：16:30 照提醒转，不重提醒", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 设(a.id, 天("11:00")); await 扫("11:36"); await 设(a.id, null);
    expect((await 跑("B", ["11:41", "11:59", "12:00"])).map((x) => x.slice(1, 3))).toEqual([[0, 0], [0, 0], [0, 1]]);
  });
  it("审三C 改两次以后再清空", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 设(a.id, 天("10:00", 3)); await 扫("11:36"); await 设(a.id, 天("10:00", 4)); await 扫("11:40"); await 设(a.id, null);
    expect((await 跑("C", 后))[0].slice(1, 3)).toEqual([1, 0]);
  });
  it("审三D 先改早再改以后再清空", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 设(a.id, 天("11:00")); await 扫("11:36"); await 设(a.id, 天("10:00", 3)); await 扫("11:40"); await 设(a.id, null);
    expect((await 跑("D", 后))[0].slice(1, 3)).toEqual([1, 0]);
  });
  it("审三E 改以后、换负责人、清空：新人不被马上转", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 设(a.id, 天("10:00", 3)); await 扫("11:36");
    await prisma.project.update({ where: { id: a.id }, data: { ownerId: 乙.id } });
    await prisma.projectNodeLog.create({ data: { projectId: a.id, kind: "transfer", toPhase: "线索", toNode: "潜客培育", userId: 老板.id, toOwnerId: 乙.id, at: 天("12:20") } as never });
    await 设(a.id, null); expect((await 跑("E", ["12:31", "12:49", "12:50", "13:19", "13:20"]))[0][2]).toBe(0);
  });
  it("审三F 结束后又多给一次（上限调成 2 时）：到收回那步只提醒一次、半小时后转，次数算 2", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 设(a.id, 天("10:00", 3)); await 扫("11:36"); await 设(a.id, null);
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 话, ownerId: 甲.id, customerId: a.customerId, status: "已完成", occurredAt: 天("11:50"), createdAt: 天("11:50") } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: a.id, node: "潜客培育" } });
    await prisma.attachment.create({ data: { followUpId: f.id, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
    await prisma.entNoReach.create({ data: { followUpId: f.id, projectId: a.id, ownerId: 甲.id, callbackAt: 天("12:51"), deferred: true, createdAt: 天("11:50") } });
    expect((await 跑("F", ["11:51", "12:21", "12:50", "12:51", "13:20", "13:21"])).map((x) => x.slice(1, 3))).toEqual([[1, 0], [1, 0], [0, 0], [1, 0], [0, 0], [0, 1]]);
    expect(await prisma.entNoReach.count({ where: { projectId: a.id, ownerId: 甲.id, deferred: true } })).toBe(2);
  });
  it("审三G 开关关着改以后，再清空再打开：只看结果", async () => {
    const a = await 约(); await 扫("10:30"); await 扫("11:00"); await 扫("11:30"); await 开(false); await 设(a.id, 天("10:00", 3)); await 扫("11:36");
    console.log("探 G 结束了", !!(await 行(a.f)).endedAt); await 设(a.id, null); await 开(true); expect((await 跑("G", 后))[0].slice(1, 3)).toEqual([1, 0]);
  });
  it("首页倒计时、已超时、盘点：都指向多给半小时以后那一刻", async () => {
    const a = await 约();
    const 时限 = async (t: string) => (await 超时时限们([{ id: a.id, 接手于: 建时() }], 天(t))).get(a.id);
    const 首页 = async (t: string) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(天(t)); try { return (await 我超时未跟进们([甲.id])).get(甲.id); } finally { vi.useRealTimers(); } };
    expect(await 首页("10:20")).toBeUndefined();
    // 第一次提醒之前，首页「待首步跟进，还剩…」也按多给半小时以后算；没勾的照原来
    const 没勾 = await 建线索(甲, { createdAt: 建时() });
    const 起前 = await 起链截止们([a.id, 没勾.id], 天("10:20"));
    expect([起前.get(a.id), 起前.get(没勾.id)]).toEqual([天("12:00"), 天("11:30")]);
    await 开(false); expect((await 起链截止们([a.id], 天("10:20"))).get(a.id)).toBeUndefined(); await 开(true); // 开关关着，那条沟通照算跟过，不倒计时
    await prisma.project.delete({ where: { id: 没勾.id } });
    await 扫("10:30");
    expect(await 时限("10:40")).toEqual({ 种: "转走", 截止: 天("12:00") });
    expect(await 首页("10:40")).toMatchObject([{ id: a.id, 转走于: 天("12:00") }]);
    expect((await 盘点超时链(天("10:40")))[0]).toMatchObject({ since: 天("10:00"), 下一步: null });
    await 扫("11:00"); await 扫("11:30");
    expect(await 时限("11:35")).toEqual({ 种: "转走", 截止: 天("12:00") });
    expect(await 首页("11:35")).toMatchObject([{ id: a.id, 转走于: 天("12:00") }]);
  });
});

/**
 * 保存（甲三）：走真的两个动作。时刻同上：线索周五 10:00 分出去，时钟停在 10:05 记沟通。
 */
describe("记沟通时勾「没联系上」", () => {
  const 天 = (t: string, n = 0) => 京(`${距基准(n)} ${t}`);
  const 钟 = (t: string, n = 0) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(天(t, n)); };
  afterEach(() => { vi.useRealTimers(); 罐.开 = false; 罐.票.clear(); });
  type 参 = { 通?: boolean; 记录?: boolean; 勾?: boolean; 凭据?: "录音通话" | "图片" | null; 谁?: 人; content?: string };
  const 附 = (o: 参) => ({ ...(o.凭据 === null ? { 其它: true } : { [o.凭据 ?? "录音通话"]: true }), ...(o.记录 ? { 通话记录: true } : {}) });
  const 墙钟 = () => `${时刻北京日(new Date())} ${new Date(Date.now() + 8 * 3600_000).toISOString().slice(11, 16)}`;
  type 线索 = { id: string; customerId: string };
  const 两路 = {
    客户页: (p: 线索, o: 参 = {}) => saveFollowUp({ customerId: p.customerId, projectId: p.id, type: "PHONE", content: o.content ?? 话, status: "已完成", occurredAt: 墙钟(), 附件摘要: 附(o), 没联系上: o.勾 ?? true, 已接通: o.通 }),
    项目页: (p: 线索, o: 参 = {}) => 记项目沟通Action(p.id, { type: "PHONE", content: o.content ?? 话, occurredAt: 墙钟(), 阶段: "线索", 下一步: "再打一次电话", 下一步时间: `${距基准(3)} 10:00`, 没联系上: o.勾 ?? true, 已接通: o.通 }, undefined, 附(o)),
  };
  /** 走一条路记一次，回动作的返回 */
  const 记 = async (路: keyof typeof 两路, p: 线索, o: 参 = {}) => {
    const u = o.谁 ?? 甲;
    mocks.user = { ...u, role: u.id === 老板.id ? "OWNER" : "SALES" };
    return (await 两路[路](p, o)) as { ok: boolean; error?: string; 没顺延?: string; 多给到?: string };
  };
  const 起 = async () => { await 开(true); 钟("10:05"); return 建线索(甲, { createdAt: 建时() }); };
  const 行们 = () => prisma.entNoReach.findMany({ orderBy: { createdAt: "asc" } });
  const 日志 = async () => (await prisma.auditLog.findMany({ where: { entity: "FollowUp", action: "create" } })).map((l) => l.summary);

  for (const 路 of ["客户页", "项目页"] as const) {
    describe(路, () => {
      it("附了录音：多给半小时。第 30、60、90 分钟各提醒一次，第 119 分钟还在、第 120 分钟转走；日志写到几点", async () => {
        const a = await 起();
        const r = await 记(路, a);
        expect(r).toMatchObject({ ok: true, 多给到: 天("12:00").toISOString() });
        expect(r.没顺延).toBeUndefined();
        expect(await 行们()).toMatchObject([{ projectId: a.id, ownerId: 甲.id, deferred: true, callbackAt: 天("11:30"), remindedAt: null }]);
        expect((await 日志())[0]).toContain("（没联系上，多给半小时，到 ");
        expect((await 日志())[0]).toContain(" 12:00）");
        // 保存以后界面接着传录音（超过补凭据的几分钟，库里得有凭据）
        const { followUpId } = (await 行们())[0];
        await prisma.attachment.create({ data: { followUpId, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
        for (const t of ["10:30", "11:00", "11:30"]) expect(await 超时转扫一遍(天(t)), t).toMatchObject({ 提醒: 1, 转出: 0, 停: 0 });
        expect(await 超时转扫一遍(天("11:59"))).toMatchObject({ 提醒: 0, 转出: 0 });
        expect(await 超时转扫一遍(天("12:00"))).toMatchObject({ 转出: 1 });
      });
      it("晚上分来的：第 90 分钟落在夜里照本人那只钟顺，一样多给 30 分钟", async () => {
        await 开(true); 钟("21:12");
        const a = await 建线索(甲, { createdAt: 天("21:10") }, undefined, { 分于: 天("21:10") });
        const 原 = new Map<string, { 原: Date; 加: Date | null; 续: Date | null }>();
        await 超时时限们([{ id: a.id, 接手于: 天("21:10") }], 天("21:12"), 原);
        const { 原: 本来, 加: 加后 } = 原.get(a.id)!;
        const 加 = 加后!;
        expect(本来.getTime()).toBeGreaterThan(天("22:40").getTime()); // 顺过了夜里
        expect(加.getTime() - 本来.getTime()).toBe(30 * 60_000);
        expect(await 记(路, a)).toMatchObject({ ok: true, 多给到: 加.toISOString() });
        expect(await 行们()).toMatchObject([{ callbackAt: 本来 }]);
      });
      const 转满 = async (id: string) => {
        for (let i = 0; i < 3; i++) await prisma.projectNodeLog.create({ data: { projectId: id, kind: "transfer", toPhase: "线索", toNode: "潜客培育", userId: "system", toOwnerId: 甲.id, at: 天("09:00"), reason: `${超时自动转理由}` } });
      };
      const 只记话 = "这条线索不再加时间，只记一笔";
      it("已经自动转满 3 次：能勾，首次提醒前后各记一次，只记不加、不算有效沟通，给上级的提醒照发", async () => {
        await 开(true); 钟("10:05");
        await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 丙.id } });
        忘掉已提醒转满();
        const a = await 建线索(甲, { createdAt: 建时(), creatorId: 乙.id });
        await 转满(a.id);
        expect(await 读没联系上(甲.id, a.id, 天("10:05"))).toMatchObject({ 只记: true, 到: null });
        expect(await 记(路, a)).toMatchObject({ ok: true, 没顺延: 只记话 });
        expect(await 行们()).toMatchObject([{ projectId: a.id, ownerId: 甲.id, deferred: false, callbackAt: 天("10:05") }]);
        await 超时转扫一遍(天("10:30"));
        钟("10:40");
        expect(await 记(路, a, { content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 没顺延: 只记话 });
        expect((await 行们()).map((x) => x.deferred)).toEqual([false, false]);
        for (const t of ["11:00", "11:30"]) expect(await 超时转扫一遍(天(t)), t).toMatchObject({ 转出: 0 });
        expect(await prisma.entNotice.findMany({ where: { userId: 丙.id, dedupeKey: { startsWith: 转满汇总前缀 } } })).toHaveLength(1);
        expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(甲.id);
      });
      it("市场自留、链已经在走：能勾，只记不加", async () => {
        await 开(true); 钟("10:05");
        await prisma.entMember.update({ where: { userId: 甲.id }, data: { bizRole: "channel_ops" } }); // 市场成员自留 = 只提醒不收回
        const a = await 建线索(甲, { createdAt: 建时(), creatorId: 甲.id });
        await prisma.entReplyOverdue.create({ data: { projectId: a.id, holderId: 甲.id, since: 建时(), anchorAt: 建时() } });
        expect(await 记(路, a)).toMatchObject({ ok: true, 没顺延: 只记话 });
        expect(await 行们()).toMatchObject([{ deferred: false, callbackAt: 天("10:05") }]);
      });
      it("市场自留、没起钟：照旧说没在计时", async () => {
        await 开(true); 钟("10:05");
        await prisma.entMember.update({ where: { userId: 甲.id }, data: { bizRole: "channel_ops" } }); // 市场成员自留 = 只提醒不收回
        const a = await 建线索(甲, { createdAt: 建时(), creatorId: 甲.id });
        expect(await 记(路, a)).toMatchObject({ ok: true, 没顺延: 没在计时话 });
        expect(await prisma.entNoReach.count()).toBe(0);
      });
      it("只附截图也算凭据；什么都没附：存上、不顺延、不占次数", async () => {
        const a = await 起();
        expect(await 记(路, a, { 凭据: null })).toMatchObject({ ok: true, 没顺延: 没凭据话 });
        expect((await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" })).没顺延).toBeUndefined();
        expect((await 行们()).map((x) => x.deferred)).toEqual([false, true]);
      });
      it("第二次再勾：存上、不再加，说已经多给过 1 次；到点时刻不变", async () => {
        const a = await 起();
        await 记(路, a);
        await prisma.attachment.create({ data: { followUpId: (await 行们())[0].followUpId, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
        钟("10:40");
        expect(await 记(路, a, { content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 没顺延: "已经多给过 1 次半小时，这次记了也不再加" });
        expect((await 行们()).map((x) => [x.deferred, x.callbackAt])).toEqual([[true, 天("11:30")], [false, 天("11:30")]]);
        expect(await prisma.followUp.count()).toBe(2);
      });
      it("附件没传上不算用掉：过了补凭据的几分钟再勾并附截图，这次给半小时", async () => {
        const a = await 起();
        await 记(路, a);
        钟("10:08");
        expect((await 读没联系上(甲.id, a.id))?.已用, "还在补凭据的几分钟里").toBe(1);
        钟("10:40");
        expect((await 读没联系上(甲.id, a.id))?.已用).toBe(0);
        expect(await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 多给到: 天("12:00").toISOString() });
        expect((await 行们()).at(-1)).toMatchObject({ deferred: true, callbackAt: 天("11:30") });
      });
      it("审二A 第一条截图已传上，3 分钟后再勾、这次没传上：答应过的半小时还在", async () => {
        const a = await 起();
        await 记(路, a);
        const { followUpId } = (await 行们())[0];
        await prisma.attachment.create({ data: { followUpId, name: "截图.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id } });
        钟("10:08");
        await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" });
        for (const t of ["10:30", "11:00", "11:30"]) await 超时转扫一遍(天(t));
        expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId, "11:30 不该收走").toBe(甲.id);
      });
      it("审二B 第一条有凭据、没提醒过就删了那条沟通，再勾并附截图：要给", async () => {
        const a = await 起();
        await 记(路, a);
        const { followUpId } = (await 行们())[0];
        await prisma.attachment.create({ data: { followUpId, name: "截图.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id } });
        await prisma.followUp.update({ where: { id: followUpId }, data: { deletedAt: 天("10:20") } });
        钟("10:40");
        expect(await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 多给到: 天("12:00").toISOString() });
      });
      it("审三 第一条截图已传上，2 分钟后删了，3 分钟后再勾并传上：说到 12:00，11:30 不收走", async () => {
        const a = await 起();
        await 记(路, a);
        const 附 = (followUpId: string) => prisma.attachment.create({ data: { followUpId, name: "截图.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id } });
        const 头 = (await 行们())[0].followUpId;
        await 附(头);
        await prisma.followUp.update({ where: { id: 头 }, data: { deletedAt: 天("10:07") } });
        钟("10:08");
        expect(await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 多给到: 天("12:00").toISOString() });
        await 附((await 行们()).at(-1)!.followUpId);
        for (const t of ["10:30", "11:00", "11:30"]) await 超时转扫一遍(天(t));
        expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(甲.id);
      });
      for (const 凭 of ["附件", "录音"] as const) {
        it(`第一条有凭据（${凭}），过几分钟再勾：不给第二次`, async () => {
          const a = await 起();
          await 记(路, a);
          const { followUpId } = (await 行们())[0];
          if (凭 === "附件") await prisma.attachment.create({ data: { followUpId, name: "截图.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id } });
          else await prisma.entCoachRecording.create({ data: { followUpId, purpose: "沟通", projectId: a.id, authorId: 甲.id, sourceKind: "上传" } });
          钟("10:40");
          expect((await 读没联系上(甲.id, a.id))?.已用).toBe(1);
          expect(await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 没顺延: "已经多给过 1 次半小时，这次记了也不再加" });
        });
      }
      it("提醒发过以后删掉附件再勾：不给第二次", async () => {
        const a = await 起();
        await 记(路, a);
        const { followUpId } = (await 行们())[0];
        const 件 = await prisma.attachment.create({ data: { followUpId, name: "截图.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id } });
        for (const t of ["10:30", "11:00", "11:30"]) await 超时转扫一遍(天(t));
        expect((await 行们())[0].remindedAt).toEqual(天("11:30"));
        await prisma.attachment.delete({ where: { id: 件.id } });
        钟("11:40");
        expect((await 读没联系上(甲.id, a.id))?.已用).toBe(1);
        expect(await 记(路, a, { 凭据: "图片", content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true, 没顺延: "已经多给过 1 次半小时，这次记了也不再加" });
      });
      it("附了通话记录没说接没接通：不存；选了再存只记一条；两个都说按没接通", async () => {
        const a = await 起();
        const 记录 = { 记录: true, 凭据: "图片" as const, 勾: false };
        expect(await 记(路, a, 记录)).toMatchObject({ ok: false, error: "附了通话记录，请选接通了还是没接通" });
        expect(await prisma.followUp.count()).toBe(0);
        expect(await 记(路, a, { ...记录, 通: true })).toMatchObject({ ok: true });
        expect(await prisma.followUp.count()).toBe(1);
        expect(await prisma.entNoReach.count()).toBe(0);
        const b = await 建线索(甲, { createdAt: 建时() });
        expect(await 记(路, b, { ...记录, 勾: true, 通: true })).toMatchObject({ ok: true });
        expect(await 行们()).toMatchObject([{ projectId: b.id, deferred: true, saidAt: 天("11:30") }]);
      });
      it("开关关着、别人代记：附了通话记录也不问", async () => {
        const a = await 起();
        const 记录 = { 记录: true, 凭据: "图片" as const, 勾: false };
        expect(await 记(路, a, { ...记录, 谁: 老板 })).toMatchObject({ ok: true });
        await 开(false);
        expect(await 记(路, a, { ...记录, content: "又打了一次还是没有人接听" })).toMatchObject({ ok: true });
      });
      it("上级代记勾了：照普通沟通存，不多给时间", async () => {
        const a = await 起();
        expect(await 记(路, a, { 谁: 老板 })).toMatchObject({ ok: true, 没顺延: 不是负责人话 });
        expect(await prisma.followUp.count()).toBe(1);
        expect(await prisma.entNoReach.count()).toBe(0);
      });
      it("过了线索阶段、首次跟进已经停表：照普通沟通存", async () => {
        const a = await 起();
        await 记(路, a, { 勾: false, content: "电话聊了报价和交期安排" });
        expect(await 记(路, a)).toMatchObject({ ok: true, 没顺延: 没在计时话 });
        const b = await 建线索(甲, { createdAt: 建时(), phase: "订单", node: "交付" });
        const r = await 记(路, b);
        if (r.ok) expect(r.没顺延).toBe(过了线索话);
        expect(await prisma.entNoReach.count()).toBe(0);
      });
      it("开关关着：勾了也不认", async () => {
        const a = await 起();
        await 开(false);
        const r = await 记(路, a);
        expect(r).toMatchObject({ ok: true });
        expect(r.没顺延).toBeUndefined();
        expect(await prisma.entNoReach.count()).toBe(0);
        expect((await 日志())[0]).not.toContain("没联系上");
      });
      it("连点两下、两个标签同时存：只算一次，到点时刻不变", async () => {
        const a = await 起();
        const rs = await Promise.all([记(路, a), 记(路, a, { content: "另一个窗口里写的没接通记录" })]);
        expect(rs.map((r) => [r.ok, r.没顺延, r.多给到])).toEqual([[true, undefined, 天("12:00").toISOString()], [true, undefined, 天("12:00").toISOString()]]);
        expect((await 行们()).filter((x) => x.deferred)).toMatchObject([{ callbackAt: 天("11:30") }]);
      });
      it("界面摆不摆（项目沟通须知用）：开关开着的现负责人在计时才给，带次数；别人、开关关着不给", async () => {
        const a = await 起();
        expect(await 读没联系上(甲.id, a.id)).toEqual({ 上限: 1, 已用: 0, 到: 天("12:00").toISOString() });
        expect(await 读没联系上(老板.id, a.id)).toBeNull();
        await 记(路, a);
        expect((await 读没联系上(甲.id, a.id))?.已用).toBe(1);
        await 开(false);
        expect(await 读没联系上(甲.id, a.id)).toBeNull();
      });
      it("短句「没人接」附截图：存得进、顺延、不算有效；1 个字、纯数字照旧拦", async () => {
        const a = await 起();
        // 「无效」标记只记启用以后写的
        for (const k of [二期起键, 整词起键, 首条起键]) await setSetting(k, new Date(0).toISOString());
        invalidateSettingsCache();
        for (const 字 of ["嗯", "12345"]) expect(await 记(路, a, { 凭据: "图片", content: 字 }), 字).toMatchObject({ ok: false });
        expect(await prisma.followUp.count()).toBe(0);
        const r = await 记(路, a, { 凭据: "图片", content: "没人接" });
        expect(r).toMatchObject({ ok: true });
        expect(r.没顺延).toBeUndefined();
        expect((await 行们()).map((x) => x.deferred)).toEqual([true]);
        expect((await prisma.entFollowUpInvalid.findMany()).map((x) => x.reason)).toEqual(["太短"]);
        // 存后把字补够：照现在的规矩重判
        const f = await prisma.followUp.findFirstOrThrow();
        mocks.user = { ...甲, role: "SALES" };
        const 改 = (await saveFollowUp({ id: f.id, customerId: a.customerId, contactId: f.contactId ?? undefined, title: f.title, status: f.status, type: "PHONE", content: "打了三次电话都没有人接，晚点换个时间再打", occurredAt: 墙钟() })) as { ok: boolean; error?: string };
        expect(改.error).toBeUndefined();
        expect(await prisma.entFollowUpInvalid.count()).toBe(0);
      });
      it("短句「没人接」什么都没附：存得进，照规矩说明没顺延", async () => {
        const a = await 起();
        expect(await 记(路, a, { 凭据: null, content: "没人接" })).toMatchObject({ ok: true, 没顺延: 没凭据话 });
      });
      it("短句「没人接」不放过的：没勾、开关关着、别人代记、已经停表", async () => {
        const a = await 起();
        const 短 = { 凭据: "图片" as const, content: "没人接" };
        expect(await 记(路, a, { ...短, 勾: false })).toMatchObject({ ok: false });
        expect(await 记(路, a, { ...短, 谁: 老板 })).toMatchObject({ ok: false });
        await 开(false);
        expect(await 记(路, a, 短)).toMatchObject({ ok: false });
        await 开(true);
        expect(await prisma.followUp.count()).toBe(0);
        expect(await 记(路, a, { 勾: false, 凭据: null, content: "电话聊了报价和交期安排" })).toMatchObject({ ok: true });
        expect(await 记(路, a, 短)).toMatchObject({ ok: false });
        expect(await prisma.followUp.count()).toBe(1);
      });
      it("短句交 AI 看意思开着：勾了没联系上的不送；没勾的照送", async () => {
        const a = await 起();
        await setSetting(规则.短句AI看意思.key, true);
        for (const k of [短句起键, 二期起键, 整词起键, 首条起键]) await setSetting(k, new Date(0).toISOString());
        invalidateSettingsCache();
        const 排: string[] = [];
        设AI复核调度((id) => { 排.push(id); });
        假AI.开 = true;
        try {
          const r = await 记(路, a, { 凭据: "图片", content: "没人接" });
          expect(r).toMatchObject({ ok: true });
          expect(r).not.toHaveProperty("AI复核中");
          expect(排).toEqual([]);
          const f = await prisma.followUp.findFirstOrThrow();
          const 判官 = vi.fn();
          expect((await AI复核并重判(f.id, { 判官: 判官 as never, 短句送AI: true })).结果).toBe("不用复核");
          expect(判官).not.toHaveBeenCalled();
          const b = await 建线索(甲, { createdAt: 建时() });
          expect(await 记(路, b, { 凭据: "图片", content: "寄了样", 勾: false })).toMatchObject({ ok: true });
          expect(排).toHaveLength(1);
        } finally { 假AI.开 = false; 设AI复核调度(null as never); }
      });
      it("短句附录音：首次跟进这 90 分钟里不算有效沟通", async () => {
        const a = await 起();
        expect(await 记(路, a, { content: "没人接" })).toMatchObject({ ok: true });
        const { followUpId } = (await 行们())[0];
        await prisma.attachment.create({ data: { followUpId, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
        expect(await 超时转扫一遍(天("11:50", 3))).toMatchObject({ 停: 0 });
      });
      it("切换视图看别人：照现有规矩不能存", async () => {
        const a = await 起();
        vi.useRealTimers();
        罐.开 = true;
        罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(老板.id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
        mocks.user = { ...老板, role: "OWNER" };
        expect(await 开始视图(甲.id)).toEqual({ ok: true });
        忘掉企业版范围();
        钟("10:05");
        const r = await 记(路, a);
        expect(r.ok).toBe(false);
        expect(r.error).toContain("切换视图");
        expect(await prisma.followUp.count()).toBe(0);
        expect(await prisma.entNoReach.count()).toBe(0);
      });
    });
  }

  // 写给人看的钟点（说明、回执、提醒、首页倒计时）都等于实际收走那一刻
  describe("钟点等于实际收走那一刻", () => {
    const 停表开 = async (设: { 夜间?: boolean; 周末?: boolean }, 总开关 = true) => {
      await 写能力开关("receive-calendar", true);
      invalidateSettingsCache();
      if (总开关) await 设停表开关(true, 天("09:00", -6));
      await 存停表设置(甲.id, 设, 天("09:00", -5));
      await 开(true);
    };
    const 补录音 = async () => {
      const f = (await 行们()).at(-1)!.followUpId;
      await prisma.attachment.create({ data: { followUpId: f, name: "通话.m4a", mime: "audio/mp4", size: 1, sha256: "x", userId: 甲.id } });
    };
    const 提醒们 = async () => (await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } })).map((n) => n.body);
    const 倒计时 = async (a: 线索, 时刻: Date) => {
      vi.setSystemTime(时刻);
      const 首页 = (await 我超时未跟进们([甲.id])).get(甲.id)?.find((x) => x.id === a.id);
      return { 首页: 首页?.转走于, 时限: (await 超时时限们([{ id: a.id, 接手于: new Date(0) }], 时刻)).get(a.id)?.截止 };
    };
    /** 分来 5 分钟时勾；之后每次提醒都写同一个钟点，到那一刻才收走 */
    async function 走到收回(n: number, 分于: string, 勾于: string, 提醒于: readonly (readonly [string, number])[], 收: readonly [string, number]) {
      const 收于 = 天(...收);
      钟(勾于, n);
      const a = await 建线索(甲, { createdAt: 天(分于, n) });
      expect((await 读没联系上(甲.id, a.id))?.到, "说明").toBe(收于.toISOString());
      expect((await 记("项目页", a)).多给到, "回执").toBe(收于.toISOString());
      await 补录音();
      for (const [t, d] of 提醒于) {
        const 刻 = 天(t, d);
        vi.setSystemTime(刻);
        expect(await 超时转扫一遍(刻), t).toMatchObject({ 提醒: 1, 转出: 0 });
        expect((await 提醒们()).at(-1), `${t} 提醒`).toContain(`${收[0]} 记录一条有效沟通`);
        expect(await 倒计时(a, 刻), `${t} 倒计时`).toEqual({ 首页: 收于, 时限: 收于 });
      }
      expect(await 超时转扫一遍(new Date(收于.getTime() - 60_000))).toMatchObject({ 提醒: 0, 转出: 0 });
      expect(await 超时转扫一遍(收于)).toMatchObject({ 转出: 1 });
    }
    it("开着周末接收，周六勾：四处都写周六 12:00，到 12:00 收走", async () => {
      await 停表开({ 周末: true });
      await 走到收回(1, "10:00", "10:05", [["10:30", 1], ["11:00", 1], ["11:30", 1]], ["12:00", 1]);
    });
    it("开着夜间接收，21:50 提醒：四处都写当晚 22:20，到 22:20 收走", async () => {
      await 停表开({ 夜间: true });
      await 走到收回(0, "20:20", "20:25", [["20:50", 0], ["21:20", 0], ["21:50", 0]], ["22:20", 0]);
    });
    it("停表总开关关着：存了周末接收也照旧，周六勾写到周一 10:30", async () => {
      await 停表开({ 周末: true }, false);
      await 走到收回(1, "10:00", "10:05", [["09:00", 3], ["09:30", 3], ["10:00", 3]], ["10:30", 3]);
    });
    for (const 停表 of [false, true]) {
      it(`收回时刻已过、一直没转成再勾（停表总开关${停表 ? "开" : "关"}）：从现在起算，不写过去的钟点`, async () => {
        await 停表开({}, 停表);
        钟("10:05");
        const a = await 建线索(甲, { createdAt: 建时() });
        for (const t of ["10:30", "11:00"]) await 超时转扫一遍(天(t));
        钟("12:10");
        const 收于 = 天("12:40");
        expect((await 读没联系上(甲.id, a.id))?.到).toBe(收于.toISOString());
        expect((await 记("项目页", a)).多给到).toBe(收于.toISOString());
        await 补录音();
        expect((await 行们())[0].callbackAt).toEqual(天("11:30")); // 存的仍是本来的收回时刻
        expect(await 倒计时(a, 天("12:10"))).toEqual({ 首页: 收于, 时限: 收于 });
        expect(await 超时转扫一遍(天("12:10"))).toMatchObject({ 提醒: 1, 转出: 0 });
        expect((await 提醒们()).at(-1)).toContain("12:40 记录一条有效沟通");
        expect(await 倒计时(a, 天("12:20"))).toEqual({ 首页: 收于, 时限: 收于 });
        expect(await 超时转扫一遍(天("12:39"))).toMatchObject({ 转出: 0 });
        expect(await 超时转扫一遍(收于)).toMatchObject({ 转出: 1 });
      });
    }
    it("收回时刻已过、早上 08:10 勾：08:30 才提醒，写 09:00", async () => {
      await 开(true);
      钟("10:05", -1);
      const a = await 建线索(甲, { createdAt: 天("10:00", -1) });
      for (const t of ["10:30", "11:00"]) await 超时转扫一遍(天(t, -1));
      钟("08:10");
      const 收于 = 天("09:00");
      expect((await 记("项目页", a)).多给到).toBe(收于.toISOString());
      await 补录音();
      expect(await 倒计时(a, 天("08:10"))).toEqual({ 首页: 收于, 时限: 收于 });
      expect(await 超时转扫一遍(天("08:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
      expect(await 超时转扫一遍(收于)).toMatchObject({ 转出: 1 });
    });
    it("5 分钟内重存、那次提醒已经发过：回执按那次提醒算，不从现在起算", async () => {
      await 开(true);
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时() });
      for (const t of ["10:30", "11:00"]) await 超时转扫一遍(天(t));
      钟("11:28");
      await 记("项目页", a);
      expect(await 超时转扫一遍(天("11:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
      钟("11:32");
      expect((await 记("项目页", a, { content: "又打了一次还是没有人接听" })).多给到).toBe(天("12:00").toISOString());
      await 补录音();
      expect(await 超时转扫一遍(天("12:00"))).toMatchObject({ 转出: 1 });
    });
    it("勾了以后关接收一小时再打开，首页倒计时等于实际收走", async () => {
      await 停表开({});
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时() });
      const 没 = await 建线索(甲, { createdAt: 建时() });
      await 记("项目页", a); await 补录音();
      vi.setSystemTime(天("10:10")); await 存停表设置(甲.id, { 接收: false }, 天("10:10"));
      vi.setSystemTime(天("11:10")); await 存停表设置(甲.id, { 接收: true }, 天("11:10"));
      vi.setSystemTime(天("11:12"));
      const 首 = await 起链截止们([a.id, 没.id], 天("11:12"));
      let 实: string | null = null, 没实: string | null = null;
      for (let m = 13; m < 150 && !(实 && 没实); m++) {
        const t = new Date(天("11:00").getTime() + m * 60_000); vi.setSystemTime(t); await 超时转扫一遍(t);
        const 主 = async (id: string) => (await prisma.project.findUnique({ where: { id } }))!.ownerId !== 甲.id;
        if (!实 && await 主(a.id)) 实 = t.toISOString();
        if (!没实 && await 主(没.id)) 没实 = t.toISOString();
      }
      expect({ 勾: 首.get(a.id)?.toISOString(), 没勾: 首.get(没.id)?.toISOString() }).toEqual({ 勾: 实, 没勾: 没实 });
    });
    it("关开接收以后发的头两次提醒，写的时刻等于实际收走", async () => {
      await 停表开({});
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时() });
      await 记("项目页", a); await 补录音();
      vi.setSystemTime(天("10:10")); await 存停表设置(甲.id, { 接收: false }, 天("10:10"));
      vi.setSystemTime(天("11:10")); await 存停表设置(甲.id, { 接收: true }, 天("11:10"));
      let 实 = "";
      for (let m = 12; m < 170 && !实; m++) {
        const t = new Date(天("11:00").getTime() + m * 60_000); vi.setSystemTime(t); await 超时转扫一遍(t);
        if ((await prisma.project.findUnique({ where: { id: a.id } }))!.ownerId !== 甲.id) 实 = new Date(t.getTime() + 8 * 3600_000).toISOString().slice(11, 16);
      }
      const 文 = (await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } })).map((n) => `${new Date(n.createdAt.getTime() + 8 * 3600_000).toISOString().slice(11, 16)} 发，写 ${n.body.match(/(?:最晚|请在) ([^记前]*)/)?.[1]?.trim()}`);
      expect({ 实, 文 }).toEqual({ 实, 文: 文.map((x) => x.replace(/\d\d:\d\d$/, 实)) });
    });
    it("约了回复时间的：关开接收以后发的提醒，写的时刻也等于实际收走", async () => {
      await 停表开({});
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时(), replyEndAt: 天("10:30") });
      await 记("项目页", a); await 补录音();
      vi.setSystemTime(天("10:10")); await 存停表设置(甲.id, { 接收: false }, 天("10:10"));
      vi.setSystemTime(天("11:10")); await 存停表设置(甲.id, { 接收: true }, 天("11:10"));
      let 实 = "";
      for (let m = 12; m < 170 && !实; m++) {
        const t = new Date(天("11:00").getTime() + m * 60_000); vi.setSystemTime(t); await 超时转扫一遍(t);
        if ((await prisma.project.findUnique({ where: { id: a.id } }))!.ownerId !== 甲.id) 实 = new Date(t.getTime() + 8 * 3600_000).toISOString().slice(11, 16);
      }
      const 文 = (await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } })).map((n) => `${new Date(n.createdAt.getTime() + 8 * 3600_000).toISOString().slice(11, 16)} 发，写 ${n.body.match(/(?:最晚|请在) ([^记前]*)/)?.[1]?.trim()}`);
      expect({ 实, 文 }).toEqual({ 实, 文: 文.map((x) => x.replace(/\d\d:\d\d$/, 实)) });
    });
    it("第一次提醒以后才关开接收：首页、倒计时、实际收走三处同一刻（T-1815）", async () => {
      await 停表开({});
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时() });
      await 记("项目页", a); await 补录音();
      for (let m = 6; m <= 35; m++) { const t = new Date(天("10:00").getTime() + m * 60_000); vi.setSystemTime(t); await 超时转扫一遍(t); }
      vi.setSystemTime(天("10:36")); await 存停表设置(甲.id, { 接收: false }, 天("10:36"));
      vi.setSystemTime(天("11:36")); await 存停表设置(甲.id, { 接收: true }, 天("11:36"));
      const 看 = 天("11:38"); vi.setSystemTime(看); await 超时转扫一遍(看);
      const 首页 = (await 我超时未跟进们([甲.id])).get(甲.id)?.[0]?.转走于?.toISOString();
      const 倒计时 = (await 超时时限们([{ id: a.id, 接手于: 建时() }], 看)).get(a.id)?.截止?.toISOString();
      let 实: string | null = null;
      for (let m = 1; m < 150 && !实; m++) {
        const t = new Date(看.getTime() + m * 60_000); vi.setSystemTime(t); await 超时转扫一遍(t);
        if ((await prisma.project.findUnique({ where: { id: a.id } }))!.ownerId !== 甲.id) 实 = t.toISOString();
      }
      expect(实).not.toBeNull();
      expect({ 首页, 倒计时 }).toEqual({ 首页: 实, 倒计时: 实 });
    });
    it("关了接收、钟停着：说明和回执都不写钟点，恢复接收后照样多给半小时", async () => {
      await 停表开({});
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时() });
      await 存停表设置(甲.id, { 接收: false }, 天("10:20"));
      钟("10:25");
      expect(await 读没联系上(甲.id, a.id)).toMatchObject({ 到: null });
      expect(await 记("项目页", a)).toMatchObject({ ok: true, 多给到: null });
      expect((await 日志())[0]).toContain("（没联系上，多给半小时）");
      await 补录音();
      expect(await 倒计时(a, 天("11:35"))).toEqual({ 首页: undefined, 时限: null });
      expect(await 超时转扫一遍(天("12:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    });
    it("上一步照旧钟走完、此刻关了接收：提醒不写钟点，句子照样通顺", async () => {
      await 停表开({}, false);
      钟("10:05");
      const a = await 建线索(甲, { createdAt: 建时() });
      await 记("项目页", a);
      await 补录音();
      await 超时转扫一遍(天("10:30"));
      await 设停表开关(true, 天("10:45")); // 第一次提醒早于打开：这一步仍按旧钟
      await 存停表设置(甲.id, { 接收: false }, 天("10:50"));
      expect(await 超时转扫一遍(天("11:00"))).toMatchObject({ 提醒: 1, 转出: 0 });
      const 文 = (await 提醒们()).at(-1)!;
      expect(文).toContain("请尽快记录一条有效沟通，恢复计时后还没记，这条线索会自动收回、分给其他成员");
      expect(文).not.toMatch(/最晚|null|Invalid/);
    });
  });
});

describe("向导只记到现有项目：没接通", () => {
  afterEach(() => { vi.useRealTimers(); });
  it.each([["项目不要求下一步时间", false], ["项目要求下一步时间", true]] as const)("%s：存得上，旧页面带来的再联系时间不用", async (_, 要) => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(京(`${距基准(0)} 10:05`));
    await setSetting(规则.没联系上顺延.key, true);
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: 要 } });
    invalidateSettingsCache();
    const a = await 建线索(甲, { createdAt: 京(`${距基准(0)} 10:00`) });
    mocks.user = { ...甲, role: "SALES" };
    const 回 = 京(`${距基准(3)} 10:00`);
    const r = await 记到现有项目(randomUUID(), a.id, { type: "PHONE", method: "", content: "打了三次电话都没接通", occurredAt: `${距基准(0)} 10:05`, 下一步: "再联系客户", 下一步时间: 要 ? `${距基准(3)} 10:00` : "" } as never,
      { 录音通话: true, 通话记录: true }, a.customerId, undefined, undefined, { 没联系上: true, 再联系时间: 回.toISOString() });
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.entNoReach.findMany()).toMatchObject([{ projectId: a.id, deferred: true, callbackAt: 京(`${距基准(0)} 11:30`) }]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).nextStepText).toBe("再联系客户");
  });
});
