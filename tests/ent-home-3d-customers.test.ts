/**
 * 1215A-16 首页「3 天内回公海」卡按客户数：卡上的数 = 点进客户列表（recycleWithin=3）的条数，同一个函数出；
 * 各角色只数自己的圈；三态（客户回收）没开卡无数（不是 0）；「公海按业务线」开、关各跑一遍；
 * 固定时钟（只假 Date）、期望值跟着输入的「今天」算，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
// 取数出错用例：开了就让 回收匹配们 抛错，别处照旧
const 炸 = vi.hoisted(() => ({ 开: false }));
vi.mock("@/lib/agent/recycle-answer", async (原) => {
  const m = await 原<typeof import("@/lib/agent/recycle-answer")>();
  return { ...m, 回收匹配们: ((...a: Parameters<typeof m.回收匹配们>) => (炸.开 ? Promise.reject(new Error("库临时读不出")) : m.回收匹配们(...a))) as typeof m.回收匹配们 };
});
// 导出要登录的人：用例里按需改（只有导出那条用）
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 加天, 三态扫过键 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { beijingDay } from "@/lib/business-clock";
import { 三态标们 } from "@/lib/enterprise/tri-state-list";
import { 回收匹配们 } from "@/lib/agent/recycle-answer";
import { 数首页卡, 将回公海的客户们 } from "@/lib/project/home-cards-db";
import { 首页卡链接 } from "@/lib/project/home-cards";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 开始完整导出, 读取完整导出批次 } from "@/app/(app)/customers/export-action";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";

type 人 = { id: string; name: string; role: string };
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
  return { id: u.id, name: u.name, role: u.role };
}
/** 造一位客户；剩余 = 钟上存的最早进公海日离今天几天（待回收），状态另给 */
async function 客户(name: string, 主: string, 钟?: { state: "沉睡" | "待回收"; 剩余?: number; blocked?: boolean }, 公海 = false) {
  const c = await prisma.customer.create({ data: { name, phone: `1390000${String(++序).padStart(4, "0")}`, salesOwnerId: 主 } });
  客户id[name] = c.id;
  if (公海) await prisma.customerPool.create({ data: { customerId: c.id } });
  else if (钟) await prisma.entCustomerClock.create({ data: { customerId: c.id, state: 钟.state, enteredDay: 加天(今天, -20), blocked: !!钟.blocked, poolDueDay: 钟.剩余 === undefined ? null : 加天(今天, 钟.剩余) } });
  return c.id;
}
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


const 卡数 = (me: 人) => 以谁的身份(me.id, async () => (await 数首页卡({ id: me.id, role: me.role }, 今天时刻(), ["due-soon"]))["due-soon"]);
const 卡数全 = (me: 人) => 以谁的身份(me.id, () => 数首页卡({ id: me.id, role: me.role }, 今天时刻(), ["due-soon"]));
const 列表条数 = (me: 人) => 以谁的身份(me.id, async () => prisma.customer.count({ where: await 客户筛选条件({ scope: "visible", recycleWithin: "3" }, me.id) }));
const 列表名 = (me: 人) => 以谁的身份(me.id, async () => (await prisma.customer.findMany({ where: await 客户筛选条件({ scope: "visible", recycleWithin: "3" }, me.id), select: { name: true } })).map((c) => c.name).sort());

describe("首页 3 天内回公海卡（按客户数）", () => {
  for (const 线 of [false, true]) {
    describe(`公海按业务线 ${线 ? "开" : "关"}`, () => {
      beforeEach(async () => { await setSetting(公海按线开关key, 线); invalidateSettingsCache(); 忘掉企业版范围(); });

      it("销售只数自己的：乙 = 1 天、3 天、已到天数 3 位（4 天、沉睡但离进公海还远、暂缓、正常、公海都不算）；丙 = 1 位", async () => {
        expect(await 卡数(人们.乙)).toBe(3);
        expect(await 列表名(人们.乙)).toEqual(["乙一天", "乙三天", "乙到期"]);
        expect(await 卡数(人们.丙)).toBe(1);
        expect(await 列表名(人们.丙)).toEqual(["丙两天"]);
      });

      it("销售管理 = 自己 + 下属（乙），不含丙；总管理 / 管理员全员：卡的数 = 列表条数", async () => {
        expect(await 卡数(人们.经理)).toBe(3);
        expect(await 卡数(人们.总)).toBe(4);
        expect(await 卡数(人们.管理员)).toBe(4);
        for (const 谁 of [人们.乙, 人们.丙, 人们.经理, 人们.总, 人们.管理员]) expect(await 列表条数(谁)).toBe(await 卡数(谁));
      });
    });
  }

  it("同一个函数：卡的数 = 将回公海的客户们 的匹配条数 = 点进去的名单", async () => {
    const r = await 以谁的身份(人们.总.id, () => 将回公海的客户们({ id: 人们.总.id, role: "SALES" }, 今天时刻()));
    expect(r.开).toBe(true);
    expect(r.匹配.map((m) => m.剩余天数).sort()).toEqual([0, 1, 2, 3]);
    expect(首页卡链接("due-soon")).toBe("/customers?scope=visible&recycleWithin=3");
  });

  it("老钟（没存最早进公海日）、规则白天改过（夜扫记号对不上）都不靠日期筛，仍逐个算：条数 = 逐个客户直接问 三态标们 的结果", async () => {
    // 逐个算：不经 回收匹配们 的库里预筛，对乙名下每位未进公海的客户直接问列表那一格的判定，数 待回收 且 ≤ 3 天（没有天数 = 不算，已到 = 0）
    const 逐个 = async () => {
      const 行们 = await prisma.customer.findMany({ where: { salesOwnerId: 人们.乙.id, pool: { is: null } }, select: { id: true } });
      const 标 = await 三态标们(行们.map((r) => ({ id: r.id, salesOwnerId: 人们.乙.id, 在公海: false })), (await 生效组织规则()).三态, 今天);
      return Object.values(标).filter((b) => b.态 === "待回收" && b.几天后进公海 !== undefined && b.几天后进公海 <= 3).length;
    };
    await prisma.entCustomerClock.update({ where: { customerId: 客户id["乙三天"] }, data: { poolDueDay: null } });
    expect(await 卡数(人们.乙)).toBe(await 逐个());
    await setSetting(三态扫过键, `${"0".repeat(11)}旧规则`);
    invalidateSettingsCache();
    expect(await 卡数(人们.乙)).toBe(await 逐个());
  });

  it("待回收候选超过一批（这里一批 2 位、最多 10 批）：分批算完，不少算", async () => {
    for (let i = 0; i < 5; i++) await 客户(`乙多${i}`, 人们.乙.id, { state: "待回收", 剩余: 2 });
    const r = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 3, 今天, 2, 10));
    expect(r.截断).toBe(false);
    expect(r.匹配.length).toBe(8);
    // 批数不够才算截断
    const 少 = await 以谁的身份(人们.乙.id, () => 回收匹配们({ salesOwnerId: 人们.乙.id }, 3, 今天, 2, 1));
    expect(少.截断).toBe(true);
  });

  it("客户回收（三态）没开：卡没有数（首页写「—」，不是 0），客户列表这个筛选当没筛", async () => {
    await 开三态(false);
    expect(await 卡数(人们.乙)).toBeUndefined();
    expect(await 列表条数(人们.乙)).toBe(await 以谁的身份(人们.乙.id, async () => prisma.customer.count({ where: await 客户筛选条件({ scope: "visible" }, 人们.乙.id) })));
  });

  it("教练设了名单（带乙；丙另有 1 位 3 天内的）：卡 = 列表 = 名单内的数（乙 3 位），丙的不算；暂未跟进仍按全员", async () => {
    await setSetting(教练范围开关key, true);
    await setSetting(教练范围名单key, { [人们.教练.id]: [人们.乙.id] });
    忘掉企业版范围();
    // 暂未跟进：乙、丙各一个在推项目、都没记沟通（统计不按名单收窄，教练卡上两个都数）
    const 客 = 客户id["乙一天"];
    for (const [名, 主] of [["乙的项目", 人们.乙.id], ["丙的项目", 人们.丙.id]] as const) await prisma.project.create({ data: { name: 名, customerId: 客, ownerId: 主, creatorId: 主 } });
    const 卡 = await 以谁的身份(人们.教练.id, () => 数首页卡({ id: 人们.教练.id, role: "SALES" }, 今天时刻(), ["due-soon", "no-follow"]));
    expect(卡["due-soon"]).toBe(3);
    expect(await 列表条数(人们.教练)).toBe(3);
    expect(await 列表名(人们.教练)).toEqual(["乙一天", "乙三天", "乙到期"]);
    expect(卡["no-follow"]).toBe(2);
  });

  it("没业务角色、只因入了别人的项目组才看得到客户：卡 = 0、列表 = 0 行（圈里没有人，不是全员）", async () => {
    const 外人 = await 造人("out", "外人");
    const p = await prisma.project.create({ data: { name: "乙的项目", customerId: 客户id["乙一天"], ownerId: 人们.乙.id, creatorId: 人们.乙.id } });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 外人.id } });
    忘掉企业版范围();
    expect(await 卡数(外人)).toBe(0);
    expect(await 列表条数(外人)).toBe(0);
    expect(await 列表名(外人)).toEqual([]);
    expect((await 以谁的身份(外人.id, () => 将回公海的客户们({ id: 外人.id, role: 外人.role }, 今天时刻()))).匹配.length).toBe(0);
  });

  it("取数抛错：这张卡写「没读出来」（记在 没读出来 里），和「没开客户回收」分开，别的卡照常有数", async () => {
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    炸.开 = true;
    try {
      const 卡 = await 以谁的身份(人们.乙.id, () => 数首页卡({ id: 人们.乙.id, role: "SALES" }, 今天时刻(), ["due-soon", "month-new"]));
      expect(卡["due-soon"]).toBeUndefined();
      expect(卡.没读出来).toEqual(["due-soon"]);
      expect(卡["month-new"]).toBe(0);
      expect(错).toHaveBeenCalled();
    } finally { 炸.开 = false; 错.mockRestore(); }
    // 没开客户回收：没数，但不记没读出来
    await 开三态(false);
    const 没开 = await 卡数全(人们.乙);
    expect(没开["due-soon"]).toBeUndefined();
    expect(没开.没读出来).toBeUndefined();
  });

  it("导出（开始完整导出 / 读取完整导出批次）带 recycleWithin：条数 = 卡（总管理）", async () => {
    登录.user = { ...登录.user, id: 人们.总.id, name: "总管", role: "SALES" };
    const 条件 = { scope: "visible", recycleWithin: "3" } as never;
    const 导出 = await 以谁的身份(人们.总.id, async () => {
      const 起 = await 开始完整导出(条件);
      let n = 0;
      let 游标: string | undefined;
      do { const r = await 读取完整导出批次(条件, 起.截止, "客户", 游标); n += r.rows.length; 游标 = r.游标 ?? undefined; } while (游标);
      return { 起, n };
    });
    expect(导出.起.客户数).toBe(await 卡数(人们.总));
    expect(导出.n).toBe(4);
  });
});
