/**
 * 1212A-70c：转让 / 分配 / 交接框的候选人只列同线的人（服务端算）；混线批量不悄悄漏；筛完没人写原因。
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null }, 放回查挂: false }));
vi.mock("@/lib/enterprise/pool-just-released", async (原) => { const m = await 原<typeof import("@/lib/enterprise/pool-just-released")>(); return { 刚放回过: async (...a: Parameters<typeof m.刚放回过>) => { if (mocks.放回查挂) throw new Error("查库挂了"); return m.刚放回过(...a); } }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 取同线可选人 } from "@/app/(app)/customers/pick-actions";
import { 没同线可选话, 分开转话 } from "@/lib/enterprise/owner-same-line-core";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 内甲: 人, 内乙: 人, 外甲: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  管 = await 造人("dir", "ADMIN", "director", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸");
  内乙 = await 造人("n2", "SALES", "sales", "内贸");
  外甲 = await 造人("w1", "SALES", "sales", "外贸");
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 建客户 = (name: string, line: string | null, owner: 人) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: owner.id, bizLine: line } });

describe("同线可选人（服务端）", () => {
  it("一条线的客户：只列这条线的人，没设线的、别线的都不在", async () => {
    const c = await 建客户("甲客户", "内贸", 内甲);
    const r = await 以(管, () => 取同线可选人({ 客户: [c.id] }));
    expect(r.话).toBeNull();
    expect([...(r.可选 ?? [])].sort()).toEqual([内甲.id, 内乙.id].sort());
    expect(r.可选).not.toContain(外甲.id);
    expect(r.可选).not.toContain(管.id);
  });
  it("两条线混选：一个人都不列，话里说清各几个、请分开转", async () => {
    const a = await 建客户("混内", "内贸", 内甲);
    const b = await 建客户("混外", "外贸", 外甲);
    const r = await 以(管, () => 取同线可选人({ 客户: [a.id, b.id] }));
    expect(r.可选).toEqual([]);
    expect(r.话).toBe(分开转话(1, 1));
    expect(r.各线数).toEqual({ 内贸: 1, 外贸: 1 });
  });
  it("暂不分配 / 空：不筛", async () => {
    const c = await 建客户("待定客户", "暂不分配", 内甲);
    expect((await 以(管, () => 取同线可选人({ 客户: [c.id] }))).可选).toBeNull();
    expect((await 以(管, () => 取同线可选人({}))).可选).toBeNull();
  });
  it("筛完没人：写「没有外贸线的可选同事」", async () => {
    await prisma.entMember.update({ where: { userId: 外甲.id }, data: { line: null } });
    invalidateSettingsCache(); 忘掉企业版范围();
    const c = await 建客户("外客户", "外贸", 内甲);
    const r = await 以(管, () => 取同线可选人({ 客户: [c.id] }));
    expect(r.可选).toEqual([]);
    expect(r.话).toBe(没同线可选话("外贸"));
    expect(没同线可选话("内贸")).toBe("没有内贸线的可选同事");
  });
});

describe("公海分配框：刚放回过（T-1269）", () => {
  it("放回过的人带上是哪几位客户；不在公海的、不要公海提示的、不能分配的人都不给名字", async () => {
    const 放 = async (name: string, 在公海: boolean) => {
      const c = await 建客户(name, "内贸", 内乙);
      await prisma.customerOwnerLog.create({ data: { customerId: c.id, kind: "pool-release", userId: 内甲.id, fromOwnerId: 内甲.id, reason: "回收原因：跟不动" } });
      if (在公海) await prisma.customerPool.create({ data: { customerId: c.id } });
      return c.id;
    };
    const 客户 = [await 放("放回客户一", true), await 放("放回客户二", true), await 放("不在公海客户", false)];
    const r = await 以(管, () => 取同线可选人({ 客户, 公海: true }));
    expect(Object.keys(r.放回过 ?? {})).toEqual([内甲.id]);
    expect(r.放回过![内甲.id].split("、").sort()).toEqual(["放回客户一", "放回客户二"].sort());
    expect(r.可选).toContain(内甲.id); // 只提示，名单不少人
    expect((await 以(管, () => 取同线可选人({ 客户 }))).放回过).toBeUndefined();
    expect((await 以(外甲, () => 取同线可选人({ 客户, 公海: true }))).放回过).toEqual({});
    // 提示查库出错只丢提示，同线筛选照给
    mocks.放回查挂 = true;
    try {
      const 挂 = await 以(管, () => 取同线可选人({ 客户, 公海: true }));
      expect(挂).toEqual({ ...r, 放回过: {} });
    } finally { mocks.放回查挂 = false; }
  });
});
