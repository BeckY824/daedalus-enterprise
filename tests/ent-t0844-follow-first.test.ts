/**
 * T-0844（Even E-1607 3A）：批量自动分配时同一位客户勾了几条，超时自动转时几条跟着第一条给同一位，不把客户拆开；
 * 那位接不了（停用、线不对、排除名单里、暂停参与）照原规则另挑。名字、号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
  汇总: [] as { 人: string; 条: number }[],
  单条: [] as string[][],
  读后: null as null | ((id: string) => Promise<void>),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
// 飞书不真发：只记合成的那条发给谁、合了几条，和逐条推的（发送队列按钟节流，假时钟下不走）
vi.mock("@/packs/feishu/lib/feishu-push", async (原) => ({
  ...(await 原<object>()),
  推汇总: async (人: string, ids: string[]) => { mocks.汇总.push({ 人, 条: ids.length }); },
  推通知们: async (ids: string[]) => { mocks.单条.push(ids); },
}));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
// 并发用例要定先后：读完「第一条给了谁」后插一个钩子（默认空）
vi.mock("@/lib/enterprise/overdue-follow", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/overdue-follow")>();
  return { ...m, 超时跟随人: async (...a: Parameters<typeof m.超时跟随人>) => { const r = await m.超时跟随人(...a); await mocks.读后?.(a[1]); return r; } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key, 我分出去的 } from "@/lib/enterprise/lead-assign";
import { 超时转扫一遍, 超时转生效key, 超时通知种类 } from "@/lib/enterprise/reply-overdue";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 批量自动分配, 撤销自动分配, 超时转出 } from "@/app/(app)/leads/assign-actions";
import { 存回收上限, 回收事件key, 认回收事件 } from "@/lib/enterprise/recycle-cap";
import { 设停表开关 } from "@/lib/enterprise/stop-clock-settings";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { getSetting } from "@/lib/settings";
import { 超时转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";

// 北京工作日上午 10:00
const 起 = new Date(1_700_013_600_000);
const 过 = (分: number) => new Date(起.getTime() + 分 * 60_000);
let 市场: string, 号 = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 起 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  const 老板 = await 人("boss", "director");
  市场 = await 人("mkt", "marketing_mgr");
  for (const k of ["jia", "yi", "bing", "ding"]) await 人(k, "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
  await setSetting(超时转生效key, 过(-24 * 60).toISOString());
  invalidateSettingsCache();
  mocks.user = { ...mocks.user, id: 市场, name: "mkt" };
});
afterEach(async () => { await 等通知推完(); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(() => prisma.$disconnect());

const 建客户 = async () => (await prisma.customer.create({ data: { name: `批量客户${++号}`, phone: `1370001${String(号).padStart(4, "0")}`, salesOwnerId: 市场, bizLine: "内贸" } })).id;
const 建线索 = async (customerId: string, extra: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: `线索${++号}`, customerId, ownerId: 市场, creatorId: 市场, phase: "线索", node: "潜客培育", bizLine: "内贸", ...extra } })).id;
const 分 = async (ids: string[]) => {
  const r = await 批量自动分配(ids, { 项目: true });
  if (!r.ok) throw new Error(r.error);
  return r.结果;
};
/** 留痕、分配、建档的时刻是数据库引擎按真实时钟写的（假时钟管不到）：统一挪到 起 */
const 钉到起 = async () => {
  await prisma.project.updateMany({ data: { createdAt: 起 } });
  await prisma.projectNodeLog.updateMany({ data: { at: 起 } });
  await prisma.entLeadAssign.updateMany({ data: { createdAt: 起 } });
  await prisma.customerOwnerLog.updateMany({ data: { at: 起 } });
};
const 换人痕 = (projectId: string) => prisma.projectNodeLog.findMany({ where: { projectId, kind: { in: ["transfer", "pool-claim"] } } });
const 负责人 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 计数的 = () => prisma.entLeadAssign.count({ where: { counted: true } });

/** 照超时转的入参调一次：排除现负责人（和本轮超时过、放弃过的人） */
const 转 = async (id: string, 原: string, 另排除: string[] = []) => {
  const r = await 超时转出(超时转令牌, 系统操作人, id, 原, [原, ...另排除], "超时未跟进自动转", 过(93));
  if (!r.ok) throw new Error(r.error);
  return r.接手人Id;
};
/** 一位客户勾 n 条一起分出去 */
const 一起分 = async (n = 3) => {
  const C = await 建客户();
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push(await 建线索(C));
  await 分(ids);
  return { C, ids, 原: await 负责人(ids[0]) };
};
const 客户负责人 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 记录 = (projectId: string, toUserId: string) => prisma.entLeadAssign.findFirstOrThrow({ where: { projectId, toUserId } });

describe("超时自动转：同一位客户一起分的几条跟着第一条", () => {
  it("同一轮一起超时：都给同一位、只占一个名额，客户跟过去", async () => {
    const { C, ids, 原 } = await 一起分();
    await 钉到起();
    await 超时转扫一遍(过(31));
    await 超时转扫一遍(过(62));
    expect(await 超时转扫一遍(过(93))).toMatchObject({ 转出: 3 });
    const 新 = await 负责人(ids[0]);
    expect(新).not.toBe(原);
    for (const id of ids) expect(await 负责人(id)).toBe(新);
    expect(await 客户负责人(C)).toBe(新);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 新, counted: true } })).toBe(1);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 新 } })).toBe(3);
  });

  it("晚一轮才到：跟第一条现在的负责人（中间人手换过也一样）；再超时一轮仍在一起", async () => {
    const { ids: [A, B], 原 } = await 一起分(2);
    const 甲 = await 转(A, 原);
    const 换 = (await prisma.user.findFirstOrThrow({ where: { email: { in: ["jia", "yi", "bing", "ding"] }, id: { notIn: [原, 甲] } } })).id;
    await prisma.project.update({ where: { id: A }, data: { ownerId: 换 } });
    expect(await 转(B, 原)).toBe(换);
    expect((await 记录(B, 换)).counted).toBe(true); // 换 在这位客户上没占过名额：跟过来算 1 个
    const 再 = await 转(A, 换);
    expect(await 转(B, 换)).toBe(再);
  });

  it.each([
    ["停用", async (人: string) => { await prisma.user.update({ where: { id: 人 }, data: { active: false } }); return [] as string[]; }],
    ["线不对", async (人: string) => { await prisma.entMember.update({ where: { userId: 人 }, data: { line: "外贸" } }); return []; }],
    ["这条他放回过（在排除名单里）", async (人: string) => [人]],
    ["暂停参与自动分配", async (人: string) => { const 老板 = (await prisma.user.findFirstOrThrow({ where: { email: "boss" } })).id; await setSetting(自动分配不参与key, { [老板]: "禁止", [人]: "暂停" }); return []; }],
  ])("第一条那位接不了（%s）：照原规则另挑，照记名额", async (_名, 弄) => {
    const { ids: [A, B], 原 } = await 一起分(2);
    const 甲 = await 转(A, 原);
    const 排除 = await 弄(甲);
    invalidateSettingsCache();
    忘掉企业版范围();
    const 乙 = await 转(B, 原, 排除);
    expect([原, 甲]).not.toContain(乙);
    expect((await 记录(B, 乙)).counted).toBe(true);
  });

  it("两个后台任务同时转：不拆开", async () => {
    const { ids, 原 } = await 一起分();
    const 接 = await Promise.all(ids.map((id) => 转(id, 原)));
    expect(new Set(接).size).toBe(1);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 接[0], counted: true } })).toBe(1);
  });

  // 两种先后都固定住。只有「排除本来那位」的那条先落库，另一条才可能跟过去；反过来（没带排除的先落库、带排除的后转）
  // 后转的那位接不了第一条的人、按规则另挑，不算拆错——T-1126 之前用 Promise.all，撞上这个顺序就红
  it.each(["A", "B"] as const)("两个同时转、各自原本会挑到不同的人（%s 先落库）：后写的在事务里发现第一条已经给了人，改跟过去，只记一次", async (先) => {
    await 存回收上限({ 超时: 9, 沉睡: null, 能自领公海: false }, 过(-60));
    const { ids: [A, B], 原 } = await 一起分(2);
    const [先转, 后转] = 先 === "A" ? [A, B] : [B, A];
    // 不排除时下一位是谁：试挑一次再原样撤掉（后转的那条照原规则会给他）
    const 本来 = await 转(后转, 原);
    await prisma.project.update({ where: { id: 后转 }, data: { ownerId: 原 } });
    await prisma.projectNodeLog.deleteMany({ where: { projectId: 后转, fromOwnerId: 原, toOwnerId: 本来 } });
    await prisma.entLeadAssign.deleteMany({ where: { projectId: 后转, toUserId: 本来 } });
    await setSetting(回收事件key, []);
    invalidateSettingsCache();
    // 后转的事务外读完 → 先转的整笔落库（排除 本来）→ 后转的进写事务
    let 先接 = "";
    mocks.读后 = async (id) => { if (id !== 后转) return; mocks.读后 = null; 先接 = await 转(先转, 原, [本来]); };
    const 后接 = await 转(后转, 原);
    expect(先接).not.toBe(本来);
    expect(后接).toBe(先接);
    expect(await 负责人(A)).toBe(先接);
    expect(await 负责人(B)).toBe(先接);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 先接, counted: true } })).toBe(1);
    expect(认回收事件(await getSetting<unknown>(回收事件key)).filter((e) => e.userId === 原)).toHaveLength(1);
  });

  it("分两次单独分的同一位客户、同一批里的别的客户：照旧各挑各的", async () => {
    const C = await 建客户(), D = await 建客户();
    const 甲 = (await prisma.user.findFirstOrThrow({ where: { email: "jia" } })).id;
    await prisma.customer.update({ where: { id: C }, data: { salesOwnerId: 甲 } });
    const [A, B, X, Y] = [await 建线索(C), await 建线索(C), await 建线索(D), await 建线索(D)];
    await 分([A]);
    await 分([B]);
    await prisma.project.update({ where: { id: B }, data: { ownerId: await 负责人(A) } });
    await prisma.projectNodeLog.updateMany({ where: { projectId: B }, data: { toOwnerId: await 负责人(A) } });
    await 分([X, Y]);
    const 原 = await 负责人(A), 甲接 = await 转(A, 原);
    expect(await 转(B, 原)).not.toBe(甲接);
    const 另原 = await 负责人(X);
    const 另接 = await 转(X, 另原);
    expect(await 转(Y, 另原)).toBe(另接);
  });
});

describe("审查 T-0844 的三条", () => {
  const 回收次数 = async (人: string) => 认回收事件(await getSetting<unknown>(回收事件key)).filter((e) => e.userId === 人).length;

  it("一起分的几条流转线跟第一条一致（建的人内贸、客户外贸），超时后仍给同一位", async () => {
    const 外贸的 = (await prisma.user.findMany({ where: { email: { in: ["jia", "yi"] } } })).map((u) => u.id);
    await prisma.entMember.updateMany({ where: { userId: { in: 外贸的 } }, data: { line: "外贸" } });
    忘掉企业版范围();
    const C = await 建客户();
    await prisma.customer.update({ where: { id: C }, data: { bizLine: "外贸" } });
    const A = await 建线索(C, { bizLine: "外贸", flowLine: "内贸" }), B = await 建线索(C, { bizLine: "外贸", flowLine: "内贸" });
    await 分([A, B]);
    const 线 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).flowLine;
    expect(await 线(A)).toBe("外贸");
    expect(await 线(B)).toBe("外贸");
    const 原 = await 负责人(A);
    expect(await 负责人(B)).toBe(原);
    expect(await 转(B, 原)).toBe(await 转(A, 原));
  });

  it("超时上限 1、停表开着、三条同时到点：三条都转走，原负责人合计只记一次回收", async () => {
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 过(-60));
    await 设停表开关(true, 过(-60));
    invalidateSettingsCache();
    const { ids, 原 } = await 一起分();
    await 钉到起();
    await 超时转扫一遍(过(31));
    await 超时转扫一遍(过(62));
    expect(await 超时转扫一遍(过(93))).toMatchObject({ 转出: 3 });
    for (const id of ids) expect(await 负责人(id)).not.toBe(原);
    expect(await 回收次数(原)).toBe(1);
  });

  it("停表开着、超时上限 1、同一负责人名下两位客户交错建：同一位客户的两条都转走", async () => {
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 过(-60));
    await 设停表开关(true, 过(-60));
    const 老板 = (await prisma.user.findFirstOrThrow({ where: { email: "boss" } })).id;
    const 其他 = await prisma.user.findMany({ where: { email: { in: ["yi", "bing", "ding"] } } });
    await setSetting(自动分配不参与key, { [老板]: "禁止", ...Object.fromEntries(其他.map((u) => [u.id, "暂停"])) });
    invalidateSettingsCache();
    const C = await 建客户(), D = await 建客户();
    const X1 = await 建线索(C), Y1 = await 建线索(D), X2 = await 建线索(C);
    await 分([X1, Y1, X2]);
    const 甲 = await 负责人(X1);
    expect(await 负责人(Y1)).toBe(甲);
    expect(await 负责人(X2)).toBe(甲);
    await setSetting(自动分配不参与key, { [老板]: "禁止" });
    invalidateSettingsCache();
    忘掉企业版范围();
    await 钉到起();
    await 超时转扫一遍(过(31));
    await 超时转扫一遍(过(62));
    await 超时转扫一遍(过(93));
    const 乙 = await 负责人(X1);
    expect(乙).not.toBe(甲);
    expect(await 负责人(X2)).toBe(乙);
  });

  it("隔一轮才到点的同批另一条不再记第二次；分两次分的照记两次", async () => {
    await 存回收上限({ 超时: 9, 沉睡: null, 能自领公海: false }, 过(-60));
    const { ids: [A, B], 原 } = await 一起分(2);
    await 转(A, 原);
    await 转(B, 原);
    expect(await 回收次数(原)).toBe(1);
    const C = await 建客户();
    const X = await 建线索(C), Y = await 建线索(C);
    await 分([X]);
    await 分([Y]);
    const x原 = await 负责人(X), y原 = await 负责人(Y);
    const 前 = await 回收次数(x原);
    await 转(X, x原);
    expect(await 回收次数(x原)).toBe(前 + 1);
    const 前y = await 回收次数(y原);
    await 转(Y, y原);
    expect(await 回收次数(y原)).toBe(前y + 1);
  });

  it("撤销自动分配：同批其余几条的分配记录一起删，「我分出去的」不再列", async () => {
    const C = await 建客户();
    const A = await 建线索(C), B = await 建线索(C);
    const [r] = await 分([A, B]);
    if (!r.ok || !r.还原) throw new Error("没给还原单");
    expect(await prisma.entLeadAssign.count({ where: { projectId: B } })).toBe(1);
    expect(await 撤销自动分配(A, r.还原)).toEqual({ ok: true });
    expect(await prisma.entLeadAssign.count({ where: { projectId: { in: [A, B] } } })).toBe(0);
    expect((await 我分出去的(市场)).map((x) => x.projectId)).not.toContain(B);
  });

  it.each([["满了", 0], ["没满", 5]])("第一条被人手转给丙后其余跟丙：丙名额%s", async (_名, 额) => {
    const { ids: [A, B], 原 } = await 一起分(2);
    const 甲 = await 转(A, 原);
    const 丙 = (await prisma.user.findFirstOrThrow({ where: { email: { in: ["jia", "yi", "bing", "ding"] }, id: { notIn: [原, 甲] } } })).id;
    await prisma.project.update({ where: { id: A }, data: { ownerId: 丙 } });
    for (const u of await prisma.user.findMany({ where: { email: { in: ["jia", "yi", "bing", "ding"] } } })) {
      await prisma.entLeadQuota.create({ data: { userId: u.id, quota: u.id === 丙 ? 额 : 5, setById: 市场 } });
    }
    await setSetting(不设配额key, false);
    invalidateSettingsCache();
    const 乙 = await 转(B, 原);
    if (额) expect(乙).toBe(丙);
    else expect(乙).not.toBe(丙);
  });

  it("第一条被人手转给丙（配额 1）：其余跟丙，同一位客户只占丙 1 个名额", async () => {
    const { ids: [A, B, D], 原 } = await 一起分();
    const 甲 = await 转(A, 原);
    const 丙 = (await prisma.user.findFirstOrThrow({ where: { email: { in: ["jia", "yi", "bing", "ding"] }, id: { notIn: [原, 甲] } } })).id;
    await prisma.project.update({ where: { id: A }, data: { ownerId: 丙 } });
    await prisma.entLeadQuota.create({ data: { userId: 丙, quota: 1, setById: 市场 } });
    await setSetting(不设配额key, false);
    invalidateSettingsCache();
    expect(await 转(B, 原)).toBe(丙);
    expect(await 转(D, 原)).toBe(丙);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 丙, counted: true } })).toBe(1);
  });
});
