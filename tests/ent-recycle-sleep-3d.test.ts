/**
 * 1215A-31 「3 天内回公海」把沉睡待定里「按现在的动静 N 天内会进公海」的也算进来（E-1309 第 3 题 A / E-1310）：
 * 规则 21 / 42 / 43（内贸：沉睡 21 天、即将回收 42 天、即将回收后 1 天进公海）：沉睡第 39、40、41 天、即将回收第 42 天 = 剩 4、3、2、1，3 天内 = 后三位。
 * 首页卡 = 点进去的客户列表（recycleWithin=3）= 首页 AI 问 3 天内 = 导出，同一个函数（回收匹配们）；最早进公海日用算三态那一套的函数排（不另写天数）。
 * 固定时钟（只假 Date）、2000 年、期望值跟着输入的「今天」算，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import fs from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 加天, 三态扫过键 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { beijingDay } from "@/lib/business-clock";
import { 三态标们 } from "@/lib/enterprise/tri-state-list";
import { 回收匹配们 } from "@/lib/agent/recycle-answer";
import { 数首页卡, 将回公海的客户们 } from "@/lib/project/home-cards-db";
import { 开驻场暂缓 } from "@/lib/enterprise/tri-state-onsite";
import { 等通知推完 } from "@/lib/enterprise/notify";

type 人 = { id: string; name: string; role: string };
const 人们 = {} as Record<string, 人>;
const 客户id: Record<string, string> = {};
let 序 = 0;
// 固定毫秒数（不是日历字面量）：UTC 02 点 = 北京 10 点；「今天」一律从它算出来
const 固定毫秒 = 946_692_000_000;
const 今天时刻 = () => new Date(固定毫秒);
let 今天: string;

/** 内贸 21 / 42 / 1：沉睡进入日 → 最早进公海 = 进入日 + 21 + 1；外贸 30 / 60 / 1：+ 30 + 1 */
const 偏移 = { 内贸: 22, 外贸: 31 } as const;
const 三态们 = { 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 30, 待回收: 60, 进公海: 1 } };

async function 造人(email: string, name: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role: u.role };
}
/** 沉睡的客户：剩 = 按现在的动静离最早进公海还有几天（用进入日反推，进入日 = 今天 + 剩 − 偏移） */
async function 睡(name: string, 主: string, 剩: number, 套: "内贸" | "外贸" = "内贸", 钟: { dealDay?: string; holdCount?: number; holdDays?: number } = {}) {
  const c = await prisma.customer.create({ data: { name, phone: `1390000${String(++序).padStart(4, "0")}`, salesOwnerId: 主 } });
  客户id[name] = c.id;
  await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "沉睡", enteredDay: 加天(今天, 剩 - 偏移[套]), ...钟 } });
  if (套 === "外贸") await prisma.project.create({ data: { name: `${name}项目`, customerId: c.id, ownerId: 主, creatorId: 主, bizLine: "外贸" } });
  return c.id;
}
/** 即将回收的客户（钟上存了最早进公海日，同列表） */
async function 待(name: string, 主: string, 剩: number) {
  const c = await prisma.customer.create({ data: { name, phone: `1390000${String(++序).padStart(4, "0")}`, salesOwnerId: 主 } });
  客户id[name] = c.id;
  await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "待回收", enteredDay: 加天(今天, 剩 - 1), poolDueDay: 加天(今天, 剩) } });
  return c.id;
}
async function 开三态(开: boolean) {
  const 组织 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -400) }, 三态: { ...默认三态规则, ...三态们, 开 } };
  await setSetting("orgRules", 组织);
  invalidateSettingsCache();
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
  await prisma.entMember.createMany({
    data: [
      { userId: 人们.总.id, bizRole: "director" },
      { userId: 人们.经理.id, bizRole: "sales_mgr" },
      { userId: 人们.乙.id, bizRole: "sales", managerId: 人们.经理.id },
      { userId: 人们.丙.id, bizRole: "sales" },
      { userId: 人们.渠道.id, bizRole: "channel_ops" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 开三态(true);
  忘掉企业版范围();
});
afterEach(async () => { await 等通知推完(); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

const 跑 = (args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () => TOOLS.find((t) => t.name === "search_customers")!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
type 行 = { id: string; name: string; 回收?: { 状态: string; 回收日: string | null; 剩余天数: number | null; 说明: string } };
const 名单 = (r: { data?: unknown }) => ((r.data as { customers?: 行[] }).customers ?? []);
const 名字 = (r: { data?: unknown }) => 名单(r).map((c) => c.name).sort();
const 卡数 = (me: 人) => 以谁的身份(me.id, async () => (await 数首页卡({ id: me.id, role: me.role }, 今天时刻(), ["due-soon"]))["due-soon"]);
const 列表名 = (me: 人) => 以谁的身份(me.id, async () => (await prisma.customer.findMany({ where: await 客户筛选条件({ scope: "visible", recycleWithin: "3" }, me.id), select: { name: true } })).map((c) => c.name).sort());

/** 规则 21 / 42 / 43 的一组：沉睡第 39、40、41 天（剩 4、3、2）、即将回收第 42 天（剩 1） */
async function 一组() {
  await 睡("沉睡39", 人们.乙.id, 4);
  await 睡("沉睡40", 人们.乙.id, 3);
  await 睡("沉睡41", 人们.乙.id, 2);
  await 待("回收42", 人们.乙.id, 1);
}

describe("沉睡待定里 3 天内会进公海的也算", () => {
  it("沉睡 39 / 40 / 41 天、即将回收 42 天 = 剩 4、3、2、1：卡 = 3 位 = 列表 = AI 同 3 位（39 天那位不算）", async () => {
    await 一组();
    const 要 = ["回收42", "沉睡40", "沉睡41"];
    expect(await 卡数(人们.乙)).toBe(3);
    expect(await 列表名(人们.乙)).toEqual(要);
    const r = await 跑({ recycleWithinDays: 3 }, 人们.乙);
    expect(名字(r)).toEqual(要);
    expect((r.data as { total: number }).total).toBe(3);
    const 行们 = Object.fromEntries(名单(r).map((c) => [c.name, c.回收]));
    expect(行们.沉睡40).toMatchObject({ 状态: "沉睡待定", 剩余天数: 3, 回收日: 加天(今天, 3) });
    expect(行们.沉睡41).toMatchObject({ 状态: "沉睡待定", 剩余天数: 2, 回收日: 加天(今天, 2) });
    expect(行们.回收42).toMatchObject({ 状态: "即将回收", 剩余天数: 1, 回收日: 加天(今天, 1) });
  });

  it("同一个函数：将回公海的客户们 的匹配 = 卡 = 导出用的名单；总管理看到全员的", async () => {
    await 一组();
    await 睡("丙沉睡", 人们.丙.id, 3);
    const r = await 以谁的身份(人们.总.id, () => 将回公海的客户们({ id: 人们.总.id, role: "SALES" }, 今天时刻()));
    expect(r.匹配.map((m) => m.剩余天数).sort()).toEqual([1, 2, 3, 3]);
    expect(await 卡数(人们.总)).toBe(4);
    expect(await 列表名(人们.总)).toHaveLength(4);
  });

  it("客户列表那一格「状态」照旧标沉睡待定、不带天数（三态标们 不变）", async () => {
    const id = await 睡("沉睡40", 人们.乙.id, 3);
    const 标 = await 三态标们([{ id, salesOwnerId: 人们.乙.id, 在公海: false }], (await 生效组织规则()).三态, 今天);
    expect(标[id]).toEqual({ 态: "沉睡" });
  });

  it("首页 AI 问更长的 N（7 天内）：沉睡的也按同一个天数算；每行带回收日和剩余天数", async () => {
    await 一组();
    await 睡("沉睡七天", 人们.乙.id, 7);
    await 睡("沉睡八天", 人们.乙.id, 8);
    const r = await 跑({ recycleWithinDays: 7 }, 人们.乙);
    expect(名字(r)).toEqual(["回收42", "沉睡39", "沉睡40", "沉睡41", "沉睡七天"]);
    expect(名单(r).find((c) => c.name === "沉睡七天")?.回收).toMatchObject({ 状态: "沉睡待定", 剩余天数: 7, 回收日: 加天(今天, 7) });
  });

  it("沉睡客户的说明：再没有有效沟通，最早 X 月 X 日进公海；单问这位也照此给，不再说「算不出回收日」", async () => {
    await 睡("乙沉睡", 人们.乙.id, 20);
    const r = await 跑({ query: "乙沉睡", scope: "team" }, 人们.总);
    const 回收 = 名单(r)[0]?.回收;
    const [, 月, 日] = /^\d+-(\d+)-(\d+)$/.exec(加天(今天, 20))!;
    expect(回收).toMatchObject({ 状态: "沉睡待定", 剩余天数: 20, 回收日: 加天(今天, 20) });
    expect(回收?.说明).toBe(`沉睡待定：再没有有效沟通，最早 ${Number(月)} 月 ${Number(日)} 日进公海`);
    expect(JSON.stringify(r.data)).not.toContain("算不出回收日");
  });

  it("没写 N、只排序（recycleSort）：仍只列即将回收的（沉睡不进全部列表）", async () => {
    await 一组();
    expect(名字(await 跑({ recycleSort: true }, 人们.乙))).toEqual(["回收42"]);
  });

  it("给模型看的说明一起改：schemas / tools 里不再写沉睡待定没有回收日", async () => {
    const 说明 = JSON.stringify(TOOLS.find((t) => t.name === "search_customers"));
    expect(说明).not.toContain("沉睡待定、暂缓待收");
    expect(说明).toContain("沉睡待定");
    expect(说明).toContain("最早");
  });
});

describe("内外贸两套天数、继续持有顺延、成交客户", () => {
  it("外贸（30 / 60 / 1）按外贸那套排：外贸剩 3 算，外贸剩 8 不算；同一进入日按内贸算会早 9 天、不能当内贸排", async () => {
    await 睡("外贸三天", 人们.乙.id, 3, "外贸");
    await 睡("外贸八天", 人们.乙.id, 8, "外贸");
    expect(await 列表名(人们.乙)).toEqual(["外贸三天"]);
    // 同一个进入日放到内贸客户身上：剩 3 − 31 + 22 = −6 → 内贸早已过了即将回收节点，按今天补发提醒排出剩 1
    const 进入日 = 加天(今天, 3 - 31);
    const 内 = await prisma.customer.create({ data: { name: "内贸同日", phone: "13900009999", salesOwnerId: 人们.乙.id } });
    await prisma.entCustomerClock.create({ data: { customerId: 内.id, state: "沉睡", enteredDay: 进入日 } });
    const r = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 10, 今天));
    expect(r.匹配.find((m) => m.id === 内.id)?.剩余天数).toBe(1);
    expect(r.匹配.find((m) => m.id === 客户id["外贸三天"])?.剩余天数).toBe(3);
  });

  it("内贸外贸项目都有：取较长的一套（外贸）", async () => {
    const id = await 睡("两条线", 人们.乙.id, 3, "外贸");
    await prisma.project.create({ data: { name: "内贸项目", customerId: id, ownerId: 人们.乙.id, creatorId: 人们.乙.id, bizLine: "内贸" } });
    // 外贸 31 天偏移的进入日、剩 3：按外贸套算才是 3
    expect(await 列表名(人们.乙)).toEqual(["两条线"]);
  });

  it("继续持有顺延过的：钟上的进入日已含顺延，按它排（顺延 30 天的比没顺延的晚 30 天）", async () => {
    await 睡("顺延过", 人们.乙.id, 3, "内贸", { holdCount: 1, holdDays: 30 });
    await 睡("没顺延", 人们.乙.id, 33, "内贸");
    expect(await 列表名(人们.乙)).toEqual(["顺延过"]);
  });

  it("成交客户：按自己那套天数（节点间隔同，只活跃段不同），剩 3 算", async () => {
    await 睡("成交客户", 人们.乙.id, 3, "内贸", { dealDay: 加天(今天, -100) });
    await 睡("成交远", 人们.乙.id, 9, "内贸", { dealDay: 加天(今天, -100) });
    expect(await 列表名(人们.乙)).toEqual(["成交客户"]);
  });
});

describe("照旧不算的", () => {
  it("同事在推（名下有负责人不是本人、没结束的项目）：沉睡时就已知会被挡，不算；项目结束了就算", async () => {
    const 挡 = await 睡("被挡的", 人们.乙.id, 3);
    await prisma.project.create({ data: { name: "同事的项目", customerId: 挡, ownerId: 人们.丙.id, creatorId: 人们.丙.id } });
    const 松 = await 睡("项目结束了", 人们.乙.id, 3);
    await prisma.project.create({ data: { name: "同事做完的项目", customerId: 松, ownerId: 人们.丙.id, creatorId: 人们.丙.id, result: "丢单" } });
    expect(await 列表名(人们.乙)).toEqual(["项目结束了"]);
    // AI 单问被挡的那位：不给回收日，说明写清暂缓
    const r = await 跑({ query: "被挡的", scope: "team" }, 人们.总);
    expect(名单(r)[0]?.回收).toMatchObject({ 状态: "沉睡待定", 回收日: null, 剩余天数: null });
    expect(名单(r)[0]?.回收?.说明).toContain("同事");
  });

  it("市场成员名下、已在公海、无效、驻场暂缓、暂缓待收：都不算", async () => {
    await 睡("市场的", 人们.渠道.id, 3);
    const 海 = await 睡("在公海的", 人们.乙.id, 3);
    await prisma.customerPool.create({ data: { customerId: 海 } });
    const 无 = await 睡("无效的", 人们.乙.id, 3);
    await prisma.customer.update({ where: { id: 无 }, data: { poolInvalidAt: 今天时刻() } });
    await 睡("驻场的", 人们.丙.id, 3);
    expect(await 开驻场暂缓({ id: 人们.总.id, name: "总管" } as never, 人们.丙.id, 今天, 今天时刻())).toMatchObject({ ok: true });
    const 缓 = await 待("暂缓待收", 人们.乙.id, 1);
    await prisma.entCustomerClock.update({ where: { customerId: 缓 }, data: { blocked: true, poolDueDay: null } });
    await 睡("算的", 人们.乙.id, 3);
    expect(await 列表名(人们.总)).toEqual(["算的"]);
    expect(await 卡数(人们.总)).toBe(1);
  });

  it("三态没开：不数（卡没有数）", async () => {
    await 一组();
    await 开三态(false);
    expect(await 卡数(人们.乙)).toBeUndefined();
  });
});

describe("性能与截断", () => {
  it("库里先用进入日把候选压小：窗口外的沉睡不取进来（上限 2 也不截断）", async () => {
    for (let i = 0; i < 6; i++) await 睡(`远${i}`, 人们.乙.id, 15 + i);
    await 睡("近", 人们.乙.id, 2);
    const r = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 3, 今天, 2));
    expect(r.截断).toBe(false);
    expect(r.匹配.map((m) => m.剩余天数)).toEqual([2]);
  });

  it("沉睡候选超过一批（一批 2 位、最多 10 批）：分批算完不少算；批数不够才算截断", async () => {
    for (let i = 0; i < 5; i++) await 睡(`多${i}`, 人们.乙.id, 2);
    const 全 = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 3, 今天, 2, 10));
    expect(全.截断).toBe(false);
    expect(全.匹配).toHaveLength(5);
    const 少 = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 3, 今天, 2, 1));
    expect(少.截断).toBe(true);
  });

  it("沉睡比一批多时，剩 1 天的「即将回收」不会被挤掉、排第一；首页 AI 同首页卡分 10 批", async () => {
    for (let i = 0; i < 5; i++) await 睡(`挤${i}`, 人们.乙.id, 3);
    await 待("最急", 人们.乙.id, 1);
    const r = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 3, 今天, 2, 10));
    expect(r.截断).toBe(false);
    expect(r.匹配).toHaveLength(6);
    expect(r.匹配[0]).toMatchObject({ id: 客户id.最急, 剩余天数: 1 });
    expect(fs.readFileSync("src/lib/agent/tools.ts", "utf8")).toContain("回收匹配们(数where, 回收天内, undefined, undefined, 10)");
  });
});
