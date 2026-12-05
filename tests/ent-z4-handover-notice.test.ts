/**
 * Z4：离职交接挂起超期推系统管理员裁决（P-转-25 ①）不依赖三态开关。
 * 钟上交接挂起兜底 是独立的每日一遍（水位 entHandoverStuckDay），和 钟上三态提醒 并列；三态开着时三态那一遍不再带它，同一笔只推一次。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 钟上三态提醒, 钟上交接挂起兜底, 交接兜底水位键 } from "@/lib/enterprise/tri-state-notice";
import { 离职交接中的 } from "@/lib/enterprise/tri-state-db";
import { 待交接理由 } from "@/lib/enterprise/tri-state-quota";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { beijingDay, businessValueOf } from "@/lib/business-clock";

let 系统: string, 离职: string, 接手: string;
const 今天 = beijingDay(new Date());
const 八点 = new Date(businessValueOf(今天) + 8 * 3_600_000 + 10 * 60_000);
const 早 = (天: number) => new Date(Date.now() - 天 * 86_400_000);
const 规则 = (三态开: boolean): 组织规则 => ({ ...默认组织规则, 三态: { ...默认三态规则, 开: 三态开 } });
const 兜底们 = () => prisma.entNotice.findMany({ where: { userId: 系统, dedupeKey: { startsWith: "tri-handover-stuck:" } } });
const T12们 = () => prisma.entNotice.findMany({ where: { userId: 系统, dedupeKey: { startsWith: "tri-offboard-stuck:" } } });
let 号 = 0;
const 建人 = async (email: string, bizRole: string, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return id;
};
const 建客户 = (salesOwnerId: string) => prisma.customer.create({ data: { name: `客户${++号}`, phone: `139${String(10_000_000 + 号)}`, salesOwnerId } });
async function 发起(天前: number) {
  const c = await 建客户(离职);
  const h = await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 离职, toUserId: 接手, byUserId: 系统, status: "待确认", customerIds: JSON.stringify([c.id]), createdAt: 早(天前) } });
  return { c, h };
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", "ADMIN");
  离职 = await 建人("leaver", "sales");
  接手 = await 建人("taker", "sales");
  await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); });

describe("Z4 交接挂起兜底不受三态开关影响", () => {
  it("三态关着：超期的离职交接照样推系统管理员裁决；水位记上，当天再跑不重发", async () => {
    await setSetting("orgRules", 规则(false));
    await 发起(40);
    expect(await 钟上三态提醒(八点)).toBeNull();
    expect(await 兜底们()).toHaveLength(0);
    expect(await 钟上交接挂起兜底(八点)).toBe(1);
    expect(await 兜底们()).toHaveLength(1);
    expect(await getSetting<string>(交接兜底水位键)).toBe(今天);
    expect(await 钟上交接挂起兜底(八点)).toBeNull();
    expect(await 兜底们()).toHaveLength(1);
  });

  it("三态开着：两遍都跑也只推一次", async () => {
    await setSetting("orgRules", 规则(true));
    await 发起(40);
    await 钟上三态提醒(八点);
    await 钟上交接挂起兜底(八点);
    await 钟上三态提醒(new Date(八点.getTime() + 3_600_000));
    await 钟上交接挂起兜底(new Date(八点.getTime() + 3_600_000));
    expect(await 兜底们()).toHaveLength(1);
  });

  it("未超期不推；北京 08:00 前不跑、不记水位", async () => {
    await setSetting("orgRules", 规则(false));
    await 发起(3);
    expect(await 钟上交接挂起兜底(八点)).toBe(0);
    expect(await 兜底们()).toHaveLength(0);
    await prisma.entHandover.updateMany({ data: { createdAt: 早(40) } });
    await setSetting(交接兜底水位键, "");
    expect(await 钟上交接挂起兜底(new Date(businessValueOf(今天) + 7 * 3_600_000 + 30 * 60_000))).toBeNull();
    expect(await 兜底们()).toHaveLength(0);
  });

  it("超过 500 笔：停用账号名下待交接 600 位客户、离职交接中的 600 位都不报 P2029", async () => {
    await setSetting("orgRules", 规则(false));
    const 客户们 = [];
    for (let i = 0; i < 600; i++) 客户们.push(`z4c${String(i).padStart(4, "0")}`);
    await prisma.customer.createMany({ data: 客户们.map((id, i) => ({ id, name: `批${i}`, phone: `137${String(20_000_000 + i)}`, salesOwnerId: 离职 })) });
    await prisma.entCustomerStateLog.createMany({ data: 客户们.map((customerId) => ({ customerId, toState: "待交接", reason: 待交接理由, fromOwnerId: 离职, at: 早(40) })) });
    expect(await 钟上交接挂起兜底(八点)).toBe(1);
    const t = await T12们();
    expect(t).toHaveLength(1);
    expect(t[0].title).toContain("600 位客户");
    // 全部交给（way=全部）：按「负责人是离职那位」认，也要分段
    await prisma.entHandover.create({ data: { kind: "离职", way: "全部", fromUserId: 离职, toUserId: 接手, byUserId: 系统, status: "待确认" } });
    expect((await 离职交接中的(prisma, 客户们)).size).toBe(600);
  });
});
