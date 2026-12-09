/**
 * E-978 第 5 条：原负责人 90 天冷却。进公海那个北京自然日算第 0 天，第 89 天还拦、第 90 天放行；
 * 导入放进公海的不记原负责人（不拦）；他人照常领；列表按钮灰 / 亮（我放出去的公海客户）和接口（公海客户放回人们）同一判定。
 * 时钟全部注入（判定函数的「现在」参数），期望值跟着进公海时刻算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 还在冷却, 冷却起点, 原负责人冷却天数 } from "@/lib/enterprise/pool-cooldown";
import { 公海客户放回人们, 我放出去的公海客户 } from "@/lib/owner-log-db";
import { 无负责人占位Id } from "@/lib/no-owner-db";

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
