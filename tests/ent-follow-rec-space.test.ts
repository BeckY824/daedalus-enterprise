/**
 * 沟通录音单 2d（T-0519）：沟通录音的空间上限（跟保留天数走）、到上限或磁盘不够不让新录、和点评的 5GB 分开算、80% 给系统管理员一条铃铛。
 * 用拷出来的一份库、单连接；用量、磁盘、时钟都是注入的。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-follow-rec-space-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: null as Record<string, unknown> | null }));
const 模型 = vi.hoisted(() => ({ 值: {} as unknown, 提示: [] as string[] }));
const 假头 = vi.hoisted(() => () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), chatJSON: async (提示: string) => { 模型.提示.push(提示); return 模型.值; } }));
vi.mock("@/lib/enterprise/asr/channel", async (原) => ({ ...(await 原<object>()), 选通道: async () => ({}) }));
vi.mock("@/lib/enterprise/asr/ffmpeg", async (原) => ({ ...(await 原<object>()), ffmpeg自检: async () => ({ ok: true, 版本: "假" }) }));
vi.mock("@/lib/enterprise/feishu-push", () => ({ 推通知们: async () => {} }));

const 盘 = vi.hoisted(() => ({ 总: 0, 每条: new Map<string, number>(), 剩: 0 as number | null }));
vi.mock("@/lib/enterprise/coach-rec-store", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/coach-rec-store")>();
  return { ...真, 磁盘剩字节: async () => 盘.剩, 目录字节: async (d: string) => (d === 真.录音根() ? 盘.总 : 盘.每条.get(path.basename(d)) ?? 0) };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { resetAiQuota } from "@/lib/ai-quota";
import { 录音点评开关键, 开始录音, 接着录, 收一片, 读存储情况, 忘掉存储情况 } from "@/lib/enterprise/coach-rec-db";
import { 存储满了话 } from "@/lib/enterprise/coach-rec";
import { 沟通录音开关键 } from "@/lib/enterprise/follow-rec";
import { 沟通音频保留天键 } from "@/lib/enterprise/follow-rec-keep";
import { 贴纪要整理 } from "@/lib/enterprise/follow-rec-paste";
import { 清理一轮 } from "@/lib/enterprise/coach-rec-housekeep";
import { 录音根, 录音目录 } from "@/lib/enterprise/coach-rec-store";

const 天 = 86_400_000;
const 定钟 = 20_000 * 天;
const MB = 1024 ** 2, GB = 1024 ** 3;
const 老板 = { id: "fs_boss", name: "老板", email: "b@x.com", role: "SALES" };
const 甲 = { id: "fs_a", name: "甲", email: "a@x.com", role: "SALES" };
let 项目 = "";

async function 设(key: string, value: string) {
  await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache();
}
/** 建一条录音，占这么多字节（只记在注入的用量里，目录里真放一个小文件） */
async function 一条(purpose: "点评" | "沟通", 字节: number, x: Record<string, unknown> = {}) {
  const r = await raw.entCoachRecording.create({ data: { projectId: 项目, authorId: 甲.id, sourceKind: "网页录", status: "待确认", purpose, format: "webm", segCount: 1, chunks: 1, endedAt: new Date(定钟), ...x } });
  const 件 = path.join(录音目录(r), "asr.m4a");
  fs.mkdirSync(path.dirname(件), { recursive: true });
  fs.writeFileSync(件, "音");
  盘.每条.set(r.id, 字节);
  盘.总 += 字节;
  忘掉存储情况();
  return { id: r.id, 件 };
}
function 改用量(id: string, 字节: number) {
  盘.总 += 字节 - (盘.每条.get(id) ?? 0);
  盘.每条.set(id, 字节);
  忘掉存储情况();
}
const 录 = (用途: "点评" | "沟通", x: Record<string, unknown> = {}) => 开始录音(用途 === "点评" ? 老板 : 甲, { 用途, projectId: 项目, sourceKind: "网页录", ...x }); // 点评只有上级能录
const 传 = (bytes: number) => 录("沟通", { sourceKind: "上传", fileName: "会.m4a", bytes });
const 铃 = () => raw.entNotice.findMany({ where: { kind: "录音" }, select: { userId: true, title: true, body: true } });

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; process.env.CRM_DATA_DIR = 临时.dir; delete process.env.DESKTOP_LOCAL; });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(定钟);
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  for (const t of ["EntCoachRecording", "EntNotice", "AuditLog", "FollowUp", "ProjectMember", "Project", "Setting", "EntMember", "Customer", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  for (const u of [老板, 甲]) await raw.user.create({ data: { ...u, password: "x", active: true } });
  await raw.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 甲.id, bizRole: "sales", line: "外贸" }] });
  const c = await raw.customer.create({ data: { name: "编造客户", phone: "13800001111", salesOwnerId: 甲.id, bizLine: "外贸" } });
  项目 = (await raw.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  fs.rmSync(录音根(), { recursive: true, force: true });
  await 设(录音点评开关键, "true");
  await 设(沟通录音开关键, "true");
  盘.总 = 0; 盘.每条.clear(); 盘.剩 = 50 * GB;
  忘掉存储情况(); 忘掉企业版范围(); resetAiQuota();
  模型.值 = { 可总结: true, 谈了什么: "展厅八十平", 客户要什么: "先看案例", 客户的顾虑: "", 我方答应了什么: "明天发案例", 下一步: null };
  登录.user = 甲;
});
afterAll(async () => { vi.useRealTimers(); delete process.env.CRM_ENTERPRISE; delete process.env.CRM_DATA_DIR; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("上限跟保留天数走", () => {
  it("没设 = 7 天 1GB；180 天 15GB；中间按比例；短于 7 天、设置值坏了都是 1GB", async () => {
    const 上限 = async () => (await 读存储情况()).沟通上限;
    expect(await 上限()).toBe(GB);
    for (const [v, 应] of [["7", GB], ["1", GB], ["180", 15 * GB], ["\"坏\"", GB]] as const) {
      await 设(沟通音频保留天键, v);
      expect(await 上限(), v).toBe(应);
    }
    await 设(沟通音频保留天键, "93"); // 7 和 180 中间差半天
    expect((await 上限()) / GB).toBeCloseTo(1 + (86 / 173) * 14, 5);
  });
});

describe("不让新录", () => {
  it("沟通满 1GB：开始录、传文件、接着录都拦，说上限和找谁；点评照常；文件一个不删；贴纪要能用", async () => {
    const 旧 = await 一条("沟通", GB);
    const 待补 = await 一条("沟通", 0, { status: "待提交" });
    for (const r of [await 录("沟通"), await 传(MB), await 接着录(甲, 待补.id, "tok_resume_0001")]) {
      expect(r).toMatchObject({ ok: false, 状态: 409 });
      if (!r.ok) { expect(r.error).toContain("上限 1GB"); expect(r.error).toContain("系统管理员"); expect(r.error).not.toContain("磁盘"); }
    }
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id: 待补.id } })).status).toBe("待提交");
    expect((await 录("点评")).ok).toBe(true);
    await 清理一轮({ 现在: 定钟 });
    expect(fs.existsSync(旧.件) && fs.existsSync(待补.件)).toBe(true);
    expect((await 贴纪要整理(甲, { projectId: 项目, 文: "客户说展厅要做八十平，预算十五万，担心工期赶不上开学，希望先看两个学校的案例，我方答应明天把案例发过去，下周再约一次。".repeat(2) })).ok).toBe(true);
  });

  it("磁盘剩 5.9GB：沟通开始、接着录都拦，说磁盘；点评不受影响；刚好 6GB、读不出都不拦", async () => {
    const 待补 = await 一条("沟通", MB, { status: "待提交" });
    盘.剩 = 5.9 * GB; 忘掉存储情况();
    for (const r of [await 录("沟通"), await 接着录(甲, 待补.id, "tok_resume_0002")]) {
      expect(r).toMatchObject({ ok: false, 状态: 409 });
      if (!r.ok) { expect(r.error).toContain("磁盘"); expect(r.error).toContain("系统管理员"); expect(r.error).not.toContain("上限"); }
    }
    expect((await 录("点评")).ok).toBe(true);
    盘.剩 = 6 * GB; 忘掉存储情况();
    expect((await 录("沟通")).ok).toBe(true);
    盘.剩 = null; 忘掉存储情况();
    expect((await 接着录(甲, 待补.id, "tok_resume_0002")).ok).toBe(true);
  });

  it("传文件把报的大小、别人还没传完的都先算进去", async () => {
    await 一条("沟通", GB - 250 * MB);
    expect((await 传(150 * MB)).ok).toBe(true);
    const r = await 传(150 * MB);
    expect(r).toMatchObject({ ok: false, 状态: 409 });
    if (!r.ok) expect(r.error).toContain("100MB");
    expect((await 传(50 * MB)).ok).toBe(true);
  });

  it("正在录的不掐断：录着录着到了上限、磁盘剩 5GB，片照收、同号重试照回", async () => {
    const 开 = await 录("沟通", { 令牌: "tok_running_0001" });
    if (!开.ok) throw new Error(开.error);
    await 一条("沟通", 2 * GB);
    盘.剩 = 5 * GB; 忘掉存储情况();
    const 片 = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Array(60).fill(0)]);
    const 收 = await 收一片(甲, 开.录音.id, 1, 0, new Blob([片]).stream(), 片.length, "tok_running_0001");
    expect(收.ok, JSON.stringify(收)).toBe(true);
    expect((await 录("沟通", { 令牌: "tok_running_0001" })).ok).toBe(true);
  });
});

describe("点评的 5GB 扣掉沟通", () => {
  it("沟通占 10GB、点评占 4.9GB：点评不算满；点评自己过 5GB 才满，沟通照录", async () => {
    await 设(沟通音频保留天键, "180");
    await 一条("沟通", 10 * GB);
    const 点评 = await 一条("点评", 4.9 * GB);
    expect(await 读存储情况()).toMatchObject({ 满了: false, 沟通用了: 10 * GB });
    expect((await 录("点评")).ok).toBe(true);
    改用量(点评.id, 5.1 * GB);
    expect(await 录("点评")).toMatchObject({ ok: false, error: 存储满了话 });
    expect((await 录("沟通")).ok).toBe(true);
  });
});

describe("80% 铃铛", () => {
  it("到 80% 只给系统管理员一条；再查不重复；降下去再涨回来才有第二条", async () => {
    const r = await 一条("沟通", 0.79 * GB);
    await 清理一轮({ 现在: 定钟 });
    expect(await 铃()).toHaveLength(0);
    改用量(r.id, 0.81 * GB);
    await 清理一轮({ 现在: 定钟 });
    改用量(r.id, 0.95 * GB);
    await 清理一轮({ 现在: 定钟 + 天 });
    const 一 = await 铃();
    expect(一.map((x) => x.userId)).toEqual([老板.id]);
    expect(一[0].title).toContain("80%");
    改用量(r.id, 0.5 * GB);
    await 清理一轮({ 现在: 定钟 + 天 });
    expect(await 铃()).toHaveLength(1);
    改用量(r.id, 0.85 * GB);
    await 清理一轮({ 现在: 定钟 + 天 });
    await 清理一轮({ 现在: 定钟 + 天 });
    expect(await 铃()).toHaveLength(2);
  });

  it("几处同时算到只有一条；开始录的时候算到也提醒，不用等下一轮清理", async () => {
    await 一条("沟通", 0.9 * GB);
    await Promise.all([录("沟通"), 录("沟通"), 清理一轮({ 现在: 定钟 }), 清理一轮({ 现在: 定钟 })]);
    expect(await 铃()).toHaveLength(1);
  });

  it("点评占得多不算沟通的", async () => {
    await 一条("点评", 4 * GB);
    await 清理一轮({ 现在: 定钟 });
    expect(await 铃()).toHaveLength(0);
  });
});
