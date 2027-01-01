import { prisma } from "@/lib/prisma";
import { 负责人显示名 } from "@/lib/pool";
import { 最近跟进的客户, 不限定时最近跟进的客户, 看得到的非公海数 } from "@/lib/biz-core/scope-sql";
import { 客户筛选条件 } from "@/lib/enterprise/customer-list-query";
import type { Prisma } from "@/generated/prisma";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { requireUser } from "@/lib/auth";
import { FOLLOW_TYPE_MAP } from "@/lib/constants";
import { 有规矩 } from "@/lib/house-rules";
import { 按主键取没删的 } from "@/lib/biz-core/soft-delete-core";
import { getBusiness } from "@/lib/business";
import { 读名单项目 } from "@/lib/project/list";
import { 分段查 } from "@/lib/sql-chunk";
import { 北京今天零点, 排候选, 本周要跟上限, 项目候选上限 } from "@/lib/roster-week";
import { 名单下一步 } from "@/lib/project-core/roster-next";
import { 进行中有下一步, 下一步有效时刻 } from "@/lib/project-core/next-step-time";
import { 补项目去 } from "@/lib/project/customer-detail-direct";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 页面字典 } from "@/lib/biz-core/dict";
import { 客户状态色表 } from "@/lib/enterprise/cust-status-color";
import { 拼地址 } from "@/lib/biz-core/customer-v2";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 客户显名 } from "@/lib/biz-core/customer-title";
import { 权限组织 } from "@/lib/biz-core/org";
import { 范围身份 } from "@/lib/enterprise/customer-scope-server";
import { 被遮的沟通们 } from "@/lib/biz-core/market-view-db";
import { 别线沟通给看, 收起话 } from "@/lib/biz-core/pool-line-scope";
import type { CustomerRosterData } from "@/components/CustomerRoster";
import type { ProjectRosterData } from "@/components/ProjectRoster";
import { 名字打过码 } from "@/lib/biz-core/name-mask";
import { 组尺, 认组, 数各组, 分组取数 } from "./roster-group";

/** 名单上一行要读的客户字段（名单本身和「本周要跟」共用） */
const 字段 = {
  id: true, name: true, shortName: true, customerNo: true, followStatus: true, custStatus: true, extra: { select: { level: true } }, lastFollowAt: true, salesOwnerId: true,
  salesOwner: { select: { name: true } },
  channel: { select: { name: true } },
  addrCountry: true, addrProvince: true, addrCity: true,
  referrerCustomerId: true,
  /*
    每位最近一条跟进：Prisma 把 50 位的跟进一句取回（customerId IN (50 个)，take 在内存里按位截）。只按 occurredAt 排时，
    没统计信息的 SQLite 会挑 (deletedAt, occurredAt) 顺着时间扫 25 万条再挑这 50 位（55–60 ms，迁移 137 带出来的）；
    先按 customerId 排，(customerId, …) 的索引接得住，每位内部还是按时间倒序，截出来的那条不变（0.2 ms，tests/perf-85k-indexes.test.ts 钉着）
  */
  followUps: { orderBy: [{ customerId: "asc" as const }, { occurredAt: "desc" as const }], take: 1, select: { id: true, ownerId: true, customerId: true, content: true, type: true } },
  // 最近一条还没做的计划：「本周要跟」那个页签和右下角的圆点都看它
  plans: { where: { done: false }, orderBy: [{ plannedAt: "asc" as const }, { id: "asc" as const }], select: { plannedAt: true, plannedOn: true } },
} satisfies Prisma.CustomerSelect;

type 名单客户 = Prisma.CustomerGetPayload<{ select: typeof 字段 }>;
type 登录人 = Awaited<ReturnType<typeof requireUser>>;

/**
 * 把客户们造成名单上的一行：企业版客户名下进行中项目的下一步时间也算进「本周要跟」（日程页「项目下一步」同一份；F-085），
 * 市场视角 / 部门市场：名单上「最近一句」挂在被遮的项目上（尺同客户页，含回收站里的项目）就不给（P-看-20）。两句并行读好，返回同步的造行函数
 */
async function 造行函数(me: 登录人, 企业: boolean, 客户们: 名单客户[]) {
  const 项目下一步按客户 = new Map<string, Date[]>();
  const [被遮的, 给看] = (
    await Promise.all([
      企业 ? 被遮的沟通们(me, [...new Set(客户们.flatMap((c) => (c.followUps[0] ? [c.followUps[0].id] : [])))]) : new Set<string>(),
      企业
        ? 分段查([...new Set(客户们.map((c) => c.id))], (段) => prisma.project.findMany({ where: { customerId: { in: 段 }, ...进行中有下一步 }, select: { customerId: true, nextStepAt: true } })).then((项目们) => {
            for (const x of 项目们) if (x.customerId && x.nextStepAt) 项目下一步按客户.set(x.customerId, [...(项目下一步按客户.get(x.customerId) ?? []), x.nextStepAt]);
          })
        : undefined,
      // 项目、或项目的客户在别线公海（T-0766 / T-0803）：同客户列表「最近一句」，别人写的不给，自己写的给、打码。这张名单不出公海客户，客户那一层不用查
      企业 ? 别线沟通给看(me, [...new Map(客户们.flatMap((c) => c.followUps.map((f) => [f.id, f] as const))).values()], new Set()) : undefined,
    ]).then(([遮, , 档]) => [遮, 档] as const)
  );
  const 最近一句 = (f: 名单客户["followUps"][number] | undefined) => {
    const 档 = f && 给看?.get(f.id);
    return !f || 被遮的.has(f.id) || 收起话(档) ? null : 公海文字打码(f.content, !!档?.打码)?.trim().slice(0, 60) || null;
  };
  return (c: 名单客户) => {
    const p = earliestScheduled(c.plans, p => scheduleOrder(p.plannedAt, p.plannedOn), 1)[0];
    return {
      // 企业版客户名称选填（11-19）：名单上的名字（头像、名单内筛也按它）没全称按简称 → 客户编号叫
      id: c.id, name: 企业 ? 客户显名(c) : c.name, followStatus: c.followStatus,
      ...(企业 ? { custStatus: c.custStatus, level: c.extra?.level ?? null } : {}),
      lastFollowAt: c.lastFollowAt ? c.lastFollowAt.toISOString() : null,
      ownerName: 负责人显示名(c.salesOwner.name),
      mine: c.salesOwnerId === me.id,
      lastNote: 最近一句(c.followUps[0]),
      // 渠道名 > 转介绍 > 最近一次跟进方式，都没有就留空。
      // 企业版（11-04 用户：名单里名字上方从「来源」改成客户所在国家地区）：国内「省 市」、国外「国家 城市」，不带区；没填就留空
      source: 企业 ? 拼地址({ addrCountry: c.addrCountry, addrProvince: c.addrProvince, addrCity: c.addrCity }) || null : c.channel?.name ?? (c.referrerCustomerId ? "转介绍" : c.followUps[0] ? (FOLLOW_TYPE_MAP[c.followUps[0].type]?.label ?? null) : null),
      nextPlanAt: 名单下一步(p ? scheduleValue(p.plannedAt, p.plannedOn) : null, 项目下一步按客户.get(c.id) ?? []),
    };
  };
}

/**
 * 客户详情中栏名单的数据（原来写在 @pane/panes.tsx 学员名单 里，名单现在在 roster-panes.tsx）。拆出来是为了两处共用（跳转优化 PR-A 审查补）：
 *   - 进详情时 @pane/customers/(detail)/layout.tsx → 学员名单 在服务端算一遍
 *   - 名单挪进 layout 以后换人不再重查：切回标签页、或隔了 60 秒以上又换了一位时，名单自己在后台拉 /api/roster/customers 换上新的
 *     （lib/roster-refresh.ts）。不用 router.refresh：那会清掉整个路由缓存（预取的、后退要用的都没了）
 */
async function 客户名单数据未打码(): Promise<{ data: CustomerRosterData; 默认页签: "全部" | "我的" }> {
  const me = await requireUser();
  // 业务员（带范围）先用裸 SQL 挑出那 50 位的编号再按编号取，免得范围那句 OR 把客户表整张扫两遍（lib/biz-core/scope-sql.ts）
  const 企业 = 有规矩("首页和外壳");
  /*
    公海不进这张名单（P-看-03「公海只在公海页签出现」，11-11 实点：总数和「全部」混进公海、「我的」从 50 位里筛成空）：
    总数 = 客户列表「客户」页签那个数（lib/enterprise/pool-db.ts 客户页签数 的非公海；这里直接数非公海（scope-sql 看得到的非公海数），不数公海那头：
    回避名单过上限的销售数公海要 0.2–0.5 s，每次进详情都吃一下，11-22 切页卡顿调研），行的条件 = 客户列表不筛时的条件（query.ts 客户筛选条件），
    「我的」另取自己负责的最近 50 位，不在「全部」那 50 位里再筛
  */
  /*
    不限定的人（4 核提速 C，11-16）另走一句裸 SQL 取编号（顺 (lastFollowAt, createdAt, id) 凑够 50 位就停，见 不限定时最近跟进的客户）；
    有市场只读、回避名单过上限这些两边都回 null 的照旧走下面 Prisma 那句
  */
  const [非公海数, ids, 列表条件, 状态字典] = await Promise.all([看得到的非公海数(), 最近跟进的客户(50).then((x) => x ?? 不限定时最近跟进的客户(50)), 客户筛选条件({}, me.id), 企业 ? 页面字典("custStatus") : null]);
  const 排序 = [{ lastFollowAt: "desc" as const }, { createdAt: "desc" as const }];
  /*
    和客户页「范围」对齐（客户 11-18 第 12 题）：「我的」= 我负责的。企业版里没有「我可见的」的（销售）默认停在「我的」，
    「我的」那一页的总数另数一句（= 客户页「我负责的」= 设置里的客户数）；有「我可见的」的默认「全部」；名下一位也没有的也停「全部」（= 我参与的）
  */
  const 身份 = 企业 ? await 范围身份(me, await 权限组织()) : { 有可见项: true, 名下空: false };
  const [取, 我的, 我的总数] = await Promise.all([
    // 按编号取走主键（第四轮 11-14）：带着 deletedAt IS NULL 时 SQLite 放着主键不走、顺 deletedAt 索引扫 8.5 万位，见 按主键取没删的
    ids
      ? 按主键取没删的(() => prisma.customer.findMany({ where: { id: { in: ids } }, select: { ...字段, deletedAt: true } }))
      : prisma.customer.findMany({ where: 列表条件, orderBy: 排序, take: 50, select: 字段 }),
    prisma.customer.findMany({ where: { AND: [列表条件, { salesOwnerId: me.id }] }, orderBy: 排序, take: 50, select: 字段 }),
    企业 ? prisma.customer.count({ where: { AND: [列表条件, { salesOwnerId: me.id }] } }) : undefined,
  ]);
  const 位 = new Map(ids?.map((id, i) => [id, i]));
  const rows = ids ? 取.sort((a, b) => 位.get(a.id)! - 位.get(b.id)!) : 取;
  // 企业版「本周要跟」不在这里算（F-085 审查必改 3）：点「本周」页签时由名单自己拉 /api/roster/customers?week=1（本周要跟数据），不挂在每次进详情的请求上
  // 企业版分组（roster-group.ts）：组和组里的数按全量另取，和名单那 50 位分开；两份名单一模一样时只算一遍
  // 全量编号只取一遍，「我的」从里面按负责人挑
  const [尺, 全量] = 企业 ? await Promise.all([组尺(me, 列表条件), prisma.customer.findMany({ where: 列表条件, orderBy: 排序, select: { id: true, salesOwnerId: true } })]) : [null, []];
  const 已取 = new Map<string, 名单客户>([...rows, ...我的].map((c) => [c.id, c]));
  const 全组 = 尺 ? await 分组取数(尺, 全量.map((c) => c.id), 非公海数, 字段, 已取) : null;
  const 我组 = 尺 && 我的总数 !== 非公海数 ? await 分组取数(尺, 全量.filter((c) => c.salesOwnerId === me.id).map((c) => c.id), 我的总数!, 字段, 已取) : 全组;
  const 全部客户 = [...new Map([...rows, ...我的, ...[...(全组 ?? []), ...(我组 ?? [])].flatMap((g) => g.行)].map((c) => [c.id, c])).values()];
  const 造 = await 造行函数(me, 企业, 全部客户);
  const 组of = 尺 ? 认组(尺, 全部客户.map((c) => c.id)) : null;
  // 同一位客户在几处出现用同一个对象，RSC 只写一遍
  const 造过 = new Map(全部客户.map((c) => [c.id, { ...造(c), ...(组of ? { 组: 组of.get(c.id) } : {}) }]));
  const 一行 = (c: 名单客户) => 造过.get(c.id)!;
  const 行们 = rows.map(一行);
  const 摆组 = (组: NonNullable<typeof 全组>) => 组.map((g) => ({ s: g.s, n: g.n, rows: g.行.map(一行) }));
  const 全部分组 = 全组 ? 摆组(全组) : null;
  /*
    业务员看得到的不在公海的客户就是自己名下的：两份 50 位一模一样。同一个数组交给页面，RSC 只写一遍
    （11-14 体验优化：客户详情每次少十几 KB）；有一位不同就照旧各给各的
  */
  const 同一份 = 我的.length === rows.length && 我的.every((c, i) => c.id === rows[i].id);
  return {
    data: {
      total: 非公海数,
      客户状态: 状态字典 ? { 顺序: 状态字典.filter((x) => x.active).map((x) => x.name), 颜色: 客户状态色表(状态字典) } : null,
      rows: 行们,
      mineRows: 同一份 ? 行们 : 我的.map(一行),
      ...(我的总数 !== undefined ? { mineTotal: 我的总数 } : {}),
      ...(企业 ? { weekEnabled: true as const } : {}),
      ...(全部分组 && 我组 ? { 分组: { 全部: 全部分组, 我的: 我组 === 全组 ? 全部分组 : 摆组(我组) } } : {}),
      ...(身份.名下空 ? { 默认参与: true as const } : {}),
    },
    默认页签: 身份.有可见项 || 身份.名下空 ? "全部" : "我的",
  };
}

/**
 * 企业版「本周要跟」：点「本周」页签时才拉（/api/roster/customers?week=1），不挂在每次进详情的请求上（F-085 审查必改 3）。
 * 候选 = 客户计划 ∪ 能看的进行中项目下一步（截止 = 北京今天零点 + 8 天，页面再精确筛）：
 * 先「北京今天 00:00 起」按截止升序、再逾期按降序（排候选），项目每段取 项目候选上限；项目查询排除公海客户（占名额）。
 * 客户先只取 id（按列表条件过滤、保序），weekTotal = 可见候选总数；再截前 本周要跟上限 位取整行
 */
async function 本周要跟数据未打码(现在: Date = new Date()): Promise<{ weekRows: CustomerRosterData["rows"]; weekTotal: number; 周组数?: CustomerRosterData["周组数"] }> {
  const me = await requireUser();
  // 门控与 weekEnabled 同源（名单数据里 weekEnabled 就是 企业版() 的结果）：本函数是同文件里 weekEnabled 的消费端；非企业版直接调也不扫表，回空。
  // 已有 企业版() 调用点 +1（capability-guard 基线 +1，理由：语义是「企业版才有的接口」、无对应能力 key，与 12-16 T-0392 同类）
  if (!有规矩("首页和外壳")) return { weekRows: [], weekTotal: 0 };
  const 零点 = 北京今天零点(现在);
  const 截止 = new Date(零点.getTime() + 8 * 86_400_000); // 北京今天零点 + 8 天 = 第 7 天（含今天共 8 个自然日）末，与页面「今天 + 7 天 23:59」同口径
  const 今起 = (k: "plannedAt" | "nextStepAt") => ({ [k]: { gte: 零点, lt: 截止 } });
  const 逾期 = (k: "plannedAt" | "nextStepAt") => ({ [k]: { lt: 零点 } });
  const 计划查 = (时间: object, 序: "asc" | "desc") => prisma.followPlan.findMany({ where: { done: false, ...时间 }, orderBy: { plannedAt: 序 }, select: { customerId: true, plannedAt: true }, take: 项目候选上限 });
  const 项目查 = (时间: object, 序: "asc" | "desc") =>
    prisma.project.findMany({ where: { ...进行中有下一步, ...时间, customer: { pool: { is: null } } }, orderBy: [{ nextStepAt: 序 }, { id: 序 }], select: { customerId: true, nextStepAt: true }, take: 项目候选上限 });
  const [列表条件, 计划们, 项目们] = await Promise.all([
    客户筛选条件({}, me.id),
    Promise.all([计划查(今起("plannedAt"), "asc"), 计划查(逾期("plannedAt"), "desc")]).then((x) => x.flat()),
    Promise.all([项目查(今起("nextStepAt"), "asc"), 项目查(逾期("nextStepAt"), "desc")]).then((x) => x.flat()),
  ]);
  const 候选 = 排候选(
    [
      ...计划们.map((x) => ({ customerId: x.customerId, 时刻: x.plannedAt.getTime() })),
      ...项目们.flatMap((x) => (x.customerId && x.nextStepAt ? [{ customerId: x.customerId, 时刻: (下一步有效时刻(x.nextStepAt) ?? x.nextStepAt).getTime() }] : [])),
    ],
    零点.getTime(),
  );
  // 只取 id 看谁可见（列表条件 + 软删由扩展带上），保候选的顺序
  const 可见 = (await 分段查(候选, (段) => prisma.customer.findMany({ where: { AND: [列表条件, { id: { in: 段 } }] }, select: { id: true } }), { 保序: (r) => r.id })).map((r) => r.id);
  const 取 = await 分段查(可见.slice(0, 本周要跟上限), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 字段 }), { 保序: (r) => r.id });
  const 尺 = await 组尺(me, 列表条件);
  const 一行 = await 造行函数(me, true, 取);
  const 组of = 认组(尺, 取.map((c) => c.id));
  const 周组数 = 数各组(尺, 可见);
  return { weekRows: 取.map((c) => ({ ...一行(c), 组: 组of.get(c.id) })), weekTotal: 可见.length, 周组数 };
}

/** 项目详情中栏名单的数据（同上：@pane/projects/(detail)/layout.tsx 和 /api/roster/projects 共用）；不是企业版、项目模式关着回 null */
async function 项目名单数据未打码(): Promise<ProjectRosterData | null> {
  const me = await requireUser();
  if (!有规矩("首页和外壳") || (await getBusiness()).projectMode !== true) return null;
  const 规则 = await 生效组织规则();
  const 名单 = await 读名单项目(me, 字典of(true, 规则.阶段.出口叫法));
  // 点一行直接去项目页会跳去的客户页（跳转优化 PR-A 3703 实操补）：不经过 /projects/<id> 再 replace 那段空正文；拿不准的照旧 /projects/<id>
  return { ...名单, rows: await 补项目去(me, 名单.rows, (r) => r.id) };
}

export async function 客户名单数据(...a: Parameters<typeof 客户名单数据未打码>): ReturnType<typeof 客户名单数据未打码> {
  return 名字打过码(await 客户名单数据未打码(...a));
}

export async function 本周要跟数据(...a: Parameters<typeof 本周要跟数据未打码>): ReturnType<typeof 本周要跟数据未打码> {
  return 名字打过码(await 本周要跟数据未打码(...a));
}

export async function 项目名单数据(...a: Parameters<typeof 项目名单数据未打码>): ReturnType<typeof 项目名单数据未打码> {
  return 名字打过码(await 项目名单数据未打码(...a));
}
