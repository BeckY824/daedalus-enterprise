/**
 * 通知判法拆成底座 + 财务包（T-1704）：叫车、接着办搬进包后结果不变；财务包没装时底座通知照常；一次 200 条混着判的查询次数。
 * 假库只记查了几句。素材编造，时钟注入。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { 包名 } from "@/lib/pack-slots";

const 库 = vi.hoisted(() => ({ 表: {} as Record<string, unknown[]>, 句: [] as string[], 读组织: 0 }));
vi.mock("@/lib/prisma", () => {
  const prisma = new Proxy({}, { get: (_, 表: string) => {
    if (表 === "$queryRawUnsafe") return async (sql: string) => { 库.句.push("$queryRawUnsafe"); return (库.表.状态 ?? []).filter((r) => sql.includes(`'${(r as { t: string }).t}' AS t`)); };
    return new Proxy({}, { get: (_t, 法: string) => async () => {
      库.句.push(`${表}.${法}`);
      if (法 === "groupBy") return [];
      if (法 === "findUnique" || 法 === "findFirst") return (库.表[表] ?? [])[0] ?? null;
      return 库.表[表] ?? [];
    } });
  } });
  return { prisma, defaultClient: prisma };
});
vi.mock("@/lib/team-scope", () => ({ 看全部: (f: () => unknown) => f() }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/org", async (原) => ({ ...(await 原<object>()), 读组织: async () => { 库.读组织++; return { 成员: new Map([["u1", { 角色们: ["sales"] }]]), 离职上级: new Map(), 停用的: new Set() }; } }));
vi.mock("@/lib/enterprise/finance-people", async (原) => ({ ...(await 原<object>()), 指定人们: () => ["u1"], 能办: () => true }));
vi.mock("@/lib/project-core/finance-board/switch", async (原) => ({ ...(await 原<object>()), 财务板块开着: () => true }));
vi.mock("@/lib/enterprise/recycle-cap", () => ({ 回收暂停们: async () => new Set(["c1"]), 能解除回收暂停: () => true }));
vi.mock("@/lib/enterprise/project-merge-request", () => ({ 是确认人of: () => true, 跨并状态: { 待确认: "待确认", 执行中: "执行中" } }));

import { 消息现况们 } from "@/lib/enterprise/notice-live";

const 我 = { id: "u1", role: "MEMBER" };
const 现在 = new Date("2001-03-05T02:00:00Z");
const 裁于 = new Date("2001-03-01T02:00:00Z");
const 项目 = { result: null, exceptionCategoryId: null, deletedAt: null };

const 跑 = (键们: string[], 装?: (包: 包名) => boolean) => {
  库.表.entNotice = 键们.map((k, i) => ({ id: `n${i}`, dedupeKey: k, title: "", kind: "", createdAt: 裁于 }));
  return 消息现况们(我, 键们.map((_, i) => ({ id: `n${i}` })), 现在, 装);
};

/** 底座的：到期、待认领、回复、二次新建、跨并、回收满、异议 */
const 底座键 = (i: number) => [`due:next:p${i}:2001-03-05`, `pcr:x:u1${i}`, `reply-due:p${i}:2001-03-05T02:00:00.000Z`, "repeat-create-gate:g1", "xmerge:m1:发起", "recap-full:c1:2:confirm", "objection:o1"];
const 财务键 = (i: number) => [`ship-verdict:s1:${裁于.getTime()}:岗`, "ship-resume:s2:1", `ship-ask:s${i}:1`, `invoice-ask:i${i}`, `refund-new:r${i}`, `pay-confirm:y${i}`, `plat-pay:z${i}`, `settle-todo:p${i}:1`, `contract-change:t${i}:待审:1`, `price-need:p${i}`, `commission-pending:p${i}:1`, `cancel-todo:p${i}:1`];

beforeEach(() => {
  库.句 = []; 库.读组织 = 0;
  库.表 = {
    entShipment: [{ id: "s1", status: "已放行", method: "叫车", verdictAt: 裁于, project: 项目 }, { id: "s2", status: "已放行", method: "叫车", verdictAt: 裁于, project: 项目 }],
    entRepeatCreateGate: [{ id: "g1", status: "待审批", approverId: "u1" }],
    entProjectMergeRequest: [{ id: "m1", status: "待确认", expiresAt: new Date("2001-04-01T00:00:00Z"), confirmerIds: "u1", fromOwnerId: "u1", fromProjectId: "p0" }],
    状态: [{ t: "objection", id: "o1", s: "待裁定", by: null, x: null }],
  };
  vi.useFakeTimers({ now: 现在, toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

describe("通知判法 · 底座和财务包", () => {
  it("叫车、接着办：和拆之前一样", async () => {
    const 键 = [`ship-verdict:s1:${裁于.getTime()}:岗`, "ship-verdict:s1:5:岗", "ship-resume:s2:1", "ship-resume:没有:1"];
    expect(await 跑(键)).toEqual({ n0: { 态: "要办" }, n1: { 态: "已办", 话: "已处理" }, n2: { 态: "要办" }, n3: { 态: "已办", 话: "已处理" } });
  });

  it("财务包没装：财务通知按只看 + 财务关着话、不进待办数；底座通知照常", async () => {
    const 底 = 底座键(0), 财 = 财务键(0);
    const 装了 = await 跑([...底, ...财]);
    const 没装 = await 跑([...底, ...财], (包) => 包 !== "财务");
    底.forEach((_, i) => expect(没装[`n${i}`]).toEqual(装了[`n${i}`]));
    for (const k of ["repeat-create-gate:g1", "xmerge:m1:发起", "recap-full:c1:2:confirm", "objection:o1"]) expect(没装[`n${底.indexOf(k)}`].态, k).toBe("要办");
    财.forEach((_, i) => expect(没装[`n${底.length + i}`]).toEqual({ 态: "只看", 话: expect.stringContaining("财务") }));
    expect(财.filter((_, i) => 没装[`n${底.length + i}`].态 === "要办")).toEqual([]);
  });

  it("200 条混着判一次：查询次数不比拆之前多", async () => {
    const 键 = Array.from({ length: 20 }, (_, i) => [...底座键(i), ...财务键(i)]).flat().slice(0, 200);
    expect(键).toHaveLength(200);
    await 跑(键);
    console.log(`查询 ${库.句.length} 句，读组织 ${库.读组织} 次`);
    // 量法：本文件原样放到 c7cd6d52（拆之前）上跑，看上面那行打印
    expect(库.句.length).toBeLessThanOrEqual(11);
    expect(库.读组织).toBeLessThanOrEqual(3);
  });
});
