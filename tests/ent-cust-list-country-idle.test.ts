/**
 * 客户列表员工反馈第 1 批（11-16）：
 *   1C 企业版国家筛选按客户地址里的国家（Customer.addrCountry，列表「国家」一列那一格）；下拉只给看得到的客户里真有的。
 *   1I「超过 N 天没跟进」筛选（从没跟进过的按建档时间算）+ 按最近跟进排（正序 = 最久没跟进的在前，从没跟进过的最前）。
 * 只收窄这个人本来看得到的（按组织看的销售看不到同事的客户），公海里的照旧不进「客户」页签（P-看-03）。
 * 打开页面的量法同 tests/ent-customer-list-queries.test.ts：CustomersView 换成空的，拿它收到的 props 看
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  在请求: false,
}));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: () => undefined };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomersPage from "@/app/(app)/customers/page";
import { 读公海页, 公海客户行匹配数 } from "@/lib/enterprise/unified-pool-db";
import { 久未跟进条件, 久未跟进天数 } from "@/app/(app)/customers/query";
import { dayjs } from "@/lib/utils";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId: string | null = null): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
type 视图参数 = { rows: { id: string; name: string; addrCountry: string | null }[]; total: number; filters: Record<string, string>; 国家们: string[] };

async function 打开(sp: Record<string, string>, 谁: 人): Promise<视图参数> {
  mocks.user = { ...谁 };
  mocks.在请求 = true;
  try {
    const el = await 以谁的身份(谁.id, () => (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve(sp) } as never));
    return (el as { props: 视图参数 }).props;
  } finally { mocks.在请求 = false; }
}
const 名们 = (p: 视图参数) => p.rows.map((r) => r.name).sort();

let 甲: 人, 乙: 人;
let 号 = 0;
const 客户 = (name: string, salesOwnerId: string, data: Record<string, unknown> = {}) =>
  prisma.customer.create({ data: { name, salesOwnerId, phone: `1390000${String(++号).padStart(4, "0")}`, ...data } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  甲 = await 造人("jia", "sales");
  乙 = await 造人("yi", "sales");
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("1C 企业版国家筛选", () => {
  beforeEach(async () => {
    await 客户("阿联酋甲一", 甲.id, { addrCountry: "阿联酋" });
    await 客户("阿联酋甲二", 甲.id, { addrCountry: "阿联酋" });
    await 客户("越南甲", 甲.id, { addrCountry: "越南" });
    await 客户("没填国家甲", 甲.id);
    // 外贸档案里写着阿联酋、客户地址没填：企业版不按档案的国家筛
    const 档案 = await 客户("只有档案国家甲", 甲.id);
    await prisma.customerExtra.create({ data: { customerId: 档案.id, country: "阿联酋" } });
    // 同事的、公海里的：甲本来就看不到 / 不在客户页签，筛了国家也不该冒出来
    await 客户("阿联酋乙", 乙.id, { addrCountry: "阿联酋" });
    const 公海 = await 客户("阿联酋公海", 甲.id, { addrCountry: "阿联酋" });
    await prisma.customerPool.create({ data: { customerId: 公海.id } });
    // 乙才有的国家：甲的下拉里不给
    await 客户("沙特乙", 乙.id, { addrCountry: "沙特" });
    // 只有公海里的客户才有的国家：甲在「客户」页签里筛不出任何人，下拉里也不给（公海人人看得到，但不进客户页签）
    const 公海巴西 = await 客户("巴西公海", 甲.id, { addrCountry: "巴西" });
    await prisma.customerPool.create({ data: { customerId: 公海巴西.id } });
    const 别人公海 = await 客户("智利公海", 乙.id, { addrCountry: "智利" });
    await prisma.customerPool.create({ data: { customerId: 别人公海.id } });
  });

  it("按客户地址里的国家筛：只出甲自己负责、不在公海的；外贸档案的国家不算", async () => {
    const p = await 打开({ country: "阿联酋" }, 甲);
    expect(名们(p)).toEqual(["阿联酋甲一", "阿联酋甲二"]);
    expect(p.total).toBe(2);
    expect(p.filters.country).toBe("阿联酋");
  });

  it("不筛国家时范围不变：甲看到自己负责、不在公海的 5 位（含没填国家的）", async () => {
    const p = await 打开({}, 甲);
    expect(名们(p)).toEqual(["只有档案国家甲", "没填国家甲", "越南甲", "阿联酋甲一", "阿联酋甲二"].sort());
  });

  it("带关键词（关键词快路）也按国家筛", async () => {
    const p = await 打开({ keyword: "甲", country: "越南" }, 甲);
    expect(名们(p)).toEqual(["越南甲"]);
  });

  it("国家下拉 = 甲看得到的客户里真有的国家（同事才有的不给）", async () => {
    const p = await 打开({}, 甲);
    expect(p.国家们).toContain("阿联酋");
    expect(p.国家们).toContain("越南");
    expect(p.国家们).not.toContain("沙特");
  });

  it("国家下拉和客户页签同一个范围：只在公海里出现的国家不给（选了是 0 条）", async () => {
    const p = await 打开({}, 甲);
    expect(p.国家们).toEqual(["越南", "阿联酋"].sort());
    expect((await 打开({ country: "巴西" }, 甲)).total).toBe(0);
  });
});

describe("1I 超过 N 天没跟进 + 按最近跟进排", () => {
  /** 今天北京 0 点往前 d 天，再挪 分 分钟 */
  const 前 = (d: number, 分 = 0) => dayjs().startOf("day").subtract(d, "day").add(分, "minute").toDate();
  beforeEach(async () => {
    await 客户("90天前跟进", 甲.id, { lastFollowAt: 前(90, 600), createdAt: 前(400) });
    await 客户("31天前跟进", 甲.id, { lastFollowAt: 前(31, 600), createdAt: 前(400) });
    // 边界：N = 30 时「30 天前那天」跟进过的不算超过 30 天；前一天深夜的算
    await 客户("正好30天前跟进", 甲.id, { lastFollowAt: 前(30, 1), createdAt: 前(400) });
    await 客户("30天前前一刻跟进", 甲.id, { lastFollowAt: 前(30, -1), createdAt: 前(400) });
    await 客户("昨天跟进", 甲.id, { lastFollowAt: 前(1, 600), createdAt: 前(400) });
    // 从没跟进过：按建档时间算
    await 客户("从没跟进老客户", 甲.id, { createdAt: 前(40) });
    await 客户("从没跟进更老客户", 甲.id, { createdAt: 前(200) });
    await 客户("从没跟进新客户", 甲.id, { createdAt: 前(2) });
    // 同事的、公海里的：再久没跟进也不进甲的客户页签
    await 客户("同事的久未跟进", 乙.id, { lastFollowAt: 前(300), createdAt: 前(400) });
    const 公海 = await 客户("公海久未跟进", 甲.id, { lastFollowAt: 前(300), createdAt: 前(400) });
    await prisma.customerPool.create({ data: { customerId: 公海.id } });
  });

  it("天数只认 1–3650 的整数；口径：早于今天往前 N 天的 0 点，从没跟进过的按建档时间", () => {
    expect(["1", "30", "3650"].map(久未跟进天数)).toEqual([1, 30, 3650]);
    expect(["", "0", "-3", "1.5", "abc", "3651", "99999", undefined].map((x) => 久未跟进天数(x))).toEqual(Array(8).fill(null));
    const 今 = new Date("2026-11-16T15:00:00+08:00");
    expect(久未跟进条件("30", 今)).toEqual({ OR: [{ lastFollowAt: { lt: new Date("2026-10-17T00:00:00+08:00") } }, { lastFollowAt: null, createdAt: { lt: new Date("2026-10-17T00:00:00+08:00") } }] });
    expect(久未跟进条件("x", 今)).toBeNull();
  });

  it("超过 30 天没跟进：只出甲自己负责、不在公海、30 天前那天之前跟进的和建档早于那天还没跟进过的", async () => {
    const p = await 打开({ idleDays: "30" }, 甲);
    expect(名们(p)).toEqual(["90天前跟进", "31天前跟进", "30天前前一刻跟进", "从没跟进老客户", "从没跟进更老客户"].sort());
    expect(p.total).toBe(5);
    expect(p.filters.idleDays).toBe("30");
  });

  it("带关键词（关键词快路）也按天数筛；认不得的天数当没筛（范围不变）", async () => {
    expect(名们(await 打开({ keyword: "跟进", idleDays: "60" }, 甲))).toEqual(["90天前跟进", "从没跟进更老客户"].sort());
    for (const idleDays of ["0", "abc", "99999"]) expect((await 打开({ idleDays }, 甲)).total, idleDays).toBe(8);
  });

  it("按最近跟进正序：从没跟进过的最前（建档早的在前），再从最久没跟进的往近排；倒序反过来", async () => {
    const 正 = (await 打开({ sort: "follow-asc" }, 甲)).rows.map((r) => r.name);
    expect(正).toEqual(["从没跟进更老客户", "从没跟进老客户", "从没跟进新客户", "90天前跟进", "31天前跟进", "30天前前一刻跟进", "正好30天前跟进", "昨天跟进"]);
    const 倒 = (await 打开({ sort: "follow-desc" }, 甲)).rows.map((r) => r.name);
    expect(倒).toEqual(["昨天跟进", "正好30天前跟进", "30天前前一刻跟进", "31天前跟进", "90天前跟进", "从没跟进新客户", "从没跟进老客户", "从没跟进更老客户"]);
  });

  it("筛选 + 正序一起用：只排筛出来的那些，从没跟进过的在前", async () => {
    const 一 = (await 打开({ idleDays: "30", sort: "follow-asc", pageSize: "10" }, 甲)).rows.map((r) => r.name);
    expect(一).toEqual(["从没跟进更老客户", "从没跟进老客户", "90天前跟进", "31天前跟进", "30天前前一刻跟进"]);
  });
});

describe("F-049 审查：「公海里有 N 位匹配 ›」不带客户来源", () => {
  it("项目模式点过去是 /pool、只带关键词：N 不按「客户来源」（未填 / 触点 / 渠道）筛，和点过去看到的一致", async () => {
    const 渠 = await prisma.channel.create({ data: { name: "F049 渠道", channelOwnerId: 乙.id } });
    const 海 = await 客户("F049公海客户", 乙.id, { touchpoint: "公司资源" });
    await prisma.customerPool.create({ data: { customerId: 海.id, reason: "手动" } });
    const 匹配 = async (sp: Record<string, string>) => ((await 打开(sp, 甲)) as unknown as { total: number; 公海里匹配: number });
    const 只带词 = await 匹配({ keyword: "F049" });
    expect([只带词.total, 只带词.公海里匹配]).toEqual([0, 1]);
    for (const channelId of ["未填", "触点:客户介绍", 渠.id, "触点:公司资源"]) {
      expect((await 匹配({ keyword: "F049", channelId })).公海里匹配, channelId).toBe(只带词.公海里匹配);
    }
  });
});

describe("公海里有 N 位匹配 = 公海页对应总数（含项目行、排本人回避）", () => {
  it("有 / 无关键词：项目在公海、客户不在客户公海的项目行也算；排掉本人回避的；数和 /pool 总数一致", async () => {
    const 海客户 = await 客户("匹配词公海客户", 乙.id);
    await prisma.customerPool.create({ data: { customerId: 海客户.id, reason: "手动" } });
    const 项目 = (name: string, customerId: string, data: Record<string, unknown> = {}) =>
      prisma.project.create({ data: { name, customerId, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", pooledAt: new Date(), ...data } });
    // 项目行按客户并（同一位客户的几个公海项目算一行，同公海页），所以每个项目挂不同客户
    const 在 = async (n: string) => (await 客户(`在手客户${n}`, 乙.id)).id;
    await 项目("匹配词项目一", await 在("一"));
    await 项目("匹配词项目二", await 在("二"));
    // 甲自己放进公海的：回避，页上看不到、数里也不能有
    await 项目("匹配词回避项目", await 在("三"), { poolPrevOwnerId: 甲.id });
    // 词对不上的项目行：有关键词时不算
    await 项目("别的项目", await 在("四"));
    const 数 = async (sp: Record<string, string>) => (await 打开(sp, 甲)) as unknown as { total: number; 公海里匹配: number };
    const 公海总数 = async (keyword?: string) => (await 读公海页(甲, { keyword }, 1, 20)).总数;
    const 带词 = await 数({ keyword: "匹配词" });
    expect(带词.total).toBe(0);
    expect(带词.公海里匹配).toBe(await 公海总数("匹配词"));
    expect(带词.公海里匹配).toBe(3); // 1 个客户行 + 2 个项目行（回避那个排掉）
    // 客户公海里一个都没有、只有项目行：之前这里整句不出
    await prisma.customerPool.deleteMany({});
    const 只项目 = await 数({ keyword: "匹配词项目" });
    expect(只项目.公海里匹配).toBe(await 公海总数("匹配词项目"));
    expect(只项目.公海里匹配).toBe(2);
    // 客户已删（进回收站）、项目没删还在公海：公海页和客户页匹配数都不算这一行（O1-N4c）
    const 已删客户 = await 客户("匹配词已删客户", 乙.id);
    await 项目("匹配词已删客户项目", 已删客户.id);
    await prisma.customer.update({ where: { id: 已删客户.id }, data: { deletedAt: new Date() } });
    const 删后 = await 数({ keyword: "匹配词项目" });
    expect(删后.公海里匹配).toBe(2);
    expect(await 公海总数("匹配词项目")).toBe(2);
    expect((await 读公海页({ id: 甲.id, name: 甲.name, role: "SALES" }, { keyword: "已删客户" }, 1, 20)).行.length).toBe(0);
    // 无关键词：客户页签有客户，不出兜底
    await 客户("甲自己的", 甲.id);
    expect((await 数({})).公海里匹配).toBe(0);
  });

  it("有别的筛选（国家）时项目行不计入；已删项目不计入", async () => {
    const 项目 = (name: string, customerId: string, data: Record<string, unknown> = {}) =>
      prisma.project.create({ data: { name, customerId, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", pooledAt: new Date(), ...data } });
    const 在 = async (n: string, data: Record<string, unknown> = {}) => (await 客户(`筛选客户${n}`, 乙.id, data)).id;
    await 项目("筛选词项目一", await 在("一"));
    await 项目("筛选词项目二", await 在("二"));
    await 项目("筛选词已删项目", await 在("三"), { deletedAt: new Date() });
    const 数 = async (sp: Record<string, string>) => (await 打开(sp, 甲)) as unknown as { total: number; 公海里匹配: number };
    // 只有关键词：只数没删的两个项目行
    const 只词 = await 数({ keyword: "筛选词" });
    expect(只词.公海里匹配).toBe(await 读公海页(甲, { keyword: "筛选词" }, 1, 20).then((r) => r.总数));
    expect(只词.公海里匹配).toBe(2);
    // 只筛国家、无关键词：项目行是全量、不按国家筛，不计入
    expect((await 数({ country: "不存在国" })).公海里匹配).toBe(0);
    // 关键词 + 国家：同样不计入
    expect((await 数({ keyword: "筛选词", country: "不存在国" })).公海里匹配).toBe(0);
  });

  it("O1-N4 r3：无词走缓存路径的数仍等于公海页；项目模式带国家 / 状态等别的筛选时不出提示", async () => {
    // 甲 / 乙都带上国家、客户状态、跟进状态：下面带这些筛选时，公海客户其实对得上（改前会数出 2，改后应为 0）
    for (const n of ["缓存路径甲", "缓存路径乙"]) {
      const c = await 客户(n, 乙.id, { addrCountry: "缓存国", custStatus: "缓存状态", followStatus: "缓存跟进" });
      await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    }
    // 已删的公海客户：公海页和客户页提示都不计入
    const 已删 = await 客户("缓存路径丙", 乙.id, { addrCountry: "缓存国", custStatus: "缓存状态", followStatus: "缓存跟进", deletedAt: new Date() });
    await prisma.customerPool.create({ data: { customerId: 已删.id, reason: "手动" } });
    const 数 = async (sp: Record<string, string>) => (await 打开(sp, 甲)) as unknown as { total: number; 公海里匹配: number };
    const 公海总数 = (await 读公海页(甲, {}, 1, 20)).总数;
    expect(公海总数).toBe(2);
    // 无词：公海页总数 = 客户行 + 项目行；这里没有公海项目行，客户行数应等于公海页总数（不含已删的丙）
    expect(await 公海客户行匹配数()).toBe(公海总数);
    expect(await 公海客户行匹配数("")).toBe(公海总数);
    // 带词（不带别的筛选）：只数甲、乙，不含已删的丙；和公海页一致
    expect((await 数({ keyword: "缓存路径" })).公海里匹配).toBe(2);
    expect((await 读公海页(甲, { keyword: "缓存路径" }, 1, 20)).总数).toBe(2);
    // 带词、带别的筛选（值对得上公海客户）：点过去的 /pool 只认关键词，数对不上，不出提示
    for (const extra of [{ country: "缓存国" }, { custStatus: "缓存状态" }, { followStatus: "缓存跟进" }] as Record<string, string>[]) {
      expect((await 数({ keyword: "缓存路径", ...extra })).公海里匹配, JSON.stringify(extra)).toBe(0);
    }
  });

  it("英文词（大小写混合）：客户页匹配数 = 公海页总数，备注 / 邮箱 / 联系人里中的不算（O1-N4 r2）", async () => {
    const 进海 = async (c: { id: string }) => prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    // 名字里中（大小写不同）、简称里中、编号不比：公海页认
    await 进海(await 客户("Zebrax Trading", 乙.id));
    await 进海(await 客户("甲方公司", 乙.id, { shortName: "ZEBRAX简" }));
    // 只有备注 / 学校 / 邮箱 / 联系人名里中：客户页签宽口径认、公海页不认
    await 进海(await 客户("无关一", 乙.id, { remark: "contact zebrax by mail" }));
    await 进海(await 客户("无关二", 乙.id, { school: "Zebrax Univ" }));
    const 三 = await 客户("无关三", 乙.id);
    await prisma.customerExtra.create({ data: { customerId: 三.id, email: "boss@zebrax.com" } });
    await 进海(三);
    const 四 = await 客户("无关四", 乙.id);
    await prisma.contact.create({ data: { customerId: 四.id, name: "Zebrax Li" } });
    await 进海(四);
    const 数 = async (sp: Record<string, string>) => (await 打开(sp, 甲)) as unknown as { total: number; 公海里匹配: number };
    for (const 词 of ["zebrax", "ZEBRAX", "ZebRax"]) {
      const r = await 数({ keyword: 词 });
      expect(r.total, 词).toBe(0);
      expect(r.公海里匹配, 词).toBe(await 读公海页(甲, { keyword: 词 }, 1, 20).then((x) => x.总数));
      expect(r.公海里匹配, 词).toBe(2);
    }
  });
});
