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
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { 只看某人键 } from "@/lib/project-core/org-core";
import { SignJWT } from "jose";
import { readSecret } from "@/lib/secret";
import { 视图票, 签视图票 } from "@/lib/enterprise/view-as";
import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音点评开关键, 停用成员录音 } from "@/lib/enterprise/recording/rec-db";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 清理一轮 } from "@/lib/enterprise/recording/rec-housekeep";
import { 读沟通附件们 } from "@/lib/enterprise/tri-state-attach";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 彻底删除, 清过期, 恢复 } from "@/lib/enterprise/soft-delete";
import { 标没主的沟通录音 } from "@/lib/enterprise/follow-rec-clean";
import { 放回公海 } from "@/lib/project/db";
import { 放弃没发出的录音 } from "@/lib/project/pool-owner";
import { deleteFollowUp, 撤销记一笔 } from "@/app/(app)/customers/[id]/actions";
import { 删除项目 } from "@/app/(app)/projects/actions";
import { 恢复回收站, 彻底删除回收站 } from "@/app/(app)/settings/trash-actions";
import { 放进公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 合并项目 } from "@/app/(app)/customers/merge-actions";
import { 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 夜里扫超时 } from "@/lib/project/nightly";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 算三态 } from "@/lib/enterprise/tri-state";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { beijingDay } from "@/lib/business-clock";
import { 被遮项目们 } from "@/lib/enterprise/market-view-db";
import { 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 认父记录 } from "@/app/api/attachments/access";
import { 沟通附件们 } from "@/lib/attachments";
import { 附件带删权 } from "@/lib/enterprise/follow-attach-del";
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
  // 库里的默认时刻是真钟；文件夹按录的日子分，传文件前就对到固定时钟上，删的时候才找得到
  await raw.entCoachRecording.update({ where: { id }, data: { createdAt: new Date(起) } });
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
  expect(果, JSON.stringify(果)).toMatchObject({ ok: true });
  return { id, fid: 果.followUpId! };
}
const 算录音 = async (fid: string) => (await 读沟通附件们([fid], await 读占位词())).get(fid)?.录音通话 === true;

describe("谁能听、看文字（跟沟通附件一样）", () => {
  it("组员保存成功；组员、负责人、直属上级、系统管理员能听，同级、别的组长不能", async () => {
    const { id } = await 存好一条("组员");
    for (const r of ["组员", "甲", "组长", "老板"] as const) { 当(r); expect([r, await 听码(id)]).toEqual([r, 200]); }
    for (const r of ["乙", "别组长"] as const) { 当(r); expect([r, await 听码(id), (await 作(() => 看(id))).status]).toEqual([r, 404, 404]); }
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
  it("客户进了公海：转写、文件名里的号码打码，领走后负责人又看原文", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    await raw.entCoachRecording.update({ where: { id }, data: { transcript: "编造：打 13800001111 找他", fileName: "面谈13800001111.m4a" } });
    const 文 = async (r: 谁) => { 当(r); const x = await 作(() => 看(id)); expect([r, x.status]).toEqual([r, 200]); return x.体.录音 as { 转写: string; 文件名: string }; };
    expect(await 文("甲")).toMatchObject({ 转写: "编造：打 13800001111 找他", 文件名: "面谈13800001111.m4a" });
    const 客 = await 客户of();
    await raw.customerPool.create({ data: { customerId: 客, userId: 人.老板, at: new Date() } });
    const 码 = await 文("老板");
    expect(JSON.stringify(码)).not.toContain("13800001111");
    expect(码.转写).toContain("编造：打 138");
    expect(码.文件名).toMatch(/^面谈.*\*.*\.m4a$/);
    await raw.customerPool.deleteMany({ where: { customerId: 客 } });
    expect((await 文("甲")).转写).toContain("13800001111");
  });
  it("只负责项目、看不到客户的人看自己录的（只本人传的）：同附件名，号码打码", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    await raw.entCoachRecording.update({ where: { id }, data: { transcript: "编造：打 13800001111 找他", fileName: "面谈13800001111.m4a" } });
    await raw.customer.update({ where: { id: await 客户of() }, data: { salesOwnerId: 人.乙 } });
    当("甲");
    expect(await 作(() => 认父记录({ followUpId: fid }, false))).toMatchObject({ 只本人传的: 人.甲 });
    const x = await 作(() => 看(id));
    expect(x.status).toBe(200);
    expect(JSON.stringify(x.体)).not.toContain("13800001111");
  });
  it("没转成文字的和本来就没有文字的分得开", async () => {
    const { id } = await 存好一条();
    const 见 = async () => (await 作(() => 看(id))).体.录音;
    await raw.entCoachRecording.update({ where: { id }, data: { transcript: null, error: "编造：转写出错" } });
    expect(await 见()).toMatchObject({ 转写: null, 没转成: true });
    await raw.entCoachRecording.update({ where: { id }, data: { error: null } });
    expect(await 见()).toMatchObject({ 转写: null, 没转成: false });
  });
  it("设了「只看某人」：条目、听、看文字、删和沟通附件同一口径", async () => {
    const { id, fid } = await 存好一条();
    for (const [看谁, 能] of [[人.甲, true], [人.乙, false]] as const) {
      const value = JSON.stringify({ [人.别组长]: 看谁 });
      await raw.setting.upsert({ where: { key: 只看某人键 }, update: { value }, create: { key: 只看某人键, value } }); invalidateSettingsCache();
      当("别组长");
      const 附 = !("错" in (await 作(() => 认父记录({ followUpId: fid }, false))));
      expect([看谁, 附, await 听码(id), (await 作(() => 看(id))).status]).toEqual([看谁, 能, 能 ? 200 : 404, 能 ? 200 : 404]);
      expect((await 作(() => 弃(id))).status).toBe(能 ? 403 : 404);
    }
    expect((await 行(id)).deletedAt).toBeNull();
  });
  it("切换视图：已保存的能听、能看文字（同沟通附件），删照旧拒；看不到的人 404，没保存的草稿 403", async () => {
    const { id } = await 存好一条();
    const 草 = await 待确认一条();
    const 会话 = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(人.老板).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));
    const 切 = async (r: 谁) => { 当(r); 罐.票.set("crm_session", 会话); 罐.票.set(视图票, await 签视图票(人.老板, 人[r])); 忘掉企业版范围(); };
    await 切("甲");
    expect([await 听码(id), (await 作(() => 看(id))).status, (await 作(() => 弃(id))).status]).toEqual([200, 200, 403]);
    expect([await 听码(草), (await 作(() => 看(草))).status]).toEqual([403, 403]);
    await 切("乙");
    expect([await 听码(id), (await 作(() => 看(id))).status]).toEqual([404, 404]);
    expect((await 行(id)).deletedAt).toBeNull();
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
    expect(await 听码(草)).toBe(404);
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
    expect(await 听码(id)).toBe(404);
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
    expect(await 听码(id)).toBe(404);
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
    expect(await 听码(id)).toBe(404);
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } });
    expect([await 听码(id), await 文件在(id)]).toEqual([200, true]);
  });
});

/** 库默认的入库时刻是真钟：对到注入的钟上 */
const 对钟 = async (fid: string) => { await raw.followUp.update({ where: { id: fid }, data: { createdAt: new Date() } }); };
const 设规则 = async (x: Record<string, unknown>) => {
  await raw.setting.upsert({ where: { key: "orgRules" }, update: { value: JSON.stringify({ ...默认组织规则, ...x }) }, create: { key: "orgRules", value: JSON.stringify({ ...默认组织规则, ...x }) } });
  invalidateSettingsCache();
};
const 客户of = async (p = 项目) => (await raw.project.findUniqueOrThrow({ where: { id: p } })).customerId;
/** 客户放进公海前要有一个对的号 */
const 补联系人 = async () => { await raw.contact.updateMany({ where: { customerId: await 客户of(), isPrimary: true }, data: { phone: "13800001111" } }); };
/** 快进超过 7 天的用例：声音留 180 天，免得被正常到期删掉、看不出是不是误删 */
const 留半年 = async () => { await raw.setting.upsert({ where: { key: "enterprise.followRec.keepDays" }, update: { value: "180" }, create: { key: "enterprise.followRec.keepDays", value: "180" } }); invalidateSettingsCache(); };
/** 清理跑一轮之后，行没标删、声音没删、文件还在 */
async function 都在(id: string) {
  await 清理一轮();
  expect(await 行(id)).toMatchObject({ status: "已发出", deletedAt: null, audioPurgedAt: null });
  expect(await 文件在(id)).toBe(true);
}
/** 听、看文字两个接口的状态码 */
const 两口 = async (r: 谁, id: string) => { 当(r); return [await 听码(id), (await 作(() => 看(id))).status]; };

describe("走真实入口：已保存的录音都在（验收 5）", () => {
  it("夜里超时回收：项目进了公海，已保存的在，没保存的放弃", async () => {
    await raw.project.updateMany({ data: { createdAt: new Date(起 - 2 * 天) } });
    const { id, fid } = await 存好一条(); await 对钟(fid);
    const 草 = await 待确认一条();
    // 存好以后再开超时回收：开着时记沟通要填下一步时间
    await 设规则({ 超时回收: { ...默认组织规则.超时回收, 开: true, 起算日: null, 节点天数: { 线索验证: 3 }, 外贸节点天数: { 线索验证: 3 } }, 三态: { ...默认组织规则.三态, 开: false } });
    await 留半年();
    快进(10 * 天);
    expect(await 夜里扫超时(new Date())).toBeGreaterThan(0);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).pooledAt).toBeInstanceOf(Date);
    expect((await 行(草)).status).toBe("已放弃");
    await 都在(id);
  });
  it("客户整体放进公海", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    const 草 = await 待确认一条();
    const 客 = await 客户of();
    当("老板");
    await 补联系人();
    const 放 = await 作(async () => 放进公海([客], (await 退回原因选项())[0]));
    expect(放, JSON.stringify(放)).toMatchObject({ ok: true });
    expect(await raw.customerPool.count({ where: { customerId: 客 } })).toBe(1);
    expect((await 行(草)).status).toBe("已放弃");
    await 都在(id);
  });
  it("离职交接：接手人确认后录音在，接手人能听", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    await raw.entMember.update({ where: { userId: 人.乙 }, data: { line: "外贸" } });
    await raw.user.update({ where: { id: 人.甲 }, data: { active: false } });
    await 停用成员录音(人.甲);
    当("老板");
    const r = (await 作(() => 交接全部(人.甲, 人.乙))) as { ok: boolean; 交接?: string };
    expect(r).toMatchObject({ ok: true, 交接: expect.any(String) });
    当("乙");
    expect(await 作(() => 确认交接(r.交接!))).toMatchObject({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).ownerId).toBe(人.乙);
    await 都在(id);
    expect(await 两口("乙", id)).toEqual([200, 200]);
  });
  it("合并项目：并掉的项目上的录音在，负责人照样能听", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    const 留下 = (await raw.project.create({ data: { name: "编造项目丙", customerId: await 客户of(), ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
    当("老板");
    expect(await 作(() => 合并项目(留下, 项目, true))).toMatchObject({ ok: true });
    expect((await raw.followUpProject.findFirstOrThrow({ where: { followUpId: fid } })).projectId).toBe(留下);
    await 都在(id);
    expect(await 两口("甲", id)).toEqual([200, 200]);
  });
  it("项目删进回收站、再从回收站恢复：期间不给听，恢复后又能听", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    await raw.project.create({ data: { name: "编造项目丁", customerId: await 客户of(), ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } }); // 客户名下最后一个项目不能单删
    当("老板");
    expect(await 作(() => 删除项目(项目))).toMatchObject({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).deletedAt).toBeInstanceOf(Date);
    await 都在(id);
    expect(await 两口("甲", id)).toEqual([404, 404]);
    当("老板");
    expect(await 作(() => 恢复回收站("Project", 项目))).toMatchObject({ ok: true });
    await 都在(id);
    expect(await 两口("甲", id)).toEqual([200, 200]);
  });
});

describe("客户回收计时（验收 6）", () => {
  const 计时 = async (客: string) => {
    忘掉企业版范围();
    const 规则 = await 生效组织规则(), 现在 = new Date();
    const c = (await 看全部(async () => 收三态客户(raw as never, [客], 规则, (await 读组织())!, 现在))).get(客)!;
    return { 沟通日: c.事实.最近沟通日, 果: 算三态(c.事实, 规则.三态, beijingDay(现在)) };
  };
  const 开三态 = () => 设规则({ 三态: { ...默认组织规则.三态, 开: true } });
  it("声音到期由清理删掉：计时前后一样，仍算有效", async () => {
    await 开三态();
    const { id, fid } = await 存好一条("甲", { content: "好的" }); await 对钟(fid);
    快进(181 * 天);
    const 客 = await 客户of(), 前 = await 计时(客);
    expect(前.沟通日).toBe(beijingDay(new Date(起 - 天)));
    await 清理一轮();
    expect((await 行(id)).audioPurgedAt).toBeInstanceOf(Date);
    expect(await 文件在(id)).toBe(false);
    expect(await 计时(客)).toEqual(前);
    expect(await 算录音(fid)).toBe(true);
  });
  it("主动删录音：短正文那条不再算，计时跟着重判", async () => {
    await 开三态();
    const { id, fid } = await 存好一条("甲", { content: "好的" }); await 对钟(fid);
    const 客 = await 客户of();
    expect((await 计时(客)).沟通日).toBe(beijingDay(new Date(起 - 天)));
    当("甲");
    expect((await 作(() => 弃(id))).status).toBe(200);
    expect((await 计时(客)).沟通日).toBeNull();
    expect(await 文件在(id)).toBe(false);
  });
});

describe("听和看文字都拒（验收 7）", () => {
  it("被遮的项目：自己建的项目分给了别人，市场管理听不了、看不了；进了组就行", async () => {
    await raw.project.update({ where: { id: 项目 }, data: { creatorId: 人.市场2 } });
    const { id } = await 存好一条();
    当("市场2");
    expect([...(await 作(() => 被遮项目们(登录.user as never, [项目])))]).toEqual([项目]);
    expect(await 两口("市场2", id)).toEqual([404, 404]);
    await raw.projectMember.create({ data: { projectId: 项目, userId: 人.市场2, inviteStatus: "JOINED" } });
    expect(await 两口("市场2", id)).toEqual([200, 200]);
  });
  it("别线公海：本人能听能看，同线的别人不行", async () => {
    const { id, fid } = await 存好一条("组员"); await 对钟(fid);
    const 客 = await 客户of();
    await raw.entMember.update({ where: { userId: 人.组员 }, data: { bizRole: "sales", line: "内贸" } });
    await raw.projectMember.deleteMany({ where: { projectId: 项目 } });
    await raw.customer.update({ where: { id: 客 }, data: { salesOwnerId: 人.老板 } });
    await raw.customerPool.create({ data: { customerId: 客, userId: 人.老板, at: new Date() } });
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(), ownerId: 人.老板 } });
    await 拨(公海按线开关key, true);
    expect(await 两口("组员", id)).toEqual([200, 200]);
    expect(await 两口("乙", id)).toEqual([404, 404]);
  });
  it("回避期：自己放回公海的，自己录的也听不了、看不了", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    expect(await 两口("甲", id)).toEqual([200, 200]);
    快进(天);
    await 补联系人();
    const 放 = await 作(async () => 放进公海([await 客户of()], (await 退回原因选项())[0]));
    expect(放, JSON.stringify(放)).toMatchObject({ ok: true });
    当("甲");
    expect(await 作(() => 认父记录({ followUpId: fid }, false))).toMatchObject({ 错: 冷却内容不显示 });
    expect(await 两口("甲", id)).toEqual([404, 404]);
  });
  it("看不到项目：同级销售不行；组员退了组，自己录的也不行", async () => {
    const { id } = await 存好一条("组员");
    expect(await 两口("乙", id)).toEqual([404, 404]);
    expect(await 两口("组员", id)).toEqual([200, 200]);
    await raw.projectMember.deleteMany({ where: { projectId: 项目 } });
    expect(await 两口("组员", id)).toEqual([404, 404]);
  });
});

describe("彻底删沟通的三条路都走真实入口（验收 8）", () => {
  it("卡片撤销刚记的沟通：录音标删、文件没了，别的录音不动", async () => {
    const { id, fid } = await 存好一条(); await 对钟(fid);
    const 留 = await 存好一条();
    const 客 = await 客户of();
    const 计划 = await raw.followPlan.create({ data: { customerId: 客, ownerId: 人.甲, subject: "编造计划", plannedAt: new Date(), done: true, doneAt: new Date() } });
    当("甲");
    expect(await 作(() => 撤销记一笔({ customerId: 客, 跟进id: fid, 计划id: 计划.id }))).toEqual({ ok: true });
    expect(await raw.followUp.count({ where: { id: fid } })).toBe(0);
    expect((await 行(id)).deletedAt).toBeInstanceOf(Date);
    await 清理一轮();
    expect([await 文件在(id), await 文件在(留.id)]).toEqual([false, true]);
  });
  it("回收站：进去不给听、恢复又能听、再彻底删文件没了", async () => {
    const { id, fid } = await 存好一条();
    const 客 = await 客户of();
    当("老板");
    expect(await 作(() => deleteFollowUp(fid, 客))).toMatchObject({ ok: true });
    await 都在(id);
    expect(await 两口("甲", id)).toEqual([404, 404]);
    当("老板");
    expect(await 作(() => 恢复回收站("FollowUp", fid))).toMatchObject({ ok: true });
    expect(await 两口("甲", id)).toEqual([200, 200]);
    当("老板");
    expect(await 作(() => deleteFollowUp(fid, 客))).toMatchObject({ ok: true });
    expect(await 作(() => 彻底删除回收站("FollowUp", fid))).toMatchObject({ ok: true });
    await 清理一轮();
    expect([(await 行(id)).deletedAt instanceof Date, await 文件在(id)]).toEqual([true, false]);
  });
  it("回收站满 30 天自动清：没到期不动，到期后文件没了", async () => {
    const { id, fid } = await 存好一条();
    当("老板");
    expect(await 作(async () => deleteFollowUp(fid, await 客户of()))).toMatchObject({ ok: true });
    await 留半年();
    快进(29 * 天);
    await 清过期(new Date());
    await 都在(id);
    快进(32 * 天);
    await 清过期(new Date());
    await 清理一轮();
    expect([(await 行(id)).deletedAt instanceof Date, await 文件在(id)]).toEqual([true, false]);
  });
});

describe("沟通列表带上已存录音（单 3）", () => {
  const 列 = (ids: string[]) => 沟通附件们(raw, ids);
  it("一批沟通只查一次；没保存的、删了的不列；行里没有文件名和转写", async () => {
    const a = await 存好一条(), b = await 存好一条();
    await 待确认一条();
    const 查 = vi.spyOn(raw.entCoachRecording, "findMany");
    const 表 = await 列([a.fid, b.fid, "没有这条"]);
    expect(查).toHaveBeenCalledTimes(1);
    查.mockRestore();
    expect([...表.keys()].sort()).toEqual([a.fid, b.fid].sort());
    expect(表.get(a.fid)).toMatchObject([{ id: a.id, name: "沟通录音", 有文件: true, 传的人: 人.甲, 录音: { 声音已删: false } }]);
    expect(JSON.stringify([...表.values()])).not.toMatch(/面谈|编造的转写/);
    当("甲");
    expect((await 作(() => 弃(a.id))).status).toBe(200);
    expect((await 列([a.fid])).size).toBe(0);
  });
  it("开关关了照样列；声音到期后还在、写明已删，文字接口还给", async () => {
    const { id, fid } = await 存好一条();
    await 拨(沟通键, false);
    await 拨(录音点评开关键, false);
    expect((await 列([fid])).get(fid)).toHaveLength(1);
    await raw.entCoachRecording.update({ where: { id }, data: { audioPurgedAt: new Date() } });
    expect((await 列([fid])).get(fid)).toMatchObject([{ 有文件: false, 录音: { 声音已删: true } }]);
    当("甲");
    expect((await 作(() => 看(id))).体).toMatchObject({ 录音: { 转写: "编造的转写", 能听: false, 声音已删: true } });
  });
  it("页面给的删钮和接口一致：本人 30 分钟内、系统管理员；负责人之外的组员、过后的本人没有", async () => {
    const { id, fid } = await 存好一条();
    const 钮 = async (r: 谁) => { 当(r); const a = 附件带删权({ id: 人[r] }, await 读组织(), (await 列([fid])).get(fid)![0]); return a.可删 === "总" || (!!a.删截止 && Date.now() <= Date.parse(a.删截止)); };
    const 接口 = async (r: 谁) => { 当(r); return ((await 作(() => 看(id))).体.录音 as { 能删: boolean }).能删; };
    for (const [过, 期望] of [[29, { 甲: true, 组员: false, 老板: true }], [31, { 甲: false, 组员: false, 老板: true }]] as const) {
      快进(过 * 分);
      for (const r of ["甲", "组员", "老板"] as const) expect([r, 过, await 钮(r), await 接口(r)]).toEqual([r, 过, 期望[r], 期望[r]]);
    }
  });
});
