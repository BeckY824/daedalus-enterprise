/**
 * 首页 AI 答「3 天内回公海的客户」「还有几天被收回」（1214A-ai3，规划 12-19 第 5 条）。
 * search_customers 的 recycleWithinDays / recycleSort，以及每行的「回收」一栏：
 * - 回收日、剩余天数和客户列表「N 天后进公海」同一个函数（三态标们），不另写算法；
 * - 可见范围 = 客户页那一圈：六种角色各问一遍，行数和客户列表（客户页同一条件 + 三态标们）筛出来的一致；
 * - 沉睡待定：按现在的动静给最早进公海日和剩余天数（1215A-31，算三态那套节点；名下有同事在推的不给）；暂缓待收、不计时、已在公海、正常跟进：不给回收日、不编数字；三态没开：只说一句没开；
 * - 天数按北京日历日：用固定时钟（只假 Date），期望值跟着输入的「今天」算，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 三态标们 } from "@/lib/enterprise/tri-state-list";
import { 加天, 三态扫过键 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { beijingDay, businessValueOf } from "@/lib/business-clock";
import { 回收匹配们, 回收收尾 } from "@/lib/agent/recycle-answer";

type 人 = { id: string; name: string };
const 角色们 = ["销售", "销售管理", "条线总管理", "渠道运营", "教练", "只读管理员"] as const;
const 人们 = {} as Record<string, 人>;
const 客户id: Record<string, string> = {};
let 序 = 0;
// 固定时钟：只假 Date，时刻由「北京时刻」按数字毫秒造（不依赖真实今天）
// 固定毫秒数（不是日历字面量）：UTC 02 点 = 北京 10 点；「今天」一律从它算出来
const 固定毫秒 = 946_692_000_000;
const 今天时刻 = () => new Date(固定毫秒);
let 今天: string;

async function 造人(email: string, name: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name };
}
/** 造一位客户；剩余 = 钟上存的最早进公海日离今天几天（待回收），状态另给 */
async function 客户(name: string, 主: string, 钟?: { state: "沉睡" | "待回收"; 剩余?: number; blocked?: boolean }, 公海 = false) {
  const c = await prisma.customer.create({ data: { name, phone: `1390000${String(++序).padStart(4, "0")}`, salesOwnerId: 主 } });
  客户id[name] = c.id;
  if (公海) await prisma.customerPool.create({ data: { customerId: c.id } });
  else if (钟) await prisma.entCustomerClock.create({ data: { customerId: c.id, state: 钟.state, enteredDay: 加天(今天, -20), blocked: !!钟.blocked, poolDueDay: 钟.剩余 === undefined ? null : 加天(今天, 钟.剩余) } });
  return c.id;
}
const 跑 = (args: Record<string, unknown>, me: 人, 页面?: string) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === "search_customers")!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], ...(页面 ? { 页面 } : {}) } as never),
  );
type 行 = { id: string; name: string; 归属: string; phone?: string; 回收?: { 状态: string; 回收日: string | null; 剩余天数: number | null; 说明: string } };
const 名单 = (r: { data?: unknown }) => ((r.data as { customers?: 行[] }).customers ?? []);
const 名字 = (r: { data?: unknown }) => 名单(r).map((c) => c.name);

async function 开三态(开: boolean) {
  const 组织 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -400) }, 三态: { ...默认三态规则, 开 } };
  await setSetting("orgRules", 组织);
  invalidateSettingsCache();
  // 夜扫记号 = 按现在这份规则扫的：列表才读钟上存的最早进公海日
  await setSetting(三态扫过键, `${"0".repeat(11)}${JSON.stringify((await 生效组织规则()).三态)}`);
  invalidateSettingsCache();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今天时刻());
  今天 = beijingDay(new Date());
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人们.总 = await 造人("dir", "总管");
  人们.经理 = await 造人("mgr", "经理");
  人们.乙 = await 造人("yi", "乙");
  人们.丙 = await 造人("bing", "丙");
  人们.渠道 = await 造人("ch", "渠道");
  人们.教练 = await 造人("co", "教练");
  人们.管理员 = await 造人("ad", "管理员", "ADMIN");
  await prisma.entMember.createMany({
    data: [
      { userId: 人们.总.id, bizRole: "director" },
      { userId: 人们.经理.id, bizRole: "sales_mgr" },
      { userId: 人们.乙.id, bizRole: "sales", managerId: 人们.经理.id },
      { userId: 人们.丙.id, bizRole: "sales" },
      { userId: 人们.渠道.id, bizRole: "channel_ops" },
      { userId: 人们.教练.id, bizRole: "coach" },
      { userId: 人们.管理员.id, bizRole: "admin" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 开三态(true);
  忘掉企业版范围();
  // 乙：1 / 3 / 4 天后进公海各一位，另有沉睡、暂缓待收、已到天数（0）、公海里的；丙：2 天后进公海
  await 客户("乙一天", 人们.乙.id, { state: "待回收", 剩余: 1 });
  await 客户("乙三天", 人们.乙.id, { state: "待回收", 剩余: 3 });
  await 客户("乙四天", 人们.乙.id, { state: "待回收", 剩余: 4 });
  await 客户("乙到期", 人们.乙.id, { state: "待回收", 剩余: 0 });
  await 客户("乙沉睡", 人们.乙.id, { state: "沉睡" });
  await 客户("乙暂缓", 人们.乙.id, { state: "待回收", blocked: true });
  await 客户("乙正常", 人们.乙.id);
  await 客户("丙两天", 人们.丙.id, { state: "待回收", 剩余: 2 });
  await 客户("乙公海", 人们.乙.id, undefined, true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("search_customers · N 天内回公海", () => {
  it("乙问「3 天内回公海」：只给自己的、按剩余天数从近到远，回收日 = 今天 + 剩余天数；已到天数的也算、不编日期", async () => {
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙);
    expect(名字(r)).toEqual(["乙到期", "乙一天", "乙三天"]);
    expect((r.data as { total: number }).total).toBe(3);
    const 行们 = Object.fromEntries(名单(r).map((c) => [c.name, c.回收]));
    expect(行们.乙一天).toMatchObject({ 状态: "即将回收", 剩余天数: 1, 回收日: 加天(今天, 1) });
    expect(行们.乙三天).toMatchObject({ 剩余天数: 3, 回收日: 加天(今天, 3) });
    expect(行们.乙到期).toMatchObject({ 剩余天数: 0, 回收日: null });
    expect(JSON.stringify(r.data)).not.toContain("丙两天");
  });

  it("只排序（recycleSort）= 所有即将回收的；N = 0 只要已到天数的；暂缓待收、沉睡（离进公海还远）、正常跟进、公海里的都不进", async () => {
    expect(名字(await 跑({ recycleSort: true }, 人们.乙))).toEqual(["乙到期", "乙一天", "乙三天", "乙四天"]);
    expect(名字(await 跑({ recycleWithinDays: 0 }, 人们.乙))).toEqual(["乙到期"]);
    const 空 = await 跑({ recycleWithinDays: 0, scope: "pool" }, 人们.总);
    expect((空.data as { total: number }).total).toBe(0);
  });

  it("每行都带回收一栏：不回收的写清楚状态，不给回收日 / 剩余天数", async () => {
    const r = await 跑({ query: "乙", scope: "team" }, 人们.总);
    const 行们 = Object.fromEntries(名单(r).map((c) => [c.name, c.回收]));
    // 乙沉睡：钟上进入日 = 今天 − 20、默认规则（沉睡 90 / 即将回收 180 / 进公海 30）→ 最早进公海 = 进入日 + 90 + 30 = 今天 + 100（1215A-31 起给日子，原来写「算不出」）
    expect(行们.乙沉睡).toMatchObject({ 状态: "沉睡待定", 回收日: 加天(今天, 100), 剩余天数: 100 });
    expect(行们.乙沉睡?.说明).toContain("沉睡待定：再没有有效沟通，最早");
    expect(行们.乙暂缓).toMatchObject({ 状态: "暂缓待收", 回收日: null, 剩余天数: null });
    expect(行们.乙正常).toMatchObject({ 状态: "正常跟进", 回收日: null, 剩余天数: null });
    const 公海 = await 跑({ query: "乙公海", scope: "pool" }, 人们.总);
    expect(名单(公海)[0]?.回收).toMatchObject({ 状态: "已在公海", 回收日: null, 剩余天数: null });
  });

  it("问别人名下的：默认只答自己；scope=team 才按 TA 本来看得到的范围答（丙不在乙的组里，乙看不到）", async () => {
    expect(名字(await 跑({ recycleWithinDays: 3 }, 人们.丙))).toEqual(["丙两天"]);
    expect(名字(await 跑({ recycleWithinDays: 3, scope: "team" }, 人们.乙))).not.toContain("丙两天");
    expect(名字(await 跑({ recycleWithinDays: 3, scope: "team" }, 人们.总))).toEqual(["乙到期", "乙一天", "丙两天", "乙三天"]);
  });

  it("没开客户回收：不给数字，只说没开；每行不多出回收栏", async () => {
    await 开三态(false);
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙);
    expect((r.data as { total: number }).total).toBe(0);
    expect(JSON.stringify(r.data)).toContain("没开客户回收");
    expect(r.summary).toContain("没开客户回收");
    const 普通 = await 跑({ query: "乙", scope: "team" }, 人们.总);
    expect(名单(普通).every((c) => c.回收 === undefined)).toBe(true);
  });

  it("天数不合法：直接拒绝，不查", async () => {
    for (const v of [-1, 3651, "三天", 1.5]) {
      const r = await 跑({ recycleWithinDays: v }, 人们.乙);
      expect(JSON.stringify(r.data)).toContain("recycleWithinDays");
    }
  });

  it("北京日历日：同一时刻换成北京凌晨前一刻（UTC 还是前一天），回收日仍按北京日算", async () => {
    // 北京今天零点后 30 分钟（businessValueOf = 北京某日零点的毫秒数）
    vi.setSystemTime(new Date(businessValueOf(今天) + 30 * 60_000));
    const 今 = beijingDay(new Date());
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙);
    // 钟上存的是 今天(10:00 那天) + n：同一北京日，所以和上面一样
    expect(今).toBe(今天);
    expect(名单(r).find((c) => c.name === "乙一天")?.回收?.回收日).toBe(加天(今天, 1));
  });
});

describe("六种角色：行数和客户列表筛出来的一致，遮号规则照旧", () => {
  const 身份: Record<(typeof 角色们)[number], string> = { 销售: "乙", 销售管理: "经理", 条线总管理: "总", 渠道运营: "渠道", 教练: "教练", 只读管理员: "管理员" };
  for (const 角色 of 角色们) {
    it(`${角色}：scope=team 问 3 天内回公海 = 客户页「即将回收」筛出来再按同一函数取 ≤3 天的`, async () => {
      const me = 人们[身份[角色]];
      const 页面 = await 以谁的身份(me.id, async () => {
        const 条件 = await 客户筛选条件({ triState: "待回收" } as never, me.id);
        const 行们 = await prisma.customer.findMany({ where: { AND: [条件, { pool: { is: null } }] }, select: { id: true, name: true, salesOwnerId: true } });
        const 标 = await 三态标们(行们.map((c) => ({ id: c.id, salesOwnerId: c.salesOwnerId ?? undefined, 在公海: false })), (await 生效组织规则()).三态, 今天);
        return 行们.filter((c) => 标[c.id]?.态 === "待回收" && (标[c.id].几天后进公海 ?? 99) <= 3).map((c) => c.name).sort();
      });
      const r = await 跑({ recycleWithinDays: 3, scope: "team" }, me);
      expect(名字(r).sort()).toEqual(页面);
      expect((r.data as { total: number }).total).toBe(页面.length);
      // 遮号：同一位客户，开回收筛和普通查出来的电话、姓名一样（走同一条行映射）
      for (const c of 名单(r)) {
        const 普通 = 名单(await 跑({ query: c.name, scope: "team" }, me)).find((x) => x.id === c.id);
        expect(普通?.phone).toBe(c.phone);
        expect(普通?.name).toBe(c.name);
      }
    });
  }
});

describe("补审11：截断说明、公海页、无效客户、null 条件", () => {
  const 造钟 = (customerId: string, 剩余: number) => prisma.entCustomerClock.create({ data: { customerId, state: "待回收", enteredDay: 加天(今天, -20), poolDueDay: 加天(今天, 剩余) } });

  it("候选超过上限（上限注入 2）：按到期先后取、说明截断；说明和口径都排在 customers 前面，进模型的前 12000 字里先看到", async () => {
    const 乙 = 人们.乙;
    const 全部 = await 回收匹配们({ salesOwnerId: 乙.id }, null, 今天, 2);
    expect(全部).toMatchObject({ 开: true, 截断: true, 上限: 2 });
    // 乙名下待回收 4 位（0 / 1 / 3 / 4 天）：取到期最早的 2 位
    expect(全部.匹配.map((m) => m.剩余天数)).toEqual([0, 1]);
    const 够 = await 回收匹配们({ salesOwnerId: 乙.id }, null, 今天, 4);
    expect(够.截断).toBe(false);
    const data: Record<string, unknown> = { total: 2, shown: 0, customers: [] };
    const 话 = await 回收收尾(data, [], true, 全部, null, 今天);
    const 键 = Object.keys(data);
    expect(键.indexOf("回收已截断")).toBeGreaterThan(-1);
    expect(键.indexOf("回收已截断")).toBeLessThan(键.indexOf("customers"));
    expect(键.indexOf("回收口径")).toBeLessThan(键.indexOf("customers"));
    expect(String(data.回收已截断)).toContain("至少");
    expect(String(data.回收已截断)).toContain("不一定");
    expect(话).toContain("只核了到期靠前的 2 位");
    // 没截断：不出现这一栏
    const 另: Record<string, unknown> = { customers: [] };
    await 回收收尾(另, [], true, 够, null, 今天);
    expect(Object.keys(另)).not.toContain("回收已截断");
  });

  it("问回收时整个 data 里 回收口径 先于 customers", async () => {
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙);
    const 键 = Object.keys(r.data as object);
    expect(键.indexOf("回收口径")).toBeGreaterThan(-1);
    expect(键.indexOf("回收口径")).toBeLessThan(键.indexOf("customers"));
  });

  it("公海页问回收没明说范围：按我负责的（不查公海），页面上的筛选不带；明说 scope=pool 才查公海", async () => {
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙, "公海");
    expect(名字(r)).toEqual(["乙到期", "乙一天", "乙三天"]);
    expect((r.data as { 范围: string }).范围).toBe("我负责的");
    const 池 = await 跑({ recycleWithinDays: 3, scope: "pool" }, 人们.乙, "公海");
    expect((池.data as { total: number }).total).toBe(0);
    // 不问回收时公海页照旧默认查公海
    expect((await 跑({ query: "乙" }, 人们.乙, "公海").then((x) => (x.data as { 范围: string }).范围))).toBe("公海");
  });

  it("手动放回公海、钟还写着待回收的客户：不算进回收总数（和行上「已在公海」一致）", async () => {
    const id = await 客户("乙放回", 人们.乙.id, undefined, true);
    await 造钟(id, 1);
    const 匹配 = await 回收匹配们({}, 3, 今天);
    expect(匹配.匹配.map((m) => m.id)).not.toContain(id);
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙);
    expect(名字(r)).not.toContain("乙放回");
    expect((r.data as { total: number }).total).toBe(3);
  });

  it("无效客户没有钟：回收一栏写「无效客户」，不说正常跟进", async () => {
    const id = await 客户("乙无效", 人们.乙.id);
    await prisma.customer.update({ where: { id }, data: { poolInvalidAt: 今天时刻() } });
    const r = await 跑({ query: "乙无效", scope: "team" }, 人们.总);
    expect(名单(r)[0]?.回收).toMatchObject({ 状态: "无效客户", 回收日: null, 剩余天数: null });
    expect(名单(r)[0]?.回收?.说明).not.toContain("正常");
  });

  it("recycleWithinDays 传 null / 空串 = 没给条件：不会绕过去列全部", async () => {
    for (const v of [null, ""]) {
      const r = await 跑({ recycleWithinDays: v }, 人们.乙);
      expect(JSON.stringify(r.data)).toContain("至少给一个");
    }
  });

  it("0 天的说法：已到天数、等提醒发够就进，不写「今天就进」", () => {
    const t = TOOLS.find((x) => x.name === "search_customers")!;
    expect(JSON.stringify(t)).not.toContain("今天就进");
    expect(JSON.stringify(t)).toContain("等提醒发够就进");
  });
});
