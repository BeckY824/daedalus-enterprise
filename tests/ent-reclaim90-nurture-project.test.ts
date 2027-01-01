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
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海 } from "@/app/(app)/customers/pool-actions"; import { 领取 } from "@/actions/pool-claim-actions";
import { 先过审核话 } from "@/lib/flows/project-handover";
import { 项目冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import { 冷却设置键, 导入入池理由 } from "@/lib/biz-core/return-cooldown";
import { 改项目 } from "@/lib/flows/edit-project";
import { 领取公海项目, 领取公海项目们 } from "@/lib/flows/claim-pool-project";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 不设配额key } from "@/lib/biz-core/lead-assign";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 天 = 86_400_000;
const 原因 = "线索质量不达标";
const 起点 = Date.now();
const 到第 = (n: number) => vi.setSystemTime(起点 + n * 天);
let 甲: 人, 乙: 人, 丙: 人;
let 序 = 0;

const 造人 = async (key: string, name: string, bizRole = "sales"): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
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
      expect(r.error).toMatch(/是你放回公海的，(79|80) 天内领不回来/); // 第 0 天放、第 11 天领；留痕时刻由库取，比起点晚几秒会多算一天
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
    expect(r).toMatchObject({ ok: true, 领到: [别的], 没领到: [{ id: p, 原因: expect.stringContaining("天内领不回来") }] });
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

describe("从入口走：转让、上级分配（审查 T-0975）", () => {
  let 销管: 人;
  beforeEach(async () => {
    销管 = await 造人("mgr", "编造销管", "sales_mgr");
    await setSetting(不设配额key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
  });
  it("乙把手里的培育项目转让给甲：被拦、负责人没变；转给丙不按 90 天拦，走审核（T-1777），系统管理员当场能转", async () => {
    const c = await 造客户(甲.id);
    成(await 以(甲, () => 放进公海([c], 原因)));
    到第(5);
    成(await 以(乙, () => 领取([c])));
    const p = (await raw.project.findFirstOrThrow({ where: { customerId: c } })).id;
    到第(11);
    const r = await 以(乙, () => 改项目(乙 as never, p, { ownerId: 甲.id }));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("天内不能回到") });
    expect((await 项目of(p)).ownerId).toBe(乙.id);
    expect(await 以(乙, () => 改项目(乙 as never, p, { ownerId: 丙.id }))).toMatchObject({ ok: false, error: 先过审核话 });
    expect((await 项目of(p)).ownerId).toBe(乙.id);
    const 总管 = await 造人("boss", "编造总管", "director");
    忘掉企业版范围();
    成(await 以(总管, () => 改项目(总管 as never, p, { ownerId: 丙.id })));
    expect((await 项目of(p)).ownerId).toBe(丙.id);
  });
  it("销管把公海里的培育项目分给甲：被拦、还在公海；分给丙照旧能分", async () => {
    const { p } = await 走到乙放回项目();
    const r = await 以(销管, () => 分配公海项目([p], 甲.id));
    expect(JSON.stringify(r)).toContain("天内不能回到");
    expect((await 项目of(p)).pooledAt).not.toBeNull();
    expect(await 以(销管, () => 分配公海项目([p], 丙.id))).toMatchObject({ ok: true, 分到: [p] });
    expect((await 项目of(p)).ownerId).toBe(丙.id);
  });
});

describe("回避名单过上限（100）前后，看得到的必须一样（审查 T-0975 必改 2）", () => {
  type 留痕 = { kind?: string; reason?: string | null; 几天前?: number; 谁的?: string };
  /** 客户归 归谁（默认乙）、名下一个公海项目；留痕 = 这位客户从谁手里收走过 */
  const 造公海项目 = async (留: 留痕, 归谁 = 乙.id): Promise<{ c: string; p: string }> => {
    const c = await 造客户(归谁);
    const p = await 造项目(c, 归谁);
    await raw.project.update({ where: { id: p }, data: { pooledAt: new Date(起点), poolPrevOwnerId: 归谁 === 甲.id ? 乙.id : 归谁 } });
    await raw.customerOwnerLog.create({ data: { customerId: c, userId: 留.谁的 ?? 甲.id, fromOwnerId: 留.谁的 ?? 甲.id, kind: 留.kind ?? "pool-release", reason: 留.reason === undefined ? 原因 : 留.reason, at: new Date(起点 - (留.几天前 ?? 1) * 天) } });
    return { c, p };
  };
  const 老导入 = async () => {
    const x = await 造公海项目({ reason: null });
    await raw.entImportRow.create({ data: { batchId: 批, entity: "customer", externalId: x.c, targetId: x.c, kind: "create", written: "{}", createdAt: new Date(起点 - 天) } });
    return x;
  };
  let 批 = "";
  beforeEach(async () => { 批 = (await raw.entImportBatch.create({ data: { source: "excel", userId: 甲.id } })).id; });
  const 甲看得到 = async (名: Record<string, string>) => {
    const 有 = new Set((await 以(甲, () => prisma.project.findMany({ where: { id: { in: Object.values(名) } }, select: { id: true } }))).map((p) => p.id));
    return Object.keys(名).filter((k) => 有.has(名[k]));
  };
  /** 再造 101 个甲自己放回的公海项目，把名单顶过上限 */
  const 顶过上限 = async () => {
    const c = await 造客户(乙.id);
    await raw.project.createMany({ data: Array.from({ length: 101 }, (_, i) => ({ name: `编造垫数${i}`, customerId: c, ownerId: 乙.id, creatorId: 乙.id, bizLine: "内贸", pooledAt: new Date(起点), poolPrevOwnerId: 甲.id })) });
  };
  const 造一组 = async () => {
    const 名: Record<string, string> = {
      手动放: (await 造公海项目({})).p,
      超时转走: (await 造公海项目({ kind: "overdue-assign" })).p,
      导入: (await 造公海项目({ reason: 导入入池理由 })).p,
      老导入: (await 老导入()).p,
      客户现归甲: (await 造公海项目({}, 甲.id)).p,
      满九十天: (await 造公海项目({ 几天前: 91 })).p,
      别人放的: (await 造公海项目({ 谁的: 丙.id })).p,
    };
    const 先导入后手动 = await 造公海项目({ reason: 导入入池理由, 几天前: 5 });
    await raw.customerOwnerLog.create({ data: { customerId: 先导入后手动.c, userId: 甲.id, fromOwnerId: 甲.id, kind: "pool-release", reason: 原因, at: new Date(起点 - 天) } });
    return { ...名, 先导入后手动: 先导入后手动.p } as Record<string, string>;
  };
  const 该看到 = ["导入", "老导入", "客户现归甲", "满九十天", "别人放的"];

  it("名单由别的项目顶过上限：两条路一样，导入的、客户现归他的照旧看得到", async () => {
    const 名 = await 造一组();
    expect(await 甲看得到(名)).toEqual(该看到);
    await 顶过上限();
    expect(await 甲看得到(名)).toEqual(该看到);
  });
  it("「超时转走也记」关着：两条路都不藏超时转走的", async () => {
    await setSetting(冷却设置键, { 超时转走也记: false });
    invalidateSettingsCache();
    const 名 = await 造一组();
    expect(await 甲看得到(名)).toEqual(["超时转走", ...该看到]);
    await 顶过上限();
    expect(await 甲看得到(名)).toEqual(["超时转走", ...该看到]);
  });
  it("冷却客户的项目自己就过上限：退回条件，照样一样", async () => {
    const 名 = await 造一组();
    expect(await 甲看得到(名)).toEqual(该看到);
    for (let i = 0; i < 110; i++) await 造公海项目({});
    expect(await 甲看得到(名)).toEqual(该看到);
  });
  it("前 101 个都是导入的，排在后面真该藏的照样藏、领不到", async () => {
    for (let i = 0; i < 102; i++) await 造公海项目({ reason: 导入入池理由 });
    const 名 = await 造一组();
    expect(await 甲看得到(名)).toEqual(该看到);
    expect((await 以(甲, () => 领取公海项目(甲 as never, 名.手动放))).ok).toBe(false);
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
    if (!r.ok) expect(r.error).toMatch(/这个项目是你放回公海的，\d+ 天内领不回来/);
    expect((await 项目of(p)).pooledAt).not.toBeNull();
  });
});
