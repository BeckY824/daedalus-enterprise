/**
 * T-0905：录着时在另一台设备点「保存已传的」，服务端手上只有文件头、一点声音都没有 → 不存成草稿，说「还没有收到声音，稍等再试」；
 * 片、状态都不动，录的那边（带号）接着传、照常传完。判断看容器里有没有真的音频数据，不比字节数；认不准的不拦。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-rec-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } as Record<string, unknown> | null }));
const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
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

import { SignJWT } from "jose";
import { prisma as db, defaultClient as raw } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 视图票, 签视图票 } from "@/lib/enterprise/view-as";
import { 录音点评开关键 } from "@/lib/enterprise/recording/rec-db";
import { 读项目主题 } from "@/packs/coach/lib/coach-topic-db";
import { 有声音吗, 没声音话 } from "@/lib/enterprise/recording/rec-sound";
import { 录音根, 录音目录 } from "@/lib/enterprise/recording/rec-store";
import { 占片位, 还片位 } from "@/packs/coach/ui/api/coach-rec/common";
import { 签取文件地址 } from "@/lib/enterprise/recording/rec-sign";
import { 片上限字节, 文件上限字节 } from "@/lib/enterprise/recording/rec";
import { POST as 开始 } from "@/app/api/coach-rec/start/route";
import { PUT as 传片 } from "@/app/api/coach-rec/[id]/chunk/[seg]/[seq]/route";
import { POST as 传完 } from "@/app/api/coach-rec/[id]/finish/route";
import { POST as 放弃 } from "@/app/api/coach-rec/[id]/abandon/route";
import { GET as 进度 } from "@/app/api/coach-rec/[id]/status/route";
import { GET as 原声 } from "@/app/api/coach-rec/[id]/audio/route";
import { GET as 取文件 } from "@/app/api/coach-rec/fetch/[id]/route";
import { POST as 接着录 } from "@/app/api/coach-rec/[id]/resume/route";
import { POST as 丢段 } from "@/app/api/coach-rec/[id]/drop/route";

const 人 = {
  老板: "cr_boss", // director：系统管理员
  线总: "cr_line", // director + 外贸：条线总管理
  组长: "cr_mgr", // sales_mgr，甲的直属上级
  别组长: "cr_mgr2", // sales_mgr，跟甲没关系
  虚管: "cr_dot", // sales_mgr，甲的虚线上级
  甲: "cr_a", // sales，外贸，项目负责人
  乙: "cr_b", // sales，内贸，同级
  市场2: "cr_mkt2", // marketing_mgr，跟谁都没有上下级关系
  管理员: "cr_adm", // admin：只读
  教练: "cr_coach", // coach，账号 ADMIN
  组员: "cr_ops", // project_ops，进了甲的项目组
} as const;
type 谁 = keyof typeof 人;
const 当 = (r: 谁) => { 登录.user = { id: 人[r], name: r, email: `${人[r]}@x.com`, role: r === "教练" ? "ADMIN" : "SALES", title: "", avatar: null }; 罐.票.clear(); 忘掉企业版范围(); };

let 项目: string;
let 乙项目: string;

const M4A头 = () => { const b = new Uint8Array(64); b.set([0, 0, 0, 0x20, ...Buffer.from("ftypM4A ")], 0); return b; };
const 字节 = (n: number, 头: Uint8Array = M4A头()) => { const b = new Uint8Array(n); b.set(头.subarray(0, Math.min(n, 头.length))); return b; };

async function 建() {
  for (const t of ["EntCoachRecording", "EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "ProjectMember", "Project", "Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["FollowUpProject", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "Task", "FollowPlan"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 名 === "教练" ? "ADMIN" : "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.线总, bizRole: "director", line: "外贸" },
      { userId: 人.组长, bizRole: "sales_mgr" },
      { userId: 人.别组长, bizRole: "sales_mgr" },
      { userId: 人.虚管, bizRole: "sales_mgr" },
      { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 },
      { userId: 人.乙, bizRole: "sales", line: "内贸" },
      { userId: 人.市场2, bizRole: "marketing_mgr" },
      { userId: 人.管理员, bizRole: "admin" },
      { userId: 人.教练, bizRole: "coach" },
      { userId: 人.组员, bizRole: "project_ops" },
    ],
  });
  const 客户 = (await raw.customer.create({ data: { name: "甲的客户", phone: "13800001111", salesOwnerId: 人.甲, bizLine: "外贸" } })).id;
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  const 乙客户 = (await raw.customer.create({ data: { name: "乙的客户", phone: "13800002222", salesOwnerId: 人.乙, bizLine: "内贸" } })).id;
  乙项目 = (await raw.project.create({ data: { name: "乙的项目", customerId: 乙客户, ownerId: 人.乙, creatorId: 人.乙, bizLine: "内贸", phase: "线索", node: "线索验证" } })).id;
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  fs.rmSync(录音根(), { recursive: true, force: true });
  invalidateSettingsCache();
  忘掉企业版范围();
}
async function 开关(开: boolean) {
  await raw.setting.upsert({ where: { key: 录音点评开关键 }, update: { value: JSON.stringify(开) }, create: { key: 录音点评开关键, value: JSON.stringify(开) } });
  invalidateSettingsCache();
}

const 请 = (url: string, init?: RequestInit) => new Request(`http://localhost${url}`, init);
const 参 = <T extends object>(x: T) => ({ params: Promise.resolve(x) });
const 读 = async (r: Response) => ({ status: r.status, 体: (await r.json().catch(() => ({}))) as Record<string, unknown> });
const 开一条 = async (projectId = 项目, x: Record<string, unknown> = {}) =>
  读(await 开始(请("/api/coach-rec/start", { method: "POST", body: JSON.stringify({ projectId, sourceKind: "上传", fileName: "面谈.m4a", bytes: 100, mime: "audio/mp4", ...x }) })));
const 片 = async (id: string, seq: number, 体: Uint8Array, seg = "1", 头?: Record<string, string>) =>
  读(await 传片(请(`/api/coach-rec/${id}/chunk/${seg}/${seq}`, { method: "PUT", body: 体 as unknown as BodyInit, headers: 头 }), 参({ id, seg, seq: String(seq) })));
const 完 = async (id: string) => 读(await 传完(请(`/api/coach-rec/${id}/finish`, { method: "POST" }), 参({ id })));
const 弃 = async (id: string) => 读(await 放弃(请(`/api/coach-rec/${id}/abandon`, { method: "POST" }), 参({ id })));
const 看 = async (id: string) => 读(await 进度(请(`/api/coach-rec/${id}/status`), 参({ id })));
const 听 = async (id: string, 头?: Record<string, string>) => 原声(请(`/api/coach-rec/${id}/audio`, { headers: 头 }), 参({ id }));
/** 教练从头传完一条 100 字节的 m4a，回编号 */
async function 传好一条(r: 谁 = "教练"): Promise<string> {
  当(r);
  const s = await 开一条();
  expect(s.status).toBe(200);
  const id = (s.体.录音 as { id: string }).id;
  expect((await 片(id, 0, 字节(100))).status).toBe(200);
  expect((await 完(id)).status).toBe(200);
  return id;
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
}, 60_000);
beforeEach(async () => { await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  delete process.env.CRM_DATA_DIR;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});


const 号 = (x: string) => `tok-${x}-0123456789`;
const 开 = async (令牌?: string) => 读(await 开始(请("/api/coach-rec/start", { method: "POST", body: JSON.stringify({ projectId: 项目, sourceKind: "网页录", ...(令牌 ? { 令牌 } : {}) }) })));
const 传 = async (id: string, 段: number, seq: number, n: number, 令牌?: string) => 片(id, seq, 字节(n), String(段), 令牌 ? { "x-rec-token": 令牌 } : undefined);
const 续 = async (id: string, 令牌?: string) => 读(await 接着录(请(`/api/coach-rec/${id}/resume`, { method: "POST", body: JSON.stringify(令牌 ? { 令牌 } : {}) }), 参({ id })));
const 结 = async (id: string, 令牌?: string) => 读(await 传完(请(`/api/coach-rec/${id}/finish`, { method: "POST", body: JSON.stringify(令牌 ? { 令牌 } : {}) }), 参({ id })));
const 掉 = async (id: string, 令牌?: string) => 读(await 丢段(请(`/api/coach-rec/${id}/drop`, { method: "POST", body: JSON.stringify(令牌 ? { 令牌 } : {}) }), 参({ id })));
const 片数 = async (id: string) => ((await 看(id)).体.录音 as { 已收片: { 段: number; 片: number; 字节: number }[] }).已收片;
/** 录好第 1 段（令牌 A），回编号；再用 B 接着录，第 2 段传 n 片 */
async function 第二段上传中(A: string, B: string, 片n = 2) {
  当("教练");
  const s = await 开(A);
  expect(s.status).toBe(200);
  const id = (s.体.录音 as { id: string }).id;
  expect((await 传(id, 1, 0, 100, A)).status).toBe(200);
  expect((await 结(id, A)).status).toBe(200);
  expect((await 续(id, B)).status).toBe(200);
  for (let i = 0; i < 片n; i++) expect((await 传(id, 2, i, 50, B)).status).toBe(200);
  return id;
}


const 盒 = (名: string, 体: Uint8Array = new Uint8Array(0)) => Buffer.concat([Buffer.from([0, 0, (体.length + 8) >> 8, (体.length + 8) & 255]), Buffer.from(名), 体]);
const 头盒 = Buffer.concat([盒("ftyp", Buffer.from("isom0000isom")), 盒("moov", new Uint8Array(600))]);
const 声盒 = Buffer.concat([盒("moof", new Uint8Array(80)), 盒("mdat", new Uint8Array(30).fill(7))]);
const webm头 = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 1, 2, 3, 4, 0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255, 0x16, 0x54, 0xae, 0x6b, 0x42, 0x58]), new Uint8Array(600)]);
const webm声 = Buffer.from([0x1f, 0x43, 0xb6, 0x75, 0x01, 255, 255, 255, 255, 255, 255, 255, 0xe7, 0x81, 0, 0xa3, 0x88, 0x81, 0, 0, 0x80, 9, 9, 9, 9]);
const ogg页 = (体: string | Uint8Array) => { const b = Buffer.from(体 as string); return Buffer.concat([Buffer.from("OggS"), new Uint8Array(22), Buffer.from([1, b.length]), b]); };

describe("有没有声音：看容器里的音频数据，不看大小", () => {
  it("只有文件头 = 没有；有一点音频 = 有；空的 mdat 不算；认不准 = null", () => {
    expect(有声音吗(头盒)).toBe(false);
    expect(有声音吗(头盒.subarray(0, 300))).toBe(false); // 头还没收全
    expect(有声音吗(Buffer.concat([头盒, 盒("moof", new Uint8Array(80)), 盒("mdat")]))).toBe(false);
    expect(有声音吗(Buffer.concat([盒("ftyp", Buffer.from("isom0000isom")), 盒("moov", new Uint8Array(20_000))]))).toBe(false); // 很大也只是头
    expect(有声音吗(Buffer.concat([头盒, 声盒]))).toBe(true);
    expect(有声音吗(webm头)).toBe(false);
    expect(有声音吗(Buffer.concat([webm头, webm声]))).toBe(true);
    expect(有声音吗(Buffer.concat([ogg页("OpusHead12345"), ogg页("OpusTags12345")]))).toBe(false);
    expect(有声音吗(Buffer.concat([ogg页("OpusHead12345"), ogg页("OpusTags12345"), ogg页(new Uint8Array([8, 1, 2]))]))).toBe(true);
    expect(有声音吗(字节(100))).toBeNull(); // 头后面是乱的：不拦
    expect(有声音吗(Buffer.from("#!AMR 12345"))).toBeNull();
  });
});

describe("一片一片读着看：每段只看开头几 MB，看不出来就放行", () => {
  /** 直接把片摆进这条录音的目录里问一次（不过接口）；判完删掉 */
  const 问 = async (片们: Uint8Array[]) => {
    const r = { id: "cmsound0000000000000001", createdAt: new Date(0), updatedAt: new Date(0), segCount: 0, recToken: null };
    const dir = path.join(录音目录(r), "seg-01");
    fs.mkdirSync(dir, { recursive: true });
    片们.forEach((b, i) => fs.writeFileSync(path.join(dir, `${String(i).padStart(4, "0")}.part`), b));
    try { return await 没声音话(r); } finally { fs.rmSync(录音目录(r), { recursive: true, force: true }); }
  };
  const 坏的 = (头: Uint8Array, 元: Uint8Array, 总: number) => { const b = Buffer.alloc(总, 元); b.set(头); return b; };

  it("特制的坏录音（全是空盒子、一直没有声音）：看到上限就算说不准、不拦，不把整份读完", async () => {
    const 片 = 3 * 1024 * 1024;
    const mp4头 = 盒("ftyp", Buffer.from("isom0000"));
    expect(await 问([坏的(mp4头, 盒("free"), 片), Buffer.alloc(片, 盒("free"))])).toBeNull();
    expect(await 问([坏的(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80, 0xec, 0x80, 0xec]), Buffer.from([0xec, 0x80]), 片), Buffer.alloc(片, Buffer.from([0xec, 0x80]))])).toBeNull();
  });

  it("从任何一个字节切成两片，结论都和整份一样：有声音的不说没有，只有头的照样说没有", async () => {
    const 大头 = Buffer.concat([盒("ftyp", Buffer.from("isom0000")), 盒("moov", new Uint8Array(40))]);
    const 小webm头 = webm头.subarray(0, 27), webm空 = Buffer.concat([小webm头, new Uint8Array(0x258)]);
    const oggs头 = Buffer.concat([ogg页("OpusHead12345"), ogg页("OpusTags12345")]);
    for (const [名, 没, 有] of [
      ["mp4", 大头, Buffer.concat([大头, 盒("moof", new Uint8Array(20)), 盒("mdat"), 盒("mdat", new Uint8Array(9).fill(7))])],
      ["webm", webm空.subarray(0, 60), Buffer.concat([webm空, webm声])],
      ["ogg", oggs头, Buffer.concat([oggs头, ogg页(new Uint8Array([8, 1, 2]))])],
    ] as const) {
      for (let i = 8; i < 没.length; i++) expect(await 问([没.subarray(0, i), 没.subarray(i)]), `${名} 只有头，切在 ${i}`).toContain("还没有收到声音");
      for (let i = 8; i < 有.length; i++) expect(await 问([有.subarray(0, i), 有.subarray(i)]), `${名} 有声音，切在 ${i}`).toBeNull();
    }
  });

  it("没声音时先叫人看录音的那台设备，不直接叫人删", async () => {
    expect(await 问([头盒])).toContain("先看看录音的那台设备上有没有没传完的");
  });
});

describe("保存已传的", () => {
  beforeEach(() => 开关(true));
  const 传体 = (id: string, 段: number, seq: number, b: Uint8Array, 令牌: string) => 片(id, seq, b, String(段), { "x-rec-token": 令牌 });
  const 行 = (id: string) => raw.entCoachRecording.findUniqueOrThrow({ where: { id } });

  it("只有文件头：409、不成草稿，片不动；录的那边接着传、照常传完，一个字节不少", async () => {
    当("教练");
    const id = ((await 开(号("a"))).体.录音 as { id: string }).id;
    expect((await 传体(id, 1, 0, 头盒, 号("a"))).status).toBe(200);
    const r = await 结(id);
    expect(r.status).toBe(409);
    expect(String(r.体.error)).toContain("还没有收到声音，稍等再试");
    expect(await 行(id)).toMatchObject({ status: "上传中", segCount: 0, endedAt: null, recToken: 号("a") });
    expect(await 片数(id)).toHaveLength(1);
    expect((await 传体(id, 1, 1, 声盒, 号("a"))).status).toBe(200);
    expect((await 结(id, 号("a"))).status).toBe(200);
    expect(await 行(id)).toMatchObject({ status: "待提交", segCount: 1, bytes: 头盒.length + 声盒.length });
  });

  it("收到声音以后：另一台设备照样能保存", async () => {
    当("教练");
    const id = ((await 开(号("a"))).体.录音 as { id: string }).id;
    await 传体(id, 1, 0, 头盒, 号("a"));
    await 传体(id, 1, 1, 声盒, 号("a"));
    expect((await 结(id)).status).toBe(200);
    expect((await 行(id)).status).toBe("待提交");
  });

  it("补段只有文件头：正在录的拦住、不叫人删掉；几分钟没动静的（录的那边没了）照旧能保存，前面录好的不困在里面", async () => {
    当("教练");
    const id = ((await 开(号("a"))).体.录音 as { id: string }).id;
    await 传体(id, 1, 0, Buffer.concat([头盒, 声盒]), 号("a"));
    expect((await 结(id, 号("a"))).status).toBe(200);
    expect((await 续(id, 号("b"))).status).toBe(200);
    await 传体(id, 2, 0, 头盒, 号("b"));
    const r = await 结(id);
    expect(r.status).toBe(409);
    expect(String(r.体.error)).toContain("稍等再试");
    expect(String(r.体.error)).not.toContain("删掉");
    await raw.entCoachRecording.update({ where: { id }, data: { updatedAt: new Date((await 行(id)).updatedAt.getTime() - 10 * 60_000) } }); // 把「最后一次收到片」往前拨 10 分钟
    expect((await 结(id)).status).toBe(200);
    expect((await 行(id)).status).toBe("待提交");
  });
});
