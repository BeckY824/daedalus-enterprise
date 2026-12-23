/**
 * 沟通录音后端后半（T-0519 单 1b）：保存后谁能听、看文字、删，短正文认录音、到期后仍有效，进公海 / 停用 / 回收站不误删，彻底删沟通后文件也没了。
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-follow-rec-saved-"));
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
vi.mock("@/lib/settings", async (原) => { const m = await 原<typeof import("@/lib/settings")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/lib/enterprise/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音点评开关键, 停用成员录音 } from "@/lib/enterprise/coach-rec-db";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 清理一轮 } from "@/lib/enterprise/coach-rec-housekeep";
import { 读沟通附件们 } from "@/lib/enterprise/tri-state-attach";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 彻底删除, 清过期, 恢复 } from "@/lib/enterprise/soft-delete";
import { 标没主的沟通录音 } from "@/lib/enterprise/follow-rec-clean";
import { 放回公海 } from "@/lib/project/db";
import { 放弃没发出的录音 } from "@/lib/project/pool-owner";
import { deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 录音根 } from "@/lib/enterprise/coach-rec-store";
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
  const 客户 = (await raw.customer.create({ data: { name: "编造客户甲", phone: "13800001111", salesOwnerId: 人.甲, bizLine: "外贸" } })).id;
  项目 = (await raw.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  const 乙客户 = (await raw.customer.create({ data: { name: "编造客户乙", phone: "13800002222", salesOwnerId: 人.乙, bizLine: "内贸" } })).id;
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


const 分 = 60_000, 天 = 24 * 60 * 分;
const 快进 = (毫秒: number) => { vi.setSystemTime(起 + 毫秒); };
const 作 = <T,>(f: () => Promise<T>) => 以谁的身份(String(登录.user!.id), f);
const 文件在 = async (id: string) => { const x = await 行(id); return !!x.audioPath && fs.existsSync(path.join(录音根(), x.audioPath)); };
const 听码 = async (id: string) => (await 作(() => 听(id))).status;
async function 存好一条(r: 谁 = "甲", x: Record<string, unknown> = {}) {
  const id = await 待确认一条(r);
  const 果 = (await 存(id, 项目, x)) as { ok: boolean; followUpId?: string; error?: string };
  expect(果).toMatchObject({ ok: true });
  return { id, fid: 果.followUpId! };
}
const 算录音 = async (fid: string) => (await 读沟通附件们([fid], await 读占位词())).get(fid)?.录音通话 === true;

describe("谁能听、看文字（跟沟通附件一样）", () => {
  it("组员保存成功；组员、负责人、直属上级、系统管理员能听，同级、别的组长不能", async () => {
    const { id } = await 存好一条("组员");
    for (const r of ["组员", "甲", "组长", "老板"] as const) { 当(r); expect([r, await 听码(id)]).toEqual([r, 200]); }
    for (const r of ["乙", "别组长"] as const) { 当(r); expect([r, await 听码(id), (await 作(() => 看(id))).status]).toEqual([r, 403, 404]); }
  });
  it("教练看文字、文件名打码，负责人看原文", async () => {
    const { id } = await 存好一条();
    await raw.entCoachRecording.update({ where: { id }, data: { transcript: "编造：打 13800001111 找他", fileName: "13800001111.m4a" } });
    当("甲");
    expect(JSON.stringify((await 作(() => 看(id))).体)).toContain("13800001111");
    当("教练");
    const 见 = await 作(() => 看(id));
    expect(见.status).toBe(200);
    expect(JSON.stringify(见.体)).not.toContain("13800001111");
  });
  it("开关都关了，已保存的照常能听", async () => {
    const { id } = await 存好一条();
    await 拨(沟通键, false); await 拨(录音点评开关键, false);
    expect(await 听码(id)).toBe(200);
  });
  it("没保存的草稿：本人看不到项目也能听，别人不能", async () => {
    const id = await 待确认一条("乙").catch(() => null);
    expect(id).toBeNull(); // 乙在这个项目上录不了
    const 草 = await 待确认一条("甲");
    await raw.entCoachRecording.update({ where: { id: 草 }, data: { authorId: 人.乙 } });
    当("乙");
    expect(await 听码(草)).toBe(200);
    当("甲");
    expect(await 听码(草)).toBe(403);
  });
});

describe("短正文和有效判定", () => {
  it("短正文带录音能存、算录音；不带录音、编号是假的、别人的都拒", async () => {
    const { fid } = await 存好一条("甲", { content: "好的" });
    expect(await 算录音(fid)).toBe(true);
    当("甲");
    expect((await 存(undefined, 项目, { content: "好的" })).ok).toBe(false);
    expect((await 存("zbuzaizheli", 项目, { content: "好的" }, { 录音通话: true })).ok).toBe(false);
    const 别人的 = await 待确认一条("组员");
    当("甲");
    expect((await 存(别人的, 项目, { content: "好的" }, { 录音通话: true })).ok).toBe(false);
    expect(await raw.followUp.count()).toBe(1);
  });
  it("声音到期删后仍算、客户计时那几格不变；主动删录音后不算", async () => {
    const { id, fid } = await 存好一条("甲", { content: "好的" });
    const 客户 = () => raw.customer.findFirstOrThrow({ where: { salesOwnerId: 人.甲 } });
    const 前 = await 客户();
    await raw.entCoachRecording.update({ where: { id }, data: { audioPurgedAt: new Date(起) } });
    expect(await 算录音(fid)).toBe(true);
    expect(await 客户()).toEqual(前);
    expect(await 听码(id)).toBe(403);
    expect((await 作(() => 弃(id))).status).toBe(200);
    expect(await 算录音(fid)).toBe(false);
  });
});

describe("删", () => {
  it("保存后 29 分钟本人能删、文件没了；31 分钟不能，系统管理员能", async () => {
    const 早 = await 存好一条();
    快进(29 * 分);
    expect((await 作(() => 弃(早.id))).status).toBe(200);
    expect(await 文件在(早.id)).toBe(false);
    快进(0);
    const 晚 = await 存好一条();
    快进(31 * 分);
    expect((await 作(() => 弃(晚.id))).status).toBe(403);
    expect(await 文件在(晚.id)).toBe(true);
    当("老板");
    expect((await 作(() => 弃(晚.id))).status).toBe(200);
    expect(await 文件在(晚.id)).toBe(false);
  });
  it("别人删不了刚保存的", async () => {
    const { id } = await 存好一条("组员");
    当("甲");
    expect((await 作(() => 弃(id))).status).toBe(403);
    expect((await 行(id)).deletedAt).toBeNull();
  });
  it("沟通进回收站不给听、恢复后又能听；彻底删后文件没了", async () => {
    const { id, fid } = await 存好一条();
    const 客户id = (await raw.followUp.findUniqueOrThrow({ where: { id: fid } })).customerId;
    当("老板");
    expect(await 作(() => deleteFollowUp(fid, 客户id))).toMatchObject({ ok: true });
    expect(await 听码(id)).toBe(403);
    expect(await 作(() => 恢复(登录.user as never, "FollowUp", fid))).toMatchObject({ ok: true });
    expect(await 听码(id)).toBe(200);
    expect(await 作(() => deleteFollowUp(fid, 客户id))).toMatchObject({ ok: true });
    expect(await 作(() => 彻底删除(登录.user as never, "FollowUp", fid))).toMatchObject({ ok: true });
    expect((await 行(id)).deletedAt).toBeInstanceOf(Date);
    await 清理一轮();
    expect(await 文件在(id)).toBe(false);
  });
  it("回收站到期自动清、直接真删那条路：录音跟着标删，别的录音不动", async () => {
    const 甲条 = await 存好一条(), 乙条 = await 存好一条(), 留 = await 存好一条();
    await raw.followUp.update({ where: { id: 甲条.fid }, data: { deletedAt: new Date(起 - 31 * 天) } });
    await 清过期();
    expect((await 行(甲条.id)).deletedAt).toBeInstanceOf(Date);
    await raw.$transaction(async (tx) => { await tx.followUp.delete({ where: { id: 乙条.fid } }); await 标没主的沟通录音(tx); });
    expect((await 行(乙条.id)).deletedAt).toBeInstanceOf(Date);
    await 清理一轮();
    expect([await 文件在(甲条.id), await 文件在(乙条.id), await 文件在(留.id)]).toEqual([false, false, true]);
  });
});

describe("已保存的不误删", () => {
  it("放回公海、进公海清录音、停用本人、清理一轮之后行和文件都在；没保存的照旧放弃", async () => {
    const { id } = await 存好一条();
    const 草 = await 待确认一条();
    expect(await 作(() => 放回公海(登录.user as never, 项目, undefined, { 跳过限额: true, 验证放行: true, 分配放行: true }))).toMatchObject({ ok: true });
    await raw.$transaction((tx) => 放弃没发出的录音(tx, [项目]));
    await 停用成员录音(人.甲);
    await 清理一轮();
    expect(await 行(id)).toMatchObject({ status: "已发出", deletedAt: null, audioPurgedAt: null });
    expect([await 文件在(id), (await 行(草)).status]).toEqual([true, "已放弃"]);
  });
  it("项目进回收站再恢复：期间不给听，恢复后又能听", async () => {
    const { id } = await 存好一条();
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(起) } });
    await 清理一轮();
    expect(await 听码(id)).toBe(403);
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    expect([await 听码(id), await 文件在(id)]).toEqual([200, true]);
  });
});
