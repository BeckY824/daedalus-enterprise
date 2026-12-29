/**
 * 撤销转让 / 撤销公海分配后，接手人「分给你」通知里还没读的一起收回（1216A 小包）：
 *   - 只收这一次动作发的那条（去重键 = 这批客户 id + 接手人），已读的不动，同一客户别的通知不动
 *   - 撤销没成（客户又被改走）：通知原样留着
 *   - 接手人那边客户已不在 / 通知早被收：不报错
 * 时钟：通知「撤销时限内」的判断用注入的 现在，测试不依赖真实日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 收回分给你通知 } from "@/lib/enterprise/notice-sources";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 撤销时限毫秒 } from "@/lib/owner-log-db";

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
const 分配通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "分配" }, orderBy: { createdAt: "asc" } });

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

describe("撤销改负责人：收回接手人还没读的分给你通知", () => {
  it("批量转让后撤销：接手人未读的「分给你」被收回", async () => {
    const a = await 客户(甲.id);
    const b = await 客户(甲.id);
    const r = await 转([a, b], 丙);
    expect(await 分配通知(丙.id)).toHaveLength(1);
    const 撤 = await 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 丙.id, r.带过来));
    expect(撤).toMatchObject({ ok: true, updated: 2 });
    expect(await 分配通知(丙.id)).toHaveLength(0);
  });

  it("单条转让后撤销：同样收回", async () => {
    const a = await 客户(甲.id);
    const r = await 转([a], 丙);
    expect(await 分配通知(丙.id)).toHaveLength(1);
    await 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 丙.id, r.带过来));
    expect(await 分配通知(丙.id)).toHaveLength(0);
  });

  it("已读的不动", async () => {
    const a = await 客户(甲.id);
    const r = await 转([a], 丙);
    await prisma.entNotice.updateMany({ where: { userId: 丙.id }, data: { readAt: new Date(1_000_000_000_000) } });
    const 撤 = await 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 丙.id, r.带过来));
    expect(撤).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配通知(丙.id)).toHaveLength(1);
  });

  it("同一客户别的通知不动：另一批的分给你、别的种类、别人的通知", async () => {
    const a = await 客户(甲.id);
    const 另 = await 客户(甲.id);
    const r = await 转([a], 丙);
    await prisma.entNotice.createMany({ data: [
      { userId: 丙.id, kind: "分配", title: "别的分配", dedupeKey: `owner-assign:${另}:${丙.id}:1` },
      { userId: 丙.id, kind: "交接", title: "同一客户的交接", link: `/customers/${a}`, dedupeKey: `owner-assign:${a}:${丙.id}:9-别种` },
      { userId: 甲.id, kind: "分配", title: "别人的", dedupeKey: `owner-assign:${a}:${甲.id}:1` },
    ] });
    await 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 丙.id, r.带过来));
    const 丙的 = await prisma.entNotice.findMany({ where: { userId: 丙.id } });
    expect(丙的.map((x) => x.title).sort()).toEqual(["同一客户的交接", "别的分配"].sort());
    expect(await prisma.entNotice.count({ where: { userId: 甲.id, title: "别人的" } })).toBe(1);
  });

  it("撤销没成（客户已被改走）：通知原样留着，不报错", async () => {
    const a = await 客户(甲.id);
    const r = await 转([a], 丙);
    await prisma.customer.update({ where: { id: a }, data: { salesOwnerId: 总管.id } });
    const 撤 = await 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 丙.id, r.带过来));
    expect(撤.ok).toBe(false);
    expect(await 分配通知(丙.id)).toHaveLength(1);
  });

  it("接手人那边客户已撤走 / 通知早被收：再收一次不报错、数 0", async () => {
    const a = await 客户(甲.id);
    const r = await 转([a], 丙);
    await 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 丙.id, r.带过来));
    await expect(收回分给你通知(丙.id, [a])).resolves.toBe(0);
    await expect(收回分给你通知(丙.id, ["不存在的客户"])).resolves.toBe(0);
    await expect(收回分给你通知(丙.id, [])).resolves.toBe(0);
  });

  it("超过撤销时限发的不收（注入时钟：现在往后推时限 + 1 毫秒）", async () => {
    const a = await 客户(甲.id);
    await 转([a], 丙);
    const 行 = (await 分配通知(丙.id))[0];
    const 晚 = new Date(行.createdAt.getTime() + 撤销时限毫秒 + 1);
    expect(await 收回分给你通知(丙.id, [a], "owner-assign", 晚)).toBe(0);
    expect(await 分配通知(丙.id)).toHaveLength(1);
    expect(await 收回分给你通知(丙.id, [a], "owner-assign", new Date(行.createdAt.getTime() + 1000))).toBe(1);
  });
});

describe("撤销公海分配：收回接手人还没读的公海分给你通知", () => {
  const 公海客户 = async () => {
    const c = await 客户(甲.id);
    await prisma.customerPool.create({ data: { customerId: c, userId: 甲.id, reason: "手动" } });
    return c;
  };

  it("老板分配后撤销：未读收回；已读的不动、另告诉他撤了", async () => {
    const c1 = await 公海客户();
    当(总管);
    const r = await 分配公海([c1], 丙.id);
    if (!r.ok) throw new Error(r.error);
    expect(await 分配通知(丙.id)).toHaveLength(1);
    expect(await 撤销公海("分配", r.原负责人!, r.带过来, r.给谁?.id, r.公海项目)).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配通知(丙.id)).toHaveLength(0);

    const c2 = await 公海客户();
    const r2 = await 分配公海([c2], 丙.id);
    if (!r2.ok) throw new Error(r2.error);
    await prisma.entNotice.updateMany({ where: { userId: 丙.id }, data: { readAt: new Date(1_000_000_000_000) } });
    expect(await 撤销公海("分配", r2.原负责人!, r2.带过来, r2.给谁?.id, r2.公海项目)).toMatchObject({ ok: true, updated: 1 });
    // T-1550：读过的那条不动，另说一声撤了
    const 后 = await 分配通知(丙.id);
    expect(后).toHaveLength(2);
    expect(后.filter((n) => n.readAt)).toHaveLength(1);
    expect(后.find((n) => !n.readAt)?.title).toMatch(/撤销了分配，客户「.+」已回公海，不用跟了$/);
  });
});
