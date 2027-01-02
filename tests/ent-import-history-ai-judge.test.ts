/**
 * T-1384：「历史沟通待补」和「导入后未沟通即放回」小标判有效沟通时，要和别处一样带上附件（含 AI 复核结论）和写入时间。
 * 结论直接落表，不调模型；不写日历日期。
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 首条起键 } from "@/lib/biz-core/tri-state-quota";
import { 指纹 } from "@/lib/biz-core/ai-judge";
import { 全部历史待补的ids, 导入标记回填二 } from "@/lib/project/import-history-db";
import { 该带小标的, 标导入未沟通放回 } from "@/lib/biz-core/import-history-read";
import "@/lib/enterprise/tri-state-attach";
import { 注入待认领起点 } from "./helpers/pending-claim-start";

const 短句 = "去考察了"; // 4 个字：够老门槛，不够新门槛
const 起 = new Date(0);
const 一天 = 86_400_000;
const 现在 = new Date(100 * 一天); // 固定注入的时刻，不取真钟
let 王: { id: string }, 客: { id: string }, 项: { id: string };

const 开新门槛 = async (时刻: Date) => { await setSetting(首条起键, 时刻.toISOString()); invalidateSettingsCache(); };
const 记 = (createdAt: Date) => prisma.followUp.create({ data: { type: "CALL", title: "电话", content: 短句, customerId: 客.id, ownerId: 王.id, occurredAt: createdAt, createdAt } });
const 判认真 = (followUpId: string) => prisma.entFollowAiJudge.create({ data: { followUpId, status: "认真", hash: 指纹(短句) } });
const 小标 = () => 该带小标的(prisma, [{ id: 项.id, customerId: 客.id, pooledAt: 现在 }]);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } });
  客 = await prisma.customer.create({ data: { name: "甲", phone: "13900000001", salesOwnerId: 王.id } });
  项 = await prisma.project.create({ data: { customerId: 客.id, name: "甲", phase: "线索", node: "潜客培育", ownerId: 王.id, creatorId: 王.id, importedAt: 现在, importTodo: "历史待补" } });
  await prisma.projectNodeLog.create({ data: { projectId: 项.id, userId: 王.id, kind: "pool-release", fromOwnerId: 王.id, toPhase: "线索", toNode: "潜客培育" } });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("AI 判算的短句", () => {
  it("对照：没有 AI 结论，标还在", async () => {
    await 开新门槛(起);
    await 记(现在);
    expect(await 全部历史待补的ids()).toEqual([项.id]);
    expect(await 小标()).toEqual([项.id]);
  });
  it("AI 判认真：历史待补撤标", async () => {
    await 开新门槛(起);
    await 判认真((await 记(现在)).id);
    expect(await 全部历史待补的ids()).toEqual([]);
  });
  it("AI 判认真：放回不打未沟通小标", async () => {
    await 开新门槛(起);
    await 判认真((await 记(现在)).id);
    expect(await 小标()).toEqual([]);
  });
});

describe("新门槛启用前写的沟通", () => {
  it("照老门槛算有效：历史待补撤标", async () => {
    await 开新门槛(现在);
    await 记(new Date(现在.getTime() - 一天));
    expect(await 全部历史待补的ids()).toEqual([]);
  });
  it("导入来的：历史待补撤标，放回小标照打（两处口径不同）", async () => {
    await 开新门槛(现在);
    const f = await 记(new Date(现在.getTime() - 一天));
    await prisma.entExternalRef.create({ data: { source: "xbb", entity: "followup", externalId: "e1", targetId: f.id, fingerprint: "f", written: "{}", raw: "{}" } });
    expect(await 全部历史待补的ids()).toEqual([]);
    expect(await 小标()).toEqual([项.id]);
  });
  it("本人记的：放回不打小标", async () => {
    await 开新门槛(现在);
    await 记(new Date(现在.getTime() - 一天));
    expect(await 小标()).toEqual([]);
  });
});

describe("附件、重复、事务内放回", () => {
  it("短句挂了沟通录音：历史待补撤标、放回不打小标", async () => {
    await 开新门槛(起);
    const f = await 记(现在);
    await prisma.entCoachRecording.create({ data: { projectId: 项.id, authorId: 王.id, status: "待提交", sourceKind: "网页录", followUpId: f.id, purpose: "沟通" } });
    expect(await 全部历史待补的ids()).toEqual([]);
    expect(await 小标()).toEqual([]);
  });
  it("重复上一条不算：标还在", async () => {
    await 开新门槛(起);
    const f = await 记(现在);
    await 判认真(f.id);
    await prisma.entFollowUpDup.create({ data: { followUpId: f.id, prevId: "上一条" } });
    expect(await 全部历史待补的ids()).toEqual([项.id]);
    expect(await 小标()).toEqual([项.id]);
  });
  it("事务里放回：同一个事务刚写的 AI 结论读得到，不打小标", async () => {
    await 开新门槛(起);
    const 标 = await prisma.$transaction(async (tx) => {
      const f = await tx.followUp.create({ data: { type: "CALL", title: "电话", content: 短句, customerId: 客.id, ownerId: 王.id, occurredAt: 现在, createdAt: 现在 } });
      await tx.entFollowAiJudge.create({ data: { followUpId: f.id, status: "认真", hash: 指纹(短句) } });
      return 标导入未沟通放回(tx, [项.id], 现在);
    });
    expect(标).toEqual([]);
  });
});

describe("导入回填二「卡着」那支", () => {
  it("建档首条是短句、挂了沟通录音：算有效，进卡着；没录音不进", async () => {
    await 开新门槛(起);
    注入待认领起点({ 卡着建于: 起, 卡着: new Date(现在.getTime() + 一天) });
    const 管 = await prisma.user.create({ data: { email: "g@t", password: "x", name: "管", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: 管.id, bizRole: "sales_mgr", line: "内贸" } });
    const p = await prisma.project.create({ data: { customerId: 客.id, name: "乙", phase: "线索", node: "潜客培育", ownerId: 管.id, creatorId: 管.id, createdAt: 现在 } });
    const f = await prisma.followUp.create({ data: { type: "CALL", title: "电话", content: 短句, customerId: 客.id, ownerId: 管.id, occurredAt: 现在, createdAt: 现在 } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "潜客培育", withProjectCreate: true } });
    expect(await 导入标记回填二({ dryRun: true })).toMatchObject({ 卡着的: 0 });
    await prisma.entCoachRecording.create({ data: { projectId: p.id, authorId: 管.id, status: "待提交", sourceKind: "网页录", followUpId: f.id, purpose: "沟通" } });
    expect(await 导入标记回填二({ dryRun: true })).toMatchObject({ 卡着的: 1, 名单: { 卡着: [p.id] } });
  });
});

describe("开机登记", () => {
  it("instrumentation-node 直接加载读附件的登记处，不靠间接引用", () => {
    expect(readFileSync("src/instrumentation-node.ts", "utf8")).toContain('await import("./lib/enterprise/tri-state-attach")');
  });
  it("超时回收也在开机时直接加载（用例的 setup 替它登记了，线上漏掉不会有别的用例红）", () => {
    expect(readFileSync("src/instrumentation-node.ts", "utf8")).toContain('await import("./lib/flows/timeout-reclaim")');
  });
});
