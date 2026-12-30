/**
 * 录音点评 PR6（11-22）：清理一轮（lib/enterprise/recording/rec-housekeep.ts）+ 停用、进公海、进回收站、删主题连带 + 容量闸。
 * 钉的是：
 *   - 开关关着什么都不动
 *   - 没发出的草稿：满 6 天提醒一次（remindedAt 记上、不顶 updatedAt、再跑不重发），满 7 天自动删（放弃、删文件、记 audioPurgedAt、通知录的人、留痕记「系统」）
 *     上传中按最后一次动（updatedAt）算，别的按进这个状态的时刻（endedAt）算
 *   - 没发出的：项目在公海里 / 进了回收站 / 不在了 → 自动删 + 通知；录的人停用 → 自动删、不通知；已发出的不动
 *   - 进公海（进公海关主题）、进回收站（放弃没发出的录音）事务里当场放弃；停用成员（停用成员录音）当场删文件；删主题连带删录音文件
 *   - 音频 180 天到期删文件、转写和要点留着
 *   - 兜底：转写成了的只留规整件；拼好的录音剩下的片目录删；没主的目录满 1 天删、刚建的不删、_asrtest 不动
 *   - 这个月转写超过 200 小时：系统管理员铃铛提醒一次
 *   - 容量闸：磁盘剩 <3GB 开始录音、接着录 409「请联系系统管理员」；剩 <1GB 片也不收；设置概况带存储
 *   - 「整理好了」通知写「7 天后自动删除」；草稿给界面带到期于
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-rec-hk-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: null as Record<string, unknown> | null }));
const 盘 = vi.hoisted(() => ({ 剩: null as number | null, 用: null as number | null }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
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
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
const 钩 = vi.hoisted(() => ({ 后: null as null | (() => Promise<void>) }));
vi.mock("@/lib/enterprise/recording/rec-store", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/recording/rec-store")>();
  return { ...真, 拼段: async (...a: Parameters<typeof 真.拼段>) => { const r = await 真.拼段(...a); await 钩.后?.(); return r; }, 磁盘剩字节: async () => 盘.剩, 目录字节: async (d: string) => 盘.用 ?? 真.目录字节(d) };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音进度, 录音点评开关键, 停用成员录音, 忘掉存储情况, 我的录音草稿, 没发出的录音数, 传完 as 传完库, 存录音草稿 } from "@/lib/enterprise/recording/rec-db";
import { 删主题的录音文件 } from "@/lib/enterprise/recording/rec-read";
import { 清理一轮 } from "@/lib/enterprise/recording/rec-housekeep";
import { 还原收着的录音 } from "@/lib/enterprise/recording/rec-restore";
import { 录音根, 录音目录 } from "@/lib/enterprise/recording/rec-store";
import { 放弃没发出的录音, 进公海关主题 } from "@/lib/project/pool-owner";
import { 录音整理好了通知 } from "@/lib/enterprise/notice-sources";
import { 超时录音收起通知 } from "@/lib/enterprise/recording/rec-notice";
import { 读转写设置 } from "@/lib/enterprise/recording/rec-asr-settings";
import { POST as 开始 } from "@/app/api/coach-rec/start/route";
import { PUT as 传片 } from "@/app/api/coach-rec/[id]/chunk/[seg]/[seq]/route";
import { POST as 接着录 } from "@/app/api/coach-rec/[id]/resume/route";
import { POST as 丢这段 } from "@/app/api/coach-rec/[id]/drop/route";
import { POST as 传完 } from "@/app/api/coach-rec/[id]/finish/route";
import { GET as 看状态 } from "@/app/api/coach-rec/[id]/status/route";
import { 建片队列 } from "@/components/CoachRecorder/uploader";
import { 建内存片存储, 按录音分组, 清死暂存, 清到期暂存 } from "@/components/CoachRecorder/chunk-store";
import { 查服务端状态, 开机清暂存 } from "@/components/CoachRecorder/stash-sweep";
import { 页面停用清理 } from "@/lib/enterprise/recording/rec-keep-old";
import { businessDayjs } from "@/lib/business-clock";

const 人 = { 老板: "hk_boss", 甲: "hk_a", 教练: "hk_coach" } as const;
const 天 = 24 * 60 * 60 * 1000;
/** T-0871 几条用的注入时刻：任意一个过去的整天，不跟真实今天走 */
const 定钟 = 20_000 * 天;
/** 接口里读的「现在」也拨到注入时刻（只换 Date，定时器照走）；每条用例后还原 */
const 拨钟 = (t: number) => { vi.useFakeTimers({ toFake: ["Date"], now: t }); };
afterEach(() => { vi.useRealTimers(); });
let 项目: string;
let 客户: string;

/**
 * 清库：CI 分片里 prisma/test.db 可能已经被同片别的用例写过（渠道、商机、合同……挂着人和客户），本机单跑是干净的（#426 CI 外键错）。
 * 引用了 User / Customer 的表（按库里的外键现查，不靠手写名单）先清掉；清的时候关外键检查（单连接，PRAGMA 在这条连接上生效），清完再开
 */
async function 清库() {
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  try {
    const 表们 = (await raw.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%' AND sql NOT LIKE 'CREATE VIRTUAL%'`)).map((x) => x.name);
    const 挂着的 = new Set<string>();
    for (const t of 表们) {
      const 键们 = await raw.$queryRawUnsafe<{ table: string }[]>(`SELECT "table" FROM pragma_foreign_key_list('${t.replace(/'/g, "''")}')`);
      if (键们.some((k) => k.table === "User" || k.table === "Customer")) 挂着的.add(t);
    }
    for (const t of ["EntCoachRecording", "EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "ProjectMember", "Project", "Setting", "EntMember", "EntDept", "FollowUpProject", ...挂着的, "Customer", "User"]) {
      if (表们.includes(t)) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
    }
  } finally {
    await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  }
}

async function 建() {
  await 清库();
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 名 === "教练" ? "ADMIN" : "SALES", active: true } });
  await raw.entMember.createMany({ data: [{ userId: 人.老板, bizRole: "director" }, { userId: 人.甲, bizRole: "sales" }, { userId: 人.教练, bizRole: "coach" }] });
  客户 = (await raw.customer.create({ data: { name: "甲的客户", phone: "13800001111", salesOwnerId: 人.甲 } })).id;
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } })).id;
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  fs.rmSync(录音根(), { recursive: true, force: true });
  盘.剩 = null;
  盘.用 = null;
  忘掉存储情况();
  invalidateSettingsCache();
  忘掉企业版范围();
}
async function 开关(开: boolean) {
  await raw.setting.upsert({ where: { key: 录音点评开关键 }, update: { value: JSON.stringify(开) }, create: { key: 录音点评开关键, value: JSON.stringify(开) } });
  invalidateSettingsCache();
}
const 当 = (id: string) => { 登录.user = { id, name: id, email: `${id}@x.com`, role: id === 人.教练 ? "ADMIN" : "SALES", title: "", avatar: null }; 忘掉企业版范围(); };

/** 直接建一条录音行 + 目录里放文件（文件名 → 内容） */
async function 一条(x: { status: string; deletedAt?: Date | null; projectId?: string; authorId?: string; endedAt?: Date | null; updatedAt?: Date; remindedAt?: Date; createdAt?: Date; transcript?: string | null; audioPath?: string | null; topicId?: string | null; 文件?: Record<string, string> }) {
  const r = await raw.entCoachRecording.create({
    data: {
      projectId: x.projectId ?? 项目, authorId: x.authorId ?? 人.教练, status: x.status, sourceKind: "网页录", format: "m4a", segCount: 1,
      deletedAt: x.deletedAt ?? null, endedAt: x.endedAt ?? null, transcript: x.transcript ?? null, topicId: x.topicId ?? null, ...(x.createdAt ? { createdAt: x.createdAt, startedAt: x.createdAt } : {}),
    },
  });
  const dir = 录音目录(r);
  fs.mkdirSync(dir, { recursive: true });
  for (const [名, 内容] of Object.entries(x.文件 ?? { "seg-01.m4a": "原始" })) {
    if (名.endsWith("/")) fs.mkdirSync(path.join(dir, 名), { recursive: true });
    else fs.writeFileSync(path.join(dir, 名), 内容);
  }
  const audioPath = x.audioPath === undefined ? path.relative(录音根(), path.join(dir, "seg-01.m4a")) : x.audioPath && path.relative(录音根(), path.join(dir, x.audioPath));
  // updatedAt 是 @updatedAt：改它要走裸 SQL
  await raw.entCoachRecording.update({ where: { id: r.id }, data: { audioPath, remindedAt: x.remindedAt ?? null } });
  if (x.updatedAt) await raw.$executeRawUnsafe(`UPDATE "EntCoachRecording" SET "updatedAt" = ? WHERE "id" = ?`, x.updatedAt.getTime(), r.id);
  return { id: r.id, dir };
}
const 行 = (id: string) => raw.entCoachRecording.findUniqueOrThrow({ where: { id } });
const 通知们 = (userId?: string) => raw.entNotice.findMany({ where: userId ? { userId } : {}, orderBy: { createdAt: "asc" } });

beforeAll(() => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
});
beforeEach(async () => { await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  delete process.env.CRM_DATA_DIR;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("清理一轮", () => {
  it("开关关着：什么都不动", async () => {
    const 现在 = Date.now();
    const { id, dir } = await 一条({ status: "待确认", endedAt: new Date(现在 - 10 * 天) });
    expect(await 清理一轮({ 现在 })).toMatchObject({ 到期: 0, 提醒: 0 });
    expect((await 行(id)).status).toBe("待确认");
    expect(fs.existsSync(dir)).toBe(true);
  });

  it("[P-教练-33] 草稿：满 6 天提醒一次（不顶 updatedAt、不重发），满 7 天自动删、删文件、通知、留痕记「系统」；上传中按最后一次动算", async () => {
    await 开关(true);
    const 现在 = Date.now();
    const 提 = await 一条({ status: "待确认", endedAt: new Date(现在 - 6 * 天 - 60_000) });
    const 删 = await 一条({ status: "待提交", endedAt: new Date(现在 - 7 * 天 - 60_000), remindedAt: new Date(现在 - 天 - 30_000) });
    const 新 = await 一条({ status: "整理失败", endedAt: new Date(现在 - 2 * 天) });
    const 传 = await 一条({ status: "上传中", updatedAt: new Date(现在 - 8 * 天), remindedAt: new Date(现在 - 2 * 天), 文件: { "seg-01/": "", "seg-01/0000.part": "片" } });
    const 前 = (await 行(提.id)).updatedAt.getTime();
    const 果 = await 清理一轮({ 现在 });
    expect(果).toMatchObject({ 提醒: 1, 到期: 2, 删文件: 2 });
    const 提行 = await 行(提.id);
    expect(提行.status).toBe("待确认");
    expect(提行.remindedAt?.getTime()).toBe(现在);
    expect(提行.updatedAt.getTime()).toBe(前);
    for (const x of [删, 传]) {
      const r = await 行(x.id);
      expect(r).toMatchObject({ status: "已放弃" });
      expect(r.deletedAt).not.toBeNull();
      expect(r.audioPurgedAt).not.toBeNull();
      expect(fs.existsSync(x.dir)).toBe(false);
    }
    expect((await 行(新.id)).status).toBe("整理失败");
    const 们 = await 通知们(人.教练);
    expect(们.map((n) => n.title)).toEqual([
      "你在项目「甲的项目」的录音点评草稿明天到期",
      "你在项目「甲的项目」的录音点评已自动删除",
      "你在项目「甲的项目」的录音点评已自动删除",
    ]);
    expect(们[0].body).toContain("放满 7 天自动删除");
    expect(们[0].link).toBe(`/projects/${项目}?crec=${提.id}`);
    expect(们[1].body).toContain("没发出的草稿放满 7 天，已自动删除");
    const 痕 = await raw.auditLog.findMany({ where: { entity: "EntCoachRecording", action: "delete", entityId: { not: "cleanup" } } }); // 清理每轮另有一条只带条数的（T-0889）
    expect(痕.map((a) => a.userName)).toEqual(["系统", "系统"]);
    // 再跑一轮：不重复提醒、不重复通知
    expect(await 清理一轮({ 现在: 现在 + 60_000 })).toMatchObject({ 提醒: 0, 到期: 0, 删文件: 0 });
    expect(await 通知们(人.教练)).toHaveLength(3);
  });

  it("[P-教练-33] T-0871：没提醒过的不直接删——先提醒（通知写再留一天的时刻），满一天才删；差 1 毫秒不删", async () => {
    await 开关(true);
    const 现在 = 定钟;
    const x = await 一条({ status: "待提交", endedAt: new Date(现在 - 9 * 天) }); // 服务停过几天：早过了 7 天，一次没提醒
    expect(await 清理一轮({ 现在 })).toMatchObject({ 提醒: 1, 到期: 0 });
    expect(fs.existsSync(x.dir)).toBe(true);
    const 到期于 = (await 我的录音草稿({ id: 人.教练 }, 项目)).find((d) => d.id === x.id)?.到期于;
    expect(到期于).toBe(new Date(现在 + 天).toISOString());
    expect((await 通知们(人.教练))[0].body).toContain(businessDayjs(现在 + 天).format("M 月 D 日 HH:mm"));
    expect(await 清理一轮({ 现在: 现在 + 天 - 1 })).toMatchObject({ 提醒: 0, 到期: 0 });
    expect(await 清理一轮({ 现在: 现在 + 天 })).toMatchObject({ 提醒: 0, 到期: 1, 删文件: 1 });
    expect(fs.existsSync(x.dir)).toBe(false);
  });

  it("T-0871：在途行（提醒过、之后起点推后、remindedAt 没清）——新的第 6 天再提醒一次、只一次，第 7 天才删", async () => {
    await 开关(true);
    const 起 = 定钟;
    for (const [status, 时刻] of [["待提交", { endedAt: new Date(起) }], ["上传中", { updatedAt: new Date(起) }]] as const) {
      const x = await 一条({ status, ...时刻, remindedAt: new Date(起 - 60_000) }); // 旧提醒早于新起点
      expect(await 清理一轮({ 现在: 起 + 6 * 天 - 1 })).toMatchObject({ 提醒: 0, 到期: 0 });
      expect(await 清理一轮({ 现在: 起 + 6 * 天 })).toMatchObject({ 提醒: 1, 到期: 0 });
      expect(await 清理一轮({ 现在: 起 + 6 * 天 + 60_000 })).toMatchObject({ 提醒: 0, 到期: 0 });
      expect(await 清理一轮({ 现在: 起 + 7 * 天 - 1 })).toMatchObject({ 提醒: 0, 到期: 0 });
      expect(await 清理一轮({ 现在: 起 + 7 * 天 })).toMatchObject({ 提醒: 0, 到期: 1 });
      expect(fs.existsSync(x.dir)).toBe(false);
    }
  });

  it("T-0871：提醒过 → 接着录 → 丢掉这段回到待提交：旧提醒清掉，新的第 6 天再提醒", async () => {
    await 开关(true);
    const 起 = 定钟;
    const x = await 一条({ status: "待提交", endedAt: new Date(起 - 6 * 天) });
    expect(await 清理一轮({ 现在: 起 })).toMatchObject({ 提醒: 1 });
    当(人.教练);
    const 发 = (f: typeof 接着录) => f(new Request("http://x/", { method: "POST", body: "{}" }), { params: Promise.resolve({ id: x.id }) });
    expect((await 发(接着录)).status).toBe(200);
    expect(await 行(x.id)).toMatchObject({ status: "上传中", remindedAt: null });
    expect((await 发(丢这段)).status).toBe(200);
    const r = await 行(x.id);
    expect(r).toMatchObject({ status: "待提交", remindedAt: null });
    const 新起 = r.endedAt!.getTime();
    expect(await 清理一轮({ 现在: 新起 + 6 * 天 - 1 })).toMatchObject({ 提醒: 0, 到期: 0 });
    expect(await 清理一轮({ 现在: 新起 + 6 * 天 })).toMatchObject({ 提醒: 1, 到期: 0 });
    expect(await 清理一轮({ 现在: 新起 + 7 * 天 })).toMatchObject({ 提醒: 0, 到期: 1 });
  });

  it("[P-教练-33] 没发出的：项目在公海 / 进了回收站 → 自动删 + 通知；录的人停用 → 删、不通知；已发出不动", async () => {
    await 开关(true);
    const 公海项目 = (await raw.project.create({ data: { name: "公海项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证", pooledAt: new Date() } })).id;
    const 回收项目 = (await raw.project.create({ data: { name: "回收项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证", deletedAt: new Date() } })).id;
    const a = await 一条({ status: "转写中", projectId: 公海项目 });
    const b = await 一条({ status: "待确认", projectId: 回收项目, endedAt: new Date() });
    const c = await 一条({ status: "已发出", projectId: 公海项目, transcript: "x" });
    const d = await 一条({ status: "待提交", authorId: 人.甲, endedAt: new Date() });
    await raw.user.update({ where: { id: 人.甲 }, data: { active: false } });
    expect(await 清理一轮()).toMatchObject({ 项目没了: 2, 停用: 1, 删文件: 0 });
    expect(await 清理一轮({ 现在: Date.now() + 天 + 1000 })).toMatchObject({ 删文件: 3 });
    for (const x of [a, b, d]) expect((await 行(x.id)).status).toBe("已放弃");
    expect((await 行(c.id)).status).toBe("已发出");
    expect(fs.existsSync(c.dir)).toBe(true);
    const 们 = await 通知们();
    expect(们.map((n) => [n.userId, n.title])).toEqual([
      [人.教练, "你在项目「公海项目」的录音点评已自动删除"],
      [人.教练, "你在项目「回收项目」的录音点评已自动删除"],
    ]);
    expect(们[0].body).toContain("项目进了公海或被删除");
  });

  it("音频 180 天到期：删文件、记 audioPurgedAt，转写和要点留着", async () => {
    await 开关(true);
    const 现在 = Date.now();
    const 老 = await 一条({ status: "已发出", transcript: "转写", createdAt: new Date(现在 - 181 * 天), audioPath: "asr.m4a", 文件: { "asr.m4a": "规整" } });
    const 新 = await 一条({ status: "已发出", transcript: "转写", createdAt: new Date(现在 - 100 * 天), audioPath: "asr.m4a", 文件: { "asr.m4a": "规整" } });
    expect(await 清理一轮({ 现在 })).toMatchObject({ 音频到期: 1 });
    const r = await 行(老.id);
    expect(r.audioPurgedAt).not.toBeNull();
    expect(r.transcript).toBe("转写");
    expect(r.status).toBe("已发出");
    expect(fs.existsSync(老.dir)).toBe(false);
    expect(fs.existsSync(新.dir)).toBe(true);
  });

  it("兜底：转写成了的只留规整件；拼好的剩下的片目录（1 小时前的）删、刚写的不动；没主的目录满 1 天删、刚建的不删、_asrtest 不动", async () => {
    await 开关(true);
    const 成 = await 一条({ status: "待确认", endedAt: new Date(), transcript: "转写", audioPath: "asr.m4a", 文件: { "asr.m4a": "规整", "seg-01.m4a": "原", "seg-02.m4a": "原", "seg-03/": "", "seg-03/0000.part": "片", "asr-concat.txt": "x" } });
    const 规整件不在 = await 一条({ status: "待确认", endedAt: new Date(), transcript: "转写", audioPath: "asr.m4a", 文件: { "seg-01.m4a": "原" } });
    const 拼好 = await 一条({ status: "待提交", endedAt: new Date(), 文件: { "seg-01.m4a": "原", "seg-02/": "", "seg-02/0000.part": "片", "seg-03/": "", "seg-03/0000.part": "片" } });
    const 两小时前 = new Date(Date.now() - 2 * 60 * 60 * 1000);
    fs.utimesSync(path.join(拼好.dir, "seg-02"), 两小时前, 两小时前); // seg-03 刚写：可能是用户正在补的一段，不动
    const 老主 = path.join(录音根(), "202601", "zzzzzzzzzzzzzzzzzzzzzz01");
    const 新主 = path.join(录音根(), "202601", "zzzzzzzzzzzzzzzzzzzzzz02");
    const 样例 = path.join(录音根(), "_asrtest");
    for (const d of [老主, 新主, 样例]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "a.m4a"), "x"); }
    const 两天前 = new Date(Date.now() - 2 * 天);
    fs.utimesSync(老主, 两天前, 两天前);
    const 果 = await 清理一轮();
    expect(果.没主目录).toBe(1);
    expect(fs.readdirSync(成.dir).sort()).toEqual(["asr.m4a"]);
    expect(fs.readdirSync(规整件不在.dir).sort()).toEqual(["seg-01.m4a"]); // 规整件不在：原始段不能删
    expect(fs.readdirSync(拼好.dir).sort()).toEqual(["seg-01.m4a", "seg-03"]);
    expect(fs.existsSync(老主)).toBe(false);
    expect(fs.existsSync(新主)).toBe(true);
    expect(fs.existsSync(样例)).toBe(true);
  });

  it("这个月转写超过 200 小时：系统管理员铃铛提醒一次", async () => {
    await 开关(true);
    for (const 秒 of [100 * 3600, 90 * 3600]) await raw.auditLog.create({ data: { userId: 人.教练, userName: "教练", action: "ai_use", entity: "Ai", entityId: "asr", summary: "录音转写", detail: JSON.stringify({ 秒 }) } });
    expect((await 清理一轮()).超量提醒).toBe(false);
    await raw.auditLog.create({ data: { userId: 人.教练, userName: "教练", action: "ai_use", entity: "Ai", entityId: "asr", summary: "录音转写", detail: JSON.stringify({ 秒: 11 * 3600 }) } });
    expect((await 清理一轮()).超量提醒).toBe(true);
    await 清理一轮();
    const 们 = await 通知们();
    expect(们.map((n) => [n.userId, n.title])).toEqual([[人.老板, "这个月录音转写已经 201 小时，超过 200 小时"]]);
  });
});

describe("停用清理设置 enterprise.coachRec.keepOld（T-1150）", () => {
  const 键 = "enterprise.coachRec.keepOld";
  const 设 = async (v: string | null) => {
    await raw.setting.deleteMany({ where: { key: 键 } });
    if (v !== null) await raw.setting.create({ data: { key: 键, value: v } });
    invalidateSettingsCache();
  };
  const 旧内容 = () => 一条({ status: "已放弃", deletedAt: new Date(定钟 - 8 * 天), createdAt: new Date(定钟 - 8 * 天), transcript: "转写", audioPath: null });
  const 清过 = async (id: string) => { await raw.entCoachRecording.update({ where: { id }, data: { audioPurgedAt: new Date(定钟 - 7 * 天) } }); };

  it("没设 / 设成别的：照旧提醒、照旧清没存成的内容", async () => {
    await 开关(true);
    for (const v of [null, "0"]) {
      await 设(v);
      const 草 = await 一条({ status: "待确认", endedAt: new Date(定钟 - 6 * 天) });
      const 旧 = await 旧内容();
      await 清过(旧.id);
      expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 提醒: 1, 清内容: 1 });
      expect((await 行(草.id)).remindedAt?.getTime()).toBe(定钟);
      expect((await 行(旧.id)).transcript).toBeNull();
      await raw.entCoachRecording.delete({ where: { id: 草.id } });
    }
  });

  it("设 1：不提醒、不删草稿、不清内容、不写操作日志；已标删的文件照删", async () => {
    await 开关(true);
    await 设("1");
    const 该提醒 = await 一条({ status: "待确认", endedAt: new Date(定钟 - 6 * 天) });
    const 该删 = await 一条({ status: "待提交", endedAt: new Date(定钟 - 8 * 天), remindedAt: new Date(定钟 - 2 * 天) });
    const 旧 = await 旧内容();
    await 清过(旧.id);
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 提醒: 0, 到期: 0, 清内容: 0, 删文件: 0 });
    expect((await 行(该提醒.id)).status).toBe("待确认");
    expect((await 行(该删.id)).status).toBe("待提交");
    expect((await 行(旧.id)).transcript).toBe("转写");
    expect(await 通知们()).toHaveLength(0);
    expect(await raw.auditLog.count()).toBe(0);

    const 标删 = await 一条({ status: "已放弃", deletedAt: new Date(定钟) });
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 删文件: 1, 清内容: 0 });
    expect((await 行(标删.id)).audioPurgedAt).not.toBeNull();
  });

  it("改回以后：下一轮先提醒（铃铛重新出现），满一天才删——停用前提醒过的也一样", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待确认", endedAt: new Date(定钟 - 6 * 天) });
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 提醒: 1 });
    await 设("1");
    expect(await 清理一轮({ 现在: 定钟 + 3600e3 })).toMatchObject({ 提醒: 0, 到期: 0 });
    expect(await 通知们()).toHaveLength(0);
    await 设(null);
    const 回 = 定钟 + 5 * 天;
    expect(await 清理一轮({ 现在: 回 })).toMatchObject({ 提醒: 1, 到期: 0 });
    expect(await 通知们(人.教练)).toHaveLength(1);
    expect(await 清理一轮({ 现在: 回 + 天 - 1 })).toMatchObject({ 到期: 0 });
    expect((await 行(草.id)).status).toBe("待确认");
    expect(await 清理一轮({ 现在: 回 + 天 })).toMatchObject({ 到期: 1 });
  });
});

describe("停用清理时声音不删（T-1150 返修）", () => {
  const 键 = "enterprise.coachRec.keepOld";
  const 设 = async (v: string | null) => {
    await raw.setting.deleteMany({ where: { key: 键 } });
    if (v !== null) await raw.setting.create({ data: { key: 键, value: v } });
    invalidateSettingsCache();
  };
  const 旧时刻 = (p: string) => fs.utimesSync(p, new Date(定钟 - 2 * 天), new Date(定钟 - 2 * 天));

  it("点评满 180 天：没发出的草稿声音留着，已发出的照删", async () => {
    await 开关(true);
    await 设("1");
    const 老 = new Date(定钟 - 181 * 天);
    const 草们 = [];
    for (const status of ["上传中", "待提交", "待确认", "整理失败", "整理中"]) 草们.push(await 一条({ status, createdAt: 老, endedAt: 老 }));
    const 发 = await 一条({ status: "已发出", createdAt: 老, endedAt: 老 });
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 音频到期: 1 });
    for (const x of 草们) {
      expect((await 行(x.id)).audioPurgedAt).toBeNull();
      expect(fs.existsSync(x.dir)).toBe(true);
    }
    expect(fs.existsSync(发.dir)).toBe(false);
  });

  it("项目没了、录的人停用收起的：文件不删、还收着；本人删的照删", async () => {
    await 开关(true);
    await 设("1");
    const 收 = await 一条({ status: "待提交", endedAt: new Date(定钟 - 天) });
    const 停 = await 一条({ status: "待确认", endedAt: new Date(定钟 - 天), authorId: 人.甲 });
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(定钟 - 2 * 天) } });
    await raw.user.update({ where: { id: 人.甲 }, data: { active: false } });
    const 自删 = await 一条({ status: "已放弃", deletedAt: new Date(定钟) });
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 项目没了: 1, 停用: 1, 删文件: 1 });
    expect(await 清理一轮({ 现在: 定钟 + 3 * 天 })).toMatchObject({ 删文件: 0 });
    for (const x of [收, 停]) {
      expect((await 行(x.id)).heldStatus).not.toBeNull();
      expect((await 行(x.id)).audioPurgedAt).toBeNull();
      expect(fs.existsSync(x.dir)).toBe(true);
    }
    expect(fs.existsSync(自删.dir)).toBe(false);
  });

  it("兜底：没发出的片目录、原始段不删，没主的目录不删", async () => {
    await 开关(true);
    await 设("1");
    const 草 = await 一条({ status: "待确认", endedAt: new Date(定钟 - 天), transcript: "转写", audioPath: "asr.m4a", 文件: { "asr.m4a": "规整", "seg-01.m4a": "原始", "seg-02/": "" } });
    旧时刻(path.join(草.dir, "seg-02"));
    const 没主 = path.join(path.dirname(草.dir), "c".repeat(25));
    fs.mkdirSync(没主);
    旧时刻(没主);
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 兜底: 0, 没主目录: 0 });
    expect(fs.readdirSync(草.dir).sort()).toEqual(["asr.m4a", "seg-01.m4a", "seg-02"]);
    expect(fs.existsSync(没主)).toBe(true);
  });

  it("设置值：没设和 0 照常清理；别的都不清，认不出的记一句日志", async () => {
    await 开关(true);
    const 记 = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const 草 = await 一条({ status: "待确认", endedAt: new Date(定钟 - 6 * 天) });
      for (const v of ["1", "true", "on", " 0", "1 ", ""]) {
        记.mockClear();
        await 设(v);
        expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 提醒: 0 });
        const 话 = 记.mock.calls.map((c) => String(c[0])).filter((x) => x.includes(键));
        expect(话).toHaveLength(v === "1" ? 0 : 1);
        if (v !== "1") expect(话[0]).toContain(JSON.stringify(v));
      }
      expect((await 行(草.id)).remindedAt).toBeNull();
      记.mockClear();
      await 设("0");
      expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 提醒: 1 });
      expect(记.mock.calls.filter((c) => String(c[0]).includes(键))).toHaveLength(0);
    } finally {
      记.mockRestore();
    }
  });
});

describe("当场连带", () => {
  it("自动放弃的录音文件留满 1 天：差 1 毫秒不删，目录放得再久也不当没主的删；记着原状态；满 1 天删", async () => {
    await 开关(true);
    const a = await 一条({ status: "待确认", endedAt: new Date(定钟) });
    await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目], new Date(定钟)));
    expect(await 行(a.id)).toMatchObject({ status: "已放弃", heldStatus: "待确认" });
    fs.utimesSync(a.dir, new Date(定钟 - 9 * 天), new Date(定钟 - 9 * 天));
    expect(await 清理一轮({ 现在: 定钟 + 天 - 1 })).toMatchObject({ 删文件: 0, 没主目录: 0 });
    expect(fs.existsSync(a.dir)).toBe(true);
    expect(await 清理一轮({ 现在: 定钟 + 天 })).toMatchObject({ 删文件: 1 });
    expect(fs.existsSync(a.dir)).toBe(false);
    expect((await 行(a.id)).heldStatus).toBeNull();
  });
  it("收着的上传中那条：进度接口不说「找不到」（本机暂存不清）；删掉以后才说", async () => {
    await 开关(true);
    const a = await 一条({ status: "上传中" });
    await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目], new Date(定钟)));
    当(人.教练);
    expect(await 录音进度({ id: 人.教练, role: "ADMIN" } as never, a.id)).toMatchObject({ ok: false, 状态: 409 });
    await 清理一轮({ 现在: 定钟 + 天 });
    expect(await 录音进度({ id: 人.教练, role: "ADMIN" } as never, a.id)).toMatchObject({ ok: false, 状态: 404 });
  });
  it("进公海、进回收站：事务里没发出的录音当场放弃（已发出的不动）；清理一轮接着删文件、通知", async () => {
    await 开关(true);
    const a = await 一条({ status: "待确认", endedAt: new Date() });
    const b = await 一条({ status: "已发出", transcript: "x" });
    await raw.$transaction((tx) => 进公海关主题(tx, [项目], 人.甲));
    expect((await 行(a.id)).status).toBe("已放弃");
    expect((await 行(a.id)).error).toBe("【自动删除】项目进了公海或被删除，没发出的录音已自动删除");
    expect((await 行(b.id)).status).toBe("已发出");
    const c = await 一条({ status: "整理中" });
    await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目]));
    expect((await 行(c.id)).status).toBe("已放弃");
    expect(await 清理一轮({ 现在: Date.now() + 天 + 1000 })).toMatchObject({ 删文件: 2 });
    expect(fs.existsSync(a.dir)).toBe(false);
    expect((await 通知们(人.教练)).length).toBe(2);
  });

  it("停用成员：TA 没发出的录音当场放弃、文件留 1 天再删（开关关着也删）；删主题：录音文件连带删、行留着", async () => {
    const a = await 一条({ status: "待提交", endedAt: new Date() });
    const b = await 一条({ status: "已发出", transcript: "x", topicId: "t1" });
    // 停用确认框先数（跟进 11-22：有才提一句），口径和真删的同一份
    expect(await 没发出的录音数(人.教练)).toBe(1);
    expect(await 停用成员录音(人.教练)).toBe(1);
    expect(await 没发出的录音数(人.教练)).toBe(0);
    expect((await 行(a.id)).status).toBe("已放弃");
    expect(fs.existsSync(a.dir)).toBe(true);
    expect(await 清理一轮({ 现在: Date.now() + 天 + 1000 })).toMatchObject({ 删文件: 1 });
    expect(await raw.auditLog.findMany({ where: { entity: "EntCoachRecording", entityId: a.id }, select: { userName: true, action: true, summary: true } })).toEqual([{ userName: "系统", action: "delete", summary: "录音成员停用，没发出的录音已自动删除" }]);
    expect((await 行(a.id)).audioPurgedAt).not.toBeNull();
    expect(fs.existsSync(a.dir)).toBe(false);
    expect(fs.existsSync(b.dir)).toBe(true);
    expect(await 删主题的录音文件("t1")).toBe(1);
    expect(fs.existsSync(b.dir)).toBe(false);
    const r = await 行(b.id);
    expect(r.audioPurgedAt).not.toBeNull();
    expect(r.transcript).toBe("x");
  });
});

describe("容量闸、通知、到期于", () => {
  const 请 = (url: string, init?: RequestInit) => new Request(`http://localhost${url}`, init);
  const 参 = <T extends object>(x: T) => ({ params: Promise.resolve(x) });

  it("磁盘剩不到 3GB：开始录音、接着录 409「请联系系统管理员」；剩不到 1GB 片也不收；设置概况带存储、标满了", async () => {
    await 开关(true);
    当(人.教练);
    const 开 = async () => 开始(请("/api/coach-rec/start", { method: "POST", body: JSON.stringify({ projectId: 项目, sourceKind: "网页录" }) }));
    const 正常 = await 开();
    expect(正常.status).toBe(200);
    const id = ((await 正常.json()) as { 录音: { id: string } }).录音.id;
    盘.剩 = 2 * 1024 ** 3;
    忘掉存储情况();
    const 满 = await 开();
    expect(满.status).toBe(409);
    expect(((await 满.json()) as { error: string }).error).toContain("请联系系统管理员");
    // 2GB 时片照收
    const 头 = new Uint8Array(64);
    头.set([0, 0, 0, 0x20, ...Buffer.from("ftypM4A ")], 0);
    expect((await 传片(请(`/api/coach-rec/${id}/chunk/1/0`, { method: "PUT", body: 头 as unknown as BodyInit }), 参({ id, seg: "1", seq: "0" }))).status).toBe(200);
    盘.剩 = 500 * 1024 ** 2;
    忘掉存储情况();
    const 片 = await 传片(请(`/api/coach-rec/${id}/chunk/1/1`, { method: "PUT", body: 头 as unknown as BodyInit }), 参({ id, seg: "1", seq: "1" }));
    expect(片.status).toBe(409);
    expect(((await 片.json()) as { error: string }).error).toContain("磁盘快满了");
    // 接着录也拦
    const 待 = await 一条({ status: "待提交", endedAt: new Date() });
    expect((await 接着录(请(`/api/coach-rec/${待.id}/resume`, { method: "POST" }), 参({ id: 待.id }))).status).toBe(409);
    当(人.老板);
    const 概况 = await 读转写设置({ id: 人.老板, name: "老板", role: "SALES" });
    expect(概况 && "存储" in 概况 ? 概况.存储 : null).toMatchObject({ 剩: 500 * 1024 ** 2, 满了: true });
  });

  it("录音目录超过 5GB（磁盘还宽裕）：开始录音 409；设置概况标满了；降回去以后能开始", async () => {
    await 开关(true);
    当(人.教练);
    const 开 = async () => 开始(请("/api/coach-rec/start", { method: "POST", body: JSON.stringify({ projectId: 项目, sourceKind: "网页录" }) }));
    盘.剩 = 100 * 1024 ** 3;
    盘.用 = 5 * 1024 ** 3 + 1;
    忘掉存储情况();
    const 满 = await 开();
    expect(满.status).toBe(409);
    expect(((await 满.json()) as { error: string }).error).toContain("请联系系统管理员");
    当(人.老板);
    const 概况 = await 读转写设置({ id: 人.老板, name: "老板", role: "SALES" });
    expect(概况 && "存储" in 概况 ? 概况.存储 : null).toMatchObject({ 用了: 5 * 1024 ** 3 + 1, 满了: true });
    当(人.教练);
    盘.用 = 5 * 1024 ** 3;
    忘掉存储情况();
    expect((await 开()).status).toBe(200);
  });

  it("「整理好了」通知写 7 天后自动删除；草稿给界面带到期于（待提交、待确认、整理失败）", async () => {
    await 开关(true);
    拨钟(定钟);
    const 起 = new Date(定钟 - 天); // 到期于 = 起 + 7 天，按输入推算
    const a = await 一条({ status: "待确认", endedAt: 起 });
    await 一条({ status: "转写中" });
    await 录音整理好了通知(人.教练, { id: a.id, projectId: 项目 });
    expect((await 通知们(人.教练))[0].body).toContain("没发出的草稿 7 天后自动删除");
    const 们 = await 我的录音草稿({ id: 人.教练 }, 项目);
    expect(们.find((x) => x.id === a.id)?.到期于).toBe(new Date(起.getTime() + 7 * 天).toISOString());
    expect(们.find((x) => x.status === "转写中")?.到期于).toBeUndefined();
  });
});

describe("停用清理开着时给人看的字（E-1633）", () => {
  const 停 = () => raw.setting.create({ data: { key: "enterprise.coachRec.keepOld", value: "1" } });
  it("「整理好了」通知不写几天后删", async () => {
    await 开关(true);
    await 停();
    const a = await 一条({ status: "待确认", endedAt: new Date(定钟) });
    await 录音整理好了通知(人.教练, { id: a.id, projectId: 项目 });
    const 文 = (await 通知们(人.教练))[0].body;
    expect(文).toContain("确认主题和要点");
    expect(文).not.toContain("删除");
  });
  it("草稿不带到期于", async () => {
    await 开关(true);
    await 停();
    拨钟(定钟);
    const a = await 一条({ status: "待确认", endedAt: new Date(定钟 - 天) });
    const 那条 = (await 我的录音草稿({ id: 人.教练 }, 项目)).find((d) => d.id === a.id);
    expect(那条).toBeDefined();
    expect(那条?.到期于).toBeUndefined();
  });
  it("收起通知：不写删；点过确认的那位不重复发", async () => {
    await 开关(true);
    await 停();
    const at = new Date(定钟);
    const a = await 一条({ status: "已放弃", deletedAt: at });
    await raw.entCoachRecording.update({ where: { id: a.id }, data: { heldStatus: "待确认" } });
    await 超时录音收起通知(项目, at, "退回了公海", 人.教练);
    expect(await 通知们(人.教练)).toEqual([]);
    await 超时录音收起通知(项目, at, "退回了公海", 人.甲);
    const n = (await 通知们(人.教练))[0];
    expect(n.title).toContain("录音收起来了");
    expect(`${n.title}${n.body}`).not.toContain("删");
  });
});

describe("T-0871 首审必改", () => {
  const 头 = Buffer.from("00000020667479704d34412000000000", "hex");
  const 参 = (o: object) => ({ params: Promise.resolve(o) }) as never;
  const 传 = (id: string, seg: number, seq: number) => 传片(new Request("http://x/", { method: "PUT", body: Buffer.concat([头, Buffer.alloc(100)]) }), 参({ id, seg: String(seg), seq: String(seq) }));
  const 改段数 = (id: string) => raw.$executeRawUnsafe(`UPDATE "EntCoachRecording" SET "segCount" = 0, "audioPath" = NULL WHERE "id" = ?`, id);
  const 到期提醒数 = async () => (await 通知们(人.教练)).filter((n) => n.title.includes("明天到期")).length;

  for (const 种 of ["进公海", "另一台点了保存"] as const) it(`录着时${种}：传片 409，本机没传上去的片不被任何一处清理清掉`, async () => {
    await 开关(true); 当(人.教练);
    const x = await 一条({ status: "上传中", 文件: {} });
    await 改段数(x.id);
    expect((await 传(x.id, 1, 0)).status).toBe(200);
    if (种 === "进公海") {
      await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date() } });
      await raw.$transaction((tx) => 放弃没发出的录音(tx as never, [项目]));
    } else expect((await 传完(new Request("http://x/", { method: "POST", body: "{}" }), 参({ id: x.id }))).status).toBe(200);
    const 库 = 建内存片存储();
    const q = 建片队列({ 每秒字节: 3000, 账号: 人.教练, 项目, 存储: 库, 取: ((u: string, o: RequestInit) => { const m = /chunk\/(\d+)\/(\d+)/.exec(u)!; return 传片(new Request("http://x/", { method: "PUT", body: Buffer.alloc(100, 7), headers: o.headers }), 参({ id: x.id, seg: m[1], seq: m[2] })); }) as never });
    q.给编号(x.id);
    q.放(1, 1, new Blob([Buffer.alloc(100, 7)]));
    await q.等传完(5000);
    expect(q.状态().错码).toBe(409);
    const 查 = (id: string) => 查服务端状态(id, (async () => 看状态(new Request("http://x/"), 参({ id }))) as never);
    expect(await 查(x.id)).toBe(种 === "进公海" ? "未知" : "不在上传中"); // 进公海那条还收着（T-0889）
    const 在 = new Set((await 我的录音草稿({ id: 人.教练 }, 项目)).filter((d) => d.status === "上传中").map((d) => d.id));
    const 现在 = 定钟;
    await 清死暂存({ 库, 账号: 人.教练, 组们: 按录音分组(库.全部()), 项目, 在草稿: 在, 现在, 保留毫秒: 7 * 天, 查 });
    expect(库.全部()).toHaveLength(1);
    await 清到期暂存({ 库, 账号: 人.教练, 现在: 现在 + 30 * 天, 保留毫秒: 7 * 天, 查 });
    await 清到期暂存({ 库, 账号: "别的账号", 现在: 现在 + 30 * 天, 保留毫秒: 7 * 天, 查 });
    expect(库.全部()).toHaveLength(1);
  });

  it("补段刚收过片的不删，到期往后推；清理已经先放弃了的，迟到的片回 409、不写盘", async () => {
    await 开关(true); 当(人.教练);
    const 现在 = 定钟;
    拨钟(现在);
    const 快到期 = { status: "上传中", updatedAt: new Date(现在 - 7 * 天 + 5000), remindedAt: new Date(现在 - 天 + 5000) };
    const x = await 一条(快到期);
    expect((await 传(x.id, 2, 0)).status).toBe(200);
    expect((await 传(x.id, 2, 1)).status).toBe(200);
    expect((await 清理一轮({ 现在: 现在 + 6000 })).到期).toBe(0);
    expect(await 行(x.id)).toMatchObject({ status: "上传中", segCount: 1 });
    expect((await 行(x.id)).updatedAt.getTime()).toBe(现在);
    expect(fs.readdirSync(path.join(x.dir, "seg-02")).filter((f) => !f.startsWith("."))).toHaveLength(2);
    // 对照：没再传的照旧到期删；删了以后迟到的片不收
    const y = await 一条(快到期);
    expect((await 清理一轮({ 现在: 现在 + 6000 })).到期).toBe(1);
    expect((await 传(y.id, 2, 0)).status).toBe(409);
    expect(fs.existsSync(path.join(y.dir, "seg-02"))).toBe(false);
  });

  it("通知没写进去不算提醒过：下一轮补发，满一天从真提醒到的那一轮起算，只提醒一次", async () => {
    await 开关(true);
    const x = await 一条({ status: "待提交", endedAt: new Date(定钟 - 6 * 天) });
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE INSERT ON "EntNotice" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try { expect((await 清理一轮({ 现在: 定钟 })).提醒).toBe(0); } finally { await raw.$executeRawUnsafe(`DROP TRIGGER t_no`); }
    expect((await 行(x.id)).remindedAt).toBeNull();
    const 补 = 定钟 + 5 * 3600_000;
    expect((await 清理一轮({ 现在: 补 })).提醒).toBe(1);
    expect((await 行(x.id)).remindedAt?.getTime()).toBe(补);
    await 清理一轮({ 现在: 补 + 天 - 1 });
    expect((await 行(x.id)).status).toBe("待提交");
    expect(await 到期提醒数()).toBe(1);
    await 清理一轮({ 现在: 补 + 天 });
    expect((await 行(x.id)).status).toBe("已放弃");
  });

  it("通知写进去了、remindedAt 没记上（中途停了）：下一轮只补记，不重复发；两轮同时跑也只有一条", async () => {
    await 开关(true);
    const x = await 一条({ status: "待提交", endedAt: new Date(定钟 - 6 * 天) });
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try { await 清理一轮({ 现在: 定钟 }); } finally { await raw.$executeRawUnsafe(`DROP TRIGGER t_no`); }
    expect(await 到期提醒数()).toBe(1);
    expect((await 行(x.id)).remindedAt).toBeNull();
    const 果 = await Promise.all([清理一轮({ 现在: 定钟 + 3600_000 }), 清理一轮({ 现在: 定钟 + 3600_000 })]);
    expect(果.reduce((a, r) => a + r.提醒, 0)).toBe(1);
    expect(await 到期提醒数()).toBe(1);
    expect((await 行(x.id)).remindedAt?.getTime()).toBe(定钟 + 3600_000);
  });

  it("早过 7 天还没提醒的：草稿条不给过去的删除日期；提醒过以后才有", async () => {
    await 开关(true);
    const x = await 一条({ status: "待提交", endedAt: new Date(定钟 - 20 * 天) });
    const 到期于 = async () => (await 我的录音草稿({ id: 人.教练 }, 项目)).find((d) => d.id === x.id)?.到期于;
    expect(await 到期于()).toBeUndefined();
    await 清理一轮({ 现在: 定钟 });
    expect(await 到期于()).toBe(new Date(定钟 + 天).toISOString());
  });
});

describe("录着时服务端停了：说真原因，看不到项目的不多透露", () => {
  const 参 = (o: object) => ({ params: Promise.resolve(o) }) as never;
  const 两句 = async (id: string) => {
    const 片 = await 传片(new Request("http://x/", { method: "PUT", body: Buffer.alloc(100, 7) }), 参({ id, seg: "2", seq: "0" }));
    const 完 = await 传完(new Request("http://x/", { method: "POST", body: "{}" }), 参({ id }));
    return [片.status, (await 片.json()).error, 完.status, (await 完.json()).error];
  };
  const 都是 = (码: number, 话: string) => [码, 话, 码, 话];
  const 放弃 = () => raw.$transaction((tx) => 放弃没发出的录音(tx as never, [项目]));
  it("进公海、被删、恢复过、换了负责人、看不到项目、自己放弃", async () => {
    await 开关(true); 当(人.教练);
    const 改项目 = (data: object) => raw.project.update({ where: { id: 项目 }, data });
    const x = await 一条({ status: "上传中" });
    const 自己 = await 一条({ status: "已放弃", deletedAt: new Date() });
    await 改项目({ pooledAt: new Date() }); await 放弃();
    expect(await 两句(x.id)).toEqual(都是(409, "项目进了公海"));
    expect(await 两句(自己.id)).toEqual(都是(409, "这条录音已经放弃了"));
    await 改项目({ pooledAt: null, deletedAt: new Date() });
    expect(await 两句(x.id)).toEqual(都是(409, "项目已删除"));
    // 丢了教练角色、看不到这个项目：只说没有权限
    await raw.entMember.update({ where: { userId: 人.教练 }, data: { bizRole: "sales" } }); 忘掉企业版范围();
    expect(await 两句(x.id)).toEqual(都是(409, "你没有权限再录这个项目"));
    await 改项目({ deletedAt: null });
    const y = await 一条({ status: "上传中" });
    expect(await 两句(y.id)).toEqual(都是(403, "你没有权限再录这个项目"));
    await raw.entMember.update({ where: { userId: 人.教练 }, data: { bizRole: "coach" } }); 忘掉企业版范围();
    expect(await 两句(x.id)).toEqual(都是(409, "项目进过公海或被删除过"));
    await 改项目({ ownerId: 人.教练 });
    expect(await 两句(y.id)).toEqual(都是(403, "你没有权限再录这个项目"));
  });

  it("自己要回避的公海项目（放回人是自己、或客户是自己放走的）：不告诉他进了公海 / 被删，只说没有权限", async () => {
    await 开关(true); 当(人.甲);
    const 改项目 = (data: object) => raw.project.update({ where: { id: 项目 }, data });
    const x = await 一条({ status: "上传中", authorId: 人.甲 });
    await 改项目({ ownerId: 人.老板, pooledAt: new Date() });
    expect(await 两句(x.id)).toEqual(都是(403, "项目进了公海"));
    await 改项目({ poolPrevOwnerId: 人.甲 });
    expect(await 两句(x.id)).toEqual(都是(403, "你没有权限再录这个项目"));
    await 放弃();
    expect(await 两句(x.id)).toEqual(都是(409, "你没有权限再录这个项目"));
    await 改项目({ poolPrevOwnerId: null });
    await raw.customer.update({ where: { id: 客户 }, data: { poolPrevOwnerId: 人.甲 } });
    expect(await 两句(x.id)).toEqual(都是(409, "项目进了公海"));
    await raw.customerPool.create({ data: { customerId: 客户 } });
    expect(await 两句(x.id)).toEqual(都是(409, "你没有权限再录这个项目"));
  });
});

describe("收着的录音放回去（T-0889）", () => {
  const 读 = (id: string) => raw.entCoachRecording.findUniqueOrThrow({ where: { id } });
  const 收起 = () => raw.$transaction((tx) => 放弃没发出的录音(tx, [项目], new Date(定钟)));
  const 放回 = (收于: number) => 还原收着的录音({ 项目们: async () => [{ id: 项目, 收于: new Date(收于) }] });

  it("撤回 / 恢复那条路：1 天内原状态、原因放回；项目还在公海或回收站、文件没了、人停用、超过 1 天都不放，照实说", async () => {
    await 开关(true);
    const { id: a } = await 一条({ status: "待确认", 文件: { "asr.m4a": "x" } });
    拨钟(定钟 + 天 - 1);
    const 放 = async () => { await 收起(); return 放回(定钟); };
    const 收着 = async (因: string, 话: string | undefined) => { expect(话, 因).toContain(因); expect((await 读(a)).status).toBe("已放弃"); };

    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(定钟) } });
    await 收着("项目在公海里", (await 放()).录音话);
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: null, deletedAt: new Date(定钟) } });
    await 收着("项目在回收站里", (await 放()).录音话);
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    await raw.user.update({ where: { id: 人.教练 }, data: { active: false } });
    await 收着("录音的人账号已停用", (await 放()).录音话);
    await raw.user.update({ where: { id: 人.教练 }, data: { active: true } });
    拨钟(定钟 + 天);
    await 收着("收起超过 1 天", (await 放()).录音话);
    拨钟(定钟 + 天 - 1);
    expect(await 放()).toEqual({});
    expect(await 读(a)).toMatchObject({ status: "待确认", deletedAt: null, error: null, heldStatus: null, heldError: null });

    await 收起();
    fs.rmSync(录音目录(await 读(a)), { recursive: true, force: true });
    await 收着("录音文件已经不在", (await 放()).录音话);
  });

  it("重新启用成员：因停用收起的放回；超时 / 放公海收起的不跟着回来", async () => {
    await 开关(true);
    const { id: a } = await 一条({ status: "待提交", 文件: { "seg-00.webm": "x" } });
    await 停用成员录音(人.教练);
    expect(await 还原收着的录音({ 停用人: 人.教练 })).toEqual({});
    expect(await 读(a)).toMatchObject({ status: "待提交", deletedAt: null, heldStatus: null });

    await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目]));
    expect(await 还原收着的录音({ 停用人: 人.教练 })).toEqual({});
    expect((await 读(a)).status).toBe("已放弃");
  });

  /** 正在拼合的上传：一片没拼的 webm；拼完段、写库之前插一脚 */
  const 拼合中插一脚 = async (做: () => Promise<void>) => {
    await 开关(true);
    const a = await 一条({ status: "上传中", 文件: { "x/": "" }, audioPath: null });
    await raw.entCoachRecording.update({ where: { id: a.id }, data: { segCount: 0, chunks: 1, format: "webm", sourceKind: "上传", bytes: 68 } });
    fs.mkdirSync(path.join(a.dir, "seg-01"), { recursive: true });
    fs.writeFileSync(path.join(a.dir, "seg-01", "0000.part"), Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)]));
    当(人.教练);
    钩.后 = async () => { 钩.后 = null; await 做(); };
    const r = await 传完库({ id: 人.教练, name: "教练", role: "ADMIN" } as never, a.id);
    expect(钩.后, "拼段走到了").toBeNull();
    return { id: a.id, r };
  };

  it("正在拼合时被收起：拼好的结果记在收着的行上，撤销后是「待提交」", async () => {
    拨钟(定钟);
    const { id, r } = await 拼合中插一脚(收起);
    expect(r).toMatchObject({ ok: false, error: "这条录音先收起来了" });
    expect(await 读(id)).toMatchObject({ status: "已放弃", heldStatus: "待提交", segCount: 1 });
    expect(await 放回(定钟)).toEqual({});
    const 后 = await 读(id);
    expect(后).toMatchObject({ status: "待提交", deletedAt: null, segCount: 1 });
    expect(fs.existsSync(path.join(录音根(), 后.audioPath!))).toBe(true);
  });

  it("拼到一半就被撤销放回：照常存成「待提交」", async () => {
    拨钟(定钟);
    const { id, r } = await 拼合中插一脚(async () => { await 收起(); await 放回(定钟); });
    expect(r).toMatchObject({ ok: true });
    expect(await 读(id)).toMatchObject({ status: "待提交", deletedAt: null, heldStatus: null, segCount: 1 });
  });

  it("清理补收的（删客户没在当场收）：记删除那一刻，恢复时放得回", async () => {
    await 开关(true);
    const { id } = await 一条({ status: "待确认", 文件: { "asr.m4a": "x" } });
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(定钟) } });
    await 清理一轮({ 现在: 定钟 + 60 * 60 * 1000 });
    expect(await 读(id)).toMatchObject({ status: "已放弃", deletedAt: new Date(定钟) });
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    拨钟(定钟 + 2 * 60 * 60 * 1000);
    expect(await 放回(定钟)).toEqual({});
    expect((await 读(id)).status).toBe("待确认");
  });
});

describe("停用后改回来（T-1150 第二次返修）", () => {
  const 键 = "enterprise.coachRec.keepOld";
  const 设 = async (v: string | null) => {
    await raw.setting.deleteMany({ where: { key: 键 } });
    if (v !== null) await raw.setting.create({ data: { key: 键, value: v } });
    invalidateSettingsCache();
  };
  const 时 = 3600_000;

  it("满 180 天的点评草稿：改回来第一轮只提醒，声音还在；满一天才删", async () => {
    await 开关(true);
    await 设("1");
    const 老 = new Date(定钟 - 181 * 天);
    const 草 = await 一条({ status: "待提交", createdAt: 老, endedAt: 老 });
    await 清理一轮({ 现在: 定钟 });
    await 设("0");
    expect(await 清理一轮({ 现在: 定钟 + 时 })).toMatchObject({ 提醒: 1, 到期: 0, 音频到期: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
    expect((await 行(草.id)).status).toBe("待提交");
    expect(await 清理一轮({ 现在: 定钟 + 时 + 天 })).toMatchObject({ 到期: 1 });
  });

  it("没停用过：满 180 天的点评草稿同样走草稿提醒，不当场删", async () => {
    await 开关(true);
    const 老 = new Date(定钟 - 181 * 天);
    const 草 = await 一条({ status: "待确认", createdAt: 老, endedAt: 老 });
    expect(await 清理一轮({ 现在: 定钟 })).toMatchObject({ 提醒: 1, 到期: 0, 音频到期: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
  });

  /** 停用期间项目进了回收站、收起一条，过 3 天 */
  async function 停用时收起() {
    await 开关(true);
    await 设("1");
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟 - 天) });
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(定钟) } });
    await 清理一轮({ 现在: 定钟 });
    await 清理一轮({ 现在: 定钟 + 3 * 天 });
    return 草;
  }
  const 恢复 = async (现在: number) => {
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    return 还原收着的录音({ 项目们: async () => [{ id: 项目, 收于: new Date(定钟) }] }, 现在);
  };

  it("停用期间：收起超过 1 天的照样放得回来", async () => {
    const 草 = await 停用时收起();
    expect(await 恢复(定钟 + 3 * 天)).toEqual({});
    expect(await 行(草.id)).toMatchObject({ status: "待提交", deletedAt: null, heldStatus: null });
  });

  it("改回来：从改回来那一轮起留满 1 天才删", async () => {
    const 草 = await 停用时收起();
    await 设("0");
    const 回 = 定钟 + 3 * 天 + 时;
    expect(await 清理一轮({ 现在: 回 })).toMatchObject({ 删文件: 0 });
    expect(await 清理一轮({ 现在: 回 + 天 - 1 })).toMatchObject({ 删文件: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
    expect(await 清理一轮({ 现在: 回 + 天 })).toMatchObject({ 删文件: 1 });
    expect(fs.existsSync(草.dir)).toBe(false);
  });

  it("改回来还没跑清理：当场放得回来（收起早过 1 天）", async () => {
    const 草 = await 停用时收起();
    await 设(null);
    expect(await 恢复(定钟 + 5 * 天)).toEqual({});
    expect((await 行(草.id)).status).toBe("待提交");
  });

  it("改回来过了 1 天：照旧放不回来；又停用则又放得回来，再改回来重新给足", async () => {
    const 草 = await 停用时收起();
    await 设("0");
    const 回 = 定钟 + 3 * 天 + 时;
    await 清理一轮({ 现在: 回 });
    expect((await 恢复(回 + 天)).录音话).toContain("收起超过 1 天");
    await 设("1");
    await 清理一轮({ 现在: 回 + 天 });
    await 设("0");
    const 又回 = 回 + 5 * 天;
    expect(await 清理一轮({ 现在: 又回 })).toMatchObject({ 删文件: 0 });
    expect(await 清理一轮({ 现在: 又回 + 天 - 1 })).toMatchObject({ 删文件: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
  });

  it("停用标志：本机清到期暂存不清别的账号的片；不停用照旧清", async () => {
    const 库 = 建内存片存储();
    const 存 = () => 库.存({ 账号: "别的账号", 录音: "r1", 段: 1, 片: 0, 项目: "p", 存入于: 定钟 - 30 * 天 }, new Blob(["x"]));
    const 查 = async () => "未知" as const;
    await 存();
    expect(await 开机清暂存({ 账号: 人.教练, 现在: 定钟, 保留毫秒: 7 * 天, 库, 查, 留旧: true })).toBe(0);
    expect(库.全部()).toHaveLength(1);
    expect(await 开机清暂存({ 账号: 人.教练, 现在: 定钟, 保留毫秒: 7 * 天, 库, 查 })).toBe(1);
    expect(库.全部()).toHaveLength(0);
  });

  it("页面读停用标志：没设和 0 是假，别的是真，读库出错按真", async () => {
    for (const [v, 要] of [[null, false], ["0", false], ["1", true], ["on", true], ["", true]] as const) {
      await 设(v);
      expect(await 页面停用清理()).toBe(要);
    }
    const 刺 = vi.spyOn(raw.setting, "findUnique").mockRejectedValue(new Error("读不出"));
    try { expect(await 页面停用清理()).toBe(true); } finally { 刺.mockRestore(); }
  });
});

describe("放回、重回草稿时旧的到期提醒收掉（T-0889）", () => {
  const 键 = "enterprise.coachRec.keepOld", 时 = 3600_000;
  const 设 = async (v: string) => { await raw.setting.upsert({ where: { key: 键 }, update: { value: v }, create: { key: 键, value: v } }); };
  const 收起 = async (t: number) => { await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(t) } }); await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目], new Date(t))); };
  const 恢复 = async (收于: number, 现在: number) => {
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    return 还原收着的录音({ 项目们: async () => [{ id: 项目, 收于: new Date(收于) }] }, 现在);
  };
  const 到期提醒 = async (id: string) => (await 通知们()).filter((n) => n.dedupeKey?.startsWith(`coach-rec-expire-soon:${id}:`));
  /** 第 0 天的待提交草稿，第 6 天发过提醒 */
  const 提醒过的 = async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    expect(await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 })).toMatchObject({ 提醒: 1 });
    return { ...草, 旧通知: (await 到期提醒(草.id))[0].id };
  };
  /** 这一轮只重新提醒、不删；新通知不是旧那条；再满一天才删 */
  const 重新提醒再删 = async (草: { id: string; dir: string; 旧通知: string }, 现在: number) => {
    expect(await 清理一轮({ 现在 })).toMatchObject({ 到期: 0, 提醒: 1 });
    expect(fs.existsSync(草.dir)).toBe(true);
    const 新 = await 到期提醒(草.id);
    expect(新).toHaveLength(1);
    expect(新[0].id).not.toBe(草.旧通知);
    expect(await 清理一轮({ 现在: 现在 + 天 - 时 })).toMatchObject({ 到期: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
    expect(await 清理一轮({ 现在: 现在 + 天 })).toMatchObject({ 到期: 1 });
  };

  it("提醒过又收起、停用很久、改回 0 后恢复：下一轮不当场删，重新提醒", async () => {
    const 草 = await 提醒过的();
    await 收起(定钟 + 6 * 天 + 2 * 时);
    await 设("1");
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 3 * 时 });
    await 清理一轮({ 现在: 定钟 + 30 * 天 });
    await 设("0");
    const 回 = 定钟 + 30 * 天 + 时;
    await 清理一轮({ 现在: 回 });
    expect(await 恢复(定钟 + 6 * 天 + 2 * 时, 回 + 时)).toEqual({});
    expect(await 行(草.id)).toMatchObject({ status: "待提交", remindedAt: null });
    expect(await 到期提醒(草.id)).toHaveLength(0);
    await 重新提醒再删(草, 回 + 2 * 时);
  });

  it("没停用：提醒过又收起、23 小时后恢复，过了原来说的钟点也不删，重新提醒", async () => {
    const 草 = await 提醒过的();
    await 收起(定钟 + 6 * 天 + 3 * 时);
    expect(await 恢复(定钟 + 6 * 天 + 3 * 时, 定钟 + 7 * 天 + 2 * 时)).toEqual({});
    await 重新提醒再删(草, 定钟 + 7 * 天 + 2 * 时 + 60_000);
  });

  for (const [名, 建触发] of [
    ["清 remindedAt 失败", `BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording"`],
    ["删通知失败", `BEFORE DELETE ON "EntNotice"`],
  ] as const) it(`${名}：不算放回，录音还收着、旧提醒原样`, async () => {
    const 草 = await 提醒过的();
    const 收于 = 定钟 + 6 * 天 + 3 * 时;
    await 收起(收于);
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no ${建触发} BEGIN SELECT RAISE(ABORT, 'x'); END`);
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await 恢复(收于, 收于 + 时)).录音话).toContain("出错");
    } finally { 静.mockRestore(); await raw.$executeRawUnsafe(`DROP TRIGGER t_no`); }
    expect(await 行(草.id)).toMatchObject({ status: "已放弃", heldStatus: "待提交", deletedAt: new Date(收于) });
    expect((await 行(草.id)).remindedAt).not.toBeNull();
    expect((await 到期提醒(草.id)).map((n) => n.id)).toEqual([草.旧通知]);
    expect(fs.existsSync(草.dir)).toBe(true);
  });

  it("停用期间点评开关关着：旧提醒一样收掉，改回、开回来以后重新提醒", async () => {
    const 草 = await 提醒过的();
    await 开关(false);
    await 设("1");
    await 清理一轮({ 现在: 定钟 + 30 * 天 });
    await 设("0");
    await 开关(true);
    await 重新提醒再删(草, 定钟 + 30 * 天 + 时);
  });

  it("没停用、只是点评开关关了很久：关着时收掉旧提醒，开回来重新提醒，不当场删", async () => {
    const 草 = await 提醒过的();
    await 开关(false);
    await 清理一轮({ 现在: 定钟 + 30 * 天 });
    expect(fs.existsSync(草.dir)).toBe(true);
    expect(await 行(草.id)).toMatchObject({ status: "待提交", remindedAt: null });
    await 开关(true);
    await 重新提醒再删(草, 定钟 + 30 * 天 + 时);
  });

  it("沟通录音关着、停在转写里的改成整理失败：旧提醒收掉，重新发一条", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await raw.entCoachRecording.update({ where: { id: 草.id }, data: { purpose: "沟通" } });
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 });
    const 旧通知 = (await 到期提醒(草.id))[0].id;
    await raw.$executeRawUnsafe(`UPDATE "EntCoachRecording" SET "status" = '转写中', "updatedAt" = ${定钟 + 6 * 天 + 2 * 时} WHERE "id" = '${草.id}'`);
    await 重新提醒再删({ ...草, 旧通知 }, 定钟 + 8 * 天);
  });
});

describe("提醒没记上、放回出错（T-0889 二次返修）", () => {
  const 键 = "enterprise.coachRec.keepOld", 时 = 3600_000;
  const 设 = async (v: string) => { await raw.setting.upsert({ where: { key: 键 }, update: { value: v }, create: { key: 键, value: v } }); };
  const 提醒于 = (id: string, t: number) => raw.$executeRawUnsafe(`UPDATE "EntCoachRecording" SET "remindedAt" = ${t} WHERE "id" = '${id}'`);
  const 恢复 = async (收于: number, 现在: number) => {
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    return 还原收着的录音({ 项目们: async () => [{ id: 项目, 收于: new Date(收于) }] }, 现在);
  };
  const 收起 = async (t: number) => { await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(t) } }); await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目], new Date(t))); };

  const 到期提醒 = async (id: string) => (await 通知们()).filter((n) => n.dedupeKey?.startsWith(`coach-rec-expire-soon:${id}:`));


  for (const 式 of ["点评开关关", "keepOld"]) it(`I 通知发出了但 remindedAt 没记上，随后 ${式} 很久再开回：要有新提醒`, async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 });
    await raw.$executeRawUnsafe(`DROP TRIGGER t_no`);
    const 旧 = await 到期提醒(草.id);
    expect(旧).toHaveLength(1);
    if (式 === "keepOld") await 设("1"); else await 开关(false);
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 2 * 时 });
    await 清理一轮({ 现在: 定钟 + 30 * 天 });
    if (式 === "keepOld") await 设("0"); else await 开关(true);
    await 清理一轮({ 现在: 定钟 + 30 * 天 + 时 });
    const 新 = await 到期提醒(草.id);
    await 清理一轮({ 现在: 定钟 + 31 * 天 + 时 });
    expect({ 发了新的: 新.length === 1 && 新[0].id !== 旧[0].id, 声音在: fs.existsSync(草.dir) }).toEqual({ 发了新的: true, 声音在: false });
  });

  it("J 两条一起放回、第一条临时失败：第二条要放回；第一条之后能不能补救", async () => {
    await 开关(true);
    const 甲 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    const 乙 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 收起(定钟 + 时);
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" WHEN OLD.id = '${甲.id}' BEGIN SELECT RAISE(ABORT, 'x'); END`);
    const 话 = await 恢复(定钟 + 时, 定钟 + 2 * 时);
    await raw.$executeRawUnsafe(`DROP TRIGGER t_no`);
    const 失败后 = { 甲: (await 行(甲.id)).status, 乙: (await 行(乙.id)).status };
    // 操作的人再删一次、再恢复一次
    await 收起(定钟 + 3 * 时);
    await 恢复(定钟 + 3 * 时, 定钟 + 4 * 时);
    await 清理一轮({ 现在: 定钟 + 天 + 2 * 时 });
    expect(话.录音话).toContain("有 1 条录音因系统出错这次没放回来");
    expect((await 行(甲.id)).status).toBe("待提交");
    expect({ 乙: 失败后.乙, 声音: [fs.existsSync(甲.dir), fs.existsSync(乙.dir)] }).toEqual({ 乙: "待提交", 声音: [true, true] });
  });

  it("通知已在、remindedAt 空着：下一轮从补记那一刻起满一天才删", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 });
    await raw.$executeRawUnsafe(`DROP TRIGGER t_no`);
    const 旧 = await 到期提醒(草.id);
    const 补 = 定钟 + 9 * 天;
    expect(await 清理一轮({ 现在: 补 })).toMatchObject({ 提醒: 1, 到期: 0 });
    expect((await 到期提醒(草.id)).map((n) => n.id)).toEqual(旧.map((n) => n.id));
    expect(await 清理一轮({ 现在: 补 + 天 - 时 })).toMatchObject({ 到期: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
    expect(await 清理一轮({ 现在: 补 + 天 + 时 })).toMatchObject({ 到期: 1 });
  });

  it("停用期间收提醒一直写不进：改回后不按旧提醒当场删", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 });
    await 设("1");
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    await 清理一轮({ 现在: 定钟 + 30 * 天 });
    await raw.$executeRawUnsafe(`DROP TRIGGER t_no`);
    await 设("0");
    expect(await 清理一轮({ 现在: 定钟 + 30 * 天 + 时 })).toMatchObject({ 到期: 0 });
    expect(await 清理一轮({ 现在: 定钟 + 30 * 天 + 2 * 时 })).toMatchObject({ 提醒: 1, 到期: 0 });
    expect(fs.existsSync(草.dir)).toBe(true);
  });

  it("放回一直失败：自动再试期间不删，满 7 天照删、记号清掉", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 收起(定钟 + 时);
    await raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    await 恢复(定钟 + 时, 定钟 + 2 * 时);
    await 清理一轮({ 现在: 定钟 + 6 * 天 });
    expect(fs.existsSync(草.dir)).toBe(true);
    await 清理一轮({ 现在: 定钟 + 7 * 天 + 3 * 时 });
    await raw.$executeRawUnsafe(`DROP TRIGGER t_no`);
    expect(fs.existsSync(草.dir)).toBe(false);
    expect(await raw.setting.count({ where: { key: { startsWith: "enterprise.coachRec.restore:" } } })).toBe(0);
  });
});

describe("放回出错后再停用启用；稍后再发重算 7 天（T-1201）", () => {
  const 时 = 3600_000, 头 = "enterprise.coachRec.restore:";
  const 设 = async (v: string) => { await raw.setting.upsert({ where: { key: "enterprise.coachRec.keepOld" }, update: { value: v }, create: { key: "enterprise.coachRec.keepOld", value: v } }); };
  const 坏 = () => raw.$executeRawUnsafe(`CREATE TRIGGER t_no BEFORE UPDATE OF "remindedAt" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, 'x'); END`);
  const 好 = () => raw.$executeRawUnsafe(`DROP TRIGGER t_no`);
  const 记号数 = () => raw.setting.count({ where: { key: { startsWith: 头 } } });
  const 停 = async (t: number) => { await raw.user.update({ where: { id: 人.教练 }, data: { active: false } }); await 停用成员录音(人.教练, new Date(t)); };
  const 启 = async (t: number) => { await raw.user.update({ where: { id: 人.教练 }, data: { active: true } }); return 还原收着的录音({ 停用人: 人.教练 }, t); };
  const 到期提醒 = async (id: string) => (await 通知们()).filter((n) => n.dedupeKey?.startsWith(`coach-rec-expire-soon:${id}:`));

  for (const 留 of ["0", "1"]) it(`启用时放回出错，满 1 天后再停用、启用一次：录音还在、放回来（keepOld=${留}）`, async () => {
    await 开关(true);
    if (留 === "1") await 设("1");
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 停(定钟 + 时);
    await 坏();
    await 启(定钟 + 20 * 时);
    for (let h = 21; h <= 26; h++) await 清理一轮({ 现在: 定钟 + h * 时 });
    await 好();
    await 停(定钟 + 26.2 * 时);
    expect(await 启(定钟 + 26.4 * 时)).toEqual({});
    await 清理一轮({ 现在: 定钟 + 27 * 时 });
    expect((await 行(草.id)).status).toBe("待提交");
    expect(fs.existsSync(草.dir)).toBe(true);
  });

  it("只出错一次：23.5 小时启用出错，马上又停用，24.1 小时再启用：放回来", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 停(定钟);
    await 坏();
    await 启(定钟 + 23.5 * 时);
    await 好();
    await 停(定钟 + 23.6 * 时);
    await 启(定钟 + 24.1 * 时);
    await 清理一轮({ 现在: 定钟 + 24.5 * 时 });
    expect((await 行(草.id)).status).toBe("待提交");
    expect(fs.existsSync(草.dir)).toBe(true);
  });

  it("再启用还是出错：记号不销、录音留着；满 7 天照删、记号销掉", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 停(定钟 + 时);
    await 坏();
    await 启(定钟 + 20 * 时);
    await 停(定钟 + 30 * 时);
    expect((await 启(定钟 + 31 * 时)).录音话).toContain("因系统出错");
    await 清理一轮({ 现在: 定钟 + 6 * 天 });
    expect(await 记号数()).toBe(1);
    expect(fs.existsSync(草.dir)).toBe(true);
    await 清理一轮({ 现在: 定钟 + 7 * 天 + 21 * 时 });
    await 好();
    expect(fs.existsSync(草.dir)).toBe(false);
    expect(await 记号数()).toBe(0);
  });

  it("没有记号、收起满 1 天：照旧不放回", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待提交", endedAt: new Date(定钟) });
    await 停(定钟);
    expect((await 启(定钟 + 25 * 时)).录音话).toContain("收起超过 1 天");
    expect((await 行(草.id)).status).toBe("已放弃");
  });

  const 存 = async (id: string, t: number) => { 拨钟(t); 当(人.教练); return 存录音草稿({ id: 人.教练, name: "x", role: "ADMIN" } as never, id, { title: "改过", body: "要点" }); };

  it("稍后再发存过：7 天从存的时刻重算，旧提醒收掉、到点重新提醒；再存一次再重算、不重复提醒", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待确认", endedAt: new Date(定钟) });
    expect(await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 })).toMatchObject({ 提醒: 1 });
    const 旧 = await 到期提醒(草.id);
    expect((await 存(草.id, 定钟 + 6 * 天 + 2 * 时)).ok).toBe(true);
    expect((await 行(草.id)).remindedAt).toBeNull();
    expect(await 到期提醒(草.id)).toHaveLength(0);
    expect((await 存(草.id, 定钟 + 6 * 天 + 3 * 时)).ok).toBe(true);
    const 起 = 定钟 + 6 * 天 + 3 * 时;
    expect(await 清理一轮({ 现在: 定钟 + 8 * 天 })).toMatchObject({ 提醒: 0, 到期: 0 });
    expect(await 清理一轮({ 现在: 起 + 6 * 天 })).toMatchObject({ 提醒: 1, 到期: 0 });
    const 新 = await 到期提醒(草.id);
    expect(新).toHaveLength(1);
    expect(新[0].id).not.toBe(旧[0].id);
    expect(await 清理一轮({ 现在: 起 + 7 * 天 - 时 })).toMatchObject({ 到期: 0 });
    expect(await 清理一轮({ 现在: 起 + 7 * 天 })).toMatchObject({ 到期: 1 });
  });

  it("存草稿时录音已经被清：回「找不到这条录音」，不报 500", async () => {
    await 开关(true);
    const 草 = await 一条({ status: "待确认", endedAt: new Date(定钟) });
    await 清理一轮({ 现在: 定钟 + 6 * 天 + 时 });
    await 清理一轮({ 现在: 定钟 + 7 * 天 + 时 });
    expect(await 存(草.id, 定钟 + 7 * 天 + 2 * 时)).toMatchObject({ ok: false, error: "找不到这条录音" });
  });
});
