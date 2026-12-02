/**
 * 2C 收口 node-write.ts 的单测（第 1 批审查补测）：
 *   - 改项目节点：联动顺序（写项目 → 撤培育计划 → 作废补位 → 留痕 → 客户状态重算）、状态重算给不给、留痕 categoryId / reason 为 undefined 不写
 *   - 另写 带了 phase / node / result / 负责人类列：运行时报错（类型被绕过时的兜底）
 *   - 按必填推进详：自动推离潜客培育时撤培育计划、不触发作废补位
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 改项目节点, 批量改项目节点, type 另写入参 } from "@/lib/project/node-write";
import { 按必填推进详 } from "@/lib/project/db";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 培育计划来源 } from "@/lib/project/nurture-plan";

let 乙: { id: string };
let 客户: string;
let 序 = 0;

const 项目 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", ...补 } })).id;
const 造计划 = (projectId: string) =>
  raw.followPlan.create({ data: { ownerId: 乙.id, customerId: 客户, projectId, subject: "自动培育", plannedAt: new Date("2026-12-20T02:00:00Z"), autoBy: 培育计划来源, done: false } as never });
const 计划数 = (projectId: string) => raw.followPlan.count({ where: { projectId, autoBy: 培育计划来源, done: false } });

/** 把事务里对这几张表的调用按顺序记下来（表.方法），并留下 projectNodeLog.create 的参数 */
function 记调用(tx: Parameters<typeof 改项目节点>[0]) {
  const 调用: string[] = [];
  const 留痕参数: unknown[] = [];
  const 表们 = ["project", "followPlan", "entLeadMakeup", "projectNodeLog", "customer"];
  const 代理 = new Proxy(tx as object, {
    get(t, k) {
      const v = (t as Record<string | symbol, unknown>)[k];
      if (typeof k !== "string" || !表们.includes(k) || typeof v !== "object" || !v) return v;
      return new Proxy(v, {
        get(tt, m) {
          const f = (tt as Record<string | symbol, unknown>)[m];
          if (typeof f !== "function" || typeof m !== "string") return f;
          return (...a: unknown[]) => {
            调用.push(`${k}.${m}`);
            if (k === "projectNodeLog" && m === "create") 留痕参数.push(a[0]);
            return (f as (...x: unknown[]) => unknown).apply(tt, a);
          };
        },
      });
    },
  });
  return { 代理: 代理 as Parameters<typeof 改项目节点>[0], 调用, 留痕参数 };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await raw.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  乙 = { id: u.id };
  await setSetting("business", { projectMode: true });
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id } })).id;
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("改项目节点：联动顺序", () => {
  it("离开潜客培育 + 线索流失被恢复：写项目 → 撤培育计划 → 作废补位 → 留痕 → 客户状态重算，各一次、按这个顺序", async () => {
    const id = await 项目({ result: "线索流失" });
    await 造计划(id);
    await raw.entLeadMakeup.create({ data: { userId: 乙.id, projectId: id } });
    const 撤了 = await raw.$transaction(async (tx) => {
      const { 代理, 调用 } = 记调用(tx);
      const n = await 改项目节点(代理, {
        projectId: id, 从: { phase: "线索", node: "潜客培育", result: "线索流失" }, 到: { phase: "线索", node: "线索验证", result: null },
        操作人: 乙, 另写: { closedAt: null }, 留痕: { userId: 乙.id }, 状态重算: { 开: true, 客户ids: [客户] },
      });
      const 位 = (名: string) => 调用.indexOf(名);
      expect(位("project.update")).toBe(0);
      expect(位("followPlan.deleteMany")).toBeGreaterThan(位("project.update"));
      expect(位("entLeadMakeup.updateMany")).toBeGreaterThan(位("followPlan.deleteMany"));
      expect(位("projectNodeLog.create")).toBeGreaterThan(位("entLeadMakeup.updateMany"));
      expect(调用.filter((x) => x === "projectNodeLog.create")).toHaveLength(1);
      // 客户状态重算排在留痕之后（读到的是写完的新状态）
      expect(调用.slice(位("projectNodeLog.create") + 1).some((x) => x.startsWith("project.") || x.startsWith("customer."))).toBe(true);
      return n;
    });
    expect(撤了).toBe(1);
    expect(await 计划数(id)).toBe(0);
    expect((await raw.entLeadMakeup.findFirstOrThrow({ where: { projectId: id } })).voidAt).not.toBeNull();
    expect(await raw.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ node: "线索验证", result: null, closedAt: null });
  });

  it("状态重算不给：不碰客户；给了 开:false 也不碰；给了 开:true 才重算（客户状态从空算出来）", async () => {
    const 跑 = async (状态重算?: { 开: boolean; 客户ids: string[] }) => {
      const id = await 项目();
      await raw.customer.update({ where: { id: 客户 }, data: { custStatus: null } });
      await raw.$transaction((tx) => 改项目节点(tx, {
        projectId: id, 从: { phase: "线索", node: "潜客培育", result: null }, 到: { phase: "线索", node: "线索验证", result: null },
        操作人: 乙, 另写: {}, 留痕: { userId: 乙.id }, ...(状态重算 ? { 状态重算 } : {}),
      }));
      return (await raw.customer.findUniqueOrThrow({ where: { id: 客户 } })).custStatus;
    };
    expect(await 跑()).toBeNull();
    expect(await 跑({ 开: false, 客户ids: [客户] })).toBeNull();
    expect(await 跑({ 开: true, 客户ids: [客户] })).not.toBeNull();
  });

  it("留痕 categoryId / reason：undefined 不写进 data（走库默认），null 和有值才写", async () => {
    const 跑 = async (留痕: Parameters<typeof 改项目节点>[1]["留痕"]) => {
      const id = await 项目();
      return raw.$transaction(async (tx) => {
        const { 代理, 留痕参数 } = 记调用(tx);
        await 改项目节点(代理, { projectId: id, 从: { phase: "线索", node: "潜客培育", result: null }, 到: { phase: "线索", node: "线索验证", result: null }, 操作人: 乙, 另写: {}, 留痕 });
        return (留痕参数[0] as { data: Record<string, unknown> }).data;
      });
    };
    const 无 = await 跑({ userId: 乙.id });
    expect("categoryId" in 无).toBe(false);
    expect("reason" in 无).toBe(false);
    expect("at" in 无).toBe(false);
    const 空 = await 跑({ userId: 乙.id, categoryId: null, reason: null });
    expect(空).toMatchObject({ categoryId: null, reason: null });
    const 有 = await 跑({ userId: 乙.id, categoryId: "cat1", reason: "原因", at: new Date("2026-11-01T00:00:00Z") });
    expect(有).toMatchObject({ categoryId: "cat1", reason: "原因", at: new Date("2026-11-01T00:00:00Z") });
  });
});

describe("改项目节点：另写 不许盖掉「到」、不许带负责人类列", () => {
  it.each(["phase", "node", "result", "ownerId", "creatorId", "pooledAt", "assignMode", "awaitAssignAt", "scheduledAssignAt", "scheduledAssignTo", "assignDir"])("另写里带 %s：报错，项目不动", async (列) => {
    const id = await 项目();
    const 坏 = { [列]: null } as unknown as 另写入参;
    await expect(raw.$transaction((tx) => 改项目节点(tx, {
      projectId: id, 从: { phase: "线索", node: "潜客培育", result: null }, 到: { phase: "线索", node: "线索验证", result: null },
      操作人: 乙, 另写: 坏, 留痕: { userId: 乙.id },
    }))).rejects.toThrow(/另写里不许带/);
    expect(await raw.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ node: "潜客培育", ownerId: 乙.id });
    expect(await raw.projectNodeLog.count({ where: { projectId: id } })).toBe(0);
  });

  it("批量改项目节点：到节点为空、混进「到」「另写」都报错", async () => {
    const id = await 项目({ node: "线索验证" });
    const 入 = { ids: [id], 从: { phase: "线索", node: "线索验证" }, 到节点: "线索推进", 操作人: 乙.id, reason: "r" };
    await expect(raw.$transaction((tx) => 批量改项目节点(tx, { ...入, 到节点: "" }))).rejects.toThrow(/到节点不能为空/);
    await expect(raw.$transaction((tx) => 批量改项目节点(tx, { ...入, 另写: { result: "丢单" } } as never))).rejects.toThrow(/不收/);
    expect((await raw.project.findUniqueOrThrow({ where: { id } })).node).toBe("线索验证");
  });
});

describe("批量改项目节点：读写之间被别人推走", () => {
  it("updateMany 只改到还在原位的；留痕仍按传进来的 ids 全记（迁移前就是这样，现状钉住）", async () => {
    const 在 = await 项目({ node: "潜客培育" });
    const 走了 = await 项目({ node: "潜客培育" });
    await raw.project.update({ where: { id: 走了 }, data: { node: "线索推进" } });
    await raw.$transaction((tx) => 批量改项目节点(tx, { ids: [在, 走了], 从: { phase: "线索", node: "潜客培育" }, 到节点: "线索验证", 操作人: 乙.id, reason: "r" }));
    expect((await raw.project.findUniqueOrThrow({ where: { id: 在 } })).node).toBe("线索验证");
    expect((await raw.project.findUniqueOrThrow({ where: { id: 走了 } })).node).toBe("线索推进");
    expect(await raw.projectNodeLog.count({ where: { projectId: 在 } })).toBe(1);
    expect(await raw.projectNodeLog.count({ where: { projectId: 走了 } })).toBe(1);
  });
});

describe("按必填推进详：自动推离潜客培育", () => {
  it("撤掉自动培育计划、留一行自动推进的痕；不触发作废补位（没有结局可恢复）", async () => {
    const id = await 项目({ amount: 100 });
    await 造计划(id);
    // 一条没用掉的判无效待补：自动推进不该动它（作废补位只在线索流失被恢复时跑）
    const 补 = await raw.entLeadMakeup.create({ data: { userId: 乙.id, projectId: id } });
    const 规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: { 潜客培育: ["金额"] } } };
    const r = await raw.$transaction(async (tx) => {
      const { 代理, 调用 } = 记调用(tx);
      const x = await 按必填推进详(代理, 规则, 乙, id);
      expect(调用).toContain("followPlan.deleteMany");
      expect(调用).not.toContain("entLeadMakeup.updateMany");
      return x;
    });
    expect(r.到).toEqual(["线索验证"]);
    expect(await raw.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ phase: "线索", node: "线索验证", result: null });
    expect(await 计划数(id)).toBe(0);
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: 补.id } })).voidAt).toBeNull();
    expect(await raw.projectNodeLog.findMany({ where: { projectId: id } })).toEqual([expect.objectContaining({ userId: 乙.id, fromNode: "潜客培育", toNode: "线索验证", toResult: null })]);
  });
});
