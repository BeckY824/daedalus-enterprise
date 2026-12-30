/**
 * 沟通录音单 2c（T-0519）：转写成了以后压小（lib/enterprise/recording/rec-shrink.ts）。
 * 钉的是：只压沟通；换库换到了才删原件；断在哪一步重启都接得上、不反复重压；和删、到期、重转写撞上以删为准；让路；没 ffmpeg 照常可用。
 * 声音现合成；用拷出来的一份库、单连接，时钟注入。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-follow-rec-shrink-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: null as Record<string, unknown> | null }));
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
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
const 盘 = vi.hoisted(() => ({ 剩: null as number | null }));
vi.mock("@/lib/enterprise/recording/rec-store", async (原) => ({ ...(await 原<object>()), 磁盘剩字节: async () => 盘.剩 }));
import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音点评开关键, 放弃录音 } from "@/lib/enterprise/recording/rec-db";
import { 取原声 } from "@/lib/enterprise/recording/rec-read";
import { 沟通录音开关键 } from "@/lib/enterprise/follow-rec";
import { 清理一轮 } from "@/lib/enterprise/recording/rec-housekeep";
import { 转写一轮, 清转写内存 } from "@/lib/enterprise/recording/rec-jobs";
import { 压缩一轮, 压缩让路, 清压缩内存, 最多压几次, 目标码率, type 压法 } from "@/lib/enterprise/recording/rec-shrink";
import { 清自检缓存 } from "@/lib/enterprise/asr/ffmpeg";
import { 录音根, 录音目录 } from "@/lib/enterprise/recording/rec-store";

const 有ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
const 天 = 86_400_000;
const 定钟 = 20_000 * 天;
const 半小时 = 30 * 60_000;
const 人 = { id: "fs_a", name: "甲", email: "a@x.com", role: "SALES" };
const 音 = (名: string) => path.join(临时.dir, 名);
let 项目 = "";

async function 一条(purpose: "点评" | "沟通" = "沟通", x: Record<string, unknown> = {}, 声 = "大.m4a") {
  const r = await raw.entCoachRecording.create({ data: { projectId: 项目, authorId: 人.id, sourceKind: "上传", status: "待确认", purpose, format: "m4a", segCount: 1, chunks: 1, sampleRate: 48000, durationMs: 20_000, transcript: "(00:01) 编造的话", endedAt: new Date(定钟 - 半小时), ...x } });
  const dir = 录音目录(r);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(音(声), path.join(dir, "asr.m4a"));
  await raw.entCoachRecording.update({ where: { id: r.id }, data: { audioPath: path.relative(录音根(), path.join(dir, "asr.m4a")) } });
  return { id: r.id, dir };
}
const 行 = (id: string) => raw.entCoachRecording.findUniqueOrThrow({ where: { id } });
const 件 = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null);
const 指 = async (id: string) => path.basename((await 行(id)).audioPath!);
const 一轮 = (压?: 压法, 现在 = 定钟) => 压缩一轮({ 现在, 压 });
/** 假压：把备好的一份小的拷过去，不起 ffmpeg；可以在中间插一件事 */
const 假压 = (声 = "小.m4a", 中间?: () => Promise<unknown>) => vi.fn<压法>(async (_源, 出) => { fs.copyFileSync(音(声), 出); await 中间?.(); });

beforeAll(() => {
  process.env.CRM_ENTERPRISE = "1"; process.env.CRM_DATA_DIR = 临时.dir; delete process.env.DESKTOP_LOCAL;
  if (!有ffmpeg) return;
  const 做 = (秒: number, 码: string, 名: string) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `anoisesrc=r=48000:d=${秒}:seed=7:a=0.3`, "-ac", "1", "-c:a", "aac", "-b:a", 码, 音(名)]);
  做(20, "96k", "大.m4a"); 做(20, "20k", "小.m4a"); 做(17, "20k", "短.m4a");
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(定钟);
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  for (const t of ["EntCoachRecording", "EntNotice", "AuditLog", "FollowUp", "ProjectMember", "Project", "Setting", "EntMember", "Customer", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  await raw.user.create({ data: { ...人, password: "x", active: true } });
  await raw.entMember.create({ data: { userId: 人.id, bizRole: "sales", line: "外贸" } });
  const c = await raw.customer.create({ data: { name: "编造客户", phone: "13800001111", salesOwnerId: 人.id, bizLine: "外贸" } });
  项目 = (await raw.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 人.id, creatorId: 人.id, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  for (const key of [录音点评开关键, 沟通录音开关键]) await raw.setting.create({ data: { key, value: "true" } });
  fs.rmSync(录音根(), { recursive: true, force: true });
  invalidateSettingsCache(); 忘掉企业版范围(); 清转写内存(); 清压缩内存(); 登录.user = 人; 盘.剩 = 50 * 1024 ** 3;
});
afterEach(() => { vi.restoreAllMocks(); delete process.env.FFMPEG_PATH; 清自检缓存(); });
afterAll(async () => { vi.useRealTimers(); delete process.env.CRM_ENTERPRISE; delete process.env.CRM_DATA_DIR; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe.skipIf(!有ffmpeg)("沟通录音压小", () => {
  it("真压：≤24 kbps、时长差 ≤1 秒、只剩一份、能听；改动时刻不变；点评一字不变；不再压第二遍", async () => {
    const 点 = await 一条("点评"), 沟 = await 一条();
    const 前 = await 行(沟.id), 点前 = await 行(点.id);
    expect(await 一轮()).toBe("压好");
    expect(件(沟.dir)).toEqual(["asr-s.m4a"]);
    const f = path.join(沟.dir, "asr-s.m4a");
    const 秒 = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
    expect(Math.abs(秒 - 20)).toBeLessThanOrEqual(1);
    expect((fs.statSync(f).size * 8) / 秒).toBeLessThanOrEqual(目标码率);
    expect(await 行(沟.id)).toEqual({ ...前, audioPath: path.relative(录音根(), f), format: "m4a", sampleRate: 16000 });
    expect(await 取原声(人 as never, 沟.id)).toMatchObject({ ok: true, 文件: f });
    expect(await 一轮()).toBe("没活");
    expect(await 行(点.id)).toEqual(点前);
    expect(fs.readFileSync(path.join(点.dir, "asr.m4a")).equals(fs.readFileSync(音("大.m4a")))).toBe(true);
    expect(件(点.dir)).toEqual(["asr.m4a"]);
  });

  it("改了名、换库出错：两份都在；重启后直接接上，不重压", async () => {
    const { id, dir } = await 一条();
    vi.spyOn(raw, "$executeRaw").mockRejectedValueOnce(new Error("锁住了"));
    expect(await 一轮(假压())).toBe("没成");
    expect(件(dir)).toEqual(["asr-s.json", "asr-s.m4a", "asr.m4a"]);
    expect(await 指(id)).toBe("asr.m4a");
    清压缩内存();
    const 压 = 假压();
    expect(await 一轮(压)).toBe("接上");
    expect(压).not.toHaveBeenCalled();
    expect([await 指(id), 件(dir)]).toEqual(["asr-s.m4a", ["asr-s.m4a"]]);
  });

  it("换了库没删原件：清理一轮收走原件和记账，留压好的；原件删了但库退回旧值：认压好的", async () => {
    const { id, dir } = await 一条();
    const 旧 = (await 行(id)).audioPath!;
    fs.copyFileSync(音("小.m4a"), path.join(dir, "asr-s.m4a"));
    fs.writeFileSync(path.join(dir, "asr-s.json"), "{}");
    await raw.entCoachRecording.update({ where: { id }, data: { audioPath: 旧.replace("asr.m4a", "asr-s.m4a") } });
    await 清理一轮({ 现在: 定钟 });
    expect(件(dir)).toEqual(["asr-s.m4a"]);
    await raw.entCoachRecording.update({ where: { id }, data: { audioPath: 旧 } });
    expect(await 一轮(假压())).toBe("接上");
    expect([await 指(id), 件(dir)]).toEqual(["asr-s.m4a", ["asr-s.m4a"]]);
  });

  it("对不上原件的压缩件（原件重做过）作废重压；上次剩的半截先删", async () => {
    const { id, dir } = await 一条();
    fs.writeFileSync(path.join(dir, "asr-s.m4a"), "别的录音");
    fs.writeFileSync(path.join(dir, "asr-s.part"), "半截");
    expect(await 一轮(假压())).toBe("压好");
    expect([await 指(id), 件(dir)]).toEqual(["asr-s.m4a", ["asr-s.m4a"]]);
    expect(fs.readFileSync(path.join(dir, "asr-s.m4a")).equals(fs.readFileSync(音("小.m4a")))).toBe(true);
  });

  for (const [话, 声] of [["没变小", "大.m4a"], ["短了 3 秒", "短.m4a"]] as const) {
    it(`压出来${话}：留原件，重启也不再压`, async () => {
      const { id, dir } = await 一条();
      expect(await 一轮(假压(声))).toBe("不用压");
      清压缩内存();
      const 压 = 假压();
      expect(await 一轮(压)).toBe("不用压");
      expect(压).not.toHaveBeenCalled();
      expect([await 指(id), 件(dir)]).toEqual(["asr.m4a", ["asr-s.json", "asr.m4a"]]);
    });
  }

  it("本来就不到 24 kbps：不压", async () => {
    await 一条("沟通", {}, "小.m4a");
    const 压 = 假压();
    expect(await 一轮(压)).toBe("不用压");
    expect(压).not.toHaveBeenCalled();
  });

  it("压缩出错：留原件、没有半截；隔 10 分钟再试，连重启一共只试 3 次", async () => {
    const { id, dir } = await 一条();
    const 坏 = vi.fn<压法>(async (_源, 出) => { fs.writeFileSync(出, "半截"); throw new Error("坏了"); });
    expect(await 一轮(坏)).toBe("没成");
    expect(await 一轮(坏)).toBe("没活");
    for (let i = 1; i <= 4; i++) { 清压缩内存(); await 一轮(坏); }
    expect(坏).toHaveBeenCalledTimes(最多压几次);
    expect([await 指(id), 件(dir)]).toEqual(["asr.m4a", ["asr-s.json", "asr.m4a"]]);
    expect(await 取原声(人 as never, id)).toMatchObject({ ok: true });
  });

  it("磁盘不够：不压、留原件、不算试过一次；腾出来了照压；读不到剩余照压", async () => {
    const { id, dir } = await 一条();
    const 压 = 假压();
    盘.剩 = 3 * 1024 ** 3; // 压完就低于 3GB
    for (let i = 0; i <= 最多压几次; i++) { 清压缩内存(); expect(await 一轮(压)).toBe("没成"); }
    expect(压).not.toHaveBeenCalled();
    expect([await 指(id), 件(dir)]).toEqual(["asr.m4a", ["asr.m4a"]]);
    盘.剩 = 4 * 1024 ** 3;
    expect(await 一轮(压, 定钟 + 11 * 60_000)).toBe("压好");
    盘.剩 = null;
    await 一条();
    expect(await 一轮(压)).toBe("压好");
  });

  it("磁盘写满：不算试过一次，几回都不会把它判成不再压", async () => {
    const { id, dir } = await 一条();
    const 满 = vi.fn<压法>(async (_源, 出) => { fs.writeFileSync(出, "半截"); throw Object.assign(new Error("写满了"), { code: "ENOSPC" }); });
    for (let i = 0; i <= 最多压几次; i++) { 清压缩内存(); expect(await 一轮(满)).toBe("没成"); }
    expect(满).toHaveBeenCalledTimes(最多压几次 + 1);
    expect([await 指(id), fs.existsSync(path.join(dir, "asr-s.part"))]).toEqual(["asr.m4a", false]);
    清压缩内存();
    expect(await 一轮(假压())).toBe("压好");
  });

  it("整理好、保存都满 30 分钟才换文件，正在试听的不碰", async () => {
    for (const x of [{ status: "待确认" }, { status: "已发出", followUpId: "fs_f2" }]) {
      const { id } = await 一条("沟通", { ...x, endedAt: new Date(定钟) });
      const 压 = 假压();
      expect(await 一轮(压, 定钟 + 半小时 - 1000)).toBe("没活");
      expect(压).not.toHaveBeenCalled();
      expect(await 指(id)).toBe("asr.m4a");
      expect(await 一轮(压, 定钟 + 半小时)).toBe("压好");
    }
  });

  it("没有 ffmpeg：什么都不动，照常能听", async () => {
    const { id, dir } = await 一条();
    process.env.FFMPEG_PATH = "/没有/ffmpeg"; 清自检缓存();
    expect(await 一轮()).toBe("没活");
    expect(件(dir)).toEqual(["asr.m4a"]);
    expect(await 取原声(人 as never, id)).toMatchObject({ ok: true });
  });
});

describe.skipIf(!有ffmpeg)("和别的事撞上", () => {
  it("压的时候放弃、到期、整行删掉（哪怕目录又落下东西）：不写回来，目录没了", async () => {
    const 删法: ((r: { id: string; dir: string }) => Promise<unknown>)[] = [
      (r) => 放弃录音(人 as never, r.id),
      (r) => { fs.rmSync(r.dir, { recursive: true }); return raw.entCoachRecording.update({ where: { id: r.id }, data: { audioPurgedAt: new Date(定钟) } }); },
      (r) => { fs.rmSync(r.dir, { recursive: true }); return raw.entCoachRecording.delete({ where: { id: r.id } }); },
    ];
    for (const 删 of 删法) for (const 又落下 of [false, true]) {
      const r = await 一条();
      await 一轮(假压("小.m4a", async () => {
        await 删(r);
        if (又落下) { fs.mkdirSync(r.dir, { recursive: true }); for (const n of ["asr.m4a", "asr-s.part"]) fs.copyFileSync(音("小.m4a"), path.join(r.dir, n)); }
      }));
      expect(件(r.dir)).toBeNull();
      expect((await raw.entCoachRecording.findUnique({ where: { id: r.id } }))?.audioPath ?? "asr.m4a").toMatch(/asr\.m4a$/);
      await raw.entCoachRecording.deleteMany({}); 清压缩内存();
    }
  });

  it("压的时候送去重转写：库不换、原件在、压好的作废", async () => {
    const { id, dir } = await 一条();
    expect(await 一轮(假压("小.m4a", () => raw.entCoachRecording.update({ where: { id }, data: { status: "转写中" } })))).toBe("没成");
    expect([await 指(id), 件(dir)]).toEqual(["asr.m4a", ["asr-s.json", "asr.m4a"]]);
  });

  it("压过的再转写用压好的那份；到期、放弃连它一起删", async () => {
    const a = await 一条(), b = await 一条("沟通", { status: "已发出", followUpId: "fs_f1", createdAt: new Date(定钟 - 天) });
    for (const _ of [1, 2]) expect(await 一轮(假压())).toBe("压好");
    await raw.entCoachRecording.update({ where: { id: a.id }, data: { status: "转写中", transcript: null, asrTaskId: null, asrSubmittedAt: null } });
    const 提交 = vi.fn(async (_x: { 音频: unknown }) => "t1");
    await 转写一轮({ 现在: 定钟, 通道: { 名: "假", 引擎: () => "假", 提交, 查: async () => ({ 状态: "进行中" }) } as never });
    expect(提交).toHaveBeenCalledTimes(1);
    expect((提交.mock.calls[0][0].音频 as { 数据: Buffer }).数据.equals(fs.readFileSync(音("小.m4a")))).toBe(true);
    expect(件(a.dir)).toEqual(["asr-s.m4a"]);
    await raw.entCoachRecording.update({ where: { id: a.id }, data: { status: "待确认" } });
    expect(await 放弃录音(人 as never, a.id)).toEqual({ ok: true });
    await 清理一轮({ 现在: 定钟 + 8 * 天 });
    expect([件(a.dir), 件(b.dir)]).toEqual([null, null]);
  });

  it("有录音排队转写、在整理：让路；只等腾讯云结果的不用让；沟通开关关着不压", async () => {
    await 一条();
    const 压 = 假压();
    for (const x of [{ status: "整理中" }, { status: "转写中", asrSubmittedAt: null }]) {
      const 忙 = await 一条("点评", x);
      expect(await 一轮(压)).toBe("让路");
      await raw.entCoachRecording.delete({ where: { id: 忙.id } });
    }
    await raw.setting.update({ where: { key: 沟通录音开关键 }, data: { value: "false" } }); invalidateSettingsCache();
    expect(await 一轮(压)).toBe("没活");
    await raw.setting.update({ where: { key: 沟通录音开关键 }, data: { value: "true" } }); invalidateSettingsCache();
    expect(压).not.toHaveBeenCalled();
    await 一条("点评", { status: "转写中", asrSubmittedAt: new Date(定钟) });
    expect(await 一轮(压)).toBe("压好");
  });

  it("压到一半来了要转写的：停下、不算一次失败，过后照压；同时只压一条", async () => {
    const { id, dir } = await 一条();
    for (let i = 0; i <= 最多压几次; i++) expect(await 一轮(假压("小.m4a", async () => { expect(await 一轮(假压())).toBe("让路"); 压缩让路(); }))).toBe("停下");
    expect([await 指(id), 件(dir)]).toEqual(["asr.m4a", ["asr-s.json", "asr.m4a"]]);
    expect(await 一轮(假压())).toBe("压好");
  });
});

describe.skipIf(!有ffmpeg)("压到一半录音被系统收起（T-1150）", () => {
  it("收着的声音还在：压完不删目录", async () => {
    await raw.setting.create({ data: { key: "enterprise.coachRec.keepOld", value: "1" } });
    const { id, dir } = await 一条();
    const { 停用成员录音 } = await import("@/lib/enterprise/recording/rec-db");
    await 一轮(假压("小.m4a", () => 停用成员录音(人.id, new Date(定钟))));
    const 现 = await 行(id);
    expect({ 收着: 现.heldStatus, 记了删: 现.audioPurgedAt, 声音在: fs.existsSync(path.join(dir, "asr.m4a")) }).toEqual({ 收着: "待确认", 记了删: null, 声音在: true });
  });
});
