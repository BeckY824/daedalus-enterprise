/**
 * 隐藏潜客培育 第 1 条（M-节点-12 ①）：市场「暂不分配 / 待分配」新建的项目第一个节点落线索验证，其余照旧；
 * 每个建项目入口开 / 关各一条（参数表），关着与改前一致。AI 提案：开着时初判选项不含「还需培育」。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 分配方式叫法 } from "@/lib/enterprise/dict";
import { 新项目起点, 待分配停线索验证 } from "@/lib/project/first-node-db";
import { 补潜客培育 } from "@/lib/project/nurture";
import { 线索建项目 } from "@/lib/project/from-lead";
import { 查重领取建线索项目 } from "@/lib/enterprise/dedupe-claim";
import { 新项目第一个节点 } from "@/lib/project/nodes";
import { 能判, buildProjectProposal } from "@/lib/agent/project-proposals";
import { 仅记录用来源 } from "@/lib/project/system-created";

const 设隐藏 = async (on: boolean) => {
  await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: on } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
let 人: string;
let 客: string;
let 序 = 0;
const 新客户 = async () => {
  序 += 1;
  return (await prisma.customer.create({ data: { name: `客户${序}`, phone: `138${String(序).padStart(8, "0")}`, salesOwnerId: 人 } })).id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人 = (await prisma.user.create({ data: { email: "m@x", name: "m", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 人, bizRole: "sales", line: "内贸" } });
  客 = await 新客户();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("纯函数 新项目第一个节点", () => {
  it.each([
    [false, false, "潜客培育"], [false, true, "潜客培育"], [true, false, "潜客培育"], [true, true, "线索验证"],
  ])("隐藏=%s 暂不分配=%s → %s", (隐, 暂, 节点) => {
    expect(新项目第一个节点(隐, 暂)).toEqual({ phase: "线索", node: 节点 });
  });
});

describe("各建项目入口：开 / 关 × 暂不分配 / 其他分配方式", () => {
  const 暂不 = () => 分配方式叫法(3);
  const 入口: [string, (分配方式: string) => Promise<string>][] = [
    ["补潜客培育（新建客户、向导只建客户、公海领取补项目）", async (方式) => {
      const c = await 新客户();
      const id = await prisma.$transaction((tx) => 补潜客培育(tx, { customerId: c, 客户名: "甲", ownerId: 人, creatorId: 人, 分配方式: 方式 }));
      return id!;
    }],
    ["线索转化（线索建项目）", async (方式) => {
      const c = await 新客户();
      const lead = await prisma.lead.create({ data: { name: "线索", ownerId: 人 } as never });
      return prisma.$transaction((tx) => 线索建项目(tx, { 线索名: "线索", leadId: lead.id, customerId: c, ownerId: 人, creatorId: 人, 分配方式: 方式 }));
    }],
    ["重复咨询 / 查重领取建线索项目", async (方式) => {
      const c = await 新客户();
      // 渠道参数是 Channel.id（写 Project.channelId 外键），要有真行
      const 渠道 = await prisma.channel.upsert({ where: { name: "官网|自然" }, update: {}, create: { name: "官网|自然", channelOwnerId: 人 } });
      return prisma.$transaction((tx) => 查重领取建线索项目(tx, { customerId: c, 项目名: "重复", 接手人: 人, 创建人: 人, 渠道: 渠道.id, 对接人: null, 线: "内贸", 分配方式: 方式 }));
    }],
  ];
  for (const [名, 建] of 入口) {
    it.each([
      [false, "暂不分配", "潜客培育"], [false, "指定分配", "潜客培育"], [true, "指定分配", "潜客培育"], [true, "暂不分配", "线索验证"],
    ])(`${名}：隐藏=%s 分配方式=%s → %s`, async (隐, 方式, 节点) => {
      await 设隐藏(隐);
      const 实 = 方式 === "暂不分配" ? await 暂不() : 方式;
      const id = await 建(实);
      const p = await prisma.project.findUniqueOrThrow({ where: { id } });
      expect(p.node).toBe(节点);
      const 日志 = await prisma.projectNodeLog.findMany({ where: { projectId: id } });
      expect(日志.map((l) => l.toNode)).toEqual([节点]);
    });
  }

  it("仅记录用的不动：开着也停在潜客培育", async () => {
    await 设隐藏(true);
    expect((await 新项目起点(await 暂不(), { 仅记录用: true })).node).toBe("潜客培育");
  });
  it("用户手选的节点不是第一个节点：不改", async () => {
    await 设隐藏(true);
    expect((await 新项目起点(await 暂不(), { 原节点: "线索验证" })).node).toBe("线索验证");
    expect((await 新项目起点(await 暂不(), { 原节点: "线索推进" })).node).toBe("线索推进");
  });
});

describe("建好后才标待分配（自动分配没分出去 / 业务线暂不分配 / 指定时间）", () => {
  const 建 = async (补: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name: "p", customerId: 客, ownerId: 人, creatorId: 人, phase: "线索", node: "潜客培育", awaitAssignAt: new Date(), ...补 } })).id;
  it("关着：不动", async () => {
    await 设隐藏(false);
    const id = await 建();
    expect(await 待分配停线索验证(id, 人)).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).node).toBe("潜客培育");
  });
  it("开着：挪到线索验证、待分配标记保留、记一行节点变更；仅记录用 / 没标待分配的不动", async () => {
    await 设隐藏(true);
    const id = await 建();
    expect(await 待分配停线索验证(id, 人)).toBe(true);
    const p = await prisma.project.findUniqueOrThrow({ where: { id } });
    expect(p.node).toBe("线索验证");
    expect(p.awaitAssignAt).not.toBeNull();
    expect(await prisma.projectNodeLog.count({ where: { projectId: id, toNode: "线索验证" } })).toBe(1);
    const 记 = await 建({ source: 仅记录用来源 });
    const 没标 = await 建({ awaitAssignAt: null });
    expect(await 待分配停线索验证(记, 人)).toBe(false);
    expect(await 待分配停线索验证(没标, 人)).toBe(false);
  });
});

describe("首页 AI 提案：开着时初判选项不含「还需培育」", () => {
  it("选项", () => {
    expect(能判("初判", false)).toContain("还需培育");
    expect(能判("初判", true)).toEqual(["有效", "无效"]);
    expect(能判("市场复核", true)).toEqual(["有效", "无效"]);
  });
  it("提案校验：开着选还需培育被拒；关着照旧", () => {
    const 带 = (隐: boolean) => buildProjectProposal({ id: "t", customerId: "", customerName: "", reason: "x" }, "lead_verify", { 步: "初判", 判: "还需培育", 隐藏培育: 隐 });
    expect(带(true).ok).toBe(false);
    expect(带(false).ok).toBe(true);
  });
});
