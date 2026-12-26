/**
 * T-0443 / T-0447：撤销后，原负责人那条「改给了别人」一并收回（只收未读的）。
 *   - 转让（改负责人通知）：现在带去重键 owner-change:<ids>:<原负责人>:<新负责人>:<分钟>，撤销转让时按原负责人收
 *   - 市场管理改分发给原负责人 / 直属上级的 market-reassign：撤销转让、撤销自动分配时收
 *   - 已读的不动；没有键的旧通知认不出，不收（原样留着）
 *   - 驳回恢复申请的理由只贴零宽字符 = 没写
 * 时钟：撤销时限用注入的 现在，不依赖真实日期。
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
import { 市场改分通知 } from "@/lib/enterprise/notice-sources";
import { 收回改负责人通知, 收回市场改分通知 } from "@/lib/enterprise/notice-recall";
import { 驳回恢复申请 } from "@/lib/enterprise/restore-request";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 撤销时限毫秒 } from "@/lib/owner-log-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 甲: 人;
let 丙: 人;
let 序号 = 0;

const 造人 = async (key: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}), ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 当 = (u: 人) => { mocks.user = { ...u }; };
const 客户 = async (ownerId: string) => {
  序号 += 1;
  return (await prisma.customer.create({ data: { name: `客户${序号}`, phone: "", salesOwnerId: ownerId } })).id;
};
const 交接通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "交接" }, orderBy: { createdAt: "asc" } });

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
const 撤 = (r: Awaited<ReturnType<typeof 转>>, 接手: 人) => 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 接手.id, r.带过来));

describe("撤销转让：收回原负责人那条未读的「名下客户改给了别人」", () => {
  it("转让发出的通知带去重键；撤销后原负责人未读的被收回", async () => {
    const a = await 客户(甲.id);
    const b = await 客户(甲.id);
    const r = await 转([a, b], 丙);
    const 前 = await 交接通知(甲.id);
    expect(前).toHaveLength(1);
    expect(前[0].dedupeKey).toMatch(new RegExp(`^owner-change:${[a, b].sort().join(",")}:${甲.id}:${丙.id}:`));
    expect(await 撤(r, 丙)).toMatchObject({ ok: true, updated: 2 });
    expect(await 交接通知(甲.id)).toHaveLength(0);
  });

  it("已读的不动", async () => {
    const a = await 客户(甲.id);
    const r = await 转([a], 丙);
    await prisma.entNotice.updateMany({ where: { userId: 甲.id }, data: { readAt: new Date(1_000_000_000_000) } });
    await 撤(r, 丙);
    expect(await 交接通知(甲.id)).toHaveLength(1);
  });

  it("没有键的旧通知认不出，原样留着；别的客户的、别人的也不动", async () => {
    const a = await 客户(甲.id);
    const 另 = await 客户(甲.id);
    const r = await 转([a], 丙);
    await prisma.entNotice.createMany({ data: [
      { userId: 甲.id, kind: "交接", title: "旧的、没键", link: "/customers", dedupeKey: "legacy-no-owner-change-key" },
      { userId: 甲.id, kind: "交接", title: "另一位客户", dedupeKey: `owner-change:${另}:${甲.id}:${丙.id}:1` },
      { userId: 丙.id, kind: "交接", title: "别人的", dedupeKey: `owner-change:${a}:${丙.id}:${甲.id}:1` },
    ] });
    await 撤(r, 丙);
    expect((await 交接通知(甲.id)).map((x) => x.title).sort()).toEqual(["另一位客户", "旧的、没键"].sort());
    expect(await prisma.entNotice.count({ where: { userId: 丙.id, title: "别人的" } })).toBe(1);
  });

  it("超过撤销时限不收（注入时钟）；再收一次 / 空入参不报错", async () => {
    const a = await 客户(甲.id);
    await 转([a], 丙);
    const 行 = (await 交接通知(甲.id))[0];
    expect(await 收回改负责人通知(甲.id, [a], 丙.id, undefined, new Date(行.createdAt.getTime() + 撤销时限毫秒 + 1))).toBe(0);
    expect(await 交接通知(甲.id)).toHaveLength(1);
    expect(await 收回改负责人通知(甲.id, [a], 丙.id, undefined, new Date(行.createdAt.getTime() + 1000))).toBe(1);
    expect(await 收回改负责人通知(甲.id, [a], 丙.id)).toBe(0);
    expect(await 收回改负责人通知("", [a], 丙.id)).toBe(0);
    expect(await 收回改负责人通知(甲.id, [], 丙.id)).toBe(0);
  });
});

describe("收回市场改分通知（market-reassign）", () => {
  const 种 = async () => {
    const 市场 = await 造人("mkt", "市场某", "SALES", "marketing_mgr");
    const 经理 = await 造人("mgr", "经理某", "MANAGER", "sales_mgr");
    const 王 = await 造人("wang", "销售王某", "SALES", "sales", 经理.id);
    const 张 = await 造人("zhang", "销售张某", "SALES", "sales");
    const c = await 客户(王.id);
    const p = (await prisma.project.create({ data: { name: "项目甲", customerId: c, ownerId: 张.id, creatorId: 市场.id, phase: "线索" } })).id;
    忘掉企业版范围?.();
    await 以谁的身份(市场.id, () => 市场改分通知(市场, [{ 原: 王.id, 新: 张.id, projectId: p }]));
    return { p, 王, 经理 };
  };
  const 数 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "market-reassign:" } } });

  it("原负责人和他的上级各一条，撤销后未读的都收回", async () => {
    const { p, 王, 经理 } = await 种();
    expect((await 数()).map((x) => x.userId).sort()).toEqual([王.id, 经理.id].sort());
    expect(await 收回市场改分通知([p])).toBe(2);
    expect(await 数()).toHaveLength(0);
  });

  it("已读的不动；不相干的 id 不动；超时限不收", async () => {
    const { p, 王 } = await 种();
    await prisma.entNotice.updateMany({ where: { userId: 王.id }, data: { readAt: new Date(1_000_000_000_000) } });
    expect(await 收回市场改分通知(["别的项目"])).toBe(0);
    const 最晚 = Math.max(...(await 数()).map((x) => x.createdAt.getTime()));
    expect(await 收回市场改分通知([p], new Date(最晚 + 撤销时限毫秒 + 1))).toBe(0);
    expect(await 收回市场改分通知([p], new Date(最晚 + 1000))).toBe(1);
    expect((await 数()).map((x) => x.userId)).toEqual([王.id]);
  });
});

describe("驳回恢复申请：理由只贴零宽字符 = 没写", () => {
  it("零宽 / 不可见字符被拒", async () => {
    const r = await 以谁的身份(总管.id, () => 驳回恢复申请({ id: 总管.id, name: 总管.name, email: "", role: "ADMIN", title: "", avatar: null } as never, "不存在的客户", "​​ ⠀"));
    expect(r).toEqual({ ok: false, error: "请写一句驳回理由" });
  });
});

describe("T-0447 转让原因（自由框）只贴零宽字符 = 没写", () => {
  it("服务端拦下，客户不动；写了真字照转", async () => {
    const a = await 客户(甲.id);
    当(总管);
    const 空 = await 以谁的身份(总管.id, () => assignSalesOwner([a], 丙.id, null, undefined, { 说明: "​​⠀ " }));
    expect(空).toMatchObject({ ok: false, error: expect.stringContaining("转让原因") });
    expect((await prisma.customer.findUnique({ where: { id: a } }))?.salesOwnerId).toBe(甲.id);
    const 好 = await 以谁的身份(总管.id, () => assignSalesOwner([a], 丙.id, null, undefined, { 说明: "客户要换人跟" }));
    expect(好.ok).toBe(true);
  });

  it("详情页和列表批量两个界面的按钮用同一个判空函数，没有 .trim() 判空", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/app/(app)/customers/TransferDialog.tsx", "src/app/(app)/customers/[id]/TransferBox.tsx"]) {
      const 源 = readFileSync(f, "utf8");
      // 两个界面的两种原因框都合用一份草稿（T-1102），变量都叫 写
      const 变量 = "写";
      expect(源, f).toContain(`(!要说明 || hasVisibleText(${变量}))`);
      expect(源, f).not.toContain(`!!${变量}.trim()`);
    }
  });
});

describe("T-0443 接线", () => {
  it("撤销自动分配、撤销转让都调了收回市场改分通知；撤销转让收回改负责人通知", async () => {
    const { readFileSync } = await import("node:fs");
    const 派 = readFileSync("src/app/(app)/leads/assign-actions.ts", "utf8");
    expect(派).toMatch(/收回市场改分通知\(\[projectId\], new Date\(\), r\.转让时刻\)/);
    const 客 = readFileSync("src/app/(app)/customers/actions.ts", "utf8");
    expect(客).toMatch(/收回撤销转让的通知\(退了, 新负责人, 转让时刻\)/);
  });
});
