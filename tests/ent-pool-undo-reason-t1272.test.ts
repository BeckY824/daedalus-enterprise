/** 撤销领取 / 分配后公海那一行原样放回（T-1272）：入池原因、放进人、进公海前的客户状态、号码不全 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 读操作日志 } from "@/lib/enterprise/log-read";
import { 领取, 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";

type 人 = typeof mocks.user;
let 销管: 人, 销售: 人;
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
  return { id: u.id, name: u.name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
type 行 = { reason: string; userId: string | null; prevCustStatus: string | null; phoneIncomplete: boolean | null };
const 公海客户 = async (原行: 行) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma) } });
  await prisma.customerPool.create({ data: { customerId: c.id, ...原行 } });
  return c.id;
};
const 读行 = (customerId: string) => prisma.customerPool.findUnique({ where: { customerId }, select: { reason: true, userId: true, prevCustStatus: true, phoneIncomplete: true } });
const 状态 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id }, select: { custStatus: true } })).custStatus;
const 超时行 = (): 行 => ({ reason: "回收原因：超时未跟进", userId: 销管.id, prevCustStatus: "潜在客户", phoneIncomplete: null });
const 自动行: 行 = { reason: "30 天没跟进，自动放进公海", userId: null, prevCustStatus: "", phoneIncomplete: true };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  销管 = await 造人("mgr", "sales_mgr,sales");
  销售 = await 造人("ns", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("撤销领取 / 分配：公海那一行原样放回", () => {
  it.each(["领取", "分配"] as const)("%s后撤销：单个和批量都还回原因、放进人、原状态、号码不全", async (动作) => {
    for (const 原行们 of [[超时行()], [超时行(), 自动行]]) {
      const ids: string[] = [];
      for (const x of 原行们) ids.push(await 公海客户(x));
      const 之前 = await Promise.all(ids.map(状态));
      const 谁 = 动作 === "领取" ? 销售 : 销管;
      const r = await 以(谁, () => (动作 === "领取" ? 领取(ids) : 分配公海(ids, 销售.id)));
      if (!r.ok) throw new Error(r.error);
      const 撤 = await 以(谁, () => 撤销公海(动作, r.原负责人 ?? [], r.带过来, 动作 === "分配" ? 销售.id : undefined, r.公海项目));
      expect(撤).toMatchObject({ ok: true, updated: ids.length });
      for (const [i, id] of ids.entries()) {
        expect(await 读行(id)).toEqual(原行们[i]);
        expect(await 状态(id)).toBe(之前[i]);
      }
    }
    const 日志 = await 读操作日志({ 全部: true }, 销管.id);
    expect(日志.length).toBeGreaterThan(0);
    expect(日志.filter((x) => x.action === "pool-exit-row")).toEqual([]);
  });

  it("出公海时没留下记录的老领取：照旧写「手动」", async () => {
    const id = await 公海客户(超时行());
    const r = await 以(销售, () => 领取([id]));
    if (!r.ok) throw new Error(r.error);
    await prisma.auditLog.deleteMany({ where: { action: "pool-exit-row" } });
    expect(await 以(销售, () => 撤销公海("领取", r.原负责人 ?? [], r.带过来, undefined, r.公海项目))).toMatchObject({ ok: true, updated: 1 });
    expect(await 读行(id)).toEqual({ reason: "手动", userId: 销售.id, prevCustStatus: null, phoneIncomplete: null });
  });
});
