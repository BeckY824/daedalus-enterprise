/**
 * 1218-t1：首页 AI「回顾」（my_recap）的签约数按项目统计。
 * 企业版 + 项目模式 + 签约日期开着时复用报表 runQuery；不满足条件时按合同表、输出逐字不变。
 * 固定时钟、编造样本，不依赖真实今天。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 态 = vi.hoisted(() => ({
  user: { id: "", name: "测试销售甲", email: "s1@x", role: "SALES", title: "", avatar: null as string | null },
  签约日开: null as boolean | null,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 态.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/project/sign-date-on", async (原) => {
  const 模 = await 原<{ 签约日期开着: () => boolean }>();
  return { ...模, 签约日期开着: () => (态.签约日开 === null ? 模.签约日期开着() : 态.签约日开) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { getBusiness, DEFAULT_BUSINESS } from "@/lib/business";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { 金额没算说明 } from "@/lib/agent/recap-sign";
import { runQuery } from "@/lib/report-run";
import { 按币种合计, 合计文字 } from "@/lib/currency";
import { 统计起算key } from "@/lib/enterprise/stats-start";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: string | null };
const 工具 = (name: string) => TOOLS.find((x) => x.name === name)!;
const 日 = (s: string) => new Date(`${s}T00:00:00+08:00`);
const 时 = (s: string) => new Date(`${s}+08:00`);

let 管: 人, 甲: 人, 乙: 人, 客户甲: string, 客户乙: string;

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  态.user = { ...u };
  return 以谁的身份(u.id, fn);
};
const 上下文 = async (u: 人) => ({
  userId: u.id,
  userName: u.name,
  b: await getBusiness(),
  recordOffset: 0,
  proposals: [],
});
const 建项目 = async (name: string, owner: 人, o: Record<string, unknown> = {}) =>
  prisma.project.create({
    data: {
      name,
      customerId: owner.id === 乙?.id ? 客户乙 : 客户甲,
      ownerId: owner.id,
      creatorId: owner.id,
      phase: "订单",
      node: "生产备货",
      amount: 12000,
      currency: "CNY",
      createdAt: 日("2000-01-02"),
      ...o,
    } as never,
  });
const 进订单留痕 = (projectId: string, u: 人, at: Date) =>
  prisma.projectNodeLog.create({
    data: { projectId, userId: u.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at },
  });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(时("2000-01-31T12:00:00"));
  await resetDb();
  invalidateSettingsCache();
  态.签约日开 = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试总管", "ADMIN", "director");
  甲 = await 造人("s1", "测试销售甲", "SALES", "sales");
  乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户甲 = (await prisma.customer.create({ data: { name: "编造客户甲", phone: "13900000021", salesOwnerId: 甲.id, createdAt: 日("1999-12-01") } })).id;
  客户乙 = (await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000022", salesOwnerId: 乙.id, createdAt: 日("1999-12-01") } })).id;
  忘掉企业版范围();
});

afterEach(() => {
  态.签约日开 = null;
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  vi.useRealTimers();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("1218-t1 金额没算说明", () => {
  it("只有结局是异常状态才写「结局是异常状态」，其余被排除的不加这句", () => {
    expect(金额没算说明("异常状态")).toEqual({ 金额说明: "结局是异常状态，金额不计（不是没填，不用补）" });
    expect(金额没算说明(null)).toEqual({});
    expect(金额没算说明("成功")).toEqual({});
    expect(金额没算说明(undefined)).toEqual({});
  });
});

describe("T-0511 my_recap 跟进次数口径写清", () => {
  it("只数本人记的有效沟通：同事记在我项目上的不算、无效的另列；data 里写明，和复盘沟通页签（谁记的都算）区分", async () => {
    const p = await 建项目("测试项目口径", 甲, { amount: 1000, currency: "CNY" });
    const 节点 = await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: 时("2000-01-10T10:00:00") } });
    void 节点;
    const ctx = await 上下文(甲);
    const r = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    const 说 = (r.data as { 跟进口径?: string }).跟进口径 ?? "";
    expect(说).toContain("本人记的");
    expect(说).toContain("同事记在你项目上的不算");
    expect(说).toContain("复盘「沟通」页签");
  });
});

describe("1218-t1 my_recap 签约按项目统计", () => {
  it("本月签 1 单：summary 写 1 单和金额，data.签约 跟着换项目来源", async () => {
    const p = await 建项目("测试项目一", 甲, { amount: 18000, currency: "CNY", signDate: 日("2000-01-12") });
    await 进订单留痕(p.id, 甲, 时("2000-01-10T10:00:00"));
    const ctx = await 上下文(甲);
    const r = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    expect(r.summary).toContain("签了 1 单共 ¥ 18,000");
    const data = r.data as { 签约合计: string; 签约: Record<string, unknown>[] };
    expect(data.签约合计).toBe("¥ 18,000");
    expect(data.签约).toEqual([
      expect.objectContaining({ 项目: "测试项目一", 客户: "编造客户甲", 金额: 18000, 币种: "CNY", 签约日: "2000-01-12" }),
    ]);
  });

  it("上月签的不算：10 月进订单但补填了 9 月签约日期，或 9 月进订单，都不进本月", async () => {
    const 补九月 = await 建项目("九月签约项目", 甲, { amount: 15000, signDate: 日("1999-12-25"), createdAt: 日("1999-12-10") });
    await 进订单留痕(补九月.id, 甲, 时("2000-01-05T10:00:00"));
    const 九月进 = await 建项目("九月进单项目", 甲, { amount: 9000, createdAt: 日("1999-12-10") });
    await 进订单留痕(九月进.id, 甲, 时("1999-12-28T16:00:00"));
    const ctx = await 上下文(甲);
    const r = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    expect(r.summary).toContain("没有签约");
    expect(r.data).toMatchObject({ 签约: [], 签约合计: "¥ 0" });
    const 上月 = await 以(甲, () => 工具("my_recap").run({ period: "last_month" }, ctx));
    expect(上月.summary).toContain("签了 2 单共 ¥ 24,000");
  });

  it("别人的单和公海里的单都不算我的", async () => {
    const 乙单 = await 建项目("乙的订单", 乙, { amount: 20000, signDate: 日("2000-01-15") });
    await 进订单留痕(乙单.id, 乙, 时("2000-01-15T10:00:00"));
    const 公海单 = await 建项目("进公海订单", 甲, { amount: 30000, signDate: 日("2000-01-16"), pooledAt: 时("2000-01-20T09:00:00") });
    await 进订单留痕(公海单.id, 甲, 时("2000-01-16T10:00:00"));
    const ctx = await 上下文(甲);
    const r = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    expect(r.summary).toContain("没有签约");
    expect(r.data).toMatchObject({ 签约: [], 签约合计: "¥ 0" });
    const 乙ctx = await 上下文(乙);
    const 乙回 = await 以(乙, () => 工具("my_recap").run({ period: "this_month" }, 乙ctx));
    expect(乙回.summary).toContain("签了 1 单共 ¥ 20,000");
  });

  it("没填签约日期：按第一次从商机进订单那天算，答话和 data 里说清有几单暂按进订单那天算", async () => {
    const 无日一 = await 建项目("未填日项目一", 甲, { amount: 10000, signDate: null });
    await 进订单留痕(无日一.id, 甲, 时("2000-01-08T11:00:00"));
    // 同一项目第二次进订单留痕：一个项目只数一次
    await 进订单留痕(无日一.id, 甲, 时("2000-01-18T11:00:00"));
    const 有日 = await 建项目("已填日项目", 甲, { amount: 6000, signDate: 日("2000-01-20") });
    await 进订单留痕(有日.id, 甲, 时("2000-01-20T09:00:00"));
    const ctx = await 上下文(甲);
    const r = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    expect(r.summary).toContain("签了 2 单共 ¥ 16,000");
    expect(r.summary).toContain("1 单");
    expect(r.summary).toContain("暂按进订单那天算");
    const data = r.data as { 项目上没填签约日期的笔数: number; 没填签约日期的说明: string; 签约: { 项目: string; 签约日: string; 签约日期: string }[] };
    expect(data.项目上没填签约日期的笔数).toBe(1);
    expect(data.没填签约日期的说明).toContain("1 单暂按进订单那天算");
    expect(data.签约.find((x) => x.项目 === "未填日项目一")?.签约日).toBe("2000-01-08");
  });

  it("设了数据起算日后，起算日之前建档的项目不算，起算日及之后建档的照算", async () => {
    const 早建 = await 建项目("起算前建项目", 甲, { amount: 11000, createdAt: 日("2000-01-05"), signDate: 日("2000-01-18") });
    await 进订单留痕(早建.id, 甲, 时("2000-01-18T10:00:00"));
    const 晚建 = await 建项目("起算后建项目", 甲, { amount: 22000, createdAt: 日("2000-01-15"), signDate: 日("2000-01-22") });
    await 进订单留痕(晚建.id, 甲, 时("2000-01-22T10:00:00"));
    await setSetting(统计起算key, "2000-01-10");
    invalidateSettingsCache();
    忘掉企业版范围();
    const ctx = await 上下文(甲);
    const r = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    expect(r.summary).toContain("签了 1 单共 ¥ 22,000");
    const data = r.data as { 签约合计: string; 签约: { 项目: string }[] };
    expect(data.签约合计).toBe("¥ 22,000");
    expect(data.签约.map((x) => x.项目)).toEqual(["起算后建项目"]);
  });

  it("标准版与未开签约日期时：照旧按合同表算，输出逐字不变", async () => {
    // 既有项目订单，也有合同表记录
    const p = await 建项目("企业版项目单", 甲, { amount: 88000, signDate: 日("2000-01-12") });
    await 进订单留痕(p.id, 甲, 时("2000-01-12T10:00:00"));
    await prisma.contract.create({ data: { customerId: 客户甲, amount: 5000, signedAt: 时("2000-01-14T10:00:00") } });

    // 1) 标准版
    vi.unstubAllEnvs();
    invalidateSettingsCache();
    const 标准ctx = { userId: 甲.id, userName: 甲.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] };
    const 标准回 = await 工具("my_recap").run({ period: "this_month" }, 标准ctx);
    expect(标准回.summary).toBe("本月：跟了 0 位客户、0 笔记录，签了 1 单共 ¥ 5,000，可核实本人建档 0 位");
    expect(标准回.data).toMatchObject({
      签约: [{ 客户: "编造客户甲", 金额: 5000, 币种: "CNY", 签约日: "2000-01-14" }],
      签约合计: "¥ 5,000",
    });
    expect(标准回.data).not.toHaveProperty("项目上没填签约日期的笔数");
    expect(标准回.data).not.toHaveProperty("进了订单但金额不计的笔数");

    // 2) 企业版但没开签约日期功能
    vi.stubEnv("CRM_ENTERPRISE", "1");
    态.签约日开 = false;
    invalidateSettingsCache();
    const 关签约日回 = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, 标准ctx));
    expect(关签约日回.summary).toBe(标准回.summary);
    expect(关签约日回.data).toEqual(标准回.data);
  });

  it("同一份复杂数据（多币种、老订单补日期/没补、重复留痕、异常状态、同事单）下：回顾的单数和金额 = 报表按负责人查到本人的单数和金额", async () => {
    // 1) 正常人民币已填签约日
    const 一 = await 建项目("甲人民币单", 甲, { amount: 25000, currency: "CNY", signDate: 日("2000-01-06") });
    await 进订单留痕(一.id, 甲, 时("2000-01-06T10:00:00"));
    await 进订单留痕(一.id, 甲, 时("2000-01-09T10:00:00"));
    // 2) 美元未填签约日，按进订单那天
    const 二 = await 建项目("甲美元未填单", 甲, { amount: 4000, currency: "USD", signDate: null });
    await 进订单留痕(二.id, 甲, 时("2000-01-11T14:00:00"));
    // 3) 老订单（无商机→订单留痕）补了本月签约日：计入
    await 建项目("甲老订单已补", 甲, { amount: 7000, currency: "CNY", signDate: 日("2000-01-19") });
    // 4) 老订单未填签约日：不计入
    await 建项目("甲老订单未补", 甲, { amount: 99000, currency: "CNY", signDate: null });
    // 5) 异常状态：单数计入、金额不计
    const 异 = await 建项目("甲异常状态单", 甲, { amount: 50000, currency: "CNY", signDate: 日("2000-01-21"), result: "异常状态" });
    await 进订单留痕(异.id, 甲, 时("2000-01-21T10:00:00"));
    // 6) 同事乙的订单
    const 乙单 = await 建项目("乙本月单", 乙, { amount: 13000, currency: "CNY", signDate: 日("2000-01-12") });
    await 进订单留痕(乙单.id, 乙, 时("2000-01-12T10:00:00"));

    const b = await getBusiness();
    const [报表按人单数, 报表按人金额] = await 以(管, () =>
      Promise.all([
        runQuery({ metric: "contract_count", groupBy: "sales", from: "2000-01-01", to: "2000-01-31" }, b),
        runQuery({ metric: "contract_amount", groupBy: "sales", from: "2000-01-01", to: "2000-01-31" }, b),
      ]),
    );
    const 报表甲单数 = 报表按人单数.find((r) => r.label === 甲.name)?.value ?? 0;
    const 报表甲金额行 = 报表按人金额.filter((r) => r.label === 甲.name || r.label.startsWith(`${甲.name}（`));
    const 报表甲合计 = 合计文字(按币种合计(报表甲金额行, (r) => r.value, (r) => r.currency));

    const ctx = await 上下文(甲);
    const 回顾 = await 以(甲, () => 工具("my_recap").run({ period: "this_month" }, ctx));
    const data = 回顾.data as { 签约合计: string; 签约: unknown[] };

    expect(报表甲单数).toBe(4);
    expect(报表甲合计).toBe("¥ 32,000 · US$ 4,000");
    expect(data.签约.length).toBe(报表甲单数);
    expect(data.签约合计).toBe(报表甲合计);
    expect(回顾.summary).toContain(`签了 ${报表甲单数} 单共 ${报表甲合计}`);
    // 异常状态那单：单数算、金额不算，要说清，不让人拿 4 单去对 3 单的钱
    expect(回顾.summary).toContain("其中 1 单金额没算进去");
    expect(回顾.data).toMatchObject({ 进了订单但金额不计的笔数: 1, 不计原因: "结局是异常状态" });
    const 异行 = (data.签约 as { 项目: string; 金额说明?: string }[]).filter((x) => x.金额说明);
    expect(异行).toEqual([expect.objectContaining({ 项目: "甲异常状态单", 金额: null, 金额说明: "结局是异常状态，金额不计（不是没填，不用补）" })]);
    expect(回顾.summary).toContain("其中 1 单还没填签约日期");
  });
});
