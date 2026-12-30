/**
 * 渠道看板「创建人成交」（T-1477 乙）：按项目创建人归；返岗的人从返岗当天重新算；时钟固定注入。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 规则 } from "@/lib/enterprise/rules";
import { 取渠道底 } from "@/packs/channels/lib/channel-stats-db";
import { 读看板底数 } from "@/packs/channels/lib/channel-dash-db";
import { 读创成底 } from "@/packs/channels/lib/creator-deals-db";
import { 算创成表 } from "@/packs/channels/lib/creator-deals";
import { 离职日话 } from "@/lib/enterprise/tenure";
import { 北京日, 北京时刻 } from "./helpers/beijing-date";

const 今 = new Date(+北京时刻("2000-01-01 12:00") + 171 * 86_400_000); // 当年 6 月 20 日
/** 今天往前数几天 */
const 前 = (天: number) => new Date(今.getTime() - 天 * 86_400_000);

let 老板 = "", 甲 = "", 乙 = "", 丙 = "", 市 = "", 渠道 = "", 客户 = "", 序 = 0;

async function 人(email: string, name: string, bizRole: string, extra: { active?: boolean } = {}) {
  const id = (await prisma.user.create({ data: { email, name, title: "", role: bizRole === "director" ? "ADMIN" : "MEMBER", password: "x", ...extra } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return id;
}

async function 项(creatorId: string, 建: number, 成: number | null, 钱 = 100, extra: Record<string, unknown> = {}) {
  const n = ++序;
  const p = await prisma.project.create({
    data: { name: `项目${n}`, customerId: 客户, ownerId: 老板, creatorId, phase: 成 === null ? "线索" : "订单", node: 成 === null ? "潜客培育" : "生产交付", amount: 钱, createdAt: 前(建), ...extra },
  });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", toPhase: "线索", toNode: "潜客培育", at: 前(建) } });
  if (成 !== null) await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "线索", toPhase: "订单", toNode: "生产交付", at: 前(成) } });
  return p.id;
}

const 读 = (看的人 = 老板, 区间?: { from: Date; to: Date }) => 读创成底([渠道], 今, 区间, { id: 看的人 }, 取渠道底([渠道], { id: 看的人 }));
const 只 = () => new Set([渠道]);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  序 = 0;
  老板 = await 人("boss", "老板", "director");
  甲 = await 人("a", "甲", "sales");
  乙 = await 人("b", "乙", "sales", { active: false });
  丙 = await 人("c", "丙", "sales");
  市 = await 人("m", "市管", "marketing_mgr");
  const 主 = (await prisma.entChannelMain.create({ data: { name: "抖音" } })).id;
  渠道 = (await prisma.channel.create({ data: { name: "抖音|官方号", platform: "抖音", mainId: 主, channelOwnerId: 老板 } })).id;
  客户 = (await prisma.customer.create({ data: { name: "客户一", phone: "13912340001", salesOwnerId: 老板, channelId: 渠道 } })).id;
  // 甲离职两次：[400,300] [250,200]，100 天前返岗
  for (const [s, e] of [[400, 300], [250, 200], [100, null]] as const)
    await prisma.entTenure.create({ data: { userId: 甲, startAt: 前(s), endAt: e === null ? null : 前(e), byUserId: 老板 } });
  // 丙有当前段但没填入职日
  await prisma.entTenure.create({ data: { userId: 丙, startAt: null, endAt: null, byUserId: 老板 } });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => prisma.$disconnect());

describe("创建人成交", () => {
  it("返岗后只算返岗当天起的和离职前已成交的；其余进离职前那一行，合计不变", async () => {
    await 项(甲, 50, 10, 1); // 返岗后新建
    await 项(甲, 100, 5, 2); // 返岗当天建
    await 项(甲, 150, 10, 4); // 离职期间建、返岗后成交
    await 项(甲, 220, 10, 8); // 返岗前建、返岗后成交
    await 项(甲, 220, 150, 16); // 返岗前建、离职期间成交
    await 项(甲, 380, 320, 32); // 第一段里成交
    await 项(甲, 220, null); // 没成交
    await 项(乙, 30, 20, 64); // 停用着
    await 项(丙, 500, 20, 128); // 入职日空
    await 项(老板, 500, 20, 256); // 没离职过
    await 项(甲, 40, 20, 512, { result: "丢单", phase: "商机" });
    const t = 算创成表(await 读(), "全部", 只());
    const 行 = Object.fromEntries(t.行.map((r) => [r.名, [r.线索, r.单, r.钱?.[0]?.合计 ?? 0]]));
    expect(行).toEqual({ 甲: [4, 3, 35], "乙（已停用）": [1, 1, 64], 丙: [1, 1, 128], 老板: [1, 1, 256] });
    expect([t.离前!.线索, t.离前!.单, t.离前!.钱![0].合计]).toEqual([4, 3, 28]);
    expect(t.离前!.没成交).toEqual([{ id: 甲, 名: "甲", 数: 1 }]);
    expect(t.离前!.单们.every((d) => d.creatorId === 甲 && d.名?.startsWith("项目"))).toBe(true);
    expect([t.合计.线索, t.合计.单, t.合计.钱![0].合计]).toEqual([11, 9, 511]);
    // 线索数和看板的总线索是同一批
    expect((await 读看板底数([渠道], 今))["全部"][渠道].线索).toBe(t.合计.线索);
    // 项目换了负责人，还是按创建人
    await prisma.project.updateMany({ data: { ownerId: 丙 } });
    expect(算创成表(await 读(), "全部", 只()).行).toEqual(t.行);
  });

  it("时段：线索按新建时间、成交按成交时刻；没筛到的渠道不算", async () => {
    await 项(丙, 200, 1, 5);
    await 项(丙, 3, null);
    const 底 = await 读(老板, { from: 前(5), to: 今 });
    const t = 算创成表(底, "自定义", 只());
    expect(t.行.map((r) => [r.线索, r.单])).toEqual([[1, 1]]);
    expect(算创成表(底, "全部", new Set<string>()).合计).toMatchObject({ 线索: 0, 单: 0 });
  });

  it("看不到金额的人：回包里没有金额，只剩单数", async () => {
    await 项(丙, 10, 5, 7777, { ownerId: 丙, pooledAt: 前(1) });
    const 底 = await 读(市);
    expect(Object.values(底.单).map((d) => "钱" in d)).toEqual([false]);
    const t = 算创成表(底, "全部", 只());
    expect(t.行[0]).toMatchObject({ 单: 1, 钱: null, 部分: true });
    expect(t.合计.钱).toBeNull();
    // 看得到的人照给
    expect(算创成表(await 读(), "全部", 只()).合计.钱![0].合计).toBe(7777);
  });

  it("多币种分开列，不折算", async () => {
    await 项(丙, 10, 5, 10);
    await 项(丙, 10, 5, 20, { currency: "USD" });
    const 钱 = 算创成表(await 读(), "全部", 只()).合计.钱!;
    expect(钱.map((x) => [x.币种, x.合计]).sort()).toEqual([["CNY", 10], ["USD", 20]]);
  });
});

describe("看不到的单和同事不下发", () => {
  async function 造() {
    const 销管 = await 人("sm", "销管", "sales_mgr");
    const 运营 = await 人("op", "运营", "channel_ops");
    const 市员 = await 人("mm", "市员", "channel_ops");
    await prisma.entMember.update({ where: { userId: 市员 }, data: { managerId: 市 } });
    const 丁 = await 人("d", "丁下属", "sales");
    await prisma.entMember.update({ where: { userId: 丁 }, data: { managerId: 销管 } });
    忘掉企业版范围();
    const ids = [
      await 项(丙, 10, 5, 1001, { ownerId: 丙 }),
      await 项(丙, 10, 5, 2003, { ownerId: 丙 }),
      await 项(甲, 220, 150, 3007, { ownerId: 丙 }), // 离职前那一行
      await 项(甲, 220, 160, 4013, { ownerId: 丙 }),
      await 项(乙, 30, 20, 5021, { ownerId: 丙 }), // 停用着
      await 项(乙, 30, 20, 6029, { ownerId: 丙 }),
    ];
    await 项(丙, 3, null, 1, { ownerId: 丙 });
    return { 销管, 运营, 市员, 丁, ids };
  }
  const 数们 = (底: Awaited<ReturnType<typeof 读>>) => {
    const t = 算创成表(底, "全部", 只());
    return [t.合计.线索, t.合计.单, t.合计.钱![0].合计, t.离前!.线索, t.离前!.单];
  };

  it.each(["市场管理", "渠道运营", "市场成员"])("%s：回包里没有看不到的项目、单笔金额、同事姓名，合计不变", async (角色) => {
    const { 运营, 市员, ids } = await 造();
    const 看的人 = { 市场管理: 市, 渠道运营: 运营, 市场成员: 市员 }[角色]!;
    const 底 = await 读(看的人);
    const 回包 = JSON.stringify(底);
    for (const x of [...ids, 甲, 乙, 丙, "丙", "甲", "乙"]) expect(回包).not.toContain(x);
    for (const n of [1001, 2003, 3007, 4013, 5021, 6029]) expect(回包).not.toMatch(new RegExp(`:${n}\\b`));
    expect(数们(底)).toEqual(数们(await 读()));
    const t = 算创成表(底, "全部", 只());
    expect(t.行.map((r) => [r.名, r.单])).toEqual([["其他同事", 4]]);
    expect([t.离前!.看不到, t.离前!.单们.length]).toEqual([2, 0]);
  });

  it("销售管理：项目列表里看得到的单照给，非下属的同事姓名不下发，合计不变", async () => {
    const { 销管 } = await 造();
    const 底 = await 读(销管);
    const 回包 = JSON.stringify(底);
    for (const x of [甲, 乙, 丙, "丙", "甲", "乙"]) expect(回包).not.toContain(x);
    expect(数们(底)).toEqual(数们(await 读()));
    const t = 算创成表(底, "全部", 只());
    expect(t.行.map((r) => [r.名, r.单])).toEqual([["其他同事", 4]]);
    expect(t.离前!.单们.map((d) => d.creatorId)).toEqual(["其他同事", "其他同事"]);
  });

  it("总管理看全部；上级看得到下属的名字", async () => {
    const { 销管, 丁, ids } = await 造();
    const 全 = 算创成表(await 读(), "全部", 只());
    expect(全.行.map((r) => r.名).sort()).toEqual(["丙", "乙（已停用）"]);
    expect(全.离前!.单们.map((d) => d.id).sort()).toEqual([ids[2], ids[3]].sort());
    await 项(丁, 10, 5, 7, { ownerId: 丁 });
    expect(算创成表(await 读(销管), "全部", 只()).行.map((r) => r.名)).toEqual(["丁下属", "其他同事"]);
  });

  it("有几单金额看不到的行标「部分」；上次离职不是今年的带年份", async () => {
    await 项(丙, 10, 5, 100);
    await 项(丙, 10, 5, 7777, { ownerId: 丙, pooledAt: 前(1) });
    const t = 算创成表(await 读(市), "全部", 只());
    expect(t.合计).toMatchObject({ 单: 2, 部分: true });
    const 今天 = 北京日(今);
    expect(离职日话("2000-01-01", 今天)).toBe("1 月 1 日");
    expect(离职日话(北京日(前(180)), 今天)).toBe("1999 年 12 月 23 日");
  });
});

describe("看不到的单不把金额拆到同事；教练范围外的不逐笔给", () => {
  /** 一行行金额按币种加起来 */
  const 行和 = (t: ReturnType<typeof 算创成表>) => {
    const 和: Record<string, number> = {};
    for (const r of [...t.行, ...(t.离前 ? [t.离前] : [])]) for (const y of r.钱 ?? []) 和[y.币种] = (和[y.币种] ?? 0) + y.合计;
    return 和;
  };
  const 合计钱 = (t: ReturnType<typeof 算创成表>) => Object.fromEntries((t.合计.钱 ?? []).map((y) => [y.币种, y.合计]));

  it("某格只有 1 单、某币种只有 1 单：同事行和离职前行都没有金额，只在渠道合计里", async () => {
    // 看的人是丙的上级（看得到 TA 的业绩）、但项目看不到：市场管理
    await prisma.entMember.update({ where: { userId: 丙 }, data: { managerId: 市 } });
    忘掉企业版范围();
    await 项(丙, 10, 5, 111, { ownerId: 丙 });
    await 项(甲, 220, 150, 4321, { currency: "USD" }); // 这个币种只有这一单，看不到
    await 项(甲, 220, 150, 8765); // 离职前，也看不到
    const 全 = 算创成表(await 读(), "全部", 只());
    const 底 = await 读(市);
    // 渠道那一层的合计（暗钱）原看板就给，不算露；除它以外哪里都不许有这两个数
    const 回包 = JSON.stringify(底, (k, v) => (k === "暗钱" ? undefined : v));
    for (const n of [4321, 8765]) expect(回包).not.toContain(`:${n},`);
    const t = 算创成表(底, "全部", 只());
    expect(t.行).toEqual([expect.objectContaining({ 名: "丙", 单: 1, 钱: [expect.objectContaining({ 币种: "CNY", 合计: 111 })] })]);
    expect(t.离前).toMatchObject({ 单: 2, 钱: null, 部分: true, 看不到: 2 });
    // 暗钱只到渠道这一层：不带同事、不分是否个人
    expect(底.档.全部!.合单.every((x) => !("钱" in x))).toBe(true);
    expect(底.档.全部!.暗钱!.every((x) => Object.keys(x).sort().join() === "channelId,钱")).toBe(true);
    expect(合计钱(t)).toEqual(合计钱(全));
    expect(t.合计.部分).toBeUndefined();
    expect(行和(t)).toEqual({ CNY: 111 });
  });

  it("教练名单外的单：回包里搜不到 id、项目名、单笔金额，合计和开关关着时一样", async () => {
    await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
    const 教 = await 人("co", "教练员", "coach");
    const kh = async (主: string, n: number) => (await prisma.customer.create({ data: { name: `客${n}`, phone: `1391235${1000 + n}`, salesOwnerId: 主, channelId: 渠道 } })).id;
    const 内 = await 项(丙, 10, 5, 111, { ownerId: 丙, customerId: await kh(丙, 1) });
    const 外 = await 项(甲, 220, 150, 98765, { ownerId: 甲, customerId: await kh(甲, 2) });
    const 外名 = (await prisma.project.findUniqueOrThrow({ where: { id: 外 } })).name;
    const 看 = async () => {
      invalidateSettingsCache();
      忘掉企业版范围();
      return 以谁的身份(教, () => 读(教));
    };
    const 关 = await 看();
    expect(Object.keys(关.单).sort()).toEqual([内, 外].sort());
    await prisma.setting.createMany({ data: [{ key: 教练范围开关key, value: "true" }, { key: 教练范围名单key, value: JSON.stringify({ [教]: [丙] }) }] });
    const 开 = await 看();
    expect(Object.keys(开.单)).toEqual([内]);
    const 回包 = JSON.stringify(开);
    for (const x of [外, 外名]) expect(回包).not.toContain(x);
    const a = 算创成表(关, "全部", 只()), b = 算创成表(开, "全部", 只());
    expect([b.合计.单, b.合计.钱]).toEqual([a.合计.单, a.合计.钱]);
    expect(b.行.map((r) => [r.名, r.单])).toEqual(a.行.map((r) => [r.名, r.单]));
    expect(b.离前!.单们.map((d) => d.id)).toEqual([]);
    expect([b.离前!.看不到, b.离前!.钱]).toEqual([1, null]);
  });
});
