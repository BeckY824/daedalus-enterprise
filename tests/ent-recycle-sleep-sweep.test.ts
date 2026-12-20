/**
 * 1215A-31 一致性：同一批客户用夜扫真跑（注入时钟、2000 年）往后推，卡上「3 天内」说剩 N 天的，就在第 N 天夜扫时进公海；
 * 说剩 4、5 天的、名下有同事在推会被暂缓的，3 天内进不去。规则 21 / 42 / 1（沉睡 21 天、即将回收 42 天、即将回收后 1 天进公海）。
 * 起算日 + 起算往后挪的天数（EntCustomerStartShift）错开每位的起点，不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 回收匹配们 } from "@/lib/agent/recycle-answer";

const 起 = "2000-01-03";
const 日 = (n: number) => 加天(起, n);
const 早 = (n: number) => new Date(`${日(n)}T00:10:00+08:00`);
const 八点 = (n: number) => new Date(`${日(n)}T08:40:00+08:00`);
const 人 = {} as Record<"乙" | "丙" | "总", { id: string }>;
const 客户 = {} as Record<string, string>;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "丙", "总"] as const) human(k, (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id);
  await prisma.entMember.createMany({ data: [{ userId: 人.乙.id, bizRole: "sales", line: "内贸" }, { userId: 人.丙.id, bizRole: "sales", line: "内贸" }, { userId: 人.总.id, bizRole: "director" }] });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } });
  // 起算往后挪 s 天：今天 = 第 42 天时，各位在第 42 − s 天（s = 0 即将回收第 1 天；s = 1…4 沉睡第 41…38 天）
  for (const s of [0, 1, 2, 3, 4]) await 造(`挪${s}`, s);
  const 被挡 = await 造("被挡", 2);
  await prisma.project.create({ data: { name: "同事的项目", customerId: 被挡, ownerId: 人.丙.id, creatorId: 人.丙.id, createdAt: new Date(`${起}T10:00:00+08:00`) } });
});
afterEach(async () => { await 等通知推完(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

function human(k: "乙" | "丙" | "总", id: string) { 人[k] = { id }; }
async function 造(name: string, 挪: number): Promise<string> {
  const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 人.乙.id, createdAt: new Date(`${起}T00:00:00+08:00`), contacts: { create: { name: "联系人", phone: `1380000${String(Object.keys(客户).length).padStart(4, "0")}`, isPrimary: true } } } });
  客户[name] = c.id;
  if (挪 > 0) await prisma.entCustomerStartShift.create({ data: { customerId: c.id, days: 挪, basis: "test" } });
  return c.id;
}
const 在公海 = async () => (await prisma.customerPool.findMany({ select: { customerId: true } })).map((p) => p.customerId);
const 名 = (ids: string[]) => Object.entries(客户).filter(([, id]) => ids.includes(id)).map(([n]) => n).sort();

describe("卡上说剩几天，夜扫真跑到那天就进公海", () => {
  it("第 42 天卡上 3 天内 = 挪 0 / 1 / 2（剩 1 / 2 / 3）；挪 3 / 4 剩 4 / 5 和被挡的不算；逐日夜扫：剩 N 的在第 42 + N 天进公海，被挡的不进", async () => {
    await 三态夜扫(早(42));
    await 钟上三态提醒(八点(42));
    const 今 = 日(42);
    const r = await 回收匹配们({}, 3, 今);
    expect(r.匹配.map((m) => [名([m.id])[0], m.剩余天数])).toEqual([["挪0", 1], ["挪1", 2], ["挪2", 3]]);
    expect(await 在公海()).toEqual([]);
    // 往后推：每天 夜扫 + 提醒；每天进公海的 = 当天剩 0 的
    const 进的: Record<number, string[]> = {};
    for (let n = 43; n <= 47; n++) {
      await 三态夜扫(早(n));
      await 钟上三态提醒(八点(n));
      进的[n] = 名(await 在公海());
    }
    expect(进的[43]).toEqual(["挪0"]);
    expect(进的[44]).toEqual(["挪0", "挪1"]);
    expect(进的[45]).toEqual(["挪0", "挪1", "挪2"]);
    expect(进的[46]).toEqual(["挪0", "挪1", "挪2", "挪3"]);
    expect(进的[47]).toEqual(["挪0", "挪1", "挪2", "挪3", "挪4"]);
    // 被挡的一直在客户名下：到期变暂缓待收，没进公海
    expect(await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户.被挡 } })).toMatchObject({ state: "待回收", blocked: true });
  });
});
