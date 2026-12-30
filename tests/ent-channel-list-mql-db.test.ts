/**
 * 渠道列表两列并列（T-0098 / E-951）真库用例：已删 / 被并掉（都是 deletedAt 软删，进回收站）的项目不进
 * 「MQL 合格率」「SQL 有效率」的分子分母——判定行不挪，但项目不在统计这一批里，两列都不算它。
 * 开关关着：统计里不多 市场判过 / 市场判合格，和原来一模一样。时钟一律固定毫秒常量。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 市场合格率, SQL有效率, 合并统计 } from "@/packs/channels/lib/channel-stats";
import { 市场判定开关key, 市场判定起点key, 市场判定步 } from "@/lib/enterprise/market-judge-core";

const 今 = new Date(2_000_000_000_000);
const 起 = new Date(1_900_000_000_000);
let 老板: string, 渠道: string;

const 读 = () => 以谁的身份(老板, () => 读渠道统计([{ id: 渠道, createdAt: new Date(今.getTime() - 1e9), endDate: null }], 今, { id: 老板 }));

async function 建项(name: string, 市场: "合格" | "不合格" | null, 销售: "有效线索" | "无效线索" | null, extra: Record<string, unknown> = {}) {
  const 客 = await prisma.customer.create({ data: { name: `客户${name}`, phone: "", salesOwnerId: 老板, channelId: 渠道 } });
  const p = await prisma.project.create({ data: { name, customerId: 客.id, ownerId: 老板, creatorId: 老板, phase: "线索", node: "潜客培育", currency: "CNY", ...extra } });
  if (市场) await prisma.entLeadVerifyLog.create({ data: { projectId: p.id, step: 市场判定步, verdict: 市场, userId: 老板, at: new Date(起.getTime() + 1000) } });
  if (销售) await prisma.entLeadVerify.create({ data: { projectId: p.id, verdict: 销售 } });
  return p.id;
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(市场判定开关key, true);
  await setSetting(市场判定起点key, 起.toISOString());
  invalidateSettingsCache();
  忘掉企业版范围();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  const 主 = (await prisma.entChannelMain.create({ data: { name: "抖音" } })).id;
  渠道 = (await prisma.channel.create({ data: { name: "抖音|官方号", platform: "抖音", mainId: 主, channelOwnerId: 老板 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("已删 / 被并掉的项目不进两列的分子分母", () => {
  it("在库的 3 条 + 软删的 2 条（判定行、验证行都还在）：只数在库的", async () => {
    await 建项("在-合格-有效", "合格", "有效线索");
    await 建项("在-合格-无效", "合格", "无效线索");
    await 建项("在-不合格-未判", "不合格", null);
    // 软删 / 并掉的：判定行、验证行都留着，但不在统计这一批里
    await 建项("删-合格-有效", "合格", "有效线索", { deletedAt: new Date(今.getTime() - 1000) });
    await 建项("并-不合格-无效", "不合格", "无效线索", { deletedAt: new Date(今.getTime() - 2000) });
    const s = (await 读())[渠道];
    expect(s.市场判过).toBe(3);
    expect(s.市场判合格).toBe(2);
    expect(市场合格率(s)).toBeCloseTo(2 / 3);
    expect(s.已判定).toBe(2);
    expect(s.有效线索).toBe(1);
    expect(SQL有效率(s)).toBe(0.5);
    // 主渠道合计 = 子渠道条数相加再算
    expect(市场合格率(合并统计([s, s]))).toBeCloseTo(2 / 3);
    expect(SQL有效率(合并统计([s, s]))).toBe(0.5);
  });
  it("开关关着：统计里不多市场判两个键，SQL 有效率照算", async () => {
    await setSetting(市场判定开关key, false);
    invalidateSettingsCache();
    await 建项("在-合格-有效", "合格", "有效线索");
    const s = (await 读())[渠道];
    expect("市场判过" in s).toBe(false);
    expect("市场判合格" in s).toBe(false);
    expect(市场合格率(s)).toBeNull();
    expect(SQL有效率(s)).toBe(1);
  });
});
