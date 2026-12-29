/**
 * 客户详情一次打开发多少条 SQL（11-12 速度闸门「B：按组织看」客户详情 HTML p95 从 291ms 涨到 372 / 438ms）。
 * 库的写连接只有 1 个、读通道 4 个，30 人并发时查询在 Prisma 这一层排队：条数比并行更要紧。
 * 钉的是：按组织看的销售打开一位有 3 个项目的客户（默认停在一个项目页签上），客户页 + 项目区一共不超过 上限 条；
 * 谁把重复的查询加回去（权限组织、负责人候选、客户行、项目列表、联系人……各查一遍）这里就红。
 *
 * 量法：把生成的 PrismaClient 换成一个带 query 事件的子类，主连接、只读通道都记；react 的 cache() 在测试里是直通的，
 * 这里换成「一次请求内记住」，和 Next 渲染时一样（不然缓存了的查询会被多数）。只数页面函数本身（异步子组件 SameNumberBanner 另算）
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
// 这份用例数「一次渲染 / 一轮」的句数，或换了库连接串（指纹对不上）：关掉组织的跨请求缓存（11-28 F2，lib/request-memo.ts），照旧量渲染内的条数
process.env.CRM_CROSS_REQ_CACHE = "0";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>(), 缓存: new Map<unknown, Map<string, unknown>>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      // 量的时候每个客户端都要等日志齐（tests/query-log.ts 都等齐）；断开的不再算
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const 桩 = vi.hoisted(() => ({ 手写开: false }));
vi.mock("@/lib/enterprise/reason-text-db", async (原) => ({ ...(await 原<object>()), 原因填写开着: () => 桩.手写开 }));
vi.mock("react", async (原) => {
  const m = await 原<typeof import("react")>();
  const cache = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
    let 表 = 记.缓存.get(fn);
    if (!表) 记.缓存.set(fn, (表 = new Map()));
    const k = JSON.stringify(a);
    if (!表.has(k)) 表.set(k, fn(...a));
    return 表.get(k) as R;
  };
  return { ...m, default: { ...m, cache }, cache };
});

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  /** 页面取登录人时顺带跑一下（验「多发一句会不会数进去」用），平时不设 */
  顺带: undefined as undefined | (() => Promise<unknown>),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => { await mocks.顺带?.(); return mocks.user; }, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/SameNumberBanner", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { 指纹 } from "@/lib/enterprise/ai-judge";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 兜底毫秒 } from "@/lib/capability-store";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 企业字典, 页面字典, 预读页面字典, 字典种类们 } from "@/lib/enterprise/dict";

/**
 * 上限：11-12 改完实测 92 条（客户层 52、项目区 40）+ 小余量。改前主干 184 条（#270 之前 77 条）。
 * 11-16 沟通汇总和「跟进」菜单共用一遍看得到的项目（customer-follow-feed.ts 客户页沟通两样）：93 → 89 条，上限 100 → 95。
 * 11-19 沟通本人 30 分钟内改（#363）：项目区要认导入建的 / 系统留痕不算本人记的，多一句 EntImportRow（只在有我 30 分钟内记的沟通时才查；
 * 「已修改」和「写过下一步」合成一句留痕），这里的沟通都是刚记的，95 → 96。
 * 11-24 历史变更入口小方框要「N · 最近」：几张留痕表 UNION ALL 一句 SQL（明细点开才取），+1；同一批审查后省回来：
 * 右栏不摆进程变更卡，当前项目不取 200 条节点记录，换成一句 SQL 数条数、取回收起点（load.ts 留痕概况，条数不变、行数少了），
 * 线索验证没留痕时不再查一句空的人名（lead-verify.ts），-1 → 96。
 * 三态开着时首屏也不再读状态留痕、补人名（tri-state-detail.ts 读客户三态）。
 * 11-24 F-047：客户页「沟通记录」汇总时间线带沟通上的截图、录音（customer-follow-feed.ts 汇总一页）：这一页挂在看得到的项目上的沟通
 * 一句 IN 取附件（和 改过的沟通们 并行；这一页没有挂项目的沟通就不查），不随条数、项目数涨；项目区那句只取当前项目的沟通，合不进来，96 → 97。
 * 11-25 售后回访（PR B）：我是客户负责人时，按 id 取全这位客户名下交付结清的项目（企业版项目不跟客户走，别人负责、我没进组的看不到，
 * 记沟通框「已交付结清 · 售后回访」那组要列它们；customer-follow-feed.ts 售后去处），一句，不随项目数涨；不是客户负责人不查，97 → 98。
 * 12-15 疑似重复清单（C）：顶上「还有 N 家同名」提示要一句指纹 SQL（dupe-groups.ts 名键底数据缓存，count + max(updatedAt) 判失效；
 * 底数据命中缓存不再整表读、不再单查本客户名，这位在库里没有同名的家就只这一句），+1，98 → 99；提示读取提前起 promise 进大 Promise.all，不串行。
 * 往上调之前先 CUST_DETAIL_QUERY_DUMP=<文件> 跑一遍看明细，是不是又把同一条查了两遍（字典逐类读、看得到的客户、沟通负责人……）
 */
// 12-15 已开票勾选：项目详情变更记录读最近几条勾 / 撤回（AuditLog 按 entity+entityId，没有项目外键，没法并进项目那句 include），一句不随项目数涨；谁的名字只在有记录时才多查一句，99 → 100
// 12-01 客户终止凭证（E-637）：企业版客户页读一句已挂凭证（空时不再查附件）、项目详情读一句项目上的，各 +1，100 → 102（上限 = 实测 +2 → 104）；客户页那句已并进大 Promise.all，不加串行轮次
// 12-02 集成 int/1202-1730：D2 补画像转走回执（取转走回执，读 AuditLog 若干句）+ e490-b 等并入，实测 102 → 108，上限 = 实测 +2 → 110；明细见 CUST_DETAIL_QUERY_DUMP

// 12-03 有效沟通二期（E-559，P-沟通-16）：客户页沟通汇总一页（customer-follow-feed）+ 项目区项目详情（load.ts）各读一句「未计入原因」（EntFollowUpInvalid，两处 id 不同、不能并），102 → 104（上限 = 实测 +2 → 106）；与 12-02 集成（实测 108）叠加后 108 → 110，上限 = 实测 +0 → 110（班车合并后实测 110）；再并 2-D 的 E-560 计划块标归属（待办计划那 20 条的负责人再取一遍）+1，上限 = 实测 +0 → 111（实测 111）
// 12-04 集成 int/20261204：⑥ E-772 公海名打码，客户页读项目参与（relate.ts 客户参与的项目）、项目卡点视图（blocker.ts 成视图）各多一句「在公海的客户们」（CustomerPool where customerId in），另多一句 Customer where id in（紧邻其后，随 ⑥ 的打码查询一起出现），实测 111 → 114，上限 = 实测 +0 → 114（并成嵌套 select 在 Prisma 里也是多一句，省不掉）
// 12-08 E-1016 客户页项目区逐行列同事项目（客户负责人本人）：最近推进（ProjectNodeLog 取最大时刻）两处各 +1、同事项目行两句、负责人名多一句，一次打开固定 +3、不随项目数涨（对 ent/main 的查询明细逐句比过）：114 → 117，上限 = 实测 +0
// 1213A-70（负责人只能是同一条线的人）：转让框要知道这位客户是哪条线，owner-same-line-pick 一次读客户（标签、负责人、是否在公海、放进公海前的负责人），固定 +3、不随项目数涨：117 → 120，上限 = 实测 +0
// T-0532 审后修 8：沟通汇总一页（customer-follow-feed）+ 项目区项目详情（load.ts）各读一句「AI 复核后改有效」的标记（EntFollowAiJudge 按编号），一页多一句（沟通正文用页面已读到的核指纹，不连表），120 → 122，上限 = 实测 +0；不随沟通条数 / 项目数涨
// T-0711：记沟通可选的项目按「最近在跟」排（customer-follow-feed.ts 带记序），能记的在推项目有两个以上时多一句 最近在跟SQL（按项目取 MAX），固定 +1、不随项目数涨：122 → 123，上限 = 实测 +0
// T-0759 甲：沟通汇总一页要知道这几条挂的项目在不在别线公海（pool-line-own-talk 汇总按档收 → 别线沟通给看，FollowUpProject 按沟通 id 一句），固定 +1、不随项目数涨：123 → 124，上限 = 实测 +0
const 客户详情查询上限 = 124;
/** 三态开着、钟上沉睡 / 待回收的客户：比关着多查的上限（收三态客户 一套，客户行连钟、换负责人记录、占位词复用页面的）。
 * 11-12 第一轮实测多 26 条；第二轮同一请求去重后多 11 条（关 92 / 活跃 95 / 沉睡 103）；最近沟通日改一句 SQL（沟通生效日）后多 8 条（沉睡 100），上限 = 实测 +2；12-09 E-1021 起算往后挪小表（按客户 id 分段查一句，固定 +1、不随项目数涨）：实测 11，上限 = 实测 +0 */
// T-0503 飞书纪要：判有效沟通要看聊天原文，附件和飞书入站行每次都读（原来没启用首条门槛就不查附件），活跃 +2（3 → 5）、沉睡 +3（11 → 14），固定数、不随项目数涨；
// 正式库只读实量这句一次约 0.01 毫秒（入站表 12 行）。上限 = 实测 +0
// T-0532 AI 复核结论：读沟通附件们 多一句按编号读 EntFollowAiJudge（凑字 / 敷衍的复核结论，走主键），活跃 +1（5 → 6）、沉睡 +2（14 → 16，页面里读两次附件）。上限 = 实测 +0
const 三态活跃多查上限 = 6;
const 三态沉睡多查上限 = 16;

/** 节点推进开、项目区当前页签停在配了必填的线索节点（要算必填差、有效沟通差，必填里带已签收）：11-19 实测 109 条。
 * 改前 124 条：读必填数据 读两遍（每遍客户、联系人、联系方式、沟通、附件数、回款、分配、线索验证约 13 句）、已签收物流状态 每遍直查一句。
 * 上限 = 实测 +2；涨了先 CUST_DETAIL_QUERY_DUMP=<文件> 跑，看 <文件>.node 里是不是又读了两遍。
 * 11-25 后售培育（E-290）：抬头、页签、读项目详情各判一次后售，原来各查一句交付结清（113）；改成请求内只查一句、
 * 和售后回访去处取这位客户交付结清项目共用一句（after-sale.ts 客户名下交付结清），回到 111。
 * 11-26 合并客户 2a：项目详情多一句「并进另一个项目」候选（load.ts 并进菜单 → project-merge 有并进的候选（菜单只问有没有）：同客户、同负责人、线索阶段在推的别的项目，
 * 决定那一项灰不灰，灰了要写原因，每次打开线索阶段项目都要判；读项目那一句已省掉，用 load.ts 手里的行），实测 112，上限 = 实测 +1。
 * 项目没结束，所以「已并入」那一句（项目的合并单）不查。
 * 12-15 疑似重复提示的指纹一句同上（客户详情查询上限 +1），112 → 113 */
// 12-15 已开票勾选：同上多一句 AuditLog（项目详情变更记录），113 → 114
// 12-01 同上客户终止凭证两句，114 → 116（上限 = 实测 +2 → 118）
 // 12-02 集成：实测 116 → 122（同上 D2 转走回执），+2
// 12-03 同上有效沟通二期：流程里项目详情读两遍，各 +1，116 → 118（上限 = 实测 +2 → 120）；与 12-02 集成（实测 122）叠加后 122 → 124，上限 = 实测 +0 → 124（班车合并后实测 124）；再并 2-D 的 E-560 计划块标归属多一句（项目区那处同一句）+1，上限 = 实测 +0 → 125（实测 125）
// 12-01 2-D 补审：归属人们改用待办计划那 20 条的 ownerId、不另查一遍：客户详情 111 → 110，节点推进线索 125 → 124（实测 +0）
// 12-04 集成 int/20261204：同客户详情那 +3（⑥ 公海名打码等），126 → 129，上限 = 实测 +0
// 12-08 同上 E-1016 +3，129 → 132，上限 = 实测 +0
// 1213A-70 同上（看客户是哪条线）+3，132 → 135，上限 = 实测 +0
// T-0532 审后修 8：同上（项目区那一句、沟通汇总那一句）+2，135 → 137，上限 = 实测 +0
// T-0711 同上（最近在跟SQL 一句）+1，137 → 138，上限 = 实测 +0
// T-0219：项目区多一句「历史留存划转」入口（legacy-transfer 项目页划转状态按项目主键读一次，能申请 / 能审的人才读），固定 +1、不随项目数涨：138 → 139；销售管理 120 → 121
// T-0435：客户页多一句「有没有等确认的分错业务线」，固定 +1、不随项目数涨：销售管理 121 → 122
const 节点推进线索上限 = 139;

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};

let 甲: 人, 客户: string;
/** 钟固定在这一刻：范围缓存（10 秒）、设置缓存（兜底 3 秒）按 Date.now() 判到期，量的过程中真实时间走过边界会多 / 少一次重读（时多时少 +11 条的真因），所以 量 全程只拨 Date、固定在这一刻，要验到期就明着往后拨 */
let 基准 = 0;
beforeEach(async () => {
  // 每条用例从头来：请求内缓存（上一条留下的权限组织认的是删掉的账号）、原因手写开关（上一条中途红了不带到下一条）
  记.缓存.clear();
  桩.手写开 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  甲 = await 造人("jia", "sales");
  const 乙 = await 造人("yi", "sales");
  客户 = (await prisma.customer.create({ data: { name: "量查询的客户", phone: "13900000021", salesOwnerId: 甲.id, contacts: { create: [{ name: "张三", isPrimary: true }, { name: "李四" }] } } })).id;
  const 建 = (name: string, ownerId: string, x: object = {}) => prisma.project.create({ data: { name, customerId: 客户, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", ...x } }).then((p) => p.id);
  const 项目们 = [await 建("项目一", 甲.id), await 建("项目二", 甲.id), await 建("项目三", 甲.id, { result: "丢单" }), await 建("同事的", 乙.id)];
  for (const [i, pid] of 项目们.slice(0, 2).entries()) {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 甲.id, type: "PHONE", title: "", content: `沟通${i}`, status: "已完成", projectNode: { create: { projectId: pid, node: "需求确认" } } } });
  }
  await prisma.task.create({ data: { title: "回个电话", customerId: 客户, ownerId: 甲.id } });
  忘掉企业版范围();
  基准 = Date.now();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

/** 打开一次客户详情：先热一遍（设置缓存、组织缓存这类跨请求的照生产一样是热的），再清掉请求内缓存量第二遍。
 * `过时钟毫秒`：热完到量之间把 Date 拨过这么久（只拨 Date，不拨定时器），验「缓存到期也不多一句」（12-14：能力开关缓存每 3 秒另发一句 LIKE，原来靠量两遍取少的躲过去） */
async function 量(谁: 人 = 甲, 过时钟毫秒 = 0): Promise<string[]> {
  mocks.user = { ...谁 };
  const 开 = () => 以谁的身份(谁.id, () => CustomerPage({ params: Promise.resolve({ id: 客户 }), searchParams: Promise.resolve({}) } as never));
  // 热两遍：清过的库第一次打开会顺手建默认字典、写记号（Setting 变了，设置缓存按库指纹作废），只热一遍量到的就成了「第一次打开」
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基准);
  try {
    await 开();
    记.缓存.clear();
    await 开();
    if (过时钟毫秒) vi.setSystemTime(基准 + 过时钟毫秒);
    记.缓存.clear(); 记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
    try { await 开(); await 都等齐(记.们, 记.句); } finally { 记.开 = false; }
  } finally { vi.useRealTimers(); }
  return 记.句;
}

describe("客户详情一次打开的查询条数", () => {
  it("T-1086 原因类别小条：开着只多一句取类别行、仍在上限内；关着一句都不查", async () => {
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: 客户, name: "项目二" } }); // 默认停的页签 = 最近改过的在推项目
    await prisma.entLeadVerify.create({ data: { projectId: p.id, invalidReason: "编造的一句手写无效原因" } });
    await prisma.entReasonClass.create({ data: { source: "判无效", sourceId: p.id, hash: 指纹("编造的一句手写无效原因"), authorId: 甲.id } });
    const 类别句 = (l: string[]) => l.filter((q) => q.includes("EntReasonClass"));
    const 经理 = await 造人("jl", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 经理.id } });
    忘掉企业版范围(); invalidateSettingsCache();
    for (const [谁, 上限] of [[甲, 客户详情查询上限], [经理, 122]] as const) {
      桩.手写开 = false;
      await 量(谁);
      const 关 = await 量(谁);
      expect(类别句(关), 谁.name).toEqual([]);
      桩.手写开 = true;
      const 开 = await 量(谁);
      expect(类别句(开), 谁.name).toHaveLength(1);
      expect(开.length, 谁.name).toBeLessThanOrEqual(上限);
    }
    桩.手写开 = false;
  });

  it("缓存到期（拨过 兜底毫秒）也不多发查询：热 / 冷条数一样，销售、销售管理、系统管理员各一遍", async () => {
    const 经理 = await 造人("jl", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 经理.id } });
    const 管 = await 造人("adm", "admin");
    忘掉企业版范围(); invalidateSettingsCache();
    // 各角色一次打开的条数（12-14 实测，上限 = 实测 +0）：销售 120、销售管理 118（117 + 录音断网续传找「我没传完的录音」1 句）、系统管理员 107
    const 上限: Record<string, number> = { jia: 客户详情查询上限, jl: 122, adm: 109 };
    for (const 谁 of [甲, 经理, 管]) {
      await 量(谁);
      const 热 = await 量(谁);
      const 冷 = await 量(谁, 兜底毫秒 + 1000);
      const 齐 = (l: string[]) => l.map((q) => q.replace(/\s+/g, " ")).sort();
      expect(热.length, 谁.name).toBeLessThanOrEqual(上限[谁.name]);
      expect(齐(冷), 谁.name).toEqual(齐(热));
    }
  });

  it("按组织看的销售、有 3 个项目的客户：一共不超过上限条", async () => {
    const 句 = await 量();
    const 表 = new Map<string, number>();
    for (const q of 句) {
      const k = q.replace(/\s+/g, " ").replace(/`main`\./g, "").slice(0, 140);
      表.set(k, (表.get(k) ?? 0) + 1);
    }
    // 明细：CUST_DETAIL_QUERY_DUMP=<文件> 写出每种 SQL 几条（按条数倒排）和执行顺序
    if (process.env.CUST_DETAIL_QUERY_DUMP) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(process.env.CUST_DETAIL_QUERY_DUMP, `共 ${句.length} 条\n\n${[...表.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n}\t${k}`).join("\n")}\n\n顺序：\n${句.map((q) => q.replace(/\s+/g, " ").replace(/`main`\./g, "").slice(0, 160)).join("\n")}\n`);
    }
    expect(句.length).toBeLessThanOrEqual(客户详情查询上限);
  });

  it("连接池自己发的探测（整句 SELECT 1）不算条数；真的多查一句（哪怕也是 SELECT 1 开头）照样多一条", async () => {
    await 量();
    const 基 = (await 量()).length;
    const 带上 = async (sql: string) => {
      mocks.顺带 = () => prisma.$queryRawUnsafe(sql);
      try { return (await 量()).length; } finally { mocks.顺带 = undefined; }
    };
    expect(await 带上("SELECT 1")).toBe(基);
    expect(await 带上('SELECT 1 FROM "Customer" LIMIT 1')).toBe(基 + 1);
    expect(await 带上('SELECT id FROM "Customer" LIMIT 1')).toBe(基 + 1);
    expect(基).toBeLessThanOrEqual(客户详情查询上限);
  });

  it("T-0747 教练名单开着：普通销售打开客户详情，过了复查窗也只比关着多 2 句（轻指纹）", async () => {
    const 教练 = await 造人("coach", "coach");
    await setSetting(教练范围名单key, { [教练.id]: [甲.id] });
    await setSetting(教练范围开关key, false);
    忘掉企业版范围(); invalidateSettingsCache();
    await 量();
    const 关 = await 量(甲, 兜底毫秒 + 1000);
    await setSetting(教练范围开关key, true);
    忘掉企业版范围(); invalidateSettingsCache();
    await 量();
    const 开 = await 量(甲, 兜底毫秒 + 1000);
    const 次 = (l: string[]) => l.reduce((m, q) => m.set(q, (m.get(q) ?? 0) + 1), new Map<string, number>());
    const 关次 = 次(关);
    const 多 = [...次(开)].flatMap(([q, n]) => Array<string>(Math.max(0, n - (关次.get(q) ?? 0))).fill(q));
    expect(开.length - 关.length, 多.join("\n")).toBe(2);
  });

  /*
    客户三态（P-界面-19）：关着一条都不多（先量关着的基数，同上面那条）；开着时活跃的客户只多 客户钟、状态留痕、冷项目一句 SQL、起算往后挪小表（E-1021）四条，
    不随项目数涨；钟上沉睡 / 待回收的才收齐事实现算（收三态客户 一套固定条数，也不随项目数涨），另给一个上限
  */
  it("客户页带出当前项目的节点留痕：时间线的系统动态靠它（T-0727）", async () => {
    for (const { id } of await prisma.project.findMany({ where: { ownerId: 甲.id }, select: { id: true } })) {
      await prisma.projectNodeLog.create({ data: { projectId: id, userId: 甲.id, fromPhase: "线索", fromNode: "潜客培育", toPhase: "商机", toNode: "需求确认" } });
    }
    mocks.user = { ...甲 };
    const 元素 = (await 以谁的身份(甲.id, () => CustomerPage({ params: Promise.resolve({ id: 客户 }), searchParams: Promise.resolve({}) } as never))) as { props: { 项目数据: { 当前: { p: { logs: unknown[] } } } } };
    expect(元素.props.项目数据.当前.p.logs).toHaveLength(1);
  });

  it("三态关着不多查；开着、活跃的客户多 ≤ 5 条；沉睡的客户另有上限，都不随项目数涨", async () => {
    // 每种情形量两遍取第二遍：第一遍会顺手建默认字典、存归零这类一次性的写
    const 量稳 = async () => { await 量(); return 量(); };
    const 关着句 = await 量稳();
    const 关着 = 关着句.length;
    // 关着时交给客户详情的东西和原来一样（状态条、留痕不给，页签不带冷标）：界面上什么都不多
    const 元素 = (await 以谁的身份(甲.id, () => CustomerPage({ params: Promise.resolve({ id: 客户 }), searchParams: Promise.resolve({}) } as never))) as { props: Record<string, unknown> };
    expect(元素.props.三态条).toBeNull();
    expect("三态留痕" in 元素.props).toBe(false);
    expect((元素.props.项目数据 as { 页签们: object[] }).页签们.every((t) => !("冷天数" in t))).toBe(true);
    // 关着：三态的表、冷项目那句 SQL 一条都不碰（11-12 实测和改前一样 92 条）
    // 冷项目那句（tri-state-detail.ts，含往前翻那句）认「逐条取沟通 id」的写法；记沟通候选的 最近在跟SQL 也查 FollowUpProject fp，但只按项目取 MAX，不算（T-0711）
    const 冷项目句 = /SELECT fp\."projectId" AS p?id, f\.id AS fid\b/;
    expect(关着句.filter((q) => /EntCustomerClock|EntCustomerStateLog/.test(q) || 冷项目句.test(q))).toEqual([]);
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
    await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "活跃", enteredDay: "2026-11-01" } });
    invalidateSettingsCache();
    const 活跃句 = await 量稳();
    const 活跃 = 活跃句.length;
    // 对照：开着时真发了冷项目那句，上面的正则认得出（写法改了、正则认不出了这里先红，不会让上面那条空过）
    expect(活跃句.filter((q) => 冷项目句.test(q))).toHaveLength(1);
    expect(活跃 - 关着).toBeLessThanOrEqual(三态活跃多查上限);
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { state: "沉睡", enteredDay: "2026-11-01" } });
    const 沉睡 = (await 量稳()).length;
    expect(沉睡 - 关着).toBeLessThanOrEqual(三态沉睡多查上限);
    // 多两个项目，条数不变
    for (const n of ["项目四", "项目五"]) await prisma.project.create({ data: { name: n, customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "需求确认" } });
    const 多项目 = (await 量稳()).length;
    await setSetting("orgRules", { ...默认组织规则 });
    invalidateSettingsCache();
    const 关着多项目 = (await 量稳()).length;
    expect(多项目 - 关着多项目).toBe(沉睡 - 关着);
  });

  it("节点推进开 + 必填配置 + 线索阶段项目：项目区读必填数据只读一遍（必填差、有效沟通差共用），已签收认法用页面字典那一份", async () => {
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 潜客培育: ["金额", "痛点标注", "已签收"], 线索验证: ["需求"] } } });
    await prisma.project.updateMany({ where: { customerId: 客户, result: null }, data: { phase: "线索", node: "潜客培育" } });
    invalidateSettingsCache();
    const 量稳 = async () => { await 量(); return 量(); };
    const 句 = await 量稳();
    if (process.env.CUST_DETAIL_QUERY_DUMP) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(process.env.CUST_DETAIL_QUERY_DUMP + ".node", `共 ${句.length} 条\n${句.map((q) => q.replace(/\s+/g, " ").replace(/`main`\./g, "").slice(0, 160)).join("\n")}\n`);
    }
    // 读必填数据 里每样各一句（客户、联系人、项目沟通、合同 / 方案 / 验收报告附件数、回款笔数、分配记录、线索验证）：只该出现一遍；
    // 已签收认法不另查 EntDictItem（物流状态字典走页面字典合读那一句）
    expect(句.filter((q) => /^SELECT COUNT\(\*\).*FROM `EntProjectPayment`/.test(q.replace(/\s+/g, " ").replace(/`main`\./g, ""))).length).toBe(1);
    // 已签收物流状态 直查那句（只 select id、name、active）：渲染路径不该有
    expect(句.filter((q) => /^SELECT `EntDictItem`\.`id`, `EntDictItem`\.`name`, `EntDictItem`\.`active` FROM `EntDictItem` WHERE `EntDictItem`\.`kind` = \?/.test(q.replace(/\s+/g, " ").replace(/`main`\./g, ""))).length).toBe(0);
    // 超了把这一遍的明细带进报错（偶发多 1 条时，靠它看是哪一句多出来，不必再猜）
    expect(句.length, 句.length > 节点推进线索上限 ? `共 ${句.length} 条：\n${句.map((q, i) => `${i} ${q.replace(/\s+/g, " ").replace(/`main`\./g, "").slice(0, 200)}`).join("\n")}` : undefined).toBeLessThanOrEqual(节点推进线索上限);
  });

  it("字典合读（预读页面字典）和逐类现读 企业字典 一个结果：新库第一次（要建默认）、建好以后（走合读）都一样", async () => {
    for (const 轮 of ["新库", "建好以后"]) {
      记.缓存.clear();
      预读页面字典(字典种类们);
      const 合读 = await Promise.all(字典种类们.map((k) => 页面字典(k)));
      const 现读 = await Promise.all(字典种类们.map((k) => 企业字典(k)));
      expect(合读.map((x) => x.map((i) => [i.id, i.name, i.active, i.sort])), 轮).toEqual(现读.map((x) => x.map((i) => [i.id, i.name, i.active, i.sort])));
    }
  });
});

