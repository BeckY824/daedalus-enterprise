/**
 * 渠道数字「另 M 条在公海」能点（11-11）：链到公海页的渠道名单（projChannel + 同口径 phase），落地条数 = M；
 *   - P-看-03 公海只在公海页出现：不是把公海项目放进项目列表，是给公海页一个带筛选的入口
 *   - 公海页渠道名单按项目一条一行：客户不在客户公海的是项目行；客户在客户公海的按名单里它名下的项目拆行（领的仍是整位客户）
 *   - M 只数公海页看得到的：项目没填来源、跟客户来源算的，客户要露；原负责人回避看不到的不算（两边同一句 公海名单条件）
 *   - N = 0、M > 0 时数字本身直接去公海页
 * 各人（总管理、销售、市场成员）各渠道各个数：N = 项目列表总数、M = 公海页渠道名单总数
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 市场成员key } from "@/lib/biz-core/market";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 总线索只计数, 总线索只计数话, 漏斗公海链接, 漏斗链接, 名单链接, 公海名单链接, 数字链接, 名单段, 名单键们, 不点开键, type 名单键 } from "@/packs/channels/lib/channel-stats";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim"; import { 公海名单候选 } from "@/lib/biz-core/pool-list-cond";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 读看板底数 } from "@/packs/channels/lib/channel-dash-db";
import { 算看板, 看板时段, 榜链接, 自定义, type 档 } from "@/packs/channels/lib/channel-dash";
import { 统计按未收窄范围算 } from "@/lib/biz-core/coach-scope-stats";
import { 历史分析来源, 仅记录用来源, 补建批次 } from "@/lib/project-core/system-created";
import { 设待认领起点 } from "@/lib/project-core/pending-claim-start";
import { 日期段界 } from "@/lib/custom-date-range";
import { 北京时刻 } from "./helpers/beijing-date";

/** 固定时钟：从纪元起算的某一天（UTC 零点）再加几分钟；不写日历日期 */
const 第几天 = (偏: number, 分 = 0): Date => new Date((10_000 + 偏) * 86_400_000 + 分 * 60_000);

type 人 = { id: string; name: string; role: string };
let 老板: 人, 销售: 人, 销售乙: 人, 市场: 人;
let 甲渠道: string, 全公海: string;
const 键们 = (Object.keys(名单键们) as 名单键[]).filter((k) => !不点开键.includes(k));

const 设 = (谁: 人) => { mocks.user = { ...mocks.user, id: 谁.id, name: 谁.name, role: 谁.role }; };
const 统计of = (谁: 人) => { 设(谁); return 以谁的身份(谁.id, () => 读渠道统计([甲渠道, 全公海].map((id) => ({ id, createdAt: 北京时刻("2026-01-01 08:00"), endDate: null })), new Date(), 谁)); };
const spof = (链: string) => Object.fromEntries(new URL(链, "http://x").searchParams);
const 列表总数 = async (谁: 人, 链: string) => { 设(谁); return (await 以谁的身份(谁.id, () => 读项目列表(谁, spof(链), 公海超时收回))).总数; };
/** 照公海页 page.tsx 认地址栏：projChannel + phase 是渠道名单，createdFrom / createdTo 是项目创建时间 */
const 公海页 = async (谁: 人, 链: string) => {
  设(谁);
  const q = spof(链);
  expect(new URL(链, "http://x").pathname).toBe("/pool");
  return 以谁的身份(谁.id, () => 读公海页(谁, {}, 1, 100, { channelId: q.projChannel, phase: q.phase ?? "", createdFrom: q.createdFrom, createdTo: q.createdTo, onlyNew: q.onlyNew, open: q.open }));
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 建人 = async (email: string, name: string, role: string, bizRole: string): Promise<人> => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return { id, name, role };
  };
  老板 = await 建人("boss", "老板", "ADMIN", "director");
  销售 = await 建人("s1", "销售甲", "SALES", "sales");
  销售乙 = await 建人("s2", "销售乙", "SALES", "sales");
  市场 = await 建人("m1", "市场", "SALES", "channel_ops");
  await setSetting(市场成员key, [市场.id]);
  invalidateSettingsCache();
  忘掉企业版范围();
  const 主 = (await prisma.entChannelMain.create({ data: { name: "抖音" } })).id;
  甲渠道 = (await prisma.channel.create({ data: { name: "抖音|甲号", platform: "抖音", mainId: 主, channelOwnerId: 老板.id } })).id;
  全公海 = (await prisma.channel.create({ data: { name: "抖音|乙号", platform: "抖音", mainId: 主, channelOwnerId: 老板.id } })).id;

  const 客 = async (name: string, phone: string, owner: 人, channelId: string, 进客户公海 = false) => {
    const id = (await prisma.customer.create({ data: { name, phone, salesOwnerId: owner.id, channelId } })).id;
    if (进客户公海) await prisma.customerPool.create({ data: { customerId: id, userId: owner.id, reason: "手动" } });
    await 回填放回人列(prisma); // 直接塞留痕的造数，补两列（回避只认 poolPrevOwnerId，E-417 包 2）
    return id;
  };
  const 项 = async (name: string, customerId: string, owner: 人 | null, phase: string, extra: Record<string, unknown> = {}, 放回的人?: 人) => {
    const p = await prisma.project.create({ data: { name, customerId, ownerId: owner?.id ?? "", creatorId: (owner ?? 市场).id, phase, node: phase === "线索" ? "潜客培育" : phase === "商机" ? "痛点挖掘" : "生产备货", currency: "CNY", ...extra } });
    if (放回的人) await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放回的人.id, kind: "pool-release", fromOwnerId: 放回的人.id, toPhase: phase, toNode: "潜客培育" } });
    if (放回的人) await 回填放回人列(prisma);
    return p.id;
  };
  const 公 = { pooledAt: new Date() };
  const c1 = await 客("甲客户", "13900000001", 销售, 甲渠道);
  const c2 = await 客("乙客户", "13900000002", 销售乙, 甲渠道);
  // 客户在客户公海、名下两个公海项目都是甲渠道：公海页一位客户一行，渠道名单里按项目拆两行
  const c3 = await 客("公海客户", "13900000003", 销售乙, 甲渠道, true);
  const c4 = await 客("全公海客户", "13900000004", 销售乙, 全公海, true);
  const c5 = await 客("乙全公海", "13900000005", 销售乙, 全公海);
  await 项("一线索", c1, 销售, "线索");
  await 项("一商机", c1, 销售, "商机");
  // 甲渠道公海项目：客户不在客户公海（项目行），项目没填来源、跟客户来源；客户是乙的——销售甲看得到项目（公海）但客户不露 → 不算
  await 项("乙公海线索", c2, null, "线索", 公, 销售乙);
  // 项目自己选了甲渠道：谁都算
  await 项("乙公海自选", c2, null, "线索", { ...公, channelId: 甲渠道 }, 老板);
  // 销售甲放回的：原负责人回避，销售甲公海页看不到，M 也不算
  await 项("甲放回的", c1, null, "商机", 公, 销售);
  await 项("公海客户一", c3, null, "线索", 公);
  await 项("公海客户二", c3, null, "商机", 公);
  // 有结局：线索流失按结局归线索
  await 项("公海客户流失", c3, null, "线索", { ...公, result: "线索流失" });
  // 全公海渠道：项目列表里一条都没有
  await 项("全公海一", c4, null, "线索", 公);
  await 项("全公海二", c5, null, "商机", { ...公, channelId: 全公海 }, 销售乙);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("渠道「另 M 条在公海」点到公海页，落地条数 = M", () => {
  it("每个人、每个渠道、每个数：N = 项目列表总数，M = 公海页渠道名单总数；差额 = 公海 + 只能数到", async () => {
    for (const 谁 of [老板, 销售, 销售乙, 市场]) {
      const 统 = await 统计of(谁);
      for (const ch of [甲渠道, 全公海]) {
        for (const 键 of 键们) {
          const 名 = `${谁.name} ${ch === 甲渠道 ? "甲" : "全公海"} ${键}`;
          const 名单 = 统[ch].名单![键];
          expect(名单.列表, 名).toBe(await 列表总数(谁, 名单链接(ch, 键)));
          expect(名单.公海, 名).toBe((await 公海页(谁, 公海名单链接(ch, 键))).总数);
          expect(名单.列表 + 名单.公海, 名).toBeLessThanOrEqual(统[ch][键]);
        }
      }
    }
  });

  it("老板：甲渠道线索 = 一线索 + 三条公海（拆行的客户两行、自选、跟客户来源；线索流失已结束不算，审核 11-18 P1-3）；公海页行名、拆出的 id 不撞", async () => {
    const 统 = await 统计of(老板);
    expect(统[甲渠道].名单!.关联线索).toEqual({ 列表: 1, 公海: 3 });
    const d = await 公海页(老板, 公海名单链接(甲渠道, "关联线索"));
    expect(d.行.map((r) => r.项目名).sort()).toEqual(["乙公海线索", "乙公海自选", "公海客户一"].sort());
    expect(new Set(d.行.map((r) => r.id)).size).toBe(3);
    // 拆出来的客户行：领取仍按客户
    expect(d.行.filter((r) => r.种 === "客户").every((r) => r.customerId === d.行.find((x) => x.项目名 === "公海客户一")!.customerId)).toBe(true);
    // 整个公海页不带名单时客户只一行
    设(老板);
    const 全 = await 以谁的身份(老板.id, () => 读公海页(老板, {}, 1, 100));
    expect(全.行.filter((r) => r.客户名 === "公海客户")).toHaveLength(1);
  });

  it("销售甲：跟客户来源、客户不露的不算；自己放回的回避，不算；两边一致", async () => {
    const 统 = await 统计of(销售);
    const 线索 = (await 公海页(销售, 公海名单链接(甲渠道, "关联线索"))).行.map((r) => r.项目名).sort();
    expect(线索).toEqual(["乙公海自选", "公海客户一"].sort());
    expect(统[甲渠道].名单!.关联线索.公海).toBe(2);
    expect((await 公海页(销售, 公海名单链接(甲渠道, "关联商机"))).行.map((r) => r.项目名)).toEqual(["公海客户二"]);
    // 老板商机里有「甲放回的」，销售甲没有
    expect((await 公海页(老板, 公海名单链接(甲渠道, "关联商机"))).行.map((r) => r.项目名).sort()).toEqual(["公海客户二", "甲放回的"].sort());
  });

  it("全在公海的渠道：N = 0、M > 0，数字直接链到公海页；落地条数 = 渠道数字", async () => {
    for (const 谁 of [老板, 销售乙, 市场]) {
      const 统 = await 统计of(谁);
      const 名单 = 统[全公海].名单!.关联项目;
      expect(名单.列表, 谁.name).toBe(0);
      expect(数字链接(全公海, "关联项目", 名单)).toBe(名单.公海 > 0 ? 公海名单链接(全公海, "关联项目") : 名单链接(全公海, "关联项目"));
      if (谁 === 老板) {
        expect(名单).toEqual({ 列表: 0, 公海: 2 });
        expect(统[全公海].关联项目).toBe(2);
        expect((await 公海页(谁, 数字链接(全公海, "关联项目", 名单))).总数).toBe(2);
      }
    }
    // 项目列表里有的：数字照旧去项目列表
    expect(数字链接(甲渠道, "关联线索", { 列表: 1, 公海: 4 })).toBe(名单链接(甲渠道, "关联线索"));
  });

  it("市场视角：项目列表只列市场圈的，公海名单照公海页能看到的算，各自落地条数对得上", async () => {
    const 统 = await 统计of(市场);
    for (const 键 of 键们) {
      expect(统[甲渠道].名单![键].公海).toBe((await 公海页(市场, 公海名单链接(甲渠道, 键))).总数);
      expect(统[甲渠道].名单![键].列表).toBe(await 列表总数(市场, 名单链接(甲渠道, 键)));
    }
  });

  it("公海按业务线开着：限线的人 M 不数别线，等于公海页总数；没设线、系统管理员、开关关着不变", async () => {
    const 渠 = async (name: string) => (await prisma.channel.create({ data: { name, platform: "抖音", channelOwnerId: 老板.id } })).id;
    const [客户公海, 项目公海] = [await 渠("抖音|丙号"), await 渠("抖音|丁号")];
    const 建管 = async (email: string, line: string | null): Promise<人> => {
      const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole: "sales_mgr", line } });
      return { id, name: email, role: "SALES" };
    };
    const 内管 = await 建管("nei", "内贸"), 无线管 = await 建管("wu", null);
    let 号 = 0;
    const 建 = async (name: string, channelId: string, 客户线: string, 客户进公海: boolean, 项目线: string | null) => {
      const c = (await prisma.customer.create({ data: { name: `${name}客户`, phone: `1370000000${++号}`, salesOwnerId: 销售乙.id, bizLine: 客户线, channelId } })).id;
      if (客户进公海) await prisma.customerPool.create({ data: { customerId: c } });
      return (await prisma.project.create({ data: { name, customerId: c, ownerId: "", creatorId: 市场.id, phase: "线索", node: "潜客培育", currency: "CNY", pooledAt: 第几天(0), channelId, bizLine: 项目线 } })).id;
    };
    // 客户在公海：按客户的线判（项目自己选了来源也一样）
    await 建("本线", 客户公海, "内贸", true, null);
    await 建("别线", 客户公海, "外贸", true, null);
    // 客户不在公海：按项目判（客户的线故意写反），说不清线的、自己是已同意组员的照数；邀请还没同意的不算
    await 建("项目本线", 项目公海, "外贸", false, "内贸");
    await 建("项目别线", 项目公海, "内贸", false, "外贸");
    await 建("项目说不清", 项目公海, "外贸", false, null);
    for (const [名, inviteStatus] of [["项目别线组员", "JOINED"], ["项目别线待同意", "PENDING"]]) await prisma.projectMember.create({ data: { projectId: await 建(名, 项目公海, "外贸", false, "外贸"), userId: 内管.id, inviteStatus } });
    const 数 = async (谁: 人, ch: string) => {
      设(谁);
      const M = (await 以谁的身份(谁.id, () => 读渠道统计([{ id: ch, createdAt: 第几天(0), endDate: null }], 第几天(200), 谁)))[ch].名单!.关联项目.公海;
      return { M, 页: (await 公海页(谁, 公海名单链接(ch, "关联项目"))).总数 };
    };
    const 开关 = async (on: boolean) => { await setSetting("enterprise.pool_by_line.on", on); invalidateSettingsCache(); 忘掉企业版范围(); };
    await 开关(true);
    expect.soft(await 数(内管, 客户公海)).toEqual({ M: 1, 页: 1 });
    expect.soft(await 数(内管, 项目公海)).toEqual({ M: 3, 页: 3 });
    for (const 谁 of [无线管, 老板]) {
      expect(await 数(谁, 客户公海), 谁.name).toEqual({ M: 2, 页: 2 });
      expect(await 数(谁, 项目公海), 谁.name).toEqual({ M: 5, 页: 5 });
    }
    await 开关(false);
    expect(await 数(内管, 客户公海)).toEqual({ M: 2, 页: 2 });
    expect(await 数(内管, 项目公海)).toEqual({ M: 5, 页: 5 });
  });

  it("公海按业务线开着：数据页「公海里还有 N 个」= 点进去 /pool?open=1 的总数；没设线、系统管理员、开关关着不变", async () => {
    const 建人 = async (email: string, bizRole: string, line: string | null): Promise<人> => {
      const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole, line } });
      return { id, name: email, role: "SALES" };
    };
    const 内管 = await 建人("nei", "sales_mgr", "内贸"), 外管 = await 建人("wai", "sales_mgr", "外贸"), 无线管 = await 建人("wu", "sales_mgr", null);
    let 号 = 0;
    const 建 = async (name: string, 客户线: string, 客户进公海: boolean, 项目线: string | null, 另: Record<string, unknown> = {}) => {
      const c = (await prisma.customer.create({ data: { name: `${name}客户`, phone: `1370000100${++号}`, salesOwnerId: 销售乙.id, bizLine: 客户线, channelId: 全公海 } })).id;
      if (客户进公海) await prisma.customerPool.create({ data: { customerId: c } });
      return (await prisma.project.create({ data: { name, customerId: c, ownerId: "", creatorId: 市场.id, phase: "线索", node: "潜客培育", currency: "CNY", pooledAt: 第几天(0), channelId: 全公海, bizLine: 项目线, ...另 } })).id;
    };
    const 开关 = async (on: boolean) => { await setSetting("enterprise.pool_by_line.on", on); invalidateSettingsCache(); 忘掉企业版范围(); };
    const 数 = async (谁: 人) => {
      设(谁);
      return { N: (await 以谁的身份(谁.id, () => 统计按未收窄范围算(() => 项目现在("CNY", undefined, null, 谁)))).公海, 页: (await 公海页(谁, "/pool?open=1")).总数 };
    };
    await 开关(true);
    const 底 = { 内: await 数(内管), 外: await 数(外管), 无: (await 数(无线管)).N, 板: (await 数(老板)).N };
    await 建("本线", "内贸", true, null);
    await 建("别线", "外贸", true, null);
    await 建("别线已结束", "外贸", true, null, { result: "线索流失" });
    await 建("项目本线", "外贸", false, "内贸");
    await 建("项目别线", "内贸", false, "外贸");
    await prisma.projectMember.create({ data: { projectId: await 建("项目别线组员", "外贸", false, "外贸"), userId: 内管.id, inviteStatus: "JOINED" } });
    // 新加 5 个没结局的：内贸看 本线 / 项目本线 / 自己是组员的；外贸看 别线 / 项目别线 / 项目别线组员
    const 内 = await 数(内管), 外 = await 数(外管);
    expect.soft(内.页 - 底.内.页).toBe(3);
    expect.soft(外.页 - 底.外.页).toBe(3);
    expect.soft(内.N, "内贸 N = 落地页总数").toBe(内.页);
    expect.soft(外.N, "外贸 N = 落地页总数").toBe(外.页);
    const 开着 = { 无: (await 数(无线管)).N, 板: (await 数(老板)).N };
    expect(开着).toEqual({ 无: 底.无 + 5, 板: 底.板 + 5 });
    // 只看某人时公海照旧不数
    expect((await 以谁的身份(内管.id, () => 项目现在("CNY", 销售乙.id, null, 内管))).公海).toBe(0);
    await 开关(false);
    expect({ 无: (await 数(无线管)).N, 板: (await 数(老板)).N }).toEqual(开着);
    expect((await 数(内管)).N).toBe(开着.板);
  });

  it("名单段、公海名单链接", () => {
    expect(公海名单链接("c1", "关联线索")).toBe("/pool?projChannel=c1&phase=%E7%BA%BF%E7%B4%A2&open=1");
    expect(公海名单链接("c1", "关联项目")).toBe("/pool?projChannel=c1");
    expect(名单段(5, { 列表: 2, 公海: 1 })).toEqual({ 列表: 2, 公海: 1, 其余: 2 });
    expect(名单段(3, { 列表: 3, 公海: 0 })).toBeNull();
    expect(名单段(3, { 列表: 0, 公海: 9 })).toEqual({ 列表: 0, 公海: 3, 其余: 0 });
  });

  it("总线索 N+M 凑不满：差额 X 只计数、两边都不列；凑得满（系统管理员）不出这句；整条去公海页（列表 0）也带", () => {
    // 渠道运营：总 10，列表 4 + 公海 3，名单=null 的渠道 3 条两边都不列
    expect(总线索只计数(10, 4, 3)).toBe(3);
    expect(总线索只计数话(3)).toBe("另 3 条只计数、两边都不列（不在你的项目列表里，公海页也不给你看）");
    // 列表 0、全去公海页那条：差额照样算
    expect(总线索只计数(10, 0, 6)).toBe(4);
    expect(总线索只计数话(4)).toContain("另 4 条只计数");
    // 系统管理员：N + M = 总，不出
    expect(总线索只计数(10, 6, 4)).toBe(0);
    expect(总线索只计数话(0)).toBeNull();
    expect(总线索只计数话(总线索只计数(10, 7, 4))).toBeNull();
  });

  it("公海页渠道名单：projChannel 给了但全没通过格式 = 匹配 0 条，不丢掉条件", () => {
    const 空 = 公海名单候选({ channelId: "a b!,;;" });
    expect(JSON.stringify(空)).toContain('"id":{"in":[]}');
    expect(公海名单候选({ channelId: "" })).toBeNull();
    expect(JSON.stringify(公海名单候选({ channelId: "c1" }))).toContain("c1");
  });
});

/**
 * 渠道看板 TOP5（11-11）：线索 = 这段时间新建的项目（按创建时间、含公海、不分阶段）；每行的数点进去带「渠道 + 同一段创建时间（北京日）」，
 * 拆成项目列表 N 条、公海页 M 条，N + M（+ 只能数到的）= 看板的数，落地条数各自对得上。
 * 时间：8 月一段，北京 8-01 凌晨建的算进来（UTC 还是 7-31），北京 9-01 凌晨建的不算（UTC 还是 8-31）
 */
describe("渠道看板 TOP5：数字点进去 = 项目列表 N + 公海页 M", () => {
  const 八月 = { from: "2026-08-01", to: "2026-08-31" };
  const 今 = 北京时刻("2026-08-31 20:00");
  const 设时间 = async () => {
    await prisma.project.updateMany({ data: { createdAt: 北京时刻("2026-08-15 11:00") } });
    await prisma.project.updateMany({ where: { name: "一商机" }, data: { createdAt: 北京时刻("2026-08-01 01:00") } });
    await prisma.project.updateMany({ where: { name: "公海客户二" }, data: { createdAt: 北京时刻("2026-09-01 00:30") } });
    await prisma.project.updateMany({ where: { name: "全公海一" }, data: { createdAt: 北京时刻("2026-06-01 11:00") } });
  };
  const 榜of = async (谁: 人, 期: 档) => {
    设(谁);
    const 底 = await 以谁的身份(谁.id, () => 读看板底数([甲渠道, 全公海], 今, 期 === 自定义 ? 日期段界(八月) : null, 谁));
    const 渠道们 = [甲渠道, 全公海].map((id) => ({ id, name: id, attr: null, channelOwnerName: "老板" }));
    return 算看板(渠道们, 期 === 自定义 ? 底.自定义! : 底[期], false);
  };

  it("各人 × 本月 / 自定义 / 全部：每行 N = 项目列表总数，M = 公海页总数，N + M ≤ 看板数；老板正好相等", async () => {
    await 设时间();
    for (const 谁 of [老板, 销售, 销售乙, 市场]) {
      for (const 期 of ["本月", 自定义, "全部"] as 档[]) {
        const k = await 榜of(谁, 期);
        const 时段 = 看板时段(期, 今, 八月);
        for (const x of k.榜) {
          const 名 = `${谁.name} ${期} ${x.id === 甲渠道 ? "甲" : "全公海"}`;
          expect(x.名单, 名).toBeDefined();
          expect(x.名单!.列表, 名).toBe(await 列表总数(谁, 榜链接(x.id, 时段, "列表")));
          expect(x.名单!.公海, 名).toBe((await 公海页(谁, 榜链接(x.id, 时段, "公海"))).总数);
          expect(x.名单!.列表 + x.名单!.公海, 名).toBeLessThanOrEqual(x.线索);
          if (谁 === 老板) expect(x.名单!.列表 + x.名单!.公海, 名).toBe(x.线索);
        }
        // 卡片上的「含公海 M 条」= 各行 M 加起来
        expect(k.公海!.线索).toBe(k.榜.reduce((s, x) => s + x.名单!.公海, 0));
      }
    }
  });

  it("有补建项目时：榜上的数 = 跳转名单条数（列表、公海页都带 onlyNew=1，补建的不算）", async () => {
    await 设时间();
    const 客甲 = (await prisma.customer.findFirstOrThrow({ where: { name: "甲客户" } })).id;
    const 补 = (await prisma.project.create({ data: { name: "补建线索", customerId: 客甲, ownerId: 销售.id, creatorId: "system", importBatch: 补建批次, phase: "线索", node: "潜客培育", currency: "CNY" } })).id;
    await prisma.project.update({ where: { id: 补 }, data: { createdAt: (await prisma.project.findFirstOrThrow({ where: { name: "一线索" } })).createdAt } });
    const 时段 = 看板时段(自定义, 今, 八月)!;
    expect(榜链接(甲渠道, 时段, "列表")).toContain("onlyNew=1");
    expect(榜链接(甲渠道, 时段, "公海")).toContain("onlyNew=1");
    expect(榜链接(甲渠道, null, "列表")).not.toContain("onlyNew");
    const k = await 榜of(老板, 自定义);
    const 甲 = k.榜.find((x) => x.id === 甲渠道)!;
    expect(甲.名单!.列表).toBe(await 列表总数(老板, 榜链接(甲渠道, 时段, "列表")));
    expect(甲.名单!.公海).toBe((await 公海页(老板, 榜链接(甲渠道, 时段, "公海"))).总数);
    expect((await 列表总数(老板, `/projects?channelId=${甲渠道}&stat=1&createdFrom=${八月.from}&createdTo=${八月.to}`))).toBe(甲.名单!.列表 + 1);
  });

  it("老板 8 月：甲渠道 = 两条在列表（含北京 8-01 凌晨建的）+ 五条公海（不分阶段；北京 9-01 建的那条不算）；全公海只剩一条、直接去公海页", async () => {
    await 设时间();
    const k = await 榜of(老板, 自定义);
    const 甲 = k.榜.find((x) => x.id === 甲渠道)!;
    expect(甲.线索).toBe(7);
    expect(甲.名单).toEqual({ 列表: 2, 公海: 5 });
    const 时段 = 看板时段(自定义, 今, 八月)!;
    expect(时段).toEqual({ createdFrom: "2026-08-01", createdTo: "2026-08-31" });
    expect((await 公海页(老板, 榜链接(甲渠道, 时段, "公海"))).行.map((r) => r.项目名).sort()).toEqual(["乙公海线索", "乙公海自选", "公海客户一", "公海客户流失", "甲放回的"].sort());
    const 全 = k.榜.find((x) => x.id === 全公海)!;
    expect(全).toMatchObject({ 线索: 1, 名单: { 列表: 0, 公海: 1 } });
    // 全部：不带时间段
    expect(榜链接(全公海, 看板时段("全部", 今), "公海")).toBe(`/pool?projChannel=${全公海}`);
    // 本月：从北京 8-01 起、不写止（看板这档也没有上限）
    expect(看板时段("本月", 今)).toEqual({ createdFrom: "2026-08-01" });
    expect(榜链接(甲渠道, 看板时段("本月", 今), "列表")).toBe(`/projects?channelId=${甲渠道}&stat=1&createdFrom=${八月.from}&onlyNew=1`);
  });

  it("公海页只按创建时间筛（不带渠道）：按项目一条一行，范围外的不列", async () => {
    await 设时间();
    设(老板);
    const d = await 以谁的身份(老板.id, () => 读公海页(老板, {}, 1, 100, { createdFrom: "2026-08-01", createdTo: "2026-08-31" }));
    const 名 = d.行.map((r) => r.项目名).sort();
    expect(名).not.toContain("公海客户二");
    expect(名).not.toContain("全公海一");
    expect(名).toContain("全公海二");
    expect(new Set(d.行.map((r) => r.id)).size).toBe(d.行.length);
  });

  // 3703 实操 5-1：漏斗总线索含公海，点进去的项目列表只有非公海的 → 拆成「列表 N + 另 M 在公海」，两个落点各自对得上，渠道运营 / 系统管理员各一
  it("漏斗总线索：项目列表 N + 公海页 M（同一批渠道、同一段时间）= 总线索；渠道运营看不到的公海行不会因此多出来", async () => {
    await 设时间();
    const 渠道ids = [甲渠道, 全公海];
    for (const 谁 of [老板, 市场]) {
      for (const 期 of ["全部", 自定义] as 档[]) {
        const k = await 榜of(谁, 期);
        const 时段 = 看板时段(期, 今, 八月);
        const 列 = 漏斗链接(渠道ids, "", 时段)!;
        const 公 = 漏斗公海链接(渠道ids, 时段)!;
        const 名 = `${谁.name} ${期}`;
        const n = await 列表总数(谁, 列);
        const q = spof(公);
        设(谁);
        const m = (await 以谁的身份(谁.id, () => 读公海页(谁, {}, 1, 100, { channelId: q.projChannel, createdFrom: q.createdFrom, createdTo: q.createdTo, onlyNew: q.onlyNew }))).总数;
        expect(new URL(公, "http://x").pathname, 名).toBe("/pool");
        // 看板上拆开写的两个数 = 两个落点的条数
        expect(k.榜.reduce((a, x) => a + x.名单!.列表, 0), 名).toBe(n);
        expect(k.公海!.线索, 名).toBe(m);
        expect(n + m, 名).toBeLessThanOrEqual(k.线索);
        if (谁 === 老板) { expect(n + m, 名).toBe(k.线索); expect(m, 名).toBeGreaterThan(0); }
        // 公海页逐渠道加起来 = 一次带一批
        let 逐个 = 0;
        for (const ch of 渠道ids) { const r = spof(漏斗公海链接([ch], 时段)!); 逐个 += (await 以谁的身份(谁.id, () => 读公海页(谁, {}, 1, 100, { channelId: r.projChannel, createdFrom: r.createdFrom, createdTo: r.createdTo, onlyNew: r.onlyNew }))).总数; }
        expect(m, 名).toBe(逐个);
      }
    }
    // 单渠道全在公海：列表 0 条，公海页 = 总线索
    const 全 = (await 榜of(老板, "全部")).榜.find((x) => x.id === 全公海)!;
    expect(全.名单!.列表).toBe(0);
    expect(全.名单!.公海).toBe(全.线索);
  });

  // 3704 实操：漏斗「列表 N」点进项目列表条数 ≠ N——渠道页统计不数的两类（不进统计：历史分析 / 仅记录用；还在走的待认领）项目列表照列；链接带 stat=1 后两边一个口径。系统管理员（老板）、渠道运营（市场）各一
  it("漏斗列表 N = 跳转项目列表条数：造历史分析 / 仅记录用 / 待认领三类差额行，N 不变、列表不多", async () => {
    await 设时间();
    设待认领起点({ 补建: new Date(0) });
    try {
      const 渠道ids = [甲渠道, 全公海];
      const c = (await prisma.customer.findFirst({ where: { name: "甲客户" } }))!.id;
      const 前 = new Map<string, number>();
      for (const 谁 of [老板, 市场]) 前.set(谁.name, await 列表总数(谁, 漏斗链接(渠道ids, "", null)!));
      const 造 = (name: string, extra: Record<string, unknown>) => prisma.project.create({ data: { name, customerId: c, ownerId: 销售.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", currency: "CNY", createdAt: new Date(86400000 * 400), ...extra } });
      await 造("差额历史分析", { source: 历史分析来源 });
      await 造("差额仅记录用", { source: 仅记录用来源 });
      await 造("差额待认领", { importBatch: 补建批次 });
      for (const 谁 of [老板, 市场]) {
        const k = await 榜of(谁, "全部");
        const n = k.榜.reduce((a, x) => a + (x.名单?.列表 ?? 0), 0);
        const 链 = 漏斗链接(渠道ids, "", null)!;
        const 名 = 谁.name;
        expect(await 列表总数(谁, 链), 名).toBe(n);
        expect(n, 名).toBe(前.get(谁.name));
        // 没带 stat 的老链接会多出这三条（证明用例造到了差额）
        const 老链 = 链.replace("&stat=1", "").replace("stat=1&", "");
        expect(老链).not.toContain("stat=1");
        if (谁 === 老板) expect(await 列表总数(谁, 老链), 名).toBe(n + 3);
        else expect(await 列表总数(谁, 老链), 名).toBeGreaterThanOrEqual(n);
      }
    } finally {
      设待认领起点({ 补建: null });
    }
  });

  it("漏斗公海链接：多个渠道逗号分隔带同一段时间；没渠道 / 超上限不给", () => {
    expect(漏斗公海链接(["a", "b"])).toBe("/pool?projChannel=a%2Cb");
    expect(漏斗公海链接(["a"], { createdFrom: "d1", createdTo: "d2" })).toContain("createdFrom=d1");
    expect(漏斗公海链接([])).toBeNull();
    expect(漏斗公海链接(Array.from({ length: 151 }, (_, i) => `c${i}`))).toBeNull();
  });
});
