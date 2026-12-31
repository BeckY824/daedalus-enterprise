/**
 * 自建项目夜里作废，飞书早上补推一次（T-1795）：真入口建项目 → 钟上作废 → 看飞书真发了几条。
 * 夜里作废时刻不变、站内当场有；飞书留到免打扰结束后第一遍推，只推一次。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 钟上共享确认 } from "@/lib/enterprise/share-confirm";
import { 看待确认 } from "@/lib/enterprise/soft-delete-core";
import { 设免打扰, 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 免打扰开关key } from "@/lib/enterprise/quiet-hours";
import { notify, 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌, 换推送队列, 收拾卡住的推送 } from "@/packs/feishu/lib/feishu-push";
import { 北京日期 } from "./helpers/beijing-date";

const 分 = 60_000;
const 时 = 60 * 分;
const 夜 = new Date(1_700_000_000_000); // 注入的固定时钟（北京 06:13，在默认免打扰里）
const 后 = (毫秒: number) => new Date(夜.getTime() + 毫秒);
const 早 = 后(2 * 时 + 17 * 分); // 北京 08:30 刚过
const 早前 = 后(2 * 时 + 16 * 分); // 北京 08:29

const 人 = { D: "np_dir", M: "np_mgr", A: "np_owner" };
const 环境 = { ...process.env };
let fetchMock: ReturnType<typeof vi.fn>;
let 序 = 0;
const 回 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
/** 飞书上真发出去的条数 */
const 发了 = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/im/v1/messages")).length;
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 作废通知 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "share-confirm:expire:" } }, orderBy: { userId: "asc" } });
const 状态们 = async () => (await 作废通知()).map((n) => n.feishuStatus);
const 扫 = async (t: Date) => { const r = await 钟上共享确认(t); await 等通知推完(); return r; };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  设公司自定日([]); 设免打扰(undefined);
  清飞书推送令牌(); 换推送队列({ 每秒: 1000 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  process.env.ENT_FEISHU_APP_ID = "cli_test";
  process.env.ENT_FEISHU_APP_SECRET = "s3cr3t";
  process.env.ENT_PUBLIC_URL = "https://crm.example.test/";
  fetchMock = vi.fn(async (url: string) => (String(url).includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 0, data: { message_id: "om_1" } })));
  vi.stubGlobal("fetch", fetchMock);
  for (const id of Object.values(人)) await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, title: "", role: id === 人.D ? "ADMIN" : "SALES", password: "x", feishuOpenId: `ou_${id}` } });
  await prisma.entMember.createMany({ data: [
    { userId: 人.D, bizRole: "director" }, { userId: 人.M, bizRole: "sales_mgr", line: "内贸" }, { userId: 人.A, bizRole: "sales", line: "内贸", managerId: 人.M },
  ] });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.共享确认.key, true);
  await setSetting(飞书推送开关键, true);
  重算();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); process.env = { ...环境 };
  设免打扰(undefined); 换推送队列(); 重算();
});

/** M 在 A 的客户下自建项目，申请时刻改成 申请于；建项目那几条推完再清零计数 */
async function 申请(申请于: Date) {
  mocks.user = { ...mocks.user, id: 人.M, name: 人.M };
  const cid = (await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: 人.A, contacts: { create: { name: `联系人${序}`, phone: `1380000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
  const r = await 以谁的身份(人.M, () => 给客户建项目({
    customerId: cid,
    项目: { name: `新项目${序}`, amount: 0, currency: "CNY", ownerId: 人.M, 业务线: "内贸" },
    跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
  }));
  if (!r.ok) throw new Error(`没建成：${r.error}`);
  await 看待确认(() => prisma.entShareConfirm.update({ where: { projectId: r.projectId }, data: { createdAt: 申请于 } }));
  await 等通知推完();
  fetchMock.mockClear();
  return { cid, pid: r.projectId };
}
const 满了 = 后(-24 * 时);

describe("夜里作废，早上补推飞书", () => {
  it("夜里满 24 小时：当场作废、站内当场有；08:29 不推，08:30 后第一遍推（没有别的待确认单也推），再跑不再推", async () => {
    const { pid } = await 申请(满了);
    expect(await 扫(夜)).toMatchObject({ 作废: 1 });
    expect((await 看待确认(() => prisma.entShareConfirm.findUniqueOrThrow({ where: { projectId: pid } }))).decidedAt).toEqual(夜);
    expect((await 作废通知()).map((n) => n.userId)).toEqual([人.M, 人.A].sort());
    await 扫(早前);
    expect(发了()).toBe(0);
    expect(await 看待确认(() => prisma.entShareConfirm.count({ where: { state: "待确认" } }))).toBe(0);
    await 扫(早);
    expect(发了()).toBe(2);
    expect(await 状态们()).toEqual(["已推", "已推"]);
    await 扫(后(3 * 时));
    expect(发了()).toBe(2);
    expect(await 作废通知()).toHaveLength(2);
  });

  it.each([
    ["客户已删", async (cid: string) => { await prisma.customer.update({ where: { id: cid }, data: { deletedAt: 夜 } }); }],
    ["客户已进公海", async (cid: string) => { await prisma.customerPool.create({ data: { customerId: cid } }); }],
  ])("夜里因%s作废：早上推给建的人一次", async (_, 弄) => {
    const { cid } = await 申请(后(-时));
    await 弄(cid);
    expect(await 扫(夜)).toMatchObject({ 作废: 1 });
    expect(await 作废通知()).toHaveLength(1);
    expect(发了()).toBe(0);
    await 扫(早); await 扫(后(3 * 时));
    expect(发了()).toBe(1);
    expect(await 状态们()).toEqual(["已推"]);
  });

  it("夜里因建的人停用作废：早上也轮到这条，账号已停用照推送的规矩不发、写明原因", async () => {
    await 申请(后(-时));
    await prisma.user.update({ where: { id: 人.M }, data: { active: false } });
    重算();
    expect(await 扫(夜)).toMatchObject({ 作废: 1 });
    await 扫(早);
    expect(发了()).toBe(0);
    expect((await 作废通知())[0]).toMatchObject({ feishuStatus: "没推", feishuError: "账号已停用" });
  });

  it("夜里跑多遍：不推；收拾卡住的推送也不把它记成失败，早上照推", async () => {
    await 申请(满了);
    await 扫(夜); await 扫(后(分)); await 扫(后(时));
    // 通知行的建时是库里写的真实时刻，以它为准往后推 8 小时
    await 收拾卡住的推送(new Date((await 作废通知())[0].createdAt.getTime() + 8 * 时), true);
    expect(发了()).toBe(0);
    expect(await 状态们()).toEqual(["没推", "没推"]);
    await 扫(早);
    expect(发了()).toBe(2);
  });

  it("早上两个进程同时跑：同一条只推一遍", async () => {
    await 申请(满了);
    await 扫(夜);
    await Promise.all([钟上共享确认(早), 钟上共享确认(早), 钟上共享确认(早)]);
    await 等通知推完();
    expect(发了()).toBe(2);
    expect(await 状态们()).toEqual(["已推", "已推"]);
  });
});

describe("不该变的", () => {
  it("白天作废：当场推，之后不再推", async () => {
    await 申请(满了);
    await 扫(早);
    expect(发了()).toBe(2);
    await 扫(后(3 * 时));
    expect(发了()).toBe(2);
  });

  it("免打扰关着：夜里作废当场推", async () => {
    await setSetting(免打扰开关key, false); 重算(); 设免打扰(undefined, false); // 进程里那份有几秒缓存，一起换
    await 申请(满了);
    await 扫(夜);
    expect(发了()).toBe(2);
    await 扫(早);
    expect(发了()).toBe(2);
  });

  it("别处「只发站内」的旧通知：早上不被带着推", async () => {
    await notify([人.A], { kind: "分配", title: "只在站内看", key: "np:only", 不推飞书: true });
    await 申请(满了);
    await 扫(夜); await 扫(早);
    expect(发了()).toBe(2);
    expect(await prisma.entNotice.findFirstOrThrow({ where: { dedupeKey: "np:only" } })).toMatchObject({ feishuStatus: "没推", feishuError: "只发站内" });
  });
});
