/**
 * T-0975 原负责人 90 天回避 × 系统补的培育项目（P-公海-04、M-公海-05、M-公海-06）。
 *   甲放客户 → 乙领（系统补一个潜客培育项目）→ 乙只放回这个项目 → 甲单独领项目。
 * 应拦：客户还在甲的 90 天冷却里，名下后来新建的项目甲也看不到、领不到（E-978 第 5 条、E-989 第 5 条）；别人照领，满 90 天放行，导入不算。
 * 对照三条是写清了的口径：自己放的客户、项目领不回；经过别人的手洗不掉。
 * 时钟固定注入：以开跑那一刻为起点，按天往后拨，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 领取 } from "@/app/(app)/customers/pool-actions";
import { 项目冷却问题 } from "@/lib/enterprise/return-cooldown-db";
import { 导入入池理由 } from "@/lib/enterprise/return-cooldown";
import { 放回公海, 领取公海项目, 领取公海项目们 } from "@/lib/project/db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 天 = 86_400_000;
const 原因 = "线索质量不达标";
const 起点 = Date.now();
const 到第 = (n: number) => vi.setSystemTime(起点 + n * 天);
let 甲: 人, 乙: 人, 丙: 人;
let 序 = 0;

const 造人 = async (key: string, name: string): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, fn);
};
const 成 = <T extends { ok: boolean }>(r: T): T => { expect(r).toMatchObject({ ok: true }); return r; };
const 造客户 = async (负责人: string) => (await raw.customer.create({ data: { name: `编造客户${++序}`, phone: "", salesOwnerId: 负责人, contacts: { create: { name: `编造联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } } } })).id;
const 造项目 = async (客户: string, 负责人: string) => (await raw.project.create({ data: { name: `编造项目${++序}`, customerId: 客户, ownerId: 负责人, creatorId: 负责人, bizLine: "内贸" } })).id;
const 项目of = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });
const 客户负责人 = async (id: string) => (await raw.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;

/** 甲放客户（第 0 天）→ 乙领，系统补培育项目（第 5 天）→ 乙只放回这个项目（第 10 天）；停在第 11 天 */
const 走到乙放回项目 = async () => {
  const c = await 造客户(甲.id);
  成(await 以(甲, () => 放进公海([c], 原因)));
  到第(5);
  成(await 以(乙, () => 领取([c])));
  const 补的 = await raw.project.findMany({ where: { customerId: c } });
  expect(补的).toHaveLength(1);
  expect(补的[0].ownerId).toBe(乙.id);
  到第(10);
  成(await 以(乙, () => 放回公海(乙 as never, 补的[0].id, 原因)));
  expect(await raw.customerPool.count({ where: { customerId: c } })).toBe(0); // 客户没跟着进公海，还在乙名下
  expect(await 客户负责人(c)).toBe(乙.id);
  到第(11);
  return { c, p: 补的[0].id };
};

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"], now: 起点 });
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = await 造人("jia", "编造销售甲");
  乙 = await 造人("yi", "编造销售乙");
  丙 = await 造人("bing", "编造销售丙");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("甲放客户 → 乙领（补培育项目）→ 乙只放回项目", () => {
  it("甲领这个项目被拦，说清还差几天、由别人领，不露客户名", async () => {
    const { c, p } = await 走到乙放回项目();
    const 客户名 = (await raw.customer.findUniqueOrThrow({ where: { id: c } })).name;
    const r = await 以(甲, () => 领取公海项目(甲 as never, p));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(/(79|80) 天内不能回到/); // 第 0 天放、第 11 天领；留痕时刻由库取，比起点晚几秒会多算一天
      expect(r.error).toContain("其他同事");
      expect(r.error).not.toContain(客户名);
    }
    expect((await 项目of(p)).pooledAt).not.toBeNull();
    expect(await 客户负责人(c)).toBe(乙.id);
  });
  it("甲看不到这个项目，丙看得到、领得到", async () => {
    const { p } = await 走到乙放回项目();
    expect(await 以(甲, async () => prisma.project.count({ where: { id: p } }))).toBe(0);
    expect(await 以(丙, async () => prisma.project.count({ where: { id: p } }))).toBe(1);
    成(await 以(丙, () => 领取公海项目(丙 as never, p)));
    expect((await 项目of(p)).ownerId).toBe(丙.id);
  });
  it("满 90 天：甲看得到、领得到", async () => {
    const { p } = await 走到乙放回项目();
    到第(90.01); // 留痕时刻由库取，比起点晚几秒，多拨一刻钟
    expect(await 以(甲, async () => prisma.project.count({ where: { id: p } }))).toBe(1);
    成(await 以(甲, () => 领取公海项目(甲 as never, p)));
    expect((await 项目of(p)).ownerId).toBe(甲.id);
  });
  it("批量领混着：只挡这一个，别的照领", async () => {
    const { p } = await 走到乙放回项目();
    const 别的 = await 造项目(await 造客户(乙.id), 乙.id);
    成(await 以(乙, () => 放回公海(乙 as never, 别的, 原因)));
    const r = await 以(甲, () => 领取公海项目们(甲 as never, [p, 别的]));
    expect(r).toMatchObject({ ok: true, 领到: [别的], 没领到: [{ id: p, 原因: expect.stringContaining("天内不能回到") }] });
  });
  it("转让、上级分配同一个判定：给甲挡，给丙放行；客户已归甲的不挡", async () => {
    const { c, p } = await 走到乙放回项目();
    expect(await 项目冷却问题([p], 甲.id, 乙.id)).toContain("天内不能回到");
    expect(await 项目冷却问题([p], 丙.id, 乙.id)).toBeNull();
    await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 甲.id } });
    expect(await 项目冷却问题([p], 甲.id, 乙.id)).toBeNull();
  });
  it("甲那次进公海是导入放的：不受冷却，照旧能领", async () => {
    const { c, p } = await 走到乙放回项目();
    await raw.customerOwnerLog.updateMany({ where: { customerId: c, kind: "pool-release" }, data: { reason: 导入入池理由 } });
    成(await 以(甲, () => 领取公海项目(甲 as never, p)));
  });
  it("乙自己刚放回的，乙领不回", async () => {
    const { p } = await 走到乙放回项目();
    expect((await 以(乙, () => 领取公海项目(乙 as never, p))).ok).toBe(false);
    expect((await 项目of(p)).pooledAt).not.toBeNull();
  });
});

describe("对照：写清了的口径，都应拦", () => {
  it("甲放客户 → 甲领客户", async () => {
    const c = await 造客户(甲.id);
    成(await 以(甲, () => 放进公海([c], 原因)));
    到第(1);
    expect((await 以(甲, () => 领取([c]))).ok).toBe(false);
    expect(await raw.customerPool.count({ where: { customerId: c } })).toBe(1);
  });
  it("甲放项目 → 甲领项目", async () => {
    const p = await 造项目(await 造客户(甲.id), 甲.id);
    成(await 以(甲, () => 放回公海(甲 as never, p)));
    到第(1);
    expect((await 以(甲, () => 领取公海项目(甲 as never, p))).ok).toBe(false);
    expect((await 项目of(p)).pooledAt).not.toBeNull();
  });
  it("甲放项目 → 乙领 → 乙放回 → 甲领项目：经过乙的手洗不掉", async () => {
    const p = await 造项目(await 造客户(甲.id), 甲.id);
    成(await 以(甲, () => 放回公海(甲 as never, p)));
    到第(5);
    成(await 以(乙, () => 领取公海项目(乙 as never, p)));
    到第(10);
    成(await 以(乙, () => 放回公海(乙 as never, p)));
    到第(11);
    const r = await 以(甲, () => 领取公海项目(甲 as never, p));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("天内不能回到");
    expect((await 项目of(p)).pooledAt).not.toBeNull();
  });
});
