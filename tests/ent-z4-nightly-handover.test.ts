/**
 * Z4 审查建议 2：nightly 层守住 `钟上交接挂起兜底` 那一行调用。
 * 三态关着、有一笔超期待确认的离职交接，钟上跑一遍（启动夜扫）→ 系统管理员收到裁决通知；删掉 nightly.ts 里那行调用这条就红。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 启动夜扫, 停夜扫, 夜扫在跑 } from "@/lib/project/nightly";
import { beijingDay } from "@/lib/business-clock";

const 建人 = async (email: string, bizRole: string, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return id;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
});
afterEach(async () => {
  停夜扫();
  await 夜扫在跑();
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Z4 钟上一遍带上交接挂起兜底", () => {
  it("三态关着、超期待确认交接：钟上跑一遍，系统管理员收到裁决通知", async () => {
    const 系统 = await 建人("sys", "director", "ADMIN");
    const 离职 = await 建人("leaver", "sales");
    const 接手 = await 建人("taker", "sales");
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: false } });
    const c = await prisma.customer.create({ data: { name: "客户一", phone: "13910000001", salesOwnerId: 离职 } });
    await prisma.entHandover.create({
      data: { kind: "离职", way: "客户", fromUserId: 离职, toUserId: 接手, byUserId: 系统, status: "待确认", customerIds: JSON.stringify([c.id]), createdAt: new Date(Date.now() - 40 * 86_400_000) },
    });

    // 只假 Date：停在北京今天 08:40（兜底自己按三态提醒时刻 08:30 判），真定时器照常
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${beijingDay(new Date())}T08:40:00+08:00`));
    const 前 = await prisma.entNotice.count({ where: { userId: 系统, dedupeKey: { startsWith: "tri-handover-stuck:" } } });
    expect(前).toBe(0);

    启动夜扫(3_600_000);
    await 夜扫在跑();
    await 等通知推完();

    const 后 = await prisma.entNotice.findMany({ where: { userId: 系统, dedupeKey: { startsWith: "tri-handover-stuck:" } } });
    expect(后).toHaveLength(1);
  });
});
