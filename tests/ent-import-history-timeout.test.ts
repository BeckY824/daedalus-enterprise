/**
 * 导入的「历史沟通待补」「待认领（导入他建）」不进超时自动转的计时（E-577）：历史数据起算（历史起算key）本来会把导入的线索一起收进链，这两类要剔掉；
 * 补上有效沟通后（不再是这两类）照平常算进链。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 盘点超时链, 超时转生效key, 历史起算key } from "@/lib/enterprise/reply-overdue";
import { 导入标记回填 } from "@/lib/project/import-history-db";

let 王: string, 李: string;
async function 导入线索(名: string, 创建人: string) {
  const c = await prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 王 } });
  const p = await prisma.project.create({ data: { customerId: c.id, name: 名, phase: "线索", node: "潜客培育", ownerId: 王, creatorId: 创建人, createdAt: new Date(Date.now() - 10 * 86_400_000) } });
  const b = await prisma.entImportBatch.create({ data: { source: "t", userId: 王 } });
  await prisma.entImportRow.create({ data: { batchId: b.id, entity: "opportunity", externalId: 名, targetId: p.id, kind: "create", written: "{}" } });
  return p;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  王 = (await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } })).id;
  李 = (await prisma.user.create({ data: { email: "l@t", password: "x", name: "李", role: "SALES" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 王, bizRole: "sales", line: "外贸" }, { userId: 李, bizRole: "sales", line: "外贸" }] });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(超时转生效key, "2020-01-01T00:00:00.000Z");
  await setSetting(历史起算key, "2020-01-02T00:00:00.000Z");
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("超时转的计时", () => {
  it("历史待补 / 待认领（导入他建）不进链；补上有效沟通后照平常进链", async () => {
    const 自 = await 导入线索("甲", 王), 他 = await 导入线索("乙", 李);
    const 现在 = new Date(Date.now() + 3 * 3_600_000);
    // 没标之前：历史起算把导入的线索收进来（对照，证明下面的剔除是真起作用的）
    expect((await 盘点超时链(现在)).map((r) => r.id).sort()).toEqual([自.id, 他.id].sort());
    await 导入标记回填();
    expect(await 盘点超时链(现在)).toEqual([]);
    await prisma.followUp.create({ data: { type: "CALL", title: "电话", content: "电话联系了客户，确认了采购时间和预算", customerId: 自.customerId, ownerId: 王, occurredAt: new Date() } });
    expect((await 盘点超时链(现在)).map((r) => r.id)).toEqual([自.id]);
  });
});
