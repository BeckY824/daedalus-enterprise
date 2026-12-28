/**
 * E-978 第 5 条：原负责人 90 天冷却。进公海那个北京自然日算第 0 天，第 89 天还拦、第 90 天放行；
 * 导入放进公海的不记原负责人（不拦）；他人照常领；列表按钮灰 / 亮（我放出去的公海客户）和接口（公海客户放回人们）同一判定。
 * 时钟全部注入（判定函数的「现在」参数），期望值跟着进公海时刻算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 冷却设置键 } from "@/lib/enterprise/return-cooldown";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 还在冷却, 冷却起点, 原负责人冷却天数 } from "@/lib/enterprise/pool-cooldown";
import { 公海客户放回人们, 我放出去的公海客户 } from "@/lib/owner-log-db";
import { 无负责人占位Id } from "@/lib/no-owner-db";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

const 天 = 86400000;
// 进公海时刻：北京 10:30（落在北京自然日中段），之后每个「现在」都按它加整天、加不同钟点
const 进 = new Date(Date.UTC(2000, 0, 15, 2, 30));
const 后 = (n: number, 钟点偏移 = 0) => new Date(进.getTime() + n * 天 + 钟点偏移 * 3600000);

describe("还在冷却 / 冷却起点（纯判定）", () => {
  it("90 天常量；第 89 天拦、第 90 天放行（北京自然日、含端点）", () => {
    expect(原负责人冷却天数).toBe(90);
    expect(还在冷却(进, 进)).toBe(true);
    expect(还在冷却(进, 后(89))).toBe(true);
    expect(还在冷却(进, 后(90))).toBe(false);
    expect(还在冷却(进, 后(120))).toBe(false);
  });
  it("按自然日不按 24 小时：第 90 天北京零点一过就放行；第 89 天 23:59 还拦", () => {
    // 进公海那天北京 10:30，第 90 天北京 00:05 = 后(89) 的北京 13:35 之后 → 已是第 90 个自然日
    const 第90天零点后 = new Date(进.getTime() + 89 * 天 + 14 * 3600000); // 北京第 90 天 00:30
    expect(还在冷却(进, 第90天零点后)).toBe(false);
    const 第89天末 = new Date(进.getTime() + 89 * 天 + 12 * 3600000); // 北京第 89 天 22:30
    expect(还在冷却(进, 第89天末)).toBe(true);
  });
  it("冷却起点 与 还在冷却 同一口径：进公海时刻 >= 起点 即拦", () => {
    for (const n of [0, 1, 88, 89, 90, 91]) {
      const 现在 = 后(n);
      expect(进.getTime() >= 冷却起点(现在).getTime()).toBe(还在冷却(进, 现在));
    }
  });
  it("没记进公海时刻：按还在冷却算（保持原先的拦）", () => {
    expect(还在冷却(null, 进)).toBe(true);
  });
});

describe("公海客户放回人们 / 我放出去的公海客户（库里）", () => {
  let 甲 = "";
  let 乙 = "";
  let 占位 = "";
  let 序 = 0;
  const 造人 = async (key: string) => (await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } })).id;
  const 公海客户 = async (原负责人: string | null, 进公海于: Date) => {
    序 += 1;
    const c = await prisma.customer.create({ data: { name: `冷却客户${序}`, phone: "", salesOwnerId: 占位, bizLine: "内贸", poolPrevOwnerId: 原负责人 } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 占位, reason: "手动", at: 进公海于 } });
    return c.id;
  };

  beforeEach(async () => {
    await resetDb();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    甲 = await 造人("jia");
    乙 = await 造人("yi");
    占位 = await 无负责人占位Id(prisma);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("第 89 天拦、第 90 天放；接口判定和列表按钮灰亮一致", async () => {
    const c = await 公海客户(甲, 进);
    for (const [n, 拦] of [[0, true], [89, true], [90, false], [200, false]] as const) {
      const 现在 = 后(n);
      expect((await 公海客户放回人们(prisma, [甲], [c], 现在)).has(c)).toBe(拦);
      expect((await 我放出去的公海客户([{ id: c, 在公海: true, salesOwnerId: 占位 }], 甲, 现在)).includes(c)).toBe(拦);
    }
  });

  it("他人照常领（不是原负责人，任何时候都不在拦的名单里）", async () => {
    const c = await 公海客户(甲, 进);
    expect((await 公海客户放回人们(prisma, [乙], [c], 后(1))).size).toBe(0);
  });

  it("导入放进公海的不记原负责人：任何时候都不拦", async () => {
    const c = await 公海客户(null, 进);
    expect((await 公海客户放回人们(prisma, [甲], [c], 后(1))).size).toBe(0);
  });
});

// T-1054：后台设的冷却天数下，原负责人「公海列表看得到、客户打得开、领得了」三处一致。
// 「第 N 天」= 进公海时刻从测试时钟往前推 N 整天（接口内部自己取现在，推整天不受钟点影响）
describe("冷却天数设置：看得到和能领一致", () => {
  type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
  let 占位 = "";
  let 序 = 0;
  const 造人 = async (key: string, bizRole: string, role = "SALES", line: string | null = "内贸"): Promise<人> => {
    const u = await raw.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole, line } });
    return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
  };
  const 放进公海的客户 = async (原负责人: string, 第几天: number) => {
    序 += 1;
    const 于 = new Date(Date.now() - 第几天 * 天);
    const c = await raw.customer.create({
      data: { name: `设置客户${序}`, phone: "", salesOwnerId: 占位, bizLine: "内贸", poolPrevOwnerId: 原负责人, contacts: { create: { name: `联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } } },
    });
    await raw.customerPool.create({ data: { customerId: c.id, userId: 占位, reason: "手动", at: 于 } });
    await raw.customerOwnerLog.create({ data: { customerId: c.id, userId: 原负责人, fromOwnerId: 原负责人, toOwnerId: 占位, kind: "pool-release", at: 于 } });
    return c.id;
  };
  const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
    mocks.user = { ...u };
    忘掉企业版范围();
    return 以谁的身份(u.id, fn);
  };
  const 看得到 = async (u: 人, c: string) => ({
    列表: (await 以(u, () => 读公海页(u, {}, 1, 100))).行.some((r) => r.customerId === c),
    详情: !!(await 以(u, () => prisma.customer.findUnique({ where: { id: c }, select: { id: true } }))),
  });
  const 领 = async (u: 人, c: string) => {
    const r = await 以(u, () => 领取([c]));
    const 负责人 = (await raw.customer.findUniqueOrThrow({ where: { id: c }, select: { salesOwnerId: true } })).salesOwnerId;
    return { 成: r.ok, 到手: 负责人 === u.id };
  };
  const 设天数 = async (天数: number | null) => {
    await setSetting(冷却设置键, { 冷却天数: 天数 });
    invalidateSettingsCache();
  };
  const 放行 = async (u: 人, c: string) => {
    expect(await 看得到(u, c)).toEqual({ 列表: true, 详情: true });
    expect(await 领(u, c)).toEqual({ 成: true, 到手: true });
  };
  const 拦住 = async (u: 人, c: string) => {
    expect(await 看得到(u, c)).toEqual({ 列表: false, 详情: false });
    expect(await 领(u, c)).toEqual({ 成: false, 到手: false });
  };

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    占位 = await 无负责人占位Id(raw);
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
  });
  afterEach(async () => {
    await 等通知推完();
    vi.unstubAllEnvs();
  });

  it("设 30 天：第 31 天原负责人列表、详情看得到，领得了", async () => {
    const 甲 = await 造人("she-jia", "sales");
    await 设天数(30);
    await 放行(甲, await 放进公海的客户(甲.id, 31));
  });

  it("设成永久：过了默认的 90 天、过很久，一直看不到、领不了", async () => {
    const 甲 = await 造人("she-jia", "sales");
    await 设天数(null);
    for (const n of [91, 4000]) await 拦住(甲, await 放进公海的客户(甲.id, n));
  });
});
