/**
 * T-0837：批量自动分配时，同一位客户下也勾选了的其余几条同样是分给他的，要走首次跟进 30 / 60 / 90 分钟（P-转-41）；
 * 没勾选、只是跟着客户走的仍写「随客户转走」、不计时。名额照旧按客户算一份（P-转-29）。名字、号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
  汇总: [] as { 人: string; 条: number }[],
  单条: [] as string[][],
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

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key, 我分出去的 } from "@/lib/enterprise/lead-assign";
import { 超时转扫一遍, 超时转生效key, 超时通知种类 } from "@/lib/enterprise/reply-overdue";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 批量自动分配 } from "@/app/(app)/leads/assign-actions";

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

describe("批量自动分配：同一客户勾了几条", () => {
  it("勾了的每条一行「分配方式：自动分配」、一行分配记录；没勾的仍「随客户转走」；本月已分只多一份", async () => {
    const C = await 建客户();
    const [A, B, 公海的, 没勾] = [await 建线索(C), await 建线索(C), await 建线索(C, { ownerId: "", pooledAt: 过(-60) }), await 建线索(C)];
    expect(await 计数的()).toBe(0);
    const r = await 分([A, B, 公海的]);
    expect(r.map((x) => x.ok)).toEqual([true, true, true]);
    const 接手 = await 负责人(A);
    for (const id of [B, 公海的, 没勾]) expect(await 负责人(id)).toBe(接手);
    for (const id of [A, B, 公海的]) {
      const 痕 = await 换人痕(id);
      expect(痕).toHaveLength(1);
      expect(痕[0].reason).toMatch(/^分配方式：自动分配/);
      expect(痕[0].toOwnerId).toBe(接手);
      expect(await prisma.entLeadAssign.findMany({ where: { projectId: id } })).toMatchObject([{ toUserId: 接手, byUserId: 市场, way: "自动分配", counted: id === A }]);
    }
    expect(await 换人痕(没勾)).toMatchObject([{ reason: "随客户转走" }]);
    expect(await prisma.entLeadAssign.count({ where: { projectId: 没勾 } })).toBe(0);
    expect(await 计数的()).toBe(1);
    // 「我分出去的」每条仍只一行，没勾的才标随客户
    const 出 = await 我分出去的(市场);
    expect(出.map((x) => x.projectId).sort()).toEqual([A, B, 公海的, 没勾].sort());
    expect(出.filter((x) => x.随客户).map((x) => x.projectId)).toEqual([没勾]);
  });

  it("勾了的都计时，没勾的不计时；同一轮超时飞书只一条；到点每条都转、各算一次", async () => {
    const C = await 建客户();
    const [A, B, D, 没勾] = [await 建线索(C), await 建线索(C), await 建线索(C), await 建线索(C)];
    await 分([A, B, D]);
    const 原 = await 负责人(A);
    await 钉到起();
    await 等通知推完();
    expect(await 超时转扫一遍(过(29))).toMatchObject({ 提醒: 0, 转出: 0 });
    mocks.汇总 = [];
    mocks.单条 = [];
    expect(await 超时转扫一遍(过(31))).toMatchObject({ 提醒: 3, 转出: 0 });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { userId: 原, kind: 超时通知种类 } })).toBe(3);
    expect(mocks.汇总).toEqual([{ 人: 原, 条: 3 }]);
    expect(mocks.单条).toEqual([]);
    expect(await 超时转扫一遍(过(62))).toMatchObject({ 提醒: 3, 转出: 0 });
    expect(await 超时转扫一遍(过(93))).toMatchObject({ 转出: 3 });
    for (const id of [A, B, D]) {
      expect(await 负责人(id)).not.toBe(原);
      expect(await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: id } })).toMatchObject({ transfers: 1 });
    }
    expect(new Set(await Promise.all([A, B, D].map(负责人))).size).toBe(1); // T-0844：跟着第一条
    expect(await 负责人(没勾)).toBe(原);
    expect(await prisma.entReplyOverdue.count({ where: { projectId: 没勾 } })).toBe(0);
  });

  it("客户负责人已是销售的不算转客户：一条条分、各计一份，照旧", async () => {
    const C = await 建客户();
    const 销 = (await prisma.user.findFirstOrThrow({ where: { email: "ding" } })).id;
    await prisma.customer.update({ where: { id: C }, data: { salesOwnerId: 销 } });
    const [A, B] = [await 建线索(C), await 建线索(C)];
    await 分([A, B]);
    expect(await 计数的()).toBe(2);
    expect(await prisma.entLeadAssign.count()).toBe(2);
  });
});
