/**
 * T-0624 第 2 轮：query_metric 不带负责人参数按人分组 / 合计时，结果里标出「您看不到业绩的人」（不是只少一行，模型会说成 0）。
 * 只加说明，不改谁能看。真实库，数据全编。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const ctx = (u: 人) => ({ userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
const 查 = (u: 人, a: Record<string, unknown>) => 以(u, () => TOOLS.find((x) => x.name === "query_metric")!.run({ metric: "contract_amount", groupBy: null, from: null, to: null, ...a }, ctx(u)));
const 说 = (x: unknown) => JSON.stringify(x);

let 我: 人, 别: 人;
beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  const 管甲 = await 造人("mgra", "sales_mgr"); const 管乙 = await 造人("mgrb", "sales_mgr");
  我 = await 造人("mine", "sales", 管甲.id); 别 = await 造人("other", "sales", 管乙.id);
  const 客甲 = await prisma.customer.create({ data: { name: "编甲", phone: "13900000001", salesOwnerId: 我.id } });
  const 客乙 = await prisma.customer.create({ data: { name: "编乙", phone: "13900000002", salesOwnerId: 别.id } });
  const 基 = { phase: "订单", node: "生产备货", currency: "CNY", amount: 500 };
  await prisma.project.create({ data: { ...基, name: "我的单", customerId: 客甲.id, ownerId: 我.id, creatorId: 我.id } });
  await prisma.project.create({ data: { ...基, name: "别的单", customerId: 客乙.id, ownerId: 别.id, creatorId: 别.id } });
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("query_metric 标出看不到业绩的人", () => {
  it("按销售分组：标「另有 1 位同事的业绩您看不到」，说明不是 0，也不点名", async () => {
    const r = await 查(我, { groupBy: "sales" });
    const d = r.data as Record<string, unknown>;
    expect(说(d.看不到业绩的人)).toMatch(/有同事名下的业绩您没有权限看/);
    expect(说(d.看不到业绩的人)).not.toMatch(/\d+ ?位|另有/);
    expect(说(d.看不到业绩的人)).toMatch(/不是 ?0|不要.*0/);
    expect(说(d)).not.toContain("other");
    expect(r.summary).toMatch(/看不到/);
  });
  it("合计（不分组）也标", async () => {
    expect(说((await 查(我, {})).data)).toMatch(/没有权限看/);
  });
  it("带负责人参数时不加这一段（那条路另有「负责人说明」）", async () => {
    const d = (await 查(我, { 负责人: "other" })).data as Record<string, unknown>;
    expect(d.看不到业绩的人).toBeUndefined();
  });
  it("按月分组不加（不分人）", async () => {
    expect(((await 查(我, { groupBy: "month" })).data as Record<string, unknown>).看不到业绩的人).toBeUndefined();
  });
  it("别人的订单进了回收站（deletedAt 有值）：销售查按销售分组不出提示", async () => {
    const 单 = await prisma.project.findFirstOrThrow({ where: { name: "别的单" }, select: { id: true } });
    await 看已删(() => prisma.project.update({ where: { id: 单.id }, data: { deletedAt: new Date(0) } }));
    try {
      expect(((await 查(我, { groupBy: "sales" })).data as Record<string, unknown>).看不到业绩的人).toBeUndefined();
    } finally { await 看已删(() => prisma.project.update({ where: { id: 单.id }, data: { deletedAt: null } })); }
  });
  it("系统管理员本来全看得到：不出提示", async () => {
    const 管 = await 造人("adm", "admin");
    expect(((await 查(管, { groupBy: "sales" })).data as Record<string, unknown>).看不到业绩的人).toBeUndefined();
  });
});
