/** 识别得晚的沟通录音挂回已存的沟通（T-1427）。库和造数照 ent-follow-rec-saved。 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import dayjs from "dayjs";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-t1427-"));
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
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  (raw as unknown as { $on: (e: string, f: () => void) => void }).$on("query", () => { const g = globalThis as { __q?: number }; g.__q = (g.__q ?? 0) + 1; });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
// 转写通道和 ffmpeg 自检当配好了：这里只核权限和状态，不真转写
vi.mock("@/lib/enterprise/asr/channel", async (原) => ({ ...(await 原<object>()), 选通道: async () => ({}) }));
vi.mock("@/lib/enterprise/asr/ffmpeg", async (原) => ({ ...(await 原<object>()), ffmpeg自检: async () => ({ ok: true }) }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音点评开关键 } from "@/lib/enterprise/recording/rec-db";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 读沟通附件们 } from "@/lib/enterprise/tri-state-attach";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 查可挂录音, 挂上录音, 录音挂别处话 } from "@/lib/enterprise/follow-rec-attach";
import { GET as 查接口, POST as 挂接口 } from "@/app/api/coach-rec/follow/attach/route";
import { 认父记录 } from "@/app/api/attachments/access";
import { 录音根 } from "@/lib/enterprise/recording/rec-store";
import { POST as 开始 } from "@/app/api/coach-rec/start/route";
import { PUT as 传片 } from "@/app/api/coach-rec/[id]/chunk/[seg]/[seq]/route";
import { POST as 传完 } from "@/app/api/coach-rec/[id]/finish/route";
import { POST as 放弃 } from "@/app/api/coach-rec/[id]/abandon/route";
import { GET as 进度 } from "@/app/api/coach-rec/[id]/status/route";
import { GET as 原声 } from "@/app/api/coach-rec/[id]/audio/route";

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
const 听 = async (id: string, 头?: Record<string, string>) => 原声(请(`/api/coach-rec/${id}/audio`, { headers: 头 }), 参({ id }));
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
const 存 = (录音id: unknown, p = 项目, x: Record<string, unknown> = {}, 摘要?: Record<string, boolean>) => 以谁的身份(String(登录.user!.id), () => 记项目沟通Action(p, { type: "PHONE", content: "编造：电话里聊了报价和交期，对方要样品", occurredAt: dayjs(起 - 86_400_000).format("YYYY-MM-DD HH:mm"), 阶段: "线索", 明确回复: true, 下一步: "把样品寄过去", 录音id, ...x } as never, undefined, 摘要 as never));

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
}, 60_000);
/** 固定时钟：只换 Date，不动定时器 */
const 起 = 20_800 * 86_400_000 + 4 * 3_600_000;
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"], now: 起 }); await 建(); });
beforeEach(async () => { await 拨(录音点评开关键, true); await 拨(沟通键, true); await raw.setting.create({ data: { key: 首条起键, value: JSON.stringify(new Date(0).toISOString()) } }); invalidateSettingsCache(); });
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => { await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });


const 分 = 60_000;
const 作 = <T,>(f: () => Promise<T>) => 以谁的身份(String(登录.user!.id), f);
async function 存好一条(r: 谁 = "甲", x: Record<string, unknown> = {}) {
  const id = await 待确认一条(r);
  const 果 = (await 存(id, 项目, x)) as { ok: boolean; followUpId?: string; error?: string };
  expect(果, JSON.stringify(果)).toMatchObject({ ok: true });
  return { id, fid: 果.followUpId! };
}
const 算录音 = async (fid: string) => (await 读沟通附件们([fid], await 读占位词())).get(fid)?.录音通话 === true;

const 我 = () => 登录.user as unknown as Parameters<typeof 挂上录音>[0];
/** 先存一条没带录音的沟通（录音这时还没识别好） */
async function 先存(r: 谁 = "甲", p = 项目): Promise<string> {
  当(r);
  const 果 = (await 存(undefined, p)) as { ok: boolean; followUpId?: string };
  expect(果, JSON.stringify(果)).toMatchObject({ ok: true });
  return 果.followUpId!;
}
const 查 = async (...ids: string[]) => Object.fromEntries(Object.entries(await 作(() => 查可挂录音(我(), ids))).map(([k, v]) => [k, v.map((x) => x.id)]));
const 挂 = (fid: string, id: string) => 作(() => 挂上录音(我(), fid, id));

describe("识别得晚的录音挂回已存的沟通（T-1427）", () => {
  it("沟通先存、录音后识别好：列出来、挂上后算录音通话；接口走得通", async () => {
    const fid = await 先存();
    expect(await 查(fid)).toEqual({});
    const id = await 待确认一条();
    expect(await 查(fid)).toEqual({ [fid]: [id] });
    expect(await 算录音(fid)).toBe(false);
    const g = await 作(() => 查接口(请(`/api/coach-rec/follow/attach?ids=${fid}`)));
    expect(await g.json()).toMatchObject({ ok: true, 们: { [fid]: [{ id }] } });
    const p = await 作(() => 挂接口(请("/api/coach-rec/follow/attach", { method: "POST", body: JSON.stringify({ followUpId: fid, 录音id: id }) })));
    expect(p.status).toBe(200);
    expect(await 行(id)).toMatchObject({ status: "已发出", followUpId: fid });
    expect(await 算录音(fid)).toBe(true);
  });
  it("同一项目两条沟通都看得到，挂了一条另一条就没了；另一个页面再挂说清", async () => {
    const a = await 先存(), b = await 先存();
    const id = await 待确认一条();
    expect(await 查(a, b)).toEqual({ [a]: [id], [b]: [id] });
    expect(await 挂(a, id)).toEqual({ ok: true });
    expect(await 查(a, b)).toEqual({});
    expect(await 挂(b, id)).toMatchObject({ ok: false, error: 录音挂别处话 });
    expect(await 挂(a, id)).toEqual({ ok: true }); // 连点、回包丢了再点
    expect((await 行(id)).followUpId).toBe(a);
  });
  it("别人的录音、别的项目的录音看不到，也挂不上", async () => {
    const fid = await 先存();
    const 别人 = await 待确认一条("组员");
    const 别处 = await 待确认一条();
    await raw.entCoachRecording.update({ where: { id: 别处 }, data: { projectId: 乙项目 } });
    当("甲");
    expect(await 查(fid)).toEqual({});
    for (const id of [别人, 别处]) expect(await 挂(fid, id)).toMatchObject({ ok: false });
  });
  it("别人记的沟通不给挂", async () => {
    const fid = await 先存("甲");
    const id = await 待确认一条("组员");
    expect(await 查(fid)).toEqual({});
    expect(await 挂(fid, id)).toMatchObject({ ok: false, 状态: 404 });
  });
  it("识别失败的照样能挂；声音删了又没文字的不列", async () => {
    const fid = await 先存();
    const id = await 待确认一条();
    await raw.entCoachRecording.update({ where: { id }, data: { status: "整理失败" } });
    expect(await 查(fid)).toEqual({ [fid]: [id] });
    await raw.entCoachRecording.update({ where: { id }, data: { audioPurgedAt: new Date(), transcript: null } });
    expect(await 查(fid)).toEqual({});
    expect(await 挂(fid, id)).toMatchObject({ ok: false });
  });
  it("沟通已删的不给挂", async () => {
    const fid = await 先存();
    const id = await 待确认一条();
    await raw.followUp.update({ where: { id: fid }, data: { deletedAt: new Date() } });
    expect(await 查(fid)).toEqual({});
    expect(await 挂(fid, id)).toMatchObject({ ok: false, 状态: 404 });
  });
  it("项目转走：跟补传附件同一个结论", async () => {
    const fid = await 先存();
    const id = await 待确认一条();
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 人.乙 } });
    忘掉企业版范围();
    const 权 = await 作(() => 认父记录({ followUpId: fid }, true));
    const 能 = !("错" in 权);
    expect(Object.keys(await 查(fid))).toEqual(能 ? [fid] : []);
    expect((await 挂(fid, id)).ok).toBe(能);
  });
  it("开关关着：什么都没有", async () => {
    const fid = await 先存();
    const id = await 待确认一条();
    await 拨(沟通键, false);
    expect(await 查(fid)).toEqual({});
    expect(await 挂(fid, id)).toMatchObject({ ok: false, 状态: 403 });
  });
  it("50 条沟通一起查：语句数不跟着条数涨", async () => {
    const 一条 = await 先存();
    await 待确认一条();
    const 原 = await raw.followUp.findUniqueOrThrow({ where: { id: 一条 }, include: { projectNode: true } });
    const ids = [一条];
    for (let i = 1; i < 50; i++) {
      ids.push((await raw.followUp.create({ data: { type: "PHONE", title: "编造", content: "编造", customerId: 原.customerId, ownerId: 原.ownerId, projectNode: { create: { projectId: 项目, node: 原.projectNode!.node } } } })).id);
    }
    const g = globalThis as { __q?: number };
    const 量 = async (们: string[]) => { g.__q = 0; expect(Object.keys(await 查(...们))).toHaveLength(们.length); return g.__q!; };
    const 一 = await 量([一条]), 五十 = await 量(ids);
    expect(一).toBeGreaterThan(0);
    expect(五十).toBeLessThanOrEqual(一 + 5);
  });
  it("挂上记一条操作日志，连点不再记", async () => {
    const fid = await 先存();
    const id = await 待确认一条();
    await 挂(fid, id);
    await 挂(fid, id);
    expect(await raw.auditLog.findMany({ where: { action: "recording-attach" }, select: { entityId: true, userId: true } })).toEqual([{ entityId: id, userId: 人.甲 }]);
  });
});
