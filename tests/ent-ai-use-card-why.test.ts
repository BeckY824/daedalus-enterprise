/**
 * T-0765 补记：会前简报、复盘卡、历史「为什么？」——人点了、模型成功后各记一次 ai_use。
 * 失败、格式不对、没调模型的不记；不扣点、不占背调次数；摘要不带客户名和正文；记不上不影响原功能。真库，模型打桩，数据编造。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 回: null as unknown, 话: "", 抛: false, 调: 0, 人: null as unknown }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<typeof import("@/lib/llm")>()),
  llmEnabled: async () => true,
  chatJSON: async () => { 桩.调++; if (桩.抛) throw new Error("模型挂了"); return 桩.回; },
  chatTextStream: async () => { 桩.调++; if (桩.抛) throw new Error("模型挂了"); return 桩.话; },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 桩.人, getCurrentUser: async () => 桩.人 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { aiUsageThisMonth } from "@/lib/ai-usage";
import { 生成战前速览 } from "@/lib/agent/prebrief";
import { 生成项目复盘卡 } from "@/packs/board/lib/review-card";
import { 问为什么 } from "@/app/(app)/customers/[id]/history-why-actions";

const 客户名 = "编造客户甲", 正文 = "编造的沟通正文";
const 速览回 = { 一句话现状: "在谈", 上次聊到: "聊了交期", 对方关注点: ["交期"], 这次建议问: ["何时定"], 风险提醒: [], 依据记录ids: [1] };
const 复盘回 = { 结论: "交期是主要阻力", 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: ["F1"] };
let 甲: string, 客户: string, 空客户: string, 项目: string;
let 还原们: (() => void)[] = [];

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 授权 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(0).toISOString() } } as const;
  还原们 = [注入授权读取(() => ({ ...授权, 授权: { ...授权.授权, 启用功能: ["*"] } })), 注入开关读取(() => true)];
  const u = await prisma.user.create({ data: { email: "jia@t", name: "甲", title: "", role: "SALES", password: "x" } });
  甲 = u.id;
  桩.人 = { id: 甲, name: "甲", email: u.email, role: "SALES", title: "", avatar: null };
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: 客户名, phone: "13800001111", salesOwnerId: 甲 } })).id;
  空客户 = (await prisma.customer.create({ data: { name: "编造客户乙", phone: "13800002222", salesOwnerId: 甲 } })).id;
  项目 = (await prisma.project.create({ data: { name: "编造项目", customerId: 客户, ownerId: 甲, creatorId: 甲 } })).id;
  const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 甲, type: "PHONE", title: "", content: 正文 } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "明确需求" } });
  await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 甲, fromOwnerId: null, toOwnerId: 甲, kind: "assign" } });
  Object.assign(桩, { 回: null, 话: "", 抛: false, 调: 0 });
});
afterEach(() => { 还原们.forEach((f) => f()); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

const 记的 = () => prisma.auditLog.findMany({ where: { action: "ai_use" } });
const 三处 = [
  { 键: "prebrief", 名: "战前速览", 做: () => 生成战前速览({ projectId: 项目 }, 甲), 成: () => { 桩.回 = 速览回; }, 坏: () => { 桩.回 = { 一句话现状: "缺字段" }; }, 成了: (r: unknown) => (r as { ok: boolean }).ok },
  { 键: "reviewCard", 名: "AI 复盘", 做: () => 生成项目复盘卡(项目, 甲), 成: () => { 桩.回 = 复盘回; }, 坏: () => { 桩.回 = { 结论: "" }; }, 成了: (r: unknown) => (r as { ok: boolean }).ok },
  { 键: "why", 名: "历史变更问「为什么？」", 做: () => 以谁的身份(甲, () => 问为什么(客户)), 成: () => { 桩.话 = "因为换了负责人。"; }, 坏: () => { 桩.话 = ""; }, 成了: (r: unknown) => (r as { 来源?: string }).来源 === "AI" },
];

for (const { 键, 名, 做, 成, 坏, 成了 } of 三处) describe(名, () => {
  it("成功记一次、记在本人名下；摘要没有客户名和正文；不扣点、不算背调；全员报表多一行", async () => {
    expect((await aiUsageThisMonth()).some((x) => x.feature === 键)).toBe(false); // 没用过不列
    成();
    expect(成了(await 做())).toBe(true);
    expect(桩.调).toBe(1);
    const 行 = await 记的();
    expect(行.map((x) => [x.userId, x.userName, x.entity, x.entityId])).toEqual([[甲, "甲", "Ai", 键]]);
    for (const 漏 of [客户名, "编造项目", 正文, "交期", "负责人"]) expect(`${行[0].summary}${行[0].detail}`).not.toContain(漏);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
    expect((await aiUsageThisMonth()).find((x) => x.feature === 键)).toEqual({ feature: 键, label: 名, count: 1 });
  });

  it("模型报错、回的东西不能用：不记", async () => {
    桩.抛 = true;
    expect(成了(await 做())).toBe(false);
    桩.抛 = false; 坏();
    expect(成了(await 做())).toBe(false);
    expect(桩.调).toBe(2);
    expect(await 记的()).toEqual([]);
  });

  it("记次数写库失败：原功能照常给结果", async () => {
    成();
    await prisma.$executeRawUnsafe(`CREATE TRIGGER "t0765_no_ai_use" BEFORE INSERT ON "AuditLog" WHEN NEW."action" = 'ai_use' BEGIN SELECT RAISE(ABORT, 'no'); END`);
    try { expect(成了(await 做())).toBe(true); } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER "t0765_no_ai_use"`); }
    expect(await 记的()).toEqual([]);
  });
});

it("没调模型的不记：资料不够的速览、没有可讲记录的「为什么」", async () => {
  expect((await 生成战前速览({ customerId: 空客户 }, 甲)).ok).toBe(false);
  expect(await 以谁的身份(甲, () => 问为什么(空客户))).toMatchObject({ ok: true, 来源: "模板" });
  expect(桩.调).toBe(0);
  expect(await 记的()).toEqual([]);
});
