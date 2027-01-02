/**
 * 渠道页、首页按「数据核算起始时间」截（T-0422）。
 * 钉的是：没填 = 和原来逐个相同（渠道项目条件原样、数和起算日设得很早时一样）；填了 = 建档在起算日北京 0 点之前的项目不进渠道列表 / 看板 / 进公海的数，
 * 起算日当天 0 点整起建档的计入；渠道页数字 = 点进去的名单条数（项目列表 stat=1&ss=1、公海页渠道名单 ss=1）；
 * 首页卡：228 起重点项目、暂未跟进、3 天内回公海也截（E-1372 设了日期全站不例外）；销售、销售管理、市场管理、总管理、只读各走一遍。
 * 全程用固定的远期年份和注入的时钟，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 读渠道分期统计, 渠道项目条件 } from "@/packs/channels/lib/channel-stats-db";
import { 读看板底数, 读公海底数 } from "@/packs/channels/lib/channel-dash-db";
import { 数首页卡 } from "@/lib/enterprise/home-cards-db";
import { 首页卡链接, 首页卡链接带起算 } from "@/lib/project/home-cards";
import { 统计起算key, 统计起算条件, 投入起算条件读 } from "@/lib/biz-core/stats-start";
import { 不进统计 } from "@/lib/project-core/system-created";
import { listChannelInvests, addChannelInvest, deleteChannelInvest, deleteChannel } from "@/packs/channels/ui/actions";

const 年 = 2099;
const 起算日 = `${年}-03-10`;
/** 起算日北京 00:00 前后各 1 秒（北京 0 点 = 前一天 UTC 16:00） */
const 前 = new Date(Date.UTC(年, 2, 9, 15, 59, 59));
const 当天 = new Date(Date.UTC(年, 2, 9, 16, 0, 0));
const 后 = new Date(Date.UTC(年, 2, 20, 4, 0, 0));
/** 注入的时钟：起算日之后的一天，本月 = 起算日所在的月 */
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 设起算 = async (v: string | null) => { await setSetting(统计起算key, v ?? ""); invalidateSettingsCache(); 忘掉企业版范围(); };

let 总管: 人, 销管: 人, 销售: 人, 市管: 人, 只读: 人;
let 渠道: string, 客户: string;

async function 建(o: Record<string, unknown>) {
  return prisma.project.create({ data: { customerId: 客户, creatorId: 销售.id, ownerId: 销售.id, channelId: 渠道, phase: "线索", node: "线索验证", currency: "CNY", ...o } as never });
}
const 渠道们 = () => [{ id: 渠道, createdAt: new Date(Date.UTC(年 - 1, 0, 1)), endDate: null }];
const 全部 = (u: 人) => 以(u, async () => (await 读渠道分期统计(渠道们(), 今, null, u)).全部[渠道]);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  销管 = await 造人("smgr", "sales_mgr");
  销售 = await 造人("sale", "sales", 销管.id);
  市管 = await 造人("shiguan", "marketing_mgr");
  只读 = await 造人("readonly", "admin", undefined, "ADMIN");
  const 主 = (await prisma.entChannelMain.create({ data: { name: "示例主渠道" } })).id;
  渠道 = (await prisma.channel.create({ data: { name: "示例主渠道|官方号", platform: "示例", mainId: 主, channelOwnerId: 总管.id } })).id;
  客户 = (await prisma.customer.create({ data: { name: "示例客户", phone: "13900000001", salesOwnerId: 销售.id, channelId: 渠道 } })).id;
  // 起算日之前 / 之后各几条（含重点级别、公海里的）
  await 建({ name: "前建线索", createdAt: 前 });
  await 建({ name: "前建重点", createdAt: 前, level: "S", phase: "商机", node: "明确需求" });
  await 建({ name: "前建公海", createdAt: 前, pooledAt: 当天 });
  await 建({ name: "当天线索", createdAt: 当天 });
  await 建({ name: "当天重点", createdAt: 当天, level: "A", phase: "商机", node: "明确需求" });
  await 建({ name: "后建线索", createdAt: 后 });
  await 建({ name: "后建公海", createdAt: 后, pooledAt: 后 });
});
afterAll(async () => void (await prisma.$disconnect()));

describe("没填：和原来一样", () => {
  it("渠道项目条件没给起算 = 原来的两项；起算日设得很早时各数和没设逐个相同", async () => {
    expect(渠道项目条件(["a"])).toEqual({ OR: [{ channelId: { in: ["a"] } }, { channelId: null, customer: { channelId: { in: ["a"] } } }], ...不进统计 });
    const 没设 = await 全部(总管);
    expect(没设.关联项目).toBe(7);
    await 设起算(`${年 - 50}-01-01`);
    expect(await 全部(总管)).toEqual(没设);
  });

  it("没设：看板「全部」总线索、进公海的线索数不变", async () => {
    const 底 = await 以(总管, () => 读看板底数([渠道], 今, null, 总管));
    expect(底.全部[渠道].线索).toBe(7);
    const 海 = await 以(总管, () => 读公海底数([渠道], [销售.id], 今, null));
    expect(Object.values(海.全部?.[渠道] ?? {}).reduce((s, g) => s + g.线索, 0)).toBe(7);
  });
});

describe("填了：渠道页的数按建档日截（起算日北京 0 点，当天 0 点整计入）", () => {
  it("列表、看板、进公海三处边界：前 1 秒不计、0 点整计", async () => {
    await 设起算(起算日);
    expect((await 全部(总管)).关联项目).toBe(4);
    const 底 = await 以(总管, () => 读看板底数([渠道], 今, null, 总管));
    expect(底.全部[渠道].线索).toBe(4);
    const 海 = await 以(总管, () => 读公海底数([渠道], [销售.id], 今, null));
    expect(Object.values(海.全部?.[渠道] ?? {}).reduce((s, g) => s + g.线索, 0)).toBe(4);
  });

  it.each([
    ["总管理", () => 总管, 4],
    ["销售", () => 销售, 4],
    ["销售管理", () => 销管, 4],
    ["市场管理", () => 市管, 1],
    ["只读", () => 只读, 4],
  ] as const)("%s：数 = 点进去的名单条数（项目列表 stat=1&ss=1 + 公海页渠道名单 ss=1）", async (_名, 谁, 期望) => {
    await 设起算(起算日);
    const u = 谁();
    const 统计 = await 全部(u);
    expect(统计.关联项目).toBe(期望);
    const 名单 = 统计.名单?.关联项目;
    const 列表数 = (await 以(u, () => 读项目列表(u as never, { channelId: 渠道, stat: "1", ss: "1" }, 公海超时收回))).总数;
    const 公海数 = (await 以(u, () => 读公海页(u, {}, 1, 100, { channelId: 渠道, ss: "1" }))).总数;
    expect(名单?.列表 ?? 0).toBe(列表数);
    expect(名单?.公海 ?? 0).toBe(公海数);
    expect(列表数 + 公海数).toBe(期望);
  });

  it("没带 ss 的名单不套起算（渠道页没启用时的老链接照旧）", async () => {
    await 设起算(起算日);
    const 数 = (await 以(总管, () => 读项目列表(总管 as never, { channelId: 渠道, stat: "1" }, 公海超时收回))).总数;
    expect(数).toBe(5); // 7 条里 2 条在公海（公海页看），项目列表 5 条，不被起算日截
  });
});

describe("渠道投入按投入日期截（投入日期 ≥ 起算日北京 0 点；表里存的是整天，没有只记到月的）", () => {
  const 投前 = new Date(Date.UTC(年, 2, 8, 16, 0, 0) - 1000); // 起算日前一天
  const 投当天 = new Date(Date.UTC(年, 2, 9, 16, 0, 0));
  const 投后 = new Date(Date.UTC(年, 2, 20, 16, 0, 0));
  const 记 = async (amount: number, date: Date, kind = "消耗") => prisma.entChannelInvest.create({ data: { channelId: 渠道, amount, date, kind, userId: 总管.id } });
  beforeEach(async () => { await 记(100, 投前); await 记(200, 投当天); await 记(400, 投后); await 记(1000, 投前, "充值"); });
  const 合 = (r: { 当前投入: { 币种: string; 合计: number }[] }) => r.当前投入.find((x) => x.币种 === "CNY")?.合计 ?? 0;

  it("没设：全算（700）；起算日设得很早也一样", async () => {
    expect(合(await 全部(总管))).toBe(700);
    await 设起算(`${年 - 50}-01-01`);
    expect(合(await 全部(总管))).toBe(700);
  });

  it("填了：列表合计只算 600；看板投入同；明细全列、起算前的标出来，计入的几笔加总 = 合计；删除护栏的笔数不截", async () => {
    await 设起算(起算日);
    expect(合(await 全部(总管))).toBe(600);
    const 底 = await 以(总管, () => 读看板底数([渠道], 今, null, 总管));
    expect(底.全部[渠道].投入.find((x) => x.币种 === "CNY")?.合计).toBe(600);
    const 明细 = await 以(总管, () => listChannelInvests(渠道));
    if (!明细.ok) throw new Error("读不到明细");
    expect(明细.rows).toHaveLength(4);
    const 计入 = 明细.rows.filter((r) => !r.起算前);
    expect(计入.reduce((s, r) => s + r.amount, 0)).toBe(600);
    expect(明细.rows.filter((r) => r.起算前).map((r) => r.amount).sort((x, y) => x - y)).toEqual([100, 1000]);
    expect(计入.every((r) => new Date(r.date).getTime() >= 当天.getTime())).toBe(true);
    expect(await prisma.entChannelInvest.count({ where: { channelId: 渠道 } })).toBe(4);
  });

  it("没设：明细不带起算前标记", async () => {
    const 明细 = await 以(总管, () => listChannelInvests(渠道));
    if (!明细.ok) throw new Error("读不到明细");
    expect(明细.rows).toHaveLength(4);
    expect(明细.rows.some((r) => r.起算前)).toBe(false);
  });

  it("只有起算日前投入的渠道：明细看得到、产出比说明写起始时间之后还没有投入、能删，删完能删渠道", async () => {
    const 新 = (await prisma.channel.create({ data: { name: "示例主渠道|备用号", platform: "示例", mainId: (await prisma.channel.findUniqueOrThrow({ where: { id: 渠道 } })).mainId, channelOwnerId: 总管.id } })).id;
    const 笔 = await prisma.entChannelInvest.create({ data: { channelId: 新, amount: 50, date: 投前, kind: "消耗", userId: 总管.id } });
    const 统 = (u: 人) => 以(u, async () => (await 读渠道分期统计([...渠道们(), { id: 新, createdAt: new Date(Date.UTC(年 - 1, 0, 1)), endDate: null }], 今, null, u)).全部[新]);
    expect((await 统(总管)).产出比说明).toBe(null);
    await 设起算(起算日);
    expect((await 统(总管)).产出比说明).toBe("起始时间之后还没有投入");
    const 明细 = await 以(总管, () => listChannelInvests(新));
    if (!明细.ok) throw new Error("读不到明细");
    expect(明细.rows.map((r) => [r.amount, r.起算前])).toEqual([[50, true]]);
    expect((await 以(总管, () => deleteChannel(新))).ok).toBe(false);
    expect((await 以(总管, () => deleteChannelInvest(笔.id))).ok).toBe(true);
    expect((await 以(总管, () => deleteChannel(新))).ok).toBe(true);
  });

  it("补录一笔起算日之前的：保存后明细里看得到，合计不变", async () => {
    await 设起算(起算日);
    const r = await 以(总管, () => addChannelInvest({ channelId: 渠道, amount: 7, currency: "CNY", date: `${年}-01-05`, remark: "补" }));
    expect(r.ok).toBe(true);
    const 明细 = await 以(总管, () => listChannelInvests(渠道));
    if (!明细.ok) throw new Error("读不到明细");
    expect(明细.rows.some((x) => x.amount === 7 && x.起算前)).toBe(true);
    expect(合(await 全部(总管))).toBe(600);
  });
});

describe("首页卡：设了起算日全部截、没设逐字不变", () => {
  const 卡们 = ["month-new", "key", "no-follow"] as const;

  it("没设：按原来数；设得很早时一样", async () => {
    const 没设 = await 以(总管, () => 数首页卡(总管, 今, 卡们));
    expect(没设).toEqual({ "month-new": 7, key: 2, "no-follow": 5 });
    await 设起算(`${年 - 50}-01-01`);
    // 起算日有值时多带一个记号给链接用，数本身逐个相同
    const { 起算, ...数 } = await 以(总管, () => 数首页卡(总管, 今, 卡们));
    expect(起算).toBe(true);
    expect(数).toEqual(没设);
  });

  it("填了：本月新增、重点项目、暂未跟进都按建档日截（228，E-1372：首页不例外）", async () => {
    const 没设 = await 以(总管, () => 数首页卡(总管, 今, 卡们));
    await 设起算(起算日);
    const 数 = await 以(总管, () => 数首页卡(总管, 今, 卡们));
    expect(数["month-new"]).toBe(4);
    // 没设 = 重点 2、暂未跟进 5（上面「没设」那条）；设了按建档日截：按造数重算 = 重点 1、暂未跟进 3
    expect(没设).toMatchObject({ key: 2, "no-follow": 5 });
    expect(数.key).toBe(1);
    expect(数["no-follow"]).toBe(3);
    expect(数.起算).toBe(true);
  });

  it.each([
    ["总管理", () => 总管],
    ["销售", () => 销售],
    ["销售管理", () => 销管],
    ["市场管理", () => 市管],
    ["只读", () => 只读],
  ] as const)("%s：重点项目 / 暂未跟进卡填了起算日也截：数 = 点进去（带 ss=1）的名单条数；起算日设在建档日之后 = 0", async (_名, 谁) => {
    const u = 谁();
    for (const 键 of ["key", "no-follow"] as const) {
      await 设起算(起算日);
      const 数 = await 以(u, () => 数首页卡(u, 今, [键]));
      const 列表 = (await 以(u, () => 读项目列表(u as never, { f: 键, ss: "1" }, 公海超时收回))).总数;
      expect(数[键] ?? 0).toBe(列表);
      // 起算日设到所有项目建档日之后 = 全截掉
      await 设起算(`${年 + 1}-01-01`);
      expect((await 以(u, () => 数首页卡(u, 今, [键])))[键] ?? 0).toBe(0);
      expect((await 以(u, () => 读项目列表(u as never, { f: 键, ss: "1" }, 公海超时收回))).总数).toBe(0);
    }
  });

  it("卡的链接：启用后截的卡（含重点项目、暂未跟进、3 天内回公海）带 ss=1；没启用原样", () => {
    expect(首页卡链接带起算("key", true)).toBe("/projects?f=key&ss=1");
    expect(首页卡链接带起算("month-new", true)).toBe("/projects?f=month-new&ss=1");
    expect(首页卡链接带起算("no-follow", true)).toBe("/projects?f=no-follow&ss=1");
    expect(首页卡链接带起算("due-soon", true)).toBe("/customers?scope=visible&recycleWithin=3&ss=1");
    expect(首页卡链接带起算("key")).toBe("/projects?f=key");
    expect(首页卡链接("key")).toBe("/projects?f=key");
  });
});

describe("起算日只在企业版生效", () => {
  it("不是企业版：设了起算日也不截（两个读条件函数都返回 undefined）；企业版照截", async () => {
    await resetDb();
    await setSetting(统计起算key, 起算日); invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 统计起算条件()).toBeUndefined();
    expect(await 投入起算条件读()).toBeUndefined();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    expect(await 统计起算条件()).toBeDefined();
    expect(await 投入起算条件读()).toBeDefined();
  });
});
