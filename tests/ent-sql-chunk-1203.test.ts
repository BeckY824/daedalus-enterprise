/**
 * 12-03 SQL 参数上限（P2029）补漏：大数组一次塞进 in: / notIn: 的三处改分段后，过 1000 条也不报错、结果和小批一致。名字全是编造的
 *   - 起链截止们：公海批量领取传上千个项目 id
 *   - 超时转扫描：待审批 notIn + 驳回重计 in 同句 → 待审批内存滤、重计们另按段查
 *   - 我超时未跟进的：待审批 notIn 改内存滤
 *   - 还待分配状态：撤销批量改负责人（客户 IN + 项目 IN 过千）见 ent-bulk-transfer-market-1100.test.ts；这里补还成暂不分配 / 还补的客户分配 直接过千
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时转生效key, 起链截止, 起链截止们, 我超时未跟进的 } from "@/lib/enterprise/reply-overdue";
import { 还成暂不分配 } from "@/lib/enterprise/market-transfer";
import { 还补的客户分配 } from "@/lib/enterprise/customer-assign-way";

afterAll(() => prisma.$disconnect());
const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
const N = 1200;
const 号 = (p: string, i: number) => `${p}-${String(i).padStart(5, "0")}`;
let 甲: string;

async function 造人(email: string, bizRole: string): Promise<string> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return u.id;
}
async function 批造(前缀: string, 数: number, t: Date, extra: Record<string, unknown> = {}) {
  await prisma.customer.createMany({ data: Array.from({ length: 数 }, (_, i) => ({ id: 号(`c${前缀}`, i), name: `客${前缀}${i}`, phone: "", salesOwnerId: 甲, createdAt: t, updatedAt: t })) });
  await prisma.project.createMany({ data: Array.from({ length: 数 }, (_, i) => ({ id: 号(`p${前缀}`, i), name: `线${前缀}${i}`, customerId: 号(`c${前缀}`, i), ownerId: 甲, creatorId: 甲, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: t, ...extra })) });
  return Array.from({ length: 数 }, (_, i) => 号(`p${前缀}`, i));
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  甲 = await 造人("jia", "sales");
  await 造人("boss", "director");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("12-03 大数组分段", () => {
  it("起链截止们：1200 个项目 id 不报错，抽查和逐条一致", async () => {
    const t = 京("2026-11-30 09:00");
    const ids = await 批造("a", N, t);
    const 现在 = new Date(t.getTime() + 300_000);
    const 批 = await 起链截止们(ids, 现在);
    expect(批.size).toBe(N);
    for (const i of [0, 399, 400, 799, 1199]) expect(批.get(ids[i])?.getTime()).toBe((await 起链截止(ids[i], 现在))?.getTime());
  }, 120_000);

  it("超时转扫 + 我超时未跟进的：1200 条驳回重计 + 待审批一并在，不报错；待审批的不起链", async () => {
    const t = 京("2026-11-30 09:00");
    const ids = await 批造("b", N, new Date(t.getTime() - 40 * 86_400_000)); // 老线索：只靠驳回重计进来
    const 现在 = new Date(t.getTime() + 300_000);
    const 挂们 = ids.slice(0, 3);
    await prisma.entReleaseCap.createMany({
      data: [
        ...ids.slice(3).map((id) => ({ userId: 甲, day: "2026-11-30", kind: "project", targetId: id, status: "已驳回", decidedAt: new Date(现在.getTime() - 3_600_000) })),
        ...挂们.map((id) => ({ userId: 甲, day: "2026-11-30", kind: "project", targetId: id, status: "待审批" })),
      ],
    });
    await expect(超时转扫一遍(现在)).resolves.toBeTruthy();
    const 链们 = new Set((await prisma.entReplyOverdue.findMany({ select: { projectId: true } })).map((r) => r.projectId));
    for (const id of 挂们) expect(链们.has(id)).toBe(false);
    expect(链们.size).toBeGreaterThan(0);
    await expect(我超时未跟进的(甲)).resolves.toBeTruthy();
  }, 240_000);

  it("还成暂不分配 / 还补的客户分配：1200 个 id 分段改，条件不符的不动", async () => {
    const ids = await 批造("c", N, 京("2026-11-30 09:00"), { assignMode: "指定分配" });
    const cids = ids.map((_, i) => 号("cc", i));
    await prisma.customer.updateMany({ where: { id: { in: cids.slice(0, 500) } }, data: { assignWay: "指定分配" } });
    await prisma.$transaction(async (tx) => {
      await 还成暂不分配(tx, ids, { ownerId: 甲, phase: "线索" }, new Set(cids.slice(0, 1100)));
    }, { timeout: 60_000 });
    const 暂 = await prisma.project.count({ where: { assignMode: "暂不分配" } });
    const 动过 = await prisma.project.count({ where: { assignMode: { not: "指定分配" } } });
    expect(动过).toBe(暂);
    expect(暂).toBe(1100);
    // 客户限定：后 100 个客户不在集合里，不动
    expect(await prisma.project.count({ where: { id: { in: ids.slice(1100) }, assignMode: { not: "指定分配" } } })).toBe(0);
    await prisma.$transaction(async (tx) => { await 还补的客户分配(tx, cids, cids); }, { timeout: 60_000 });
  }, 240_000);
});
