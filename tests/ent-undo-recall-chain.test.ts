/**
 * 撤销转让 / 撤销公海分配后，接手人「分给你」通知里还没读的一起收回（1216A 小包）：
 *   - 只收这一次动作发的那条（去重键 = 这批客户 id + 接手人），已读的不动，同一客户别的通知不动
 *   - 撤销没成（客户又被改走）：通知原样留着
 *   - 接手人那边客户已不在 / 通知早被收：不报错
 * 时钟：通知「撤销时限内」的判断用注入的 现在，测试不依赖真实日期。
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 甲: 人;
let 丙: 人;
let 序号 = 0;

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 当 = (u: 人) => { mocks.user = { ...u }; };
const 客户 = async (ownerId: string) => {
  序号 += 1;
  return (await prisma.customer.create({ data: { name: `客户${序号}`, phone: "", salesOwnerId: ownerId } })).id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("boss", "总管某", "ADMIN", "director");
  甲 = await 造人("jia", "销售甲某", "SALES", "sales");
  丙 = await 造人("bing", "销售丙某", "SALES", "sales");
  忘掉企业版范围?.();
});
afterEach(() => { vi.unstubAllEnvs(); });

const 转 = async (ids: string[], 给: 人) => {
  当(总管);
  const r = await 以谁的身份(总管.id, () => assignSalesOwner(ids, 给.id, null, undefined, { 说明: "测试原因" }));
  if (!r.ok || !r.原值) throw new Error(r.ok ? "没有原值" : r.error);
  return r;
};


/** 固定时钟：只给通知去重键的「分钟」用，不依赖真实日期 */
const 起 = 1_000_000_000_000;
let 步 = 0;
const 进一分 = () => { 步 += 1; vi.spyOn(Date, "now").mockReturnValue(起 + 步 * 61_000); };
const 数 = async () => new Set((await prisma.entNotice.findMany({ where: { kind: "分配", userId: { in: [甲.id, 丙.id] } } })).map((n) => n.id));
afterEach(() => { vi.restoreAllMocks(); 步 = 0; });
it("连环：分给甲(1) → 给丙(2) → 给甲(3)，撤 3 再撤 2 后客户归甲，1 那条未读应还在", async () => {
  const a = await 客户(总管.id);
  进一分(); await 转([a], 甲); const 一 = [...await 数()];
  expect(一).toHaveLength(1);
  进一分(); const r2 = await 转([a], 丙);
  进一分(); const r3 = await 转([a], 甲);
  expect((await 数()).size).toBe(3);
  expect(await 以谁的身份(总管.id, () => 撤销改负责人(r3.原值!, 甲.id, r3.带过来))).toMatchObject({ ok: true, updated: 1 });
  expect(await 以谁的身份(总管.id, () => 撤销改负责人(r2.原值!, 丙.id, r2.带过来))).toMatchObject({ ok: true, updated: 1 });
  expect((await prisma.customer.findUnique({ where: { id: a } }))!.salesOwnerId).toBe(甲.id);
  expect([...await 数()]).toEqual(一);
});
for (const 种子 of [1, 2, 3, 4, 5, 6]) it(`随机 种子 ${种子}`, async () => {
  let x = 种子 * 7919; const 随 = (n: number) => { x = (x * 48271) % 2147483647; return x % n; };
  const a = await 客户(总管.id);
  let 主 = 总管.id; const 栈: { r: Awaited<ReturnType<typeof 转>>; 给: 人; 原: string; 新: string[] }[] = [];
  const 路: string[] = [];
  for (let i = 0; i < 9; i++) {
    进一分(); const 前 = await 数();
    if (栈.length && 随(3) === 0) {
      const t = 栈.pop()!;
      const u = await 以谁的身份(总管.id, () => 撤销改负责人(t.r.原值!, t.给.id, t.r.带过来));
      路.push(`撤(${t.给.name})`); expect(u, 路.join("→")).toMatchObject({ ok: true, updated: 1 });
      主 = t.原;
      const 后 = await 数();
      expect([...前].filter((n) => !后.has(n)).sort(), `${路.join("→")} 只该收这一次的`).toEqual(t.新.sort());
    } else {
      const 给 = 主 === 甲.id ? 丙 : 主 === 丙.id ? 甲 : [甲, 丙][随(2)];
      const r = await 转([a], 给); const 后 = await 数();
      栈.push({ r, 给, 原: 主, 新: [...后].filter((n) => !前.has(n)) }); 主 = 给.id; 路.push(`给(${给.name})`);
    }
  }
});
