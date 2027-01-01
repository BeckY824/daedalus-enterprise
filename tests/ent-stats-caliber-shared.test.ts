/**
 * 数据页「在跟口径」只有一份（stats-start.ts 在跟口径）：数据页取数、名单 ss=1、渠道 stat=1、复盘「在跟项目」卡都调它。
 * 钉两件事：一、抽出前后数据页各数不变（下面 基线）；二、每张卡片的数 = 点进去的名单条数。
 * 编造库、固定远期年份和注入的起算日，不依赖真实今天。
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
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 统计起算key } from "@/lib/biz-core/stats-start";

const 年 = 2099;
const 起算日 = `${年}-03-10`;
const 起后 = new Date(Date.UTC(年, 2, 9, 16, 0, 0) + 3_600_000);
let 老板: string, 客户: string;

async function 建(o: Record<string, unknown>) {
  return prisma.project.create({ data: { customerId: 客户, creatorId: 老板, ownerId: 老板, phase: "线索", node: "线索验证", currency: "CNY", createdAt: 起后, ...o } as never });
}
const 列表数 = async (sp: Record<string, string>, 阶段?: "线索") => {
  mocks.user = { ...mocks.user, id: 老板, role: "ADMIN" };
  return (await 以谁的身份(老板, () => 读项目列表({ id: 老板, name: "老板", role: "ADMIN" } as never, sp, 公海超时收回, 阶段))).总数;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(统计起算key, 起算日);
  invalidateSettingsCache();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  客户 = (await prisma.customer.create({ data: { name: "示例客户", phone: "13900000001", salesOwnerId: 老板 } })).id;
  await 建({ name: "正常线索" });
  await 建({ name: "待认领线索", importTodo: "待认领" });
  await 建({ name: "正常商机", phase: "商机", node: "方案报价" });
  await 建({ name: "正常订单", phase: "订单", node: "合同签订" });
  await 建({ name: "已结局订单", phase: "订单", node: "交付", result: "成功交付", closedAt: 起后 });
  await 建({ name: "已流失线索", result: "线索流失", closedAt: 起后 });
  await 建({ name: "公海线索", pooledAt: 起后 });
  await 建({ name: "仅记录用", node: "潜客培育", source: "record-only" });
  await 建({ name: "历史导入隐藏", historyHideAt: 起后, result: "线索流失", closedAt: 起后 }); // 写入时进行中的统一结了案
  await 建({ name: "历史分析领走在推线索", source: "history-analysis" });
  await 建({ name: "历史分析领走在推商机", source: "history-analysis", phase: "商机", node: "方案报价" });
  await 建({ name: "历史分析已结局", source: "history-analysis", result: "线索流失", closedAt: 起后 });
});
afterAll(async () => void (await prisma.$disconnect()));

// 基线：抽出共用函数之前，在同一份编造库上跑出来的数据页各数（改前改后必须一致）
const 基线 = String.raw`{"阶段":[["线索",3],["商机",2],["订单",1]],"结局":[["线索流失",1],["丢单",0],["交付结清",1],["异常状态",0]],"公海":1,"按人":[[2,2,1,1]],"节点":[{"phase":"线索","node":"潜客培育","count":0,"amount":0},{"phase":"线索","node":"后售培育","count":0,"amount":0},{"phase":"线索","node":"线索验证","count":3,"amount":0},{"phase":"线索","node":"线索推进","count":0,"amount":0},{"phase":"商机","node":"痛点挖掘","count":0,"amount":0},{"phase":"商机","node":"方案敲定","count":0,"amount":0},{"phase":"商机","node":"成交推进","count":0,"amount":0},{"phase":"商机","node":"合同审批","count":0,"amount":0},{"phase":"商机","node":"签订合同","count":0,"amount":0},{"phase":"商机","node":"首款到账","count":0,"amount":0},{"phase":"订单","node":"生产备货","count":0,"amount":0},{"phase":"订单","node":"物流运输","count":0,"amount":0},{"phase":"订单","node":"安装实施","count":0,"amount":0},{"phase":"订单","node":"交付验收","count":0,"amount":0},{"phase":"订单","node":"尾款结算","count":0,"amount":0}],"外币":0,"待核":{"商机":0,"订单":0},"漏斗":[{"段":"线索","count":7,"转化率":null},{"段":"商机","count":3,"转化率":0.42857142857142855},{"段":"订单","count":2,"转化率":0.6666666666666666},{"段":"交付","count":1,"转化率":0.5}],"线索节点":[{"node":"潜客培育","count":0,"流失":0,"判无效":0,"项目合并":0,"重复线索":0,"退回公海":0},{"node":"后售培育","count":0,"流失":0,"判无效":0,"项目合并":0,"重复线索":0,"退回公海":0},{"node":"线索验证","count":2,"流失":1,"判无效":0,"项目合并":0,"重复线索":0,"退回公海":1},{"node":"线索推进","count":0,"流失":0,"判无效":0,"项目合并":0,"重复线索":0,"退回公海":0}],"线索转商机":3}`;

describe("在跟口径抽出：数据页各数不变", () => {
  it("基线", async () => {
    const 现 = await 项目现在("CNY");
    const 摘 = {
      阶段: 现.阶段.map((x) => [x.phase, x.count]),
      结局: 现.结局.map((x) => [x.result, x.count]),
      公海: 现.公海,
      按人: 现.按人.map((r) => [r.线索, r.商机, r.订单, r.待认领]),
    };
    expect(JSON.stringify({ ...摘, 节点: 现.节点, 外币: 现.外币, 待核: 现.待核, 漏斗: 现.漏斗, 线索节点: 现.线索节点, 线索转商机: 现.线索转商机 })).toBe(基线);
  });
});

describe("每张数据页卡片的数 = 点进去的名单条数（编造库含待认领、已结局、历史导入隐藏、领走的历史分析）", () => {
  const 复盘在跟 = async () => (await 复盘概况of(undefined, { id: 老板, role: "ADMIN" } as never, "CNY")).概况.在跟;

  it("阶段卡（线索 / 商机 / 订单，不按人）：数 = 名单 ss=1 + open=1 + 阶段", async () => {
    const 现 = await 项目现在("CNY");
    const 段 = (p: string) => 现.阶段.find((x) => x.phase === p)?.count ?? 0;
    // 线索：正常 + 待认领（阶段卡含待认领）+ 领走的历史分析；商机：正常 + 领走的历史分析
    expect([段("线索"), 段("商机"), 段("订单")]).toEqual([3, 2, 1]);
    expect(await 列表数({ ss: "1", open: "1", phase: "线索" })).toBe(段("线索"));
    expect(await 列表数({ ss: "1", open: "1", phase: "商机" })).toBe(段("商机"));
    expect(await 列表数({ ss: "1", open: "1", phase: "订单" })).toBe(段("订单"));
  });

  it("按人那行：线索 / 商机 / 订单 = 名单 ss=1 + open=1 + ownerId + 阶段；待认领不算在人头上", async () => {
    const 现 = await 项目现在("CNY");
    const 行 = 现.按人.find((r) => r.id === 老板)!;
    expect([行.线索, 行.商机, 行.订单, 行.待认领]).toEqual([2, 2, 1, 1]);
    expect(await 列表数({ ss: "1", open: "1", ownerId: 老板, phase: "线索" })).toBe(行.线索);
    expect(await 列表数({ ss: "1", open: "1", ownerId: 老板, phase: "商机" })).toBe(行.商机);
    expect(await 列表数({ ss: "1", open: "1", ownerId: 老板, phase: "订单" })).toBe(行.订单);
  });

  it("复盘「在跟项目」卡：数不含待认领；链接 open=1&stat=2&ss=1 的名单条数 = 卡上的数（不带 stat=2 会多出待认领）", async () => {
    const 在跟 = await 复盘在跟();
    expect(在跟).toBe(5);
    expect(await 列表数({ ss: "1", open: "1", stat: "2" })).toBe(在跟);
    expect(await 列表数({ open: "1", stat: "2" })).toBe(在跟); // 没启用起算日也一样
    expect(await 列表数({ ss: "1", open: "1" })).toBe(在跟 + 1);
  });

  it("渠道 stat=1：渠道页不数历史分析，领走的也不列；仅记录用、历史导入隐藏不列；待认领排掉", async () => {
    // 没结局、不在公海：正常线索 / 商机 / 订单
    expect(await 列表数({ stat: "1", open: "1" })).toBe(3);
  });

  it("已结局：数据页结局数 = 不带 open 的名单里有结局的条数（历史分析已结局、历史导入隐藏都不进）", async () => {
    const 现 = await 项目现在("CNY");
    const 结局 = 现.结局.reduce((s, r) => s + r.count, 0);
    expect(结局).toBe(2);
    expect(await 列表数({ ss: "1" })).toBe(5 + 1 + 2); // 在跟 5 + 待认领 1 + 已结局 2（公海的在公海页）
  });
});
