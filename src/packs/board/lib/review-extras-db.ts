import type { Prisma } from "@/generated/prisma";
import { 复盘在跟口径, 统计起算条件, 统计起算客户条件 } from "@/lib/biz-core/stats-start";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 统计按未收窄范围算 } from "@/lib/biz-core/coach-scope-stats";
import { 包库带原始 } from "@/lib/pack-db";
import { 读客户, 读人员, 读项目 } from "@/lib/pack-read";
import { 未分类原因名 } from "@/lib/project-core/blocker-rules";
import { 分段查 } from "@/lib/sql-chunk";
import { 展开金额遮, 新增金额遮名单 } from "@/lib/project/amount-mask";
import { 看全部 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 我超时未跟进们, 超时自动转开着 } from "@/lib/enterprise/reply-overdue";
import { dayjs } from "@/lib/utils";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 项目回收日, 算超时要的, 超时成员线, 补回收起点留痕 } from "@/lib/project-core/reclaim-day";
import { 超时回收在跑 } from "@/lib/project-core/timeout";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 即将逾期, 即将逾期紧筛 } from "@/lib/project/home-cards";
import { 首页卡条件 } from "@/lib/project-core/home-cards";
import { 暂未跟进负责人们 } from "@/lib/biz-core/home-card-people";
import { 卡点看板范围 } from "@/lib/biz-core/blocker";
import { 复盘待办计数, 复盘逾期按人of } from "@/packs/board/lib/board-todos-db";
import { 补项目去 } from "@/lib/project/customer-detail-direct";
import { 仅记录用的 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";

import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
type 谁 = { id: string; role: string };
import {
  负责人条件, 回收条们, 按负责人数, 按节点数, 排卡点分布, 排客户分布, 算回款, 预警最多, 缺沟通最多,
  type 按人异常, type 回收提醒, type 预警行, type 缺沟通, type 卡点分布, type 复盘概况, type 客户分布,
} from "@/lib/project/review-extras";

const prisma = 包库带原始("看板");

/**
 * 复盘页 11-01 版式融合多出来的几块取数（口径在 review-extras.ts）。
 * 范围 = 看板的人 给的那一圈（只看了某个人 = 他；老板、总管理员 = undefined 不限），按项目负责人筛；
 * 走带限定的 prisma（同首页卡、项目页）；卡点包在 看全部 里、范围同卡点看板（blocker.ts 卡点看板范围，按卡点的角色开关）。
 */

type 范围 = string | readonly string[] | undefined;
const 名 = (u: { name: string | null; email: string }) => u.name || u.email;

async function 叫们(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const us = await 读人员("看板").user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, email: true } });
  return new Map(us.map((u) => [u.id, 名(u)]));
}

/**
 * 3 天内回公海的项目：任务页签的「回收提醒」（按节点几条）和数据页签的「超时预警」（最早的几个）同一次查。
 * 库里先用首页卡同一个筛（即将逾期紧筛），再逐个算回收日（同 即将逾期的项目）
 */
async function 将回公海of内(范围: 范围, 今: Date = new Date(), 我?: 谁): Promise<{ 提醒: 回收提醒; 预警: 预警行[] }> {
  const 规则 = await 生效组织规则();
  const 字典 = 字典of(有规矩("看板"));
  const 粗 = 即将逾期紧筛(规则, 字典, 今);
  if (!粗) return { 提醒: 回收条们(规则, 字典, new Map()), 预警: [] };
  const 人 = 负责人条件(范围);
  // 没填业务线的按负责人的线算天数（同首页卡、项目列表；审核 11-18 统计 P2-1）
  const 起算 = await 统计起算条件();
  const [查到, 成员] = await Promise.all([读项目("看板").project.findMany({ where: { AND: [粗, ...(人 ? [人] : []), ...(起算 ? [起算] : [])] }, select: 算超时要的 }).then((x) => 补回收起点留痕(x, prisma, 今)), 超时成员线(规则)]);
  const 们 = 查到
    .map((p) => ({ p, 日: 项目回收日(规则, p, 成员) }))
    .filter((x): x is { p: typeof x.p; 日: string } => !!x.日 && 即将逾期(x.日, 今))
    .sort((a, b) => a.日.localeCompare(b.日) || a.p.name.localeCompare(b.p.name, "zh"));
  const 前几 = 们.slice(0, 预警最多);
  const 叫 = await 叫们(前几.map((x) => x.p.ownerId));
  return {
    提醒: 回收条们(规则, 字典, 按节点数(们.map((x) => x.p), 字典)),
    预警: await 直达(我, 前几.map(({ p, 日 }) => ({ id: p.id, 名: p.name, 节点: p.node, 负责人: 叫.get(p.ownerId) ?? "—", 回收日: 日, 阶段: p.phase }))),
  };
}

/** 还没沟通过的项目：首页「暂未跟进」同一个条件，这一圈负责的，最近建的在前 */
async function 缺沟通of内(范围: 范围, 我?: 谁): Promise<缺沟通> {
  const 规则 = await 生效组织规则();
  const 人 = 负责人条件(范围);
  // 只认现负责人记的沟通（同首页卡，home-cards.ts 现负责人没记过沟通）：这一圈负责人；不限 = 在推项目的全部负责人
  const 负责人们 = await 暂未跟进负责人们(范围 === undefined ? undefined : typeof 范围 === "string" ? [范围] : 范围);
  const 起算 = await 统计起算条件();
  const where = { AND: [首页卡条件("no-follow", 规则, 字典of(有规矩("看板")), new Date(), 负责人们), ...(人 ? [人] : []), ...(起算 ? [起算] : [])] };
  const [总数, 们] = await Promise.all([
    读项目("看板").project.count({ where }),
    读项目("看板").project.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 缺沟通最多,
      select: { id: true, name: true, node: true, ownerId: true, createdAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
    }),
  ]);
  const 叫 = await 叫们(们.map((p) => p.ownerId));
  return {
    总数,
    行: await 直达(我, 们.map((p) => ({ id: p.id, 名: 公海名打码(p.name, !!p.customer?.pool), 客户: p.customer ? 公海名打码(客户显名(p.customer), !!p.customer.pool) : "—", 节点: p.node, 负责人: 叫.get(p.ownerId) ?? "—", 建于: p.createdAt.toISOString() }))),
  };
}

/** 给了 我：每行补上 项目去（项目页会跳去的最终地址，跳转优化 PR-A：点了不经过重定向那段空白）；没给照原样 */
const 直达 = <T extends { id: string }>(我: 谁 | undefined, 行们: T[]): Promise<(T & { 项目去?: string })[]> | T[] =>
  我 ? 补项目去(我, 行们, (r) => r.id) : 行们;

/**
 * 卡点分布：未解决的，同卡点看板那一圈（卡点看板范围）。
 * 「按主体」这一列实际装的是阻碍原因（T-0081 起，同卡点页按原因计数：读原因关联表、一个卡点挂几个原因各算一次；没挂原因的进「未分类（老数据）」）；
 * 总数 = 卡点条数（按状态加起来），不是原因数之和。三次 groupBy / count，不读全量。卡点没开 = 空
 */
export async function 卡点分布of(me: 谁): Promise<卡点分布> {
  const 范围 = await 卡点看板范围(me);
  if (!范围) return { 总数: 0, 按主体: [], 按状态: [] };
  const 起算 = await 统计起算条件();
  // 卡点挂在项目上：按项目建档日截（228）；没设 = 条件不变
  const where = { AND: [范围, { status: { not: "已解决" } }, ...(起算 ? [{ project: 起算 }] : [])] };
  return 看全部(async () => {
    const [原因数, 未分类数, 状态们] = await Promise.all([
      读项目("看板").entBlockerReasonLink.groupBy({ by: ["reasonId"], where: { blocker: where }, _count: { _all: true } }),
      读项目("看板").entBlocker.count({ where: { AND: [where, { reasons: { none: {} } }] } }),
      读项目("看板").entBlocker.groupBy({ by: ["status"], where, _count: { _all: true } }),
    ]);
    const 名们 = await 分段查(原因数.map((r) => r.reasonId), (段) => 读项目("看板").entBlockerReason.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
    const 名of = new Map(名们.map((r) => [r.id, r.name]));
    const 主体们 = [
      ...原因数.map((r) => ({ obstacle: 名of.get(r.reasonId) ?? "—", _count: r._count })),
      ...(未分类数 ? [{ obstacle: 未分类原因名, _count: { _all: 未分类数 } }] : []),
    ];
    return 排卡点分布(主体们, 状态们);
  });
}

/** 客户分布：这一圈负责的客户（按客户负责人；不含公海，回收站的由软删统一滤掉），按国家、按业务线各一次 groupBy */
export async function 客户分布of(范围: 范围): Promise<客户分布> {
  const 起算 = await 统计起算客户条件();
  const where: Prisma.CustomerWhereInput = {
    pool: { is: null },
    ...(范围 === undefined ? {} : { salesOwnerId: typeof 范围 === "string" ? 范围 : { in: [...范围] } }),
    // 客户按建档日截（228）；没设 = 不加这一项
    ...(起算 ?? {}),
  };
  const [国家们, 线们] = await Promise.all([
    读客户("看板").customer.groupBy({ by: ["addrCountry"], where, _count: { _all: true } }),
    读客户("看板").customer.groupBy({ by: ["bizLine"], where, _count: { _all: true } }),
  ]);
  return 排客户分布(国家们, 线们);
}

/**
 * 数据页签「现在」最上面那排 + 卡点分布 + 超时预警。
 * 范围 给项目和任务（同图表）；卡点按 me 的卡点看板那一圈
 */
export async function 复盘概况of(
  范围: 范围,
  me: 谁,
  本位币: string,
  now: ReturnType<typeof dayjs> = dayjs(),
): Promise<{ 概况: 复盘概况; 预警: 预警行[]; 分布: 卡点分布 }> {
  const 人 = 负责人条件(范围);
  // 统计起算日（T-0220）：建档在起算日前的不进在跟 / 待认领 / 回款；没设 = 不加条件
  const 起算 = await 统计起算条件();
  // 金额第二刀 C：「财务管理」开着，回款按各笔款到日汇率折本位币（只在本位币是 CNY 时）；关着一字不差
  const 折算 = 回款汇率开着() && 本位币 === "CNY";
  // 财务板块开着：已回款减掉已确认的退款（外币按原到账的汇率，要 id 找原到账）；关着不查
  const 减退 = 财务板块开着();
  const 圈 = (w: object) => ({ AND: [w, ...(人 ? [人] : []), ...(起算 ? [起算] : [])] });
  const [在跟, 待认领, 计数, 分布, 钱们原, 回公海, 规则] = await Promise.all([
    // 在跟：仅记录用的（X-147，还停在潜客培育）不算在推、不数；历史分析回填的照旧算（这一格从来就数它们，口径不跟着改）
    // 待认领（pending-claim.ts，E-564）不算在跟，下一行单列
    读项目("看板").project.count({ where: 圈(复盘在跟口径().在跟) }),
    读项目("看板").project.count({ where: 圈({ result: null, pooledAt: null, NOT: 仅记录用的, ...待认领条件() }) }),
    复盘待办计数(范围, now),
    卡点分布of(me),
    读项目("看板").project.findMany({
      where: 圈({ pooledAt: null, OR: [{ contractAmount: { gt: 0 } }, { entPayments: { some: {} } }, ...(多合同开着() ? [{ entContracts: { some: { status: "生效" } } }] : [])] }),
      select: { id: true, contractAmount: true, contractCurrency: true, currency: true, result: true, exceptionCategoryId: true, entPayments: { select: { currency: true, amount: true, ...(折算 ? { fxRate: true } : {}), ...(减退 ? { id: true } : {}) } }, ...(减退 ? { entRefunds: { where: { status: "已确认" }, select: { paymentId: true, currency: true, amount: true } } } : {}) },
    }),
    将回公海of(范围, now.toDate(), me),
    生效组织规则(),
  ]);
  // E-1266：市场管理 / 渠道运营看的人：公海里的（本查询已排除）、下级建别人负责的项目，合同和回款不计入已回款 / 待回款
  const 名单 = await 新增金额遮名单(me);
  // 多合同开着时合同金额取合计（关着原样返回、不查库）；读合同金额清单第 5 项
  const 钱们 = await 换合同合计(钱们原);
  const 遮们 = 名单.size ? await 展开金额遮(名单, 钱们.map((r) => r.id)) : null;
  const 回款 = 算回款(遮们 ? 钱们.filter((r) => !遮们.has(r.id)) : 钱们, 本位币, 折算);
  return {
    概况: {
      在跟,
      待认领,
      逾期任务: 计数.overdue,
      未解决卡点: 分布.总数,
      已回款: 回款.已回款,
      待回款: 回款.待回款,
      外币项目: 回款.外币项目,
      ...(回款.减了退款 ? { 减了退款: true as const } : {}),
      ...(财务板块开着() && 凭证开着() ? { 含没确认的: true as const } : {}),
      ...(折算 ? { 回款折算: true as const, 无率笔数: 回款.无率笔数 ?? 0 } : {}),
      将回公海: 超时回收在跑(规则) ? 回公海.提醒.总数 : null,
      ...(回公海.提醒.接管 ? { 回收接管: true as const } : {}),
    },
    预警: 回公海.预警,
    分布,
  };
}

/**
 * 「超时未跟进」的项目（业务负责人定的专有说法，P-转-36 / 41 / 48）：线索阶段、分给该销售后过了指定回复时间（没填的按分配时刻起算）仍没有跟进记录，
 * 提醒已发出、链还在走的，含转满 3 次留在手里的。判定全走 我超时未跟进的（首页待办同一个函数，不另写一套）。
 * 范围 = 看板的人 给的那一圈，不扩大；「超时自动转」开关没开 = null（界面写「—」）
 */
export type 超时未跟行 = { id: string; 名: string; 负责人id: string; 负责人: string; 回复时间: Date | null; 按分配: boolean; 分配于: Date | null };
async function 超时未跟项目of内(范围: 范围): Promise<超时未跟行[] | null> {
  if (!(await 超时自动转开着())) return null;
  const 人 = 负责人条件(范围);
  // 先圈出可能有的负责人（链还在走、提醒已发的线索），再逐人走判定函数
  const 候选 = await 读项目("看板").project.findMany({
    where: { AND: [{ phase: "线索", result: null, pooledAt: null, replyOverdue: { is: { stoppedAt: null, overdueAt: { not: null } } } }, ...(人 ? [人] : [])] },
    select: { ownerId: true },
    distinct: ["ownerId"],
  });
  const ids = 候选.map((x) => x.ownerId);
  // 批量判（公共查询只跑一次，不再逐人并发各发一轮）
  const [叫, 各人] = await Promise.all([叫们(ids), 我超时未跟进们(ids)]);
  const 行们 = ids.flatMap((id) => [...(各人.get(id) ?? [])].map((r) => ({ id: r.id, 名: r.name, 负责人id: id, 负责人: 叫.get(id) ?? "—", 回复时间: r.replyEndAt ?? r.replyStartAt, 按分配: r.按分配, 分配于: r.分配于 })));
  // 统计起算日（E-1372）：按项目建档日过滤最后的结果行，列上的数 = 点开的行数；没设 = 原样
  const 起算 = await 统计起算条件();
  if (!起算 || !行们.length) return 行们;
  const 留 = new Set((await 分段查(行们.map((r) => r.id), (段) => 读项目("看板").project.findMany({ where: { AND: [{ id: { in: 段 } }, 起算] }, select: { id: true } }))).map((x) => x.id));
  return 行们.filter((r) => 留.has(r.id));
}

/**
 * 数据页签「按负责人」表的两列异常数（UI-03 2-一-3c）：逾期任务（任务页签「逾期」卡同口径）和超时未跟（见 超时未跟项目of，开关没开 = null）。
 * 范围 = 表同一圈（看板的人 给的），不扩大。不跟导入批次走
 */
export async function 按人异常of(范围: 范围, 今: Date = new Date()): Promise<按人异常> {
  const [逾期, 超时们] = await Promise.all([复盘逾期按人of(范围, dayjs(今)), 超时未跟项目of(范围)]);
  return { 逾期, 超时: 超时们 ? 按负责人数(超时们.map((x) => ({ ownerId: x.负责人id }))) : null };
}

/** 点开的明细按未收窄范围列（E-1220：名单照常列出，行数 = 汇总数；点进去走「不在你负责的范围」提示页） */
export const 将回公海of = (...a: Parameters<typeof 将回公海of内>): ReturnType<typeof 将回公海of内> => 统计按未收窄范围算(() => 将回公海of内(...a));

/** 点开的明细按未收窄范围列（E-1220：名单照常列出，行数 = 汇总数；点进去走「不在你负责的范围」提示页） */
export const 缺沟通of = (...a: Parameters<typeof 缺沟通of内>): ReturnType<typeof 缺沟通of内> => 统计按未收窄范围算(() => 缺沟通of内(...a));

/** 点开的明细按未收窄范围列（E-1220：名单照常列出，行数 = 汇总数；点进去走「不在你负责的范围」提示页） */
export const 超时未跟项目of = (...a: Parameters<typeof 超时未跟项目of内>): ReturnType<typeof 超时未跟项目of内> => 统计按未收窄范围算(() => 超时未跟项目of内(...a));
