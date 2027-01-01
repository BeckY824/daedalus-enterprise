/**
 * T-0206 有效沟通一档：取数。判定用现成那一处（成员表有效沟通 / 只算无效）；周按北京周一；超时被转按转走那一刻的负责人。
 * 看谁：销售看自己、销售管理看自己和下属、总管理看全部、一组一组看；句数 = 周数 × 3，不随人数涨；钻取不扩大范围。
 * 时钟注入固定瞬间；造数的时刻都从「周的起点」往后推，不写日历日期。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.CRM_CROSS_REQ_CACHE = "0";

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清首页缓存 } from "@/lib/home-cache";
import { 读组织 } from "@/lib/enterprise/org";
import { 看板的人 } from "@/lib/project/board-member";
import { 最近几周, type 周 } from "@/packs/board/lib/eff-talk";
import { 有效沟通of, 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 超时自动转理由, 放弃转理由 } from "@/lib/project-core/timeout";

const 现在串 = "2020-12-30T04:00:00.000Z"; // 北京周三中午
const 现在 = new Date(现在串);
const 周们 = 最近几周(现在, 8);
const 老板 = "e_boss", 主管A = "e_ma", 甲1 = "e_a1", 甲2 = "e_a2", 主管B = "e_mb", 乙1 = "e_b1", 外人 = "e_solo", 离职 = "e_gone";
const 全 = [老板, 主管A, 甲1, 甲2, 主管B, 乙1, 外人, 离职];
const 客户: Record<string, string> = {};
let 序 = 0;

async function 记(人: string, w: 周, 偏移毫秒: number, o: { 无效?: boolean; type?: string; 标题?: string; 删?: boolean; 内容?: string } = {}) {
  const f = await prisma.followUp.create({
    data: {
      type: o.type ?? "PHONE", title: o.标题 ?? "沟通", content: o.内容 ?? `内容${序++}`, customerId: 客户[人], ownerId: 人,
      occurredAt: new Date(w.始.getTime() + 偏移毫秒), ...(o.删 ? { deletedAt: new Date(w.始.getTime() + 偏移毫秒) } : {}),
    },
  });
  if (o.无效) await prisma.entFollowUpInvalid.create({ data: { followUpId: f.id, reason: "太短" } });
  return f.id;
}
const 转 = (人: string, at: Date, o: { userId?: string; reason?: string | null; kind?: string } = {}) =>
  prisma.projectNodeLog.create({ data: { projectId: 项目[人], userId: o.userId ?? "system", kind: o.kind ?? "transfer", fromOwnerId: 人, toOwnerId: 老板, toPhase: "线索", toNode: "潜客培育", reason: o.reason === undefined ? `分配方式：x；${超时自动转理由}` : o.reason, at } });
const 项目: Record<string, string> = {};

beforeEach(async () => {
  await resetDb();
  清首页缓存();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const id of 全) await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", active: id !== 离职 } });
  let i = 0;
  for (const id of 全) {
    客户[id] = (await prisma.customer.create({ data: { name: `客户${id}`, phone: `1391300000${i++}`, salesOwnerId: id } })).id;
    项目[id] = (await prisma.project.create({ data: { name: `项目${id}`, customerId: 客户[id], ownerId: id, creatorId: id, phase: "线索", node: "潜客培育" } })).id;
  }
  const 成员: [string, string, string | null][] = [[老板, "director", null], [主管A, "sales_mgr", 老板], [甲1, "sales", 主管A], [甲2, "sales", 主管A], [主管B, "sales_mgr", 老板], [乙1, "sales", 主管B], [外人, "sales", null]];
  for (const [userId, bizRole, managerId] of 成员) await prisma.entMember.create({ data: { userId, bizRole, managerId } });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 行 = (d: Awaited<ReturnType<typeof 有效沟通of>>, id: string) => d.人们.find((r) => r.id === id);

describe("有效 / 无效判定与周边界", () => {
  it("有效 = 没删、不是任务 / 提醒、不是同号留痕、没有无效标记；无效 = 同样三条 + 有标记；各数各的", async () => {
    await 记(甲1, 周们[7], 1000);
    await 记(甲1, 周们[7], 2000);
    await 记(甲1, 周们[7], 3000, { 无效: true });
    await 记(甲1, 周们[7], 4000, { type: "TASK" });
    await 记(甲1, 周们[7], 5000, { type: "REMIND" });
    await 记(甲1, 周们[7], 6000, { 标题: "同号再次录入（来源不同）" });
    await 记(甲1, 周们[7], 7000, { 删: true });
    await 记(甲1, 周们[7], 8000, { 无效: true, type: "TASK" }); // 任务不进无效
    const d = await 有效沟通of(undefined, { 周数: 8, org: await 读组织(), now: 现在 });
    expect(行(d, 甲1)!.各周[7]).toEqual({ 有效: 2, 无效: 1, 转走: 0 });
    expect(行(d, 甲1)!.合计).toEqual({ 有效: 2, 无效: 1, 转走: 0 });
  });
  it("周的边界：恰好周一零点算这一周，差一毫秒算上一周；区间之外的不数", async () => {
    await 记(甲1, 周们[3], 0);
    await 记(甲1, 周们[3], -1);
    await 记(甲1, 周们[3], 7 * 24 * 3600_000 - 1);
    await 记(甲1, 周们[0], -1); // 8 周之前
    const d = await 有效沟通of(undefined, { 周数: 8, org: await 读组织(), now: 现在 });
    const r = 行(d, 甲1)!;
    expect(r.各周.map((g) => g.有效)).toEqual([0, 0, 1, 2, 0, 0, 0, 0]);
    expect(r.合计.有效).toBe(3);
  });
  it("切 4 周：只数最近 4 周", async () => {
    await 记(甲1, 周们[7], 10);
    await 记(甲1, 周们[2], 10);
    const d = await 有效沟通of(undefined, { 周数: 4, org: await 读组织(), now: 现在 });
    expect(d.周们).toHaveLength(4);
    expect(行(d, 甲1)!.合计.有效).toBe(1);
  });
  it("没有数据：合计全 0，范围里的人照样摆一行", async () => {
    const d = await 有效沟通of(undefined, { 周数: 8, org: await 读组织(), now: 现在 });
    expect(d.合计).toEqual({ 有效: 0, 无效: 0, 转走: 0 });
    expect(行(d, 甲1)!.合计).toEqual({ 有效: 0, 无效: 0, 转走: 0 });
  });
});

describe("超时被转走：按转走那一刻的负责人、按周", () => {
  it("只数 系统 + 超时自动转；主动放弃转、人工转、放回公海、别的原因都不算；落在转走的那一周", async () => {
    await 转(甲1, new Date(周们[6].始.getTime() + 5));
    await 转(甲1, new Date(周们[6].始.getTime() + 6));
    await 转(甲1, new Date(周们[7].始.getTime() - 1)); // 上一周最后一毫秒
    await 转(甲1, new Date(周们[7].始.getTime())); // 本周第一毫秒
    await 转(甲1, new Date(周们[7].始.getTime() + 9), { reason: `分配方式：x；${放弃转理由}` });
    await 转(甲1, new Date(周们[7].始.getTime() + 9), { userId: 主管A });
    await 转(甲1, new Date(周们[7].始.getTime() + 9), { kind: "pool-release" });
    await 转(甲1, new Date(周们[7].始.getTime() + 9), { reason: null });
    await 转(乙1, new Date(周们[5].始.getTime() + 1));
    const d = await 有效沟通of(undefined, { 周数: 8, org: await 读组织(), now: 现在 });
    expect(行(d, 甲1)!.各周.map((g) => g.转走)).toEqual([0, 0, 0, 0, 0, 0, 3, 1]);
    expect(行(d, 乙1)!.各周[5].转走).toBe(1);
    expect(d.周合计[7].转走).toBe(1);
    expect(d.合计.转走).toBe(5);
  });
  it("只有转走、没记过沟通的人也出现", async () => {
    await 转(外人, new Date(周们[7].始.getTime() + 1));
    const d = await 有效沟通of(undefined, { 周数: 8, org: await 读组织(), now: 现在 });
    expect(行(d, 外人)!.合计).toEqual({ 有效: 0, 无效: 0, 转走: 1 });
  });
});

describe("各角色看到谁", () => {
  beforeEach(async () => {
    for (const id of 全) { await 记(id, 周们[7], 100); await 记(id, 周们[7], 200, { 无效: true }); }
  });
  const 看 = async (我: string, 要看?: string, 组?: string) => {
    const 人 = await 看板的人({ id: 我, role: "SALES" }, 要看);
    return { 人, d: await 有效沟通of(要看 ? [要看] : 人.谁, { 周数: 8, 组, org: await 读组织(), now: 现在 }) };
  };
  it("销售：只有自己一行", async () => {
    const { d } = await 看(外人);
    expect(d.人们.map((r) => r.id)).toEqual([外人]);
    expect(d.合计).toEqual({ 有效: 1, 无效: 1, 转走: 0 });
  });
  it("销售管理：自己 + 下属，看不到别的组的人；不给选组（只有一组）", async () => {
    const { d } = await 看(主管A);
    expect(d.人们.map((r) => r.id).sort()).toEqual([主管A, 甲1, 甲2].sort());
    expect(d.组选项.map((o) => o.value)).toEqual([主管A]);
    expect(d.人们.every((r) => r.组 === "名e_ma 组")).toBe(true);
  });
  it("总管理：看全部（含已停用的人），同组挨着、没组的最后；能一组一组选", async () => {
    const { d } = await 看(老板);
    expect(d.人们.map((r) => r.id).sort()).toEqual([...全].sort());
    expect(d.组选项.map((o) => o.value).sort()).toEqual([主管A, 主管B].sort());
    expect(d.人们.map((r) => r.组).slice(0, 5).every((g) => g !== "")).toBe(true);
    expect(d.人们.slice(-3).map((r) => r.组)).toEqual(["", "", ""]);
    expect(行(d, 离职)!.名).toBe(`名${离职}`);
    const 一组 = await 看(老板, undefined, 主管B);
    expect(一组.d.人们.map((r) => r.id).sort()).toEqual([主管B, 乙1].sort());
    expect(一组.d.当前组).toBe(主管B);
  });
  it("销售管理选了别组的组长 = 当没选，范围不扩大", async () => {
    const { d } = await 看(主管A, undefined, 主管B);
    expect(d.人们.map((r) => r.id).sort()).toEqual([主管A, 甲1, 甲2].sort());
    expect(d.当前组).toBe("");
  });
  it("管理层选了某个人：只数他", async () => {
    const { d } = await 看(老板, 甲1);
    expect(d.人们.map((r) => r.id)).toEqual([甲1]);
  });
  it("没设业务角色：谁都不数", async () => {
    await prisma.entMember.deleteMany({ where: { userId: 外人 } });
    忘掉企业版范围();
    const 人 = await 看板的人({ id: 外人, role: "SALES" });
    expect(人.谁).toEqual([]);
    const d = await 有效沟通of(人.谁, { 周数: 8, org: await 读组织(), now: 现在 });
    expect(d.人们).toEqual([]);
    expect(d.合计).toEqual({ 有效: 0, 无效: 0, 转走: 0 });
  });
});

describe("钻取：点某人的数看那些沟通", () => {
  it("只列他的、落在那一周、有效 / 无效分开；不在范围里的人给空；分页总数对", async () => {
    for (let i = 0; i < 25; i++) await 记(甲1, 周们[6], 1000 + i);
    await 记(甲1, 周们[6], 5000, { 无效: true });
    await 记(甲1, 周们[7], 10);
    await 记(甲2, 周们[6], 10);
    const 范围 = [主管A, 甲1, 甲2];
    const 全周 = await 有效沟通钻取of(范围, { 人: 甲1, 周们, 状态: "" });
    expect(全周.总数).toBe(27);
    const 有效周 = await 有效沟通钻取of(范围, { 人: 甲1, 周们, 哪周: 周们[6].起, 状态: "ok" });
    expect(有效周.总数).toBe(25);
    expect(有效周.行).toHaveLength(20);
    const 第二页 = await 有效沟通钻取of(范围, { 人: 甲1, 周们, 哪周: 周们[6].起, 状态: "ok", 页: 2 });
    expect(第二页.行).toHaveLength(5);
    const 无效周 = await 有效沟通钻取of(范围, { 人: 甲1, 周们, 哪周: 周们[6].起, 状态: "bad" });
    expect(无效周.总数).toBe(1);
    expect(无效周.行[0].无效原因).toBe("太短");
    expect((await 有效沟通钻取of([甲1], { 人: 甲2, 周们, 状态: "" })).总数).toBe(0);
    expect((await 有效沟通钻取of(范围, { 人: 甲1, 周们, 哪周: "不是周一", 状态: "" })).总数).toBe(0);
    expect((await 有效沟通钻取of(undefined, { 人: 甲2, 周们, 状态: "" })).总数).toBe(1);
  });
  it("公海里的客户：内容里的号码、客户名打码（同沟通页签）", async () => {
    await prisma.customerPool.create({ data: { customerId: 客户[甲1] } });
    await 记(甲1, 周们[7], 10, { 内容: "电话 13912345678 已联系" });
    const r = await 有效沟通钻取of([甲1], { 人: 甲1, 周们, 状态: "" });
    expect(r.总数).toBe(1);
    expect(r.行[0].内容).not.toContain("13912345678");
  });
});

describe("句数不随人数涨（按代码结构钉；Prisma 客户端带扩展，spy 截不到 groupBy）", () => {
  it("有效沟通of 只用按人分组的聚合：每周一句有效、一句无效、一句超时转走，人再多只多分段、不逐人查、不拉行回内存", async () => {
    const fs = await import("node:fs");
    const 源 = fs.readFileSync("src/packs/board/lib/eff-talk-db.ts", "utf8");
    const 主 = 源.slice(源.indexOf("export async function 有效沟通of"), 源.indexOf("export type 钻取行"));
    expect(主).not.toMatch(/followUp\.(findMany|findFirst|count)\(/);
    expect(主.match(/groupBy\(/g)).toHaveLength(2); // 沟通一处、转走一处，都在 周们.map 里按周各发一次
    expect(主).toMatch(/Promise\.all\(周们\.map/);
    expect(主).not.toMatch(/范围\.map|要摆\.map\(async|for \(const [^)]* of (范围|要摆)\)/); // 不按人循环查库
  });
  it("2 个人和全部人，结果结构一样、不抛", async () => {
    for (const id of 全) await 记(id, 周们[7], 10);
    const org = await 读组织();
    const a = await 有效沟通of(全.slice(0, 2), { 周数: 8, org, now: 现在 });
    const c = await 有效沟通of(undefined, { 周数: 8, org, now: 现在 });
    expect(a.周们).toHaveLength(8);
    expect(c.周们).toHaveLength(8);
    expect(c.合计.有效).toBe(全.length);
  });
});

describe("规模：30 人、8 周、每周上千条", () => {
  it("取数耗时（本机）", async () => {
    const 人们: string[] = [];
    for (let i = 0; i < 30; i++) {
      const id = `e_load${i}`;
      人们.push(id);
      await prisma.user.create({ data: { id, name: `负载${i}`, email: `${id}@t`, password: "x", title: "" } });
      客户[id] = (await prisma.customer.create({ data: { name: `客户${id}`, phone: `1392${String(i).padStart(7, "0")}`, salesOwnerId: id } })).id;
    }
    const 行们: { id: string; type: string; title: string; content: string; customerId: string; ownerId: string; occurredAt: Date }[] = [];
    for (const [wi, w] of 周们.entries()) for (let k = 0; k < 1200; k++) {
      const id = 人们[k % 30];
      行们.push({ id: `ld${wi}_${k}`, type: "PHONE", title: "沟通", content: "x", customerId: 客户[id], ownerId: id, occurredAt: new Date(w.始.getTime() + k * 1000) });
    }
    await prisma.followUp.createMany({ data: 行们 });
    await prisma.entFollowUpInvalid.createMany({ data: 行们.filter((_, i) => i % 5 === 0).map((r) => ({ followUpId: r.id, reason: "太短" })) });
    const org = await 读组织();
    await 有效沟通of(人们, { 周数: 8, org, now: 现在 }); // 热身
    const t0 = performance.now();
    const d = await 有效沟通of(undefined, { 周数: 8, org, now: 现在 });
    const ms = performance.now() - t0;
    console.log(`有效沟通of 30 人 × 8 周 × 1200 条/周：${ms.toFixed(0)}ms`);
    expect(d.合计.有效 + d.合计.无效).toBe(8 * 1200);
    expect(d.合计.无效).toBe(8 * 240);
    expect(ms).toBeLessThan(1500);
  }, 60_000);
});
