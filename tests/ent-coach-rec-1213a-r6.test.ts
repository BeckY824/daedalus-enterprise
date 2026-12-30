/**
 * 录音断网续传第六轮（1213A，F-071）：规则落到服务端。一条录音「上传中」时，任何入口都不能再开同一段；
 * 同一次录音自己的重试（带同一个幂等号）仍当成功。钉的是：resume 同号成功 / 异号 409、片 / finish / drop 带异号 409 且不删片、
 * 开始带同号只建一条、旧片不混进这一次的拼接。用拷出来的一份库，数据目录用临时目录。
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
import { 录音根, 录音目录, 写片, 片读超时 } from "@/lib/enterprise/recording/rec-store";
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

describe("1213A 第六轮：服务端说了算", () => {
  beforeEach(() => 开关(true));

  it("resume：同一次录音自己的重试（同号）回成功；别的一次（异号 / 没带号）409，指向草稿条；片一片不少", async () => {
    const id = await 第二段上传中(号("a"), 号("b"));
    expect((await 续(id, 号("b"))).status).toBe(200); // 请求到了、回应丢了：同号重来
    for (const 令牌 of [号("c"), undefined]) {
      const r = await 续(id, 令牌);
      expect(r.status).toBe(409);
      expect(String(r.体.error)).toBe("这条还有一段没传完，先到草稿条接着传或保存");
    }
    expect((await 片数(id)).filter((x) => x.段 === 2)).toHaveLength(2);
  });

  it("第 2 段上传中关面板，从旧卡片再录（新号）：409，旧片一片不少；另一个标签页（又一个新号）同理，它的 drop 也删不掉", async () => {
    const id = await 第二段上传中(号("a"), 号("b"), 3);
    for (const t of [号("c"), 号("d")]) {
      expect((await 续(id, t)).status).toBe(409);
      expect((await 传(id, 2, 0, 50, t)).status).toBe(409);
      expect((await 掉(id, t)).status).toBe(409);
    }
    expect((await 片数(id)).filter((x) => x.段 === 2)).toHaveLength(3);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).status).toBe("上传中");
  });

  it("drop：自己这一次的 drop 才删这一段的片（退回待提交）；没带号的（草稿条）也认，是录的人自己点的", async () => {
    const id = await 第二段上传中(号("a"), 号("b"));
    expect((await 掉(id, 号("b"))).status).toBe(200);
    expect(await 片数(id)).toHaveLength(0);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).status).toBe("待提交");
    // 迟到的旧 drop（旧号）：已经不在上传中，当没事，不动后面的
    expect((await 续(id, 号("e"))).status).toBe(200);
    expect((await 传(id, 2, 0, 50, 号("e"))).status).toBe(200);
    expect((await 掉(id, 号("b"))).status).toBe(409);
    expect(await 片数(id)).toHaveLength(1);
    // 草稿条「保存已传的」：没带号 = 录的人自己点的；只在这一段一片没有时才认（有片 = 刚又收到了一段，见下一条）
    expect(await 片数(id)).toHaveLength(1);
    expect((await 掉(id)).status).toBe(409);
    await fs.promises.rm(path.join(录音目录(await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })), "seg-02"), { recursive: true, force: true });
    expect(await 片数(id)).toHaveLength(0);
    expect((await 掉(id)).status).toBe(200);
  });

  it("drop：这条有号、请求没带号、未拼的段已有片 = 刚又收到了一段，409「刚又收到了一段，请刷新再选」，片一片不删、状态不动；一段都没拼好的整条放弃也同样拦", async () => {
    const id = await 第二段上传中(号("a"), 号("b"), 3);
    const r = await 掉(id);
    expect(r.status).toBe(409);
    expect(String(r.体.error)).toBe("刚又收到了一段，请刷新再选");
    expect((await 片数(id)).filter((x) => x.段 === 2)).toHaveLength(3);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).status).toBe("上传中");
    // 一段都没拼好（segCount 0）、第 1 段有片：没带号的 drop 会整条放弃，同样要拦
    当("教练");
    const 新 = ((await 开(号("n"))).体.录音 as { id: string }).id;
    expect((await 传(新, 1, 0, 60, 号("n"))).status).toBe(200);
    expect((await 掉(新)).status).toBe(409);
    expect((await 片数(新)).filter((x) => x.段 === 1)).toHaveLength(1);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id: 新 } })).status).toBe("上传中");
    // 没号的老录音：没带号的 drop 照旧
    const 老 = ((await 开()).体.录音 as { id: string }).id;
    expect((await 传(老, 1, 0, 60)).status).toBe(200);
    expect((await 掉(老)).status).toBe(200);
  });

  it("竞态：丢掉这段写库的条件带上号（判完之后、写库之前别的一次接手换了号 → 命中 0 行 → 409，不退回待提交、也不删片）", async () => {
    // 竞态窗口在「判号」与「写库」两行代码之间，行为上无法稳定复现：直接钉源码条件（号换了 → updateMany 命中 0 行 → 409 刷新）
    const 源 = fs.readFileSync("src/lib/enterprise/recording/rec-db.ts", "utf8");
    expect(源).toMatch(/updateMany\(\{ where: \{ id: r\.id, status: "上传中", deletedAt: null, segCount: r\.segCount, recToken: r\.recToken \}/);
  });

  it("片：有号的这一条，第 0 片到来时段目录里有片却没 .tok → 来历不明，整段清掉再写；没号的老录音不清", async () => {
    const id = await 第二段上传中(号("a"), 号("b"), 3);
    const 行 = await raw.entCoachRecording.findUniqueOrThrow({ where: { id } });
    await fs.promises.rm(path.join(录音目录(行), "seg-02", ".tok"));
    expect((await 传(id, 2, 7, 50, 号("b"))).status).toBe(200); // 不是第 0 片：不清（也不拒），补上号
    await fs.promises.rm(path.join(录音目录(行), "seg-02", ".tok"));
    expect((await 传(id, 2, 0, 30, 号("b"))).status).toBe(200); // 第 0 片：旧的 0/1/7 片整段清掉，只剩这一片
    expect((await 片数(id)).filter((x) => x.段 === 2).map((x) => x.片)).toEqual([0]);
    当("教练");
    const 老 = ((await 开()).体.录音 as { id: string }).id;
    expect((await 传(老, 1, 1, 60)).status).toBe(200);
    expect((await 传(老, 1, 0, 60)).status).toBe(200); // 没号的老录音：第 0 片到来不清别的片
    expect((await 片数(老)).filter((x) => x.段 === 1)).toHaveLength(2);
  });

  it("片：带别的号 409 不写盘；没带号（老客户端）在这一条有号时也拒；这一条没有号（老录音）照收", async () => {
    const id = await 第二段上传中(号("a"), 号("b"));
    expect((await 传(id, 2, 5, 50, 号("z"))).status).toBe(409);
    expect((await 传(id, 2, 5, 50)).status).toBe(409);
    expect((await 片数(id)).filter((x) => x.段 === 2)).toHaveLength(2);
    当("教练");
    const 老 = (await 开()).体.录音 as { id: string };
    expect((await 传(老.id, 1, 0, 60)).status).toBe(200);
    expect((await 结(老.id)).status).toBe(200);
    expect((await 续(老.id)).status).toBe(200); // 没号的老录音回待提交后可照旧接着录
    expect((await 传(老.id, 2, 0, 60)).status).toBe(200);
  });

  it("finish：别的一次（异号）的 finish 409 不拼；自己的 finish 成功；迟到的旧 finish（已被新一次接手）也 409", async () => {
    const id = await 第二段上传中(号("a"), 号("b"));
    expect((await 结(id, 号("a"))).status).toBe(409);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).status).toBe("上传中");
    expect((await 结(id, 号("b"))).status).toBe(200);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).segCount).toBe(2);
    expect((await 结(id, 号("b"))).status).toBe(200); // 回应丢了重试
  });

  it("finish 拼接：旧号留下的片（比新的长）不混进来，只拼这一次的片", async () => {
    const id = await 第二段上传中(号("a"), 号("b"), 5); // 第 2 段 5 片 × 50 字节，是 b 的
    await raw.entCoachRecording.update({ where: { id }, data: { recToken: 号("c") } }); // 接手的新一次（b 的 drop 没成，片还在盘上）
    for (let i = 0; i < 3; i++) expect((await 传(id, 2, i, 40, 号("c"))).status).toBe(200);
    expect((await 片数(id)).filter((x) => x.段 === 2)).toHaveLength(3); // 第 0 片换号时旧的整段清了
    const r = await 结(id, 号("c"));
    expect(r.status).toBe(200);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).bytes).toBe(100 + 3 * 40);
  });

  it("finish 拼接：这一段全是旧号的片、这一次一片没有——旧片不算数，不拼（409），也不当这一次的传完", async () => {
    const id = await 第二段上传中(号("a"), 号("b"), 2);
    await raw.entCoachRecording.update({ where: { id }, data: { recToken: 号("c") } });
    const r = await 结(id, 号("c"));
    expect(r.status).toBe(409);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id } })).status).toBe("上传中");
  });

  it("开始：同号再来（回应丢了重试）回同一条，不多建", async () => {
    当("教练");
    const a = await 开(号("s"));
    const b = await 开(号("s"));
    expect(b.status).toBe(200);
    expect((b.体.录音 as { id: string }).id).toBe((a.体.录音 as { id: string }).id);
    expect(await raw.entCoachRecording.count()).toBe(1);
    expect((await 开(号("t"))).status).toBe(200);
    expect(await raw.entCoachRecording.count()).toBe(2);
  });

  it("号长得不像样（太短 / 带符号）当没带", async () => {
    当("教练");
    const s = await 开("x");
    expect(s.status).toBe(200);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id: (s.体.录音 as { id: string }).id } })).recToken).toBeNull();
  });
});
