/**
 * 客户三态 · 按钮的服务端动作（三态落地计划 P6，lib/enterprise/tri-state-hold.ts、permissions.ts 三个判定）。日子都是改出来的。
 *   - 权限矩阵：本人 / 直属上级（第 120 天起代选）/ 隔级 / 本线总管理 / 别线总管理 / 系统管理员
 *   - 每轮一次；累计 3 次用满被拒；换负责人后接着用剩下的次数；代选扣 1 次、留痕「由 XX 代选」、通知原负责人
 *   - 待回收要写理由；单次天数改 15 后合计 90 天先拦
 *   - 记有内容的沟通回满（挂客户 / 挂同事项目都算）、空内容不回满、第二天再记又回满；换负责人不回满
 *   - 暂缓回收：只给被挡的、不扣额度、30 天内再点被拒；让同事结束项目通知同事
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 继续持有, 暂缓回收动作, 让同事结束项目动作, 读一位三态 } from "@/lib/enterprise/tri-state-hold";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 能继续持有三态, 能代选三态, 能裁决三态 } from "@/lib/enterprise/permissions";
import { 读组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则, type 组织规则, type 三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 开驻场暂缓 } from "@/lib/enterprise/tri-state-onsite";

const 起 = "2026-11-01";
const 第 = (n: number) => new Date(`${加天(起, n)}T10:00:00+08:00`);
const 开三态 = (改: Partial<三态规则> = {}): 组织规则 => ({ ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true, ...改 } });

const 人 = {} as Record<"乙" | "丙" | "甲" | "顶" | "总内" | "总外" | "系", { id: string; name: string }>;
let 客户: string;

const 痕 = () => prisma.entCustomerStateLog.findMany({ where: { customerId: 客户, via: { not: "自动" } }, orderBy: { at: "asc" }, select: { via: true, reason: true, holdDays: true, userId: true } });
/** 记一次换负责人（转让） */
async function 转给(到: string, n: number) {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } });
  await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 人.系.id, fromOwnerId: c.salesOwnerId, toOwnerId: 到, kind: "assign", at: 第(n) } });
  await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 到 } });
}
const 沟通 = (n: number, content = "回访了", customerId = 客户) => prisma.followUp.create({ data: { type: "PHONE", title: "", content, customerId, ownerId: 人.乙.id, occurredAt: 第(n), createdAt: 第(n) } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "丙", "甲", "顶", "总内", "总外", "系"] as const) {
    const u = await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } });
    人[k] = { id: u.id, name: u.name };
  }
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙.id, bizRole: "sales", line: "内贸", managerId: 人.甲.id },
      { userId: 人.丙.id, bizRole: "sales", line: "内贸", managerId: 人.甲.id },
      { userId: 人.甲.id, bizRole: "sales_mgr", line: "内贸", managerId: 人.顶.id },
      { userId: 人.顶.id, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总内.id, bizRole: "director", line: "内贸" },
      { userId: 人.总外.id, bizRole: "director", line: "外贸" },
      { userId: 人.系.id, bizRole: "director" },
    ],
  });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙.id, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 开三态());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("权限判定（permissions.ts）", () => {
  it("继续持有本人：只有负责人；代选：实线直属上级一级；裁决：本线总管理、系统管理员", async () => {
    const org = await 读组织();
    const c = { salesOwnerId: 人.乙.id };
    expect(能继续持有三态(人.乙, c, org)).toBe(true);
    expect(能继续持有三态(人.甲, c, org)).toBe(false);
    expect(能代选三态(人.甲, c, org)).toBe(true);
    expect(能代选三态(人.乙, c, org)).toBe(false); // 本人不算代选
    expect(能代选三态(人.顶, c, org)).toBe(false); // 隔级
    expect(能代选三态(人.总内, c, org)).toBe(false);
    expect(能裁决三态(人.总内, c, org)).toBe(true);
    expect(能裁决三态(人.总外, c, org)).toBe(false); // 别线
    expect(能裁决三态(人.系, c, org)).toBe(true);
    expect(能裁决三态(人.甲, c, org)).toBe(false);
    expect(能裁决三态(人.乙, c, org)).toBe(false);
  });

  it("三态没开：动作一律拒", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 } });
    expect(await 继续持有(人.乙, 客户, null, 第(100))).toEqual({ ok: false, error: "客户三态没开" });
  });
});

describe("继续持有", () => {
  it("活跃时不能点；沉睡第 90 天当天本人能点，钟不拨零、三个节点顺延 30 天；同一轮再点被拒", async () => {
    expect(await 继续持有(人.乙, 客户, null, 第(89))).toMatchObject({ ok: false, error: "只有沉睡待定、即将回收时能继续持有" });
    expect(await 继续持有(人.乙, 客户, null, 第(90))).toEqual({ ok: true, 剩次数: 2, 剩天数: 60 });
    expect(await 痕()).toEqual([{ via: "本人", reason: "我还在跟", holdDays: 30, userId: 人.乙.id }]);
    const 钟 = await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户 } });
    expect(钟).toMatchObject({ holdCount: 1, holdDays: 30, holdUntil: 加天(起, 120), holdReason: "我还在跟", state: "活跃" });
    // 顺延后第 119 天还活跃，第 120 天回到沉睡（= 第 90 天 + 30）
    expect((await 读一位三态(客户, 第(119)))!.状态).toBe("活跃");
    expect((await 读一位三态(客户, 第(120)))!.状态).toBe("沉睡");
    expect(await 继续持有(人.乙, 客户, null, 第(120))).toMatchObject({ ok: false, error: "沉睡待定这一轮已经继续持有过一次" });
  });

  it("待回收要写理由；写了理由能点", async () => {
    expect(await 继续持有(人.乙, 客户, "  ", 第(180))).toMatchObject({ ok: false, error: "即将回收时要写理由才能继续持有" });
    expect(await 继续持有(人.乙, 客户, "下月签约", 第(180))).toMatchObject({ ok: true, 剩次数: 2 });
    expect((await 痕())[0]).toMatchObject({ via: "本人", reason: "下月签约" });
  });

  it("直属上级代选（E-726）：只在即将回收第一天（第 180 天）；必须同时填有效沟通记录；记了沟通钟归零、留痕「上级 甲 记了一条有效沟通」、通知原负责人；隔级、别人不行", async () => {
    const 沟通话 = "电话里确认了客户下月的采购计划";
    // 沉睡期（含原来第 120 天）、即将回收第 2 天都不给代选
    expect(await 继续持有(人.甲, 客户, null, 第(120), 沟通话)).toMatchObject({ ok: false, error: "直属上级只在即将回收第一天（第 180 天）能代选「我还在跟」" });
    await 三态夜扫(第(180));
    expect(await 继续持有(人.甲, 客户, null, 第(181), 沟通话)).toMatchObject({ ok: false, error: "直属上级只在即将回收第一天（第 180 天）能代选「我还在跟」" });
    expect(await 继续持有(人.顶, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: false, error: "只有负责人本人、直属上级、这条线的总管理或系统管理员能继续持有" });
    expect(await 继续持有(人.丙, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: false });
    // 不填 / 空白 / 无效（占位词、太短）都不能提交，也没写任何东西（不延长计时、不记沟通、不留痕）
    for (const 坏 of [null, "   ", "跟进", "好的", "在跟"]) expect(await 继续持有(人.甲, 客户, null, 第(180), 坏)).toMatchObject({ ok: false });
    expect((await 继续持有(人.甲, 客户, null, 第(180), null))).toMatchObject({ error: "代选「我还在跟」要同时填一条有效沟通记录（写清沟通内容），不填不能提交" });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await 痕()).toEqual([]);
    expect((await 读一位三态(客户, 第(180)))!.状态).toBe("待回收");
    // 填了有效沟通：成了；记一条沟通（记录人是上级）、留痕、通知；钟按有效沟通归零回到活跃，没有「点一下就顺延」
    expect(await 继续持有(人.甲, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: true });
    const 记 = await prisma.followUp.findMany({ where: { customerId: 客户 } });
    expect(记).toHaveLength(1);
    expect(记[0]).toMatchObject({ content: 沟通话, ownerId: 人.甲.id, type: "OTHER" });
    expect(await 痕()).toEqual([{ via: "上级代选", reason: "上级 甲 记了一条有效沟通，计时从今天重新算", holdDays: null, userId: 人.甲.id }]);
    expect((await 读一位三态(客户, 第(180)))!.状态).toBe("活跃");
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 人.乙.id } });
    expect(通知).toHaveLength(1);
    expect(通知[0].title).toBe("「客户甲」上级 甲 记了一条有效沟通，计时从今天重新算");
    expect(JSON.stringify(通知)).not.toContain("代你记");
    expect(JSON.stringify(await 痕())).not.toContain("代你记");
  });

  it("T-0668 上级代选记的沟通也挂项目（系统写入模式）：1 个在推项目挂它；几个挂最近在跟的；没有在推项目才记在客户上；审计写明挂了哪个、有几个", async () => {
    const 沟通话 = "电话里确认了客户下月的采购计划";
    const 项目 = (name: string, 更新: Date, 补: Record<string, unknown> = {}) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 人.乙.id, creatorId: 人.乙.id, phase: "商机", node: "明确需求", createdAt: 第(-31), updatedAt: 更新, ...补 } });
    const 旧 = await 项目("旧项目", 第(-30));
    await 项目("已结束", 第(-29), { result: "丢单" });
    await 三态夜扫(第(180));
    const 结 = await 继续持有(人.甲, 客户, null, 第(180), 沟通话);
    expect(结, JSON.stringify(结)).toMatchObject({ ok: true });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户 } });
    expect((await prisma.followUpProject.findUnique({ where: { followUpId: f.id } }))?.projectId).toBe(旧.id);
    const 审 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "FollowUp", entityId: f.id } });
    expect(审.detail).toContain(旧.id);
    expect(审.detail).toContain("旧项目");
    // 挂了项目的沟通照记沟通那样发编号
    expect(await prisma.entFollowUpMeta.findUnique({ where: { followUpId: f.id } })).toMatchObject({ projectId: 旧.id });
  });

  it("T-0668 上级代选：几个在推项目时挂最近在跟的那个（不是更新时间最晚的）", async () => {
    const 沟通话 = "电话里确认了客户下月的采购计划";
    const 项目 = (name: string, 更新: Date) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 人.乙.id, creatorId: 人.乙.id, phase: "商机", node: "明确需求", createdAt: 第(-31), updatedAt: 更新 } });
    const 在跟 = await 项目("在跟的", 第(-30));
    const 刚改 = await 项目("刚改过没沟通", 第(-25));
    const 老沟通 = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "之前聊过报价", customerId: 客户, ownerId: 人.乙.id, occurredAt: 第(-20), createdAt: 第(-20) } });
    await prisma.followUpProject.create({ data: { followUpId: 老沟通.id, projectId: 在跟.id, node: "明确需求" } });
    await 三态夜扫(第(180));
    expect(await 继续持有(人.甲, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: true });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 沟通话 } });
    expect((await prisma.followUpProject.findUnique({ where: { followUpId: f.id } }))?.projectId).toBe(在跟.id);
    expect(刚改.id).not.toBe(在跟.id);
    const 审 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "FollowUp", entityId: f.id } });
    expect(审.detail).toContain("最近在跟");
  });

  it("T-0668 上级代选：两人各有在推项目——只挂客户负责人自己的项目（同事的项目哪怕更近在跟也不挂）", async () => {
    const 沟通话 = "电话里确认了客户下月的采购计划";
    const 项目 = (名: string, 属: string, 更新: Date) => prisma.project.create({ data: { name: 名, customerId: 客户, ownerId: 属, creatorId: 属, phase: "商机", node: "明确需求", createdAt: 第(-31), updatedAt: 更新 } });
    const 我的 = await 项目("负责人的项目", 人.乙.id, 第(-30));
    const 同事的 = await 项目("同事的项目", 人.丙.id, 第(-25));
    const 近沟通 = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "同事刚聊过", customerId: 客户, ownerId: 人.丙.id, occurredAt: 第(-5), createdAt: 第(-5) } });
    await prisma.followUpProject.create({ data: { followUpId: 近沟通.id, projectId: 同事的.id, node: "明确需求" } });
    await 三态夜扫(第(180));
    expect(await 继续持有(人.甲, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: true });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 沟通话 } });
    expect((await prisma.followUpProject.findUnique({ where: { followUpId: f.id } }))?.projectId).toBe(我的.id);
  });

  it("T-0668 上级代选：负责人名下没有在推项目、同事的还在推 → 记在客户上，不退到同事的项目", async () => {
    const 项目 = (名: string, 属: string, 更新: Date, 补: Record<string, unknown> = {}) => prisma.project.create({ data: { name: 名, customerId: 客户, ownerId: 属, creatorId: 属, phase: "商机", node: "明确需求", createdAt: 第(-31), updatedAt: 更新, ...补 } });
    await 项目("负责人的已结束", 人.乙.id, 第(-30), { result: "丢单" });
    const 同事的 = await 项目("同事的项目", 人.丙.id, 第(-25));
    await 三态夜扫(第(180));
    expect(await 继续持有(人.甲, 客户, null, 第(180), "电话里确认了客户下月的采购计划")).toMatchObject({ ok: true });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: "电话里确认了客户下月的采购计划" } });
    expect(await prisma.followUpProject.count({ where: { followUpId: f.id } })).toBe(0);
    expect(同事的.id).toBeTruthy();
  });

  it("直属上级代选：沟通记录是占位词 / 无效时不让提交，用完全一样的内容本人也不会因此归零", async () => {
    await 三态夜扫(第(180));
    expect(await 继续持有(人.甲, 客户, "还在跟", 第(180), "已联系")).toMatchObject({ ok: false });
    expect((await 读一位三态(客户, 第(180)))!.状态).toBe("待回收");
  });

  it("额度挂客户：换负责人后新负责人接着用剩下的；第 4 次被拒；换负责人不回满", async () => {
    expect(await 继续持有(人.乙, 客户, null, 第(90))).toMatchObject({ ok: true, 剩次数: 2 });
    await 转给(人.丙.id, 125); // 钟归零：第 125 天起重新数
    expect(await 继续持有(人.丙, 客户, null, 第(125 + 90))).toMatchObject({ ok: true, 剩次数: 1 });
    await 转给(人.乙.id, 300);
    expect(await 继续持有(人.乙, 客户, null, 第(300 + 90))).toMatchObject({ ok: true, 剩次数: 0, 剩天数: 0 });
    // 第 3 次转让（12 个月内已满 2 次）不归零：钟接着走，已用满
    await 转给(人.丙.id, 395);
    const r = await 读一位三态(客户, 第(510));
    expect(r).toMatchObject({ 状态: "待回收", 继续持有: { 已用次数: 3, 能推: false } });
    expect(await 继续持有(人.丙, 客户, "还在谈", 第(510))).toMatchObject({ ok: false, error: "继续持有已用满 3 次" });
  });

  it("单次天数改 15：次数上限 10、合计 90 天，第 7 次被合计天数拦", async () => {
    await setSetting("orgRules", 开三态({ 继续持有: { 每次天数: 15, 累计次数: 10, 累计天数: 90 } }));
    // 6 次推后（各 15 天）都在一次转让以前：不在这一轮钟里，额度照算
    for (let i = 0; i < 6; i++) {
      await prisma.entCustomerStateLog.create({ data: { customerId: 客户, fromState: "沉睡", toState: "沉睡", via: "本人", userId: 人.乙.id, reason: "我还在跟", holdDays: 15, at: 第(10 + i) } });
    }
    await 转给(人.丙.id, 20);
    const r = await 读一位三态(客户, 第(20 + 90));
    expect(r!.继续持有).toMatchObject({ 已用次数: 6, 已用天数: 90, 能推: false });
    expect(await 继续持有(人.丙, 客户, null, 第(20 + 90))).toMatchObject({ ok: false, error: "继续持有合计最多顺延 90 天，已顺延 90 天" });
  });
});

describe("额度回满（M-公海-38）", () => {
  it("记有内容的沟通回满并记下重置日；空内容不回满；第二天再记又回满；挂在同事项目上的沟通也算", async () => {
    expect(await 继续持有(人.乙, 客户, null, 第(90))).toMatchObject({ 剩次数: 2 });
    // 空内容：不拨钟、不回满
    await 沟通(95, "   ");
    await 三态夜扫(第(96));
    expect((await 读一位三态(客户, 第(96)))!.继续持有.剩次数).toBe(2);
    // 有内容：回满，钟上记重置日
    await 沟通(100, "回访了，谈了报价");
    await 三态夜扫(第(101));
    expect((await 读一位三态(客户, 第(101)))!.继续持有).toMatchObject({ 已用次数: 0, 剩次数: 3, 剩天数: 90 });
    expect(await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户 } })).toMatchObject({ quotaResetDay: 加天(起, 100), holdCount: 0 });
    // 沉睡里再点一次（第 100 + 90 天），第二天在同事项目上记一条沟通：又回满，重置日挪到那天
    expect(await 继续持有(人.乙, 客户, null, 第(190))).toMatchObject({ 剩次数: 2 });
    const 同事项目 = await prisma.project.create({ data: { name: "同事的", customerId: 客户, ownerId: 人.丙.id, creatorId: 人.丙.id, createdAt: 第(1) } });
    const f = await 沟通(191, "同事那边跟了");
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 同事项目.id, node: "潜客培育" } });
    await 三态夜扫(第(192));
    expect((await 读一位三态(客户, 第(192)))!.继续持有.剩次数).toBe(3);
    expect((await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户 } })).quotaResetDay).toBe(加天(起, 191));
  });
});

describe("被挡裁决", () => {
  async function 到期被挡() {
    await prisma.project.create({ data: { name: "同事的项目", customerId: 客户, ownerId: 人.丙.id, creatorId: 人.丙.id, createdAt: new Date("2026-10-20T10:00:00+08:00") } });
    await 三态夜扫(第(180));
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
    await 三态夜扫(第(210));
  }

  it("没被挡的不能裁决；被挡后本线总管理暂缓回收：不扣额度、30 天内再点被拒、第 30 天能再点", async () => {
    expect(await 暂缓回收动作(人.总内, 客户, null, 第(100))).toMatchObject({ ok: false, error: "只有到期该进公海、因同事在推的项目进入暂缓待收的客户才要裁决" });
    await 到期被挡();
    expect(await 暂缓回收动作(人.总外, 客户, null, 第(210))).toMatchObject({ ok: false, error: "只有这条线的总管理或系统管理员能裁决" });
    expect(await 暂缓回收动作(人.甲, 客户, null, 第(210))).toMatchObject({ ok: false });
    expect(await 暂缓回收动作(人.总内, 客户, "等同事收尾", 第(210))).toEqual({ ok: true });
    expect(await 痕()).toEqual([{ via: "总管理裁决", reason: "暂缓回收：等同事收尾", holdDays: null, userId: 人.总内.id }]);
    const r = await 读一位三态(客户, 第(211));
    expect(r!.继续持有.已用次数).toBe(0);
    expect(await 暂缓回收动作(人.系, 客户, null, 第(239))).toMatchObject({ ok: false });
    expect(await 暂缓回收动作(人.系, 客户, null, 第(240))).toEqual({ ok: true });
  });

  it("让同事结束项目：通知同事、留一行痕；没被挡的被拒", async () => {
    expect(await 让同事结束项目动作(人.总内, 客户, 第(100))).toMatchObject({ ok: false });
    await 到期被挡();
    expect(await 让同事结束项目动作(人.总内, 客户, 第(210))).toEqual({ ok: true, 通知了: 1 });
    expect((await prisma.entNotice.findMany({ where: { userId: 人.丙.id } }))[0].title).toContain("因你负责的项目进入暂缓待收");
    expect((await 痕())[0]).toMatchObject({ via: "总管理裁决", reason: "让同事结束项目（1 位同事）" });
    // 被挡时暂缓回收没用满 2 次，继续持有不给（T11）
    expect(await 继续持有(人.乙, 客户, "还在跟", 第(210))).toMatchObject({ ok: false, error: "暂缓待收的客户先由条线总管理裁决暂缓回收（最多 2 次），用满以后才能继续持有" });
  });
});

describe("直属上级代选的边界（E-726 审后）", () => {
  const 沟通话 = "电话里确认了客户下月的采购计划";
  const 在公海数 = () => prisma.customerPool.count({ where: { customerId: 客户 } });
  const 沟通数 = () => prisma.followUp.count({ where: { customerId: 客户 } });
  const 重扫 = async (n: number) => {
    invalidateSettingsCache();
    await prisma.setting.deleteMany({ where: { key: { contains: "三态扫过" } } });
    return 三态夜扫(第(n));
  };

  it("成交客户按自己的节点：第 180 天不开放，第 455 天（活跃段 365 + 90）那天开放", async () => {
    const 项目 = await prisma.project.create({ data: { name: "订单项目", customerId: 客户, ownerId: 人.乙.id, creatorId: 人.乙.id, phase: "订单", node: "明确需求", result: "成交", createdAt: 第(-31), updatedAt: 第(-31) } });
    await prisma.projectNodeLog.create({ data: { projectId: 项目.id, userId: 人.乙.id, at: 第(0), fromPhase: "订单", fromNode: "明确需求", toPhase: "订单", toNode: "明确需求", toResult: "成交", kind: "node" } });
    await 重扫(1);
    // 普通客户的第 180 天，成交客户还活跃：不能代选
    expect(await 继续持有(人.甲, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: false });
    expect(await 沟通数()).toBe(0);
    await 重扫(455);
    expect((await 读一位三态(客户, 第(455)))!.状态).toBe("待回收");
    expect(await 继续持有(人.甲, 客户, null, 第(456), 沟通话)).toMatchObject({ ok: false, error: expect.stringContaining("第 455 天") });
    expect(await 继续持有(人.甲, 客户, null, 第(455), 沟通话)).toMatchObject({ ok: true });
    expect(await 沟通数()).toBe(1);
  });

  it("驻场暂缓中不能代选（不计时）", async () => {
    expect(await 开驻场暂缓(人.系, 人.乙.id, 加天(起, 175), 第(175))).toMatchObject({ ok: true });
    expect(await 继续持有(人.甲, 客户, null, 第(180), 沟通话)).toMatchObject({ ok: false });
    expect(await 沟通数()).toBe(0);
    expect(await 痕()).toEqual([]);
  });

  it("已进公海的客户不能代选", async () => {
    await 重扫(180);
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
    await 重扫(210);
    expect(await 在公海数()).toBe(1);
    expect(await 继续持有(人.甲, 客户, null, 第(210), 沟通话)).toMatchObject({ ok: false });
    expect(await 沟通数()).toBe(0);
  });

  it("两个人同时点：只成一次（只记一条沟通、只留一行痕、只通知一次）", async () => {
    await 三态夜扫(第(180));
    const 结果们 = await Promise.all([继续持有(人.甲, 客户, null, 第(180), 沟通话), 继续持有(人.甲, 客户, null, 第(180), "又电话确认了合同的付款方式"), 继续持有(人.总内, 客户, "同事项目下月结束", 第(180))]);
    expect(结果们.filter((x) => x.ok)).toHaveLength(1);
    expect(await 痕()).toHaveLength(1);
    expect(await 沟通数()).toBeLessThanOrEqual(1);
    expect(await prisma.entNotice.count({ where: { userId: 人.乙.id } })).toBe(1);
  });
});
