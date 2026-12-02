/**
 * 补发已回公海（E-672 r3）：真实时钟下，状态留痕的 at = 夜扫开始时刻，换负责人记录的 at = 库默认当前时刻（晚于前者），
 * 补发要认得到原负责人。日期都按当前时间往前算，不写死。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫, 三态扫过键, 回海已通知键 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";

let 乙: string;
let 客户: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "客户一", phone: "13800000001", salesOwnerId: 乙, createdAt: new Date(Date.now() - 300 * 86400_000) } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: "2020-01-01" }, 三态: { ...默认三态规则, 开: true } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("补发认得到原负责人（真实时钟）", () => {
  it("自动进公海一位后删掉「已通知」记号，再跑补发：补发出通知", async () => {
    // 第一遍真实时钟建钟（待回收），再把进待回收那天挪到 31 天前、提醒次数置满，下一遍收进公海
    await 三态夜扫(new Date());
    await prisma.entCustomerClock.updateMany({ data: { enteredDay: 加天(beijingDay(new Date()), -31), noticeCount: 3, lastNoticeDay: 加天(beijingDay(new Date()), -11) } });
    await setSetting(三态扫过键, null);
    invalidateSettingsCache();
    const 明细 = await 三态夜扫(new Date());
    expect(明细!.进公海).toEqual([客户]);
    const 放 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: 客户, kind: "pool-release" } });
    const 痕 = await prisma.entCustomerStateLog.findFirstOrThrow({ where: { customerId: 客户, toState: "公海" } });
    expect(放.at.getTime()).toBeGreaterThan(痕.at.getTime()); // 前提：记录的 at 确实晚于留痕
    // 模拟崩在记号之前：清掉已通知记号和已发通知，再让夜扫补发
    await setSetting(回海已通知键, {});
    await prisma.entNotice.deleteMany({ where: { dedupeKey: { startsWith: "tri-pooled:" } } });
    await setSetting(三态扫过键, null);
    invalidateSettingsCache();
    await 三态夜扫(new Date());
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 乙, dedupeKey: { startsWith: "tri-pooled:" } } });
    expect(通知).toHaveLength(1);
  });
});
