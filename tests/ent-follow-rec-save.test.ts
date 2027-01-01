/**
 * 沟通录音后端前半（T-0519 单 1a）：录音行加「用途」，点评和沟通两种互拒；谁能录 = 能在这个项目记沟通的人，开始、传片、传完、提交、保存各核一遍；
 * 保存同一事务写沟通 + 录音改「已发出」，没改到就整笔回滚；没保存前别人取不到、沟通和回收计时不变；老行都是点评。
 * 用拷出来的一份库、单连接，不碰共用的测试库。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import dayjs from "dayjs";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-follow-rec-"));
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
// 转写通道和 ffmpeg 自检当配好了：这里只核权限和状态，不真转写
vi.mock("@/lib/enterprise/asr/channel", async (原) => ({ ...(await 原<object>()), 选通道: async () => ({}) }));
vi.mock("@/lib/enterprise/asr/ffmpeg", async (原) => ({ ...(await 原<object>()), ffmpeg自检: async () => ({ ok: true }) }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { SignJWT } from "jose";
import { readSecret } from "@/lib/secret";
import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 视图票, 签视图票 } from "@/lib/biz-core/view-as";
import { 录音点评开关键, 我的录音草稿 } from "@/lib/enterprise/recording/rec-db";
import { 发录音点评 } from "@/packs/coach/lib/coach-topic-db";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 附件of } from "@/lib/enterprise/follow-attach-kind";
import { 造原文件 } from "@/components/FollowRec/pending-original";
import { 录音根 } from "@/lib/enterprise/recording/rec-store";
import { POST as 传附 } from "@/app/api/attachments/route";
import { POST as 开始 } from "@/app/api/coach-rec/start/route";
import { PUT as 传片 } from "@/app/api/coach-rec/[id]/chunk/[seg]/[seq]/route";
import { POST as 传完 } from "@/app/api/coach-rec/[id]/finish/route";
import { POST as 放弃 } from "@/app/api/coach-rec/[id]/abandon/route";
import { GET as 进度 } from "@/app/api/coach-rec/[id]/status/route";
import { GET as 原声 } from "@/app/api/coach-rec/[id]/audio/route";
import { POST as 提交 } from "@/app/api/coach-rec/[id]/submit/route";
import { POST as 接着录 } from "@/app/api/coach-rec/[id]/resume/route";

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
  const 客户 = (await raw.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "编造客户甲", phone: "13800001111", salesOwnerId: 人.甲, bizLine: "外贸" } })).id;
  项目 = (await raw.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  const 乙客户 = (await raw.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "编造客户乙", phone: "13800002222", salesOwnerId: 人.乙, bizLine: "内贸" } })).id;
  乙项目 = (await raw.project.create({ data: { name: "编造项目乙", customerId: 乙客户, ownerId: 人.乙, creatorId: 人.乙, bizLine: "内贸", phase: "线索", node: "线索验证" } })).id;
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  fs.rmSync(录音根(), { recursive: true, force: true });
  invalidateSettingsCache();
  忘掉企业版范围();
}
const 沟通键 = "enterprise.followRec.on";
async function 拨(key: string, 开: boolean) {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(开) }, create: { key, value: JSON.stringify(开) } });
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
const 交 = async (id: string) => 读(await 提交(请(`/api/coach-rec/${id}/submit`, { method: "POST" }), 参({ id })));
const 续 = async (id: string) => 读(await 接着录(请(`/api/coach-rec/${id}/resume`, { method: "POST" }), 参({ id })));
const 开沟通 = (x: Record<string, unknown> = {}, p = 项目) => 开一条(p, { 用途: "沟通", ...x });
const 号 = (x: { 体: Record<string, unknown> }) => (x.体.录音 as { id: string }).id;
const 行 = (id: string) => raw.entCoachRecording.findUniqueOrThrow({ where: { id } });
/** 谁开一条沟通录音、传完，再直接摆成待确认（转写、整理不在这里跑） */
async function 待确认一条(r: 谁 = "甲"): Promise<string> {
  当(r);
  const id = 号(await 开沟通());
  expect((await 片(id, 0, 字节(100))).status).toBe(200);
  expect((await 完(id)).status).toBe(200);
  await raw.entCoachRecording.update({ where: { id }, data: { status: "待确认", transcript: "编造的转写", draftBody: "编造的纪要" } });
  return id;
}
const 存 = (录音id: unknown, p = 项目) => 以谁的身份(String(登录.user!.id), () => 记项目沟通Action(p, { type: "PHONE", content: "编造：电话里聊了报价和交期，对方要样品", occurredAt: dayjs(起 - 86_400_000).format("YYYY-MM-DD HH:mm"), 阶段: "线索", 明确回复: true, 下一步: "把样品寄过去", 录音id } as never));
const 变了 = { ok: false, error: "这条录音刚变了（可能已经存过或删掉了），刷新看看" };

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
}, 60_000);
/** 固定时钟：只换 Date，不动定时器 */
const 起 = 20_800 * 86_400_000 + 4 * 3_600_000;
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"], now: 起 }); await 建(); });
beforeEach(async () => { await 拨(录音点评开关键, true); await 拨(沟通键, true); });
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => { await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("沟通录音：开关和谁能录", () => {
  it("开关没开（默认）：开始 404；录到一半关掉，下一片、提交、接着录、保存都拒，自己的草稿还删得掉", async () => {
    await raw.setting.deleteMany({ where: { key: 沟通键 } });
    invalidateSettingsCache();
    当("甲");
    expect((await 开沟通()).status).toBe(404);
    expect(await raw.entCoachRecording.count()).toBe(0);
    await 拨(沟通键, true);
    const 半 = 号(await 开沟通());
    const 好 = await 待确认一条();
    await 拨(沟通键, false);
    expect((await 片(半, 0, 字节(100))).status).toBe(404);
    expect((await 续(半)).status).toBe(404);
    expect((await 交(半)).status).toBe(404);
    expect(await 存(好)).toEqual({ ok: false, error: "沟通录音还没开放" });
    expect(await raw.followUp.count()).toBe(0);
    expect((await 弃(半)).status).toBe(200);
  });
  it("点评开关关着、沟通开着：沟通照录，点评照拒", async () => {
    await 拨(录音点评开关键, false);
    当("甲");
    expect((await 开沟通()).status).toBe(200);
    当("教练");
    expect((await 开一条()).status).toBe(404);
  });
  it("负责人、已进组组员、系统管理员能录；没进组、只读、教练、上级不能；用途乱写 400", async () => {
    for (const r of ["甲", "组员", "老板"] as const) { 当(r); expect([r, (await 开沟通()).status]).toEqual([r, 200]); }
    for (const r of ["乙", "管理员", "教练", "市场2"] as const) { 当(r); expect([r, (await 开沟通()).status]).toEqual([r, 403]); }
    当("甲");
    expect((await 开沟通({ 用途: "别的" })).status).toBe(400);
    expect((await 行(号(await 开沟通()))).purpose).toBe("沟通");
  });
  it("公海、回收站、已结束的项目不能录", async () => {
    当("甲");
    for (const data of [{ pooledAt: new Date(0) }, { deletedAt: new Date(0) }, { result: "已流失" }]) {
      const 原 = await raw.project.findUniqueOrThrow({ where: { id: 项目 } });
      await raw.project.update({ where: { id: 项目 }, data });
      expect([data, (await 开沟通()).status]).toEqual([data, 403]);
      await raw.project.update({ where: { id: 项目 }, data: { pooledAt: 原.pooledAt, deletedAt: 原.deletedAt, result: 原.result } });
    }
  });
  it("录到一半退组：下一片、传完、提交、保存都拒", async () => {
    当("组员");
    const 半 = 号(await 开沟通({ bytes: 200 }));
    expect((await 片(半, 0, 字节(100))).status).toBe(200);
    const 待交 = 号(await 开沟通());
    expect((await 片(待交, 0, 字节(100))).status).toBe(200);
    expect((await 完(待交)).status).toBe(200);
    const 好 = await 待确认一条("组员");
    await raw.projectMember.deleteMany({ where: { projectId: 项目, userId: 人.组员 } });
    忘掉企业版范围();
    expect((await 片(半, 1, 字节(100))).status).toBe(403);
    expect((await 完(半)).status).toBe(403);
    expect((await 交(待交)).status).toBe(403);
    expect((await 存(好)).ok).toBe(false);
    expect((await 行(好)).status).toBe("待确认");
    expect(await raw.followUp.count()).toBe(0);
  });
  it("在组里、权限在：提交收下，转写中", async () => {
    当("甲");
    const id = 号(await 开沟通());
    await 片(id, 0, 字节(100));
    await 完(id);
    expect((await 交(id)).status).toBe(200);
    expect((await 行(id)).status).toBe("转写中");
  });
});

describe("两种用途互拒", () => {
  it("不带用途 = 点评，谁能发起和原来一样：教练、上级能，负责人、组员不能", async () => {
    for (const r of ["教练", "组长", "老板"] as const) { 当(r); const x = await 开一条(); expect([r, x.status]).toEqual([r, 200]); expect((await 行(号(x))).purpose).toBe("点评"); }
    for (const r of ["甲", "组员", "乙"] as const) { 当(r); expect([r, (await 开一条()).status]).toEqual([r, 403]); }
  });
  it("沟通录音发不成点评，也不进点评草稿条", async () => {
    const id = await 待确认一条("老板");
    const me = 登录.user as never;
    expect(await 发录音点评(me, id, { title: "编造主题", body: "编造要点" })).toMatchObject({ ok: false, 状态: 404 });
    expect(await raw.entCoachTopic.count()).toBe(0);
    expect(await 我的录音草稿(me, 项目)).toEqual([]);
    expect((await 我的录音草稿(me, 项目, "沟通")).map((x) => x.id)).toEqual([id]);
  });
  it("点评录音存不进沟通", async () => {
    const id = await 待确认一条("老板");
    await raw.entCoachRecording.update({ where: { id }, data: { purpose: "点评" } });
    expect(await 存(id)).toEqual(变了);
    expect(await raw.followUp.count()).toBe(0);
    expect((await 行(id)).status).toBe("待确认");
  });
});

describe("保存前后", () => {
  it("没保存：沟通数、客户和项目两行一格不变；主管、系统管理员、切换视图都取不到", async () => {
    const 照 = async () => ({ 沟通: await raw.followUp.count(), 客户: await raw.customer.findMany(), 项目: await raw.project.findMany() });
    const 前 = await 照();
    const id = await 待确认一条();
    expect(await 照()).toEqual(前);
    expect((await 看(id)).status).toBe(200);
    for (const r of ["组长", "老板", "组员"] as const) {
      当(r);
      expect([r, (await 看(id)).status, (await 听(id)).status, (await 弃(id)).status, (await 存(id)).ok]).toEqual([r, 404, 404, 404, false]);
    }
    expect(await raw.followUp.count()).toBe(0);
    当("老板");
    当("甲"); // getCurrentUser 回被看的人
    罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(人.老板).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
    罐.票.set(视图票, await 签视图票(人.老板, 人.甲));
    忘掉企业版范围();
    expect((await 看(id)).status).toBe(403);
    expect((await 听(id)).status).toBe(403);
  });
  it("负责人不能听组员没保存的沟通录音", async () => {
    const id = await 待确认一条("组员");
    await raw.entCoachRecording.update({ where: { id }, data: { status: "已发出" } });
    当("甲");
    expect((await 听(id)).status).toBe(404);
  });
  it("保存：沟通写上、录音已发出并挂上这条；再存一次拒", async () => {
    const id = await 待确认一条();
    const r = await 存(id);
    expect(r).toMatchObject({ ok: true });
    const x = await 行(id);
    expect(x).toMatchObject({ status: "已发出", followUpId: (r as { followUpId: string }).followUpId, topicId: null });
    expect(await 存(id)).toEqual(变了);
    expect(await raw.followUp.count()).toBe(1);
  });
  it("已经挂上沟通的，从草稿那颗「删掉」走要拒，录音还在；没存的照删", async () => {
    const 删草稿 = async (id: string) => 读(await 放弃(请(`/api/coach-rec/${id}/abandon`, { method: "POST", body: JSON.stringify({ 只删草稿: true }) }), 参({ id })));
    const id = await 待确认一条();
    expect(await 存(id)).toMatchObject({ ok: true });
    expect(await 删草稿(id)).toMatchObject({ status: 409, 体: { error: "这条录音已经随沟通存好了，要删请到那条沟通上删" } });
    expect(await 行(id)).toMatchObject({ status: "已发出", deletedAt: null });
    const 没存 = await 待确认一条();
    expect((await 删草稿(没存)).status).toBe(200);
    expect((await 行(没存))?.status).toBe("已放弃");
  });
  it("别的项目的录音、空编号、乱编号：整笔不写", async () => {
    const id = await 待确认一条("老板");
    expect(await 存(id, 乙项目)).toEqual(变了);
    for (const 坏 of ["", "不存在", { not: "" }, []]) expect(await 存(坏)).toEqual({ ok: false, error: "找不到这条录音" });
    expect(await raw.followUp.count()).toBe(0);
    expect((await 行(id)).followUpId).toBeNull();
  });
  it("两个保存同时发只出一条", async () => {
    const id = await 待确认一条();
    const 们 = await Promise.all([存(id), 存(id)]);
    expect(们.filter((x) => x.ok)).toHaveLength(1);
    expect(await raw.followUp.count()).toBe(1);
  });
  it("写沟通后更新录音时报错：两边都回原样", async () => {
    const id = await 待确认一条();
    const 前 = [await raw.customer.findMany(), await raw.project.findMany(), await 行(id)];
    await raw.$executeRawUnsafe(`CREATE TRIGGER "编造报错" BEFORE UPDATE OF "followUpId" ON "EntCoachRecording" BEGIN SELECT RAISE(ABORT, '编造报错'); END`);
    try { expect(await 存(id).then((x) => x.ok, () => false)).toBe(false); }
    finally { await raw.$executeRawUnsafe('DROP TRIGGER "编造报错"'); }
    expect(await raw.followUp.count()).toBe(0);
    expect([await raw.customer.findMany(), await raw.project.findMany(), await 行(id)]).toEqual(前);
  });
});

describe("只有纪要原文附件、内容空", () => {
  it("「无意义沟通不能保存」关着也不存，说清要补什么；带着别的附件照旧能存", async () => {
    await 拨(规则.无意义沟通拦.key, false);
    当("甲");
    const 记 = (摘要: ReturnType<typeof 附件of>) => 以谁的身份(String(登录.user!.id), () => 记项目沟通Action(项目, { type: "PHONE", content: " ", occurredAt: dayjs(起 - 86_400_000).format("YYYY-MM-DD HH:mm"), 阶段: "线索", 下一步: "寄样品" } as never, undefined, 摘要));
    const 原 = 造原文件("编造的原文"), 图 = new File(["x"], "图.png", { type: "image/png" });
    expect(await 记(附件of([原]))).toMatchObject({ ok: false, error: expect.stringContaining("会议纪要原文只作附件留存") });
    expect(await saveFollowUp({ customerId: (await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).customerId, type: "PHONE", title: "", content: "", status: "DONE", occurredAt: new Date(起 - 86_400_000).toISOString(), 附件摘要: 附件of([原]) } as never))
      .toMatchObject({ ok: false, error: expect.stringContaining("会议纪要原文只作附件留存") });
    expect(await raw.followUp.count()).toBe(0);
    expect(await 记(附件of([原, 图]))).toMatchObject({ ok: true });
  });
});

describe("纪要原文附件接口查沟通录音开关", () => {
  it("开关关了不再存原文；关之前存下的那份照旧认", async () => {
    当("甲");
    expect((await 存(undefined)).ok).toBe(true);
    const f = (await raw.followUp.findFirstOrThrow()).id;
    const 传原 = async () => 读(await 以谁的身份(String(登录.user!.id), () => 传附(请(`/api/attachments?followUpId=${f}&tag=${encodeURIComponent("会议纪要原文")}&name=${encodeURIComponent("会议纪要原文.txt")}`, { method: "POST", body: "编造的原文", headers: { "Content-Type": "text/plain" } }))));
    await 拨(沟通键, false);
    expect(await 传原()).toMatchObject({ status: 409, 体: { error: "原文没存：功能已关" } });
    expect(await raw.attachment.count()).toBe(0);
    await 拨(沟通键, true);
    expect((await 传原()).status).toBe(200);
    await 拨(沟通键, false);
    expect((await 传原()).status).toBe(200);
    expect(await raw.attachment.count()).toBe(1);
  });
});

describe("迁移", () => {
  it("老行都是点评、别的格不变、行数不变", () => {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
    const 库 = new DatabaseSync(":memory:");
    const 跑 = (f: string) => 库.exec(fs.readFileSync(path.resolve(__dirname, "../migrations", f), "utf8"));
    跑("162-ent-coach-recording.sql");
    跑("20261214010000-ent-coach-rec-token.sql");
    for (const id of ["a", "b"]) 库.prepare(`INSERT INTO "EntCoachRecording" (id, projectId, authorId, sourceKind, status, updatedAt) VALUES (?, 'p', 'u', '上传', '已发出', 0)`).run(id);
    const 前 = 库.prepare('SELECT * FROM "EntCoachRecording" ORDER BY id').all();
    跑("20261223180000-ent-follow-rec.sql");
    跑("20261223180100-ent-follow-rec-followup.sql");
    跑("20261223180200-ent-follow-rec-followup-idx.sql");
    expect(库.prepare('SELECT * FROM "EntCoachRecording" ORDER BY id').all()).toEqual(前.map((x) => ({ ...(x as object), purpose: "点评", followUpId: null })));
    库.close();
  });
});
