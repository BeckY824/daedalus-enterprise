/**
 * 冷项目分档提醒（M-公海-22 / 26 / 44）：项目没动静满「抄上级」天（默认 120）起抄直属上级，满「推总管理」天（默认 210）起推条线总管理裁决。
 * 只出行、不发：每天 08:00 那一遍三态每日汇总（tri-state-notice.ts 发三态提醒）并进同一条，一人一天一条（M-公海-26）；没有自己的水位和表，
 * 每天按当天的事实现算，同一项目同一档一天只进一行（合并 key 带档，N 只数本档项目）；客户负责人驻场暂缓中的客户不出行（同客户页，判客户负责人而非项目负责人）；清冷（记了挂项目的沟通 / 换节点）后下一天算不出来，自然停。
 * 负责人那一层（M-公海-22 / 44，满「标冷」天起）发项目当前负责人，同一客户同一负责人合一行；负责人停用了不发这一行；
 * 他本人同时收到上级 / 总管理那档行时，负责人那一层只扣掉那一档的项目，其余档合成负责人行（数相加，天取最大）。负责人停用了，上级照 T12 找他停用前的直属上级（tri-state-people.ts）。
 * 天数用组织规则里的配置值（含端点 >=，M-公海-41）。只在项目能力开着、客户活跃时有（冷项目只在客户活跃时标）。
 */
import { prisma } from "@/lib/prisma";
import { 能力, 能力表 } from "@/lib/capability";
import type { 组织规则 } from "@/lib/project/org-rules";
import type { 组织 } from "./org";
import { 通知里的客户名 } from "./notice-mask";
import { 读冷项目 } from "./tri-state-detail";
import { 分批, 离职交接中的 } from "./tri-state-db";
import { 读驻场暂缓, 客户在暂缓, 现在暂缓中 } from "./tri-state-onsite";
import { beijingDay } from "@/lib/business-clock";
import { 找条线总管理, 找直属上级, 本人在职, 原负责人上级 } from "./tri-state-people";
import { 读顺延次数, 三选一天, 顺延上限, 读三选一结果, 读驳回时天数 } from "./cold-project-choice";
import { 待审批的项目ids } from "./release-cap";
import { 冷项目新节奏开, 新节奏档, 再提天, 停滞日 } from "./cold-rhythm";

/** 一行：某位客户名下、同一位负责人的几个冷项目（同一档） */
export type 冷项目行 = { 客户名: string; 负责人: string; 数: number; 天: number };
/** 三选一结果（只发直属上级，进当天汇总，E-908）：谁选了什么 */
export type 三选一结果行 = { 客户名: string; 负责人: string; 选择: string };
/** 待选 = 180+30n 天起负责人要三选一（需你处理）；代管 = 负责人已停用、标冷提醒改发原直属上级（E-907）；结果 = 下属三选一的结果 */
export type 冷项目收件 = { 负责: 冷项目行[]; 上级: 冷项目行[]; 总管: 冷项目行[]; 待选: 冷项目行[]; 代管: 冷项目行[]; 结果: 三选一结果行[] };

/** 算今天每个收件人该收的冷项目行（项目能力关着 / 没有冷项目 = 空 Map）。规则里没有冷项目那块（老记号）按默认 */
export async function 冷项目分档(org: 组织, 规则: 组织规则, 现在: Date, 上一遍: Date): Promise<Map<string, 冷项目收件>> {
  const 出 = new Map<string, 冷项目收件>();
  if (!能力(能力表.项目) || !冷项目新节奏开()) return 出; // 新节奏开关关 = 不出冷项目提醒（和 c2 现状一致）
  const 档 = 新节奏档;
  const 取 = (u: string) => { let s = 出.get(u); if (!s) { s = { 负责: [], 上级: [], 总管: [], 待选: [], 代管: [], 结果: [] }; 出.set(u, s); } return s; };
  // 结束 / 放回后项目已不在冷项目里，结果行也要发（不能因为没有冷项目就提前返回）
  const 收结果 = async () => {
    // 三选一结果只通知直属上级、进当天汇总（E-908），不通知条线总管理
    for (const r of await 读三选一结果(现在)) {
      const u = 原负责人上级(org, r.负责人); // 无上级就跳过，不兜底到条线总管理（E-908）
      if (u) 取(u).结果.push({ 客户名: r.客户名, 负责人: r.负责人, 选择: r.选择 });
      // 3 次用完后选的结束 / 放回：抄条线总管理（E-989）；直属上级与总管理是同一人的不重复
      if (r.用满) for (const t of 找条线总管理(org, r.线, r.负责人)) if (t !== u) 取(t).结果.push({ 客户名: r.客户名, 负责人: r.负责人, 选择: r.选择 });
    }
  };
  const 项目们 = await prisma.project.findMany({
    where: {
      phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" },
      customer: { deletedAt: null, pool: { is: null }, poolInvalidAt: null, entClock: { is: { state: "活跃" } } },
    },
    select: { id: true, ownerId: true, customerId: true, customer: { select: { id: true, salesOwnerId: true, name: true, shortName: true, customerNo: true, bizLine: true } } },
  });
  if (!项目们.length) { await 收结果(); return 出; }
  // 驻场暂缓（E-671）：客户负责人今天在暂缓中的客户不计冷项目（同客户页 tri-state-detail 用客户.salesOwnerId 判，不是项目负责人）；存档只读一遍
  const 暂缓存 = await 读驻场暂缓();
  const 今天 = beijingDay(现在);
  const 暂缓中 = !!现在暂缓中(暂缓存, 今天);
  const 挂起 = await 离职交接中的(prisma, [...new Set(项目们.map((p) => p.customerId))]);
  const 天们: Record<string, number> = {};
  const 已选放回 = new Set(await 待审批的项目ids(prisma));
  for (const 批 of 分批(项目们.filter((p) => !挂起.has(p.customerId) && !(暂缓中 && 客户在暂缓(暂缓存, 今天, p.customer.salesOwnerId, p.customerId))).map((p) => p.id), 300)) Object.assign(天们, await 读冷项目(批, 现在));
  const 顺延 = await 读顺延次数(天们, 现在);
  // 审批期间过了推总管日、之后被驳回的：推总管日顺延到 驳回日 + 7 天（总控 12-06）
  const 驳回天 = await 读驳回时天数(项目们.map((p) => ({ id: p.id, ownerId: p.ownerId, customerId: p.customerId })), 天们, 现在);
  // 每个项目先按天数定档（>=推总管理 总管；>=抄上级 上级；其余只负责人），合并 key = 客户 + 负责人 + 档，N 和天数只数本档项目
  const 上级行们 = new Map<string, { 行: 冷项目行; 线: string | null }>();
  const 总管行们 = new Map<string, { 行: 冷项目行; 线: string | null }>();
  type 档计 = { 数: number; 天: number };
  const 负责们 = new Map<string, { 客户名: string; 负责人: string; 线: string | null; 档: Record<"标冷" | "上级" | "总管", 档计 | null> }>();
  const 待选们 = new Map<string, 冷项目行>();
  const 并 = (m: Map<string, { 行: 冷项目行; 线: string | null }>, k: string, 天: number, p: (typeof 项目们)[number]) => {
    const 有 = m.get(k);
    if (有) { 有.行.数++; 有.行.天 = Math.max(有.行.天, 天); return; }
    m.set(k, { 行: { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 数: 1, 天 }, 线: p.customer.bizLine });
  };
  // 补发只认「上一遍提醒之后才驳回」的（每次驳回只补一次）；补发也要求卡片当前在显示（走到这里的才补）；上一遍时刻必传，由 tri-state-notice 一处按 上一遍时刻 / 水位日 / 现在 - 24h 兜底
  const 下限 = 上一遍.getTime();
  const 刚驳回 = (id: string) => { const 记 = 驳回天.get(id)?.时刻.getTime(); return 记 !== undefined && 记 > 下限 && 记 <= 现在.getTime(); };
  for (const p of 项目们) {
    const 天 = 天们[p.id];
    if (天 === undefined || 天 < 档.标冷) continue;
    const k = `${p.customerId}\n${p.ownerId}`;
    const n = 顺延.get(p.id) ?? 0;
    // 新节奏：卡不因推总管而收回（E-989 3 次用完仍出卡，只剩结束 / 放回）；总管理在 42 天起、每 7 天再提
    const 推 = Infinity;
    const 提醒日 = 再提天.includes(天) || 停滞日(天, 档);
    const 总管日 = 停滞日(天, 档) || (n >= 顺延上限 && 天 >= 三选一天(档, n) && (天 - 三选一天(档, n)) % 7 === 0);
    if (天 >= 三选一天(档, n) && 天 < 推 && !已选放回.has(p.id) && 本人在职(org, p.ownerId)) {
      // 「需你处理」同标冷节奏：出卡当天一次，之后每满 7 天一次，不每天发（E-908）；上级抄送照常
      // 放回被驳回 / 作废、卡恢复后的第一遍再补一次（驳回在上一遍提醒之后；不在 180+7k 上也发；同一项目一天只一条）
      if ((天 - 三选一天(档, n)) % 7 === 0 || 刚驳回(p.id)) {
        const 有 = 待选们.get(k);
        if (有) { 有.数++; 有.天 = Math.max(有.天, 天); } else 待选们.set(k, { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 数: 1, 天 });
      }
      if (提醒日) 并(上级行们, `${k}\n上级`, 天, p);
      if (总管日) 并(总管行们, `${k}\n总管`, 天, p);
      continue;
    }
    let 负 = 负责们.get(k);
    if (!负) { 负 = { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 线: p.customer.bizLine, 档: { 标冷: null, 上级: null, 总管: null } }; 负责们.set(k, 负); }
    // 已选放回、等上级审批 = 已选：不推条线总管理（E-908），照上级那档算
    const 名: "标冷" | "上级" | "总管" = "标冷";
    // 负责人那一层：标冷当天提醒一次，之后没处理每满 7 天一次（E-907）；上级 / 总管那几行不受这条限
    const 到点 = 提醒日;
    const 计 = 负.档[名];
    // 放回挂审批期间（已选放回）不再给负责人发「记一条沟通或推进节点」（E-908）；上级 / 总管行不受影响
    if (!到点 || 已选放回.has(p.id)) { /* 今天不提醒负责人 */ } else if (计) { 计.数++; 计.天 = Math.max(计.天, 天); } else 负.档[名] = { 数: 1, 天 };
    if (总管日) 并(总管行们, `${k}\n总管`, 天, p);
    // 负责人已停用且今天已有「代管」行（到点）的项目：上级不再另收「抄送」行（同一批人收两条）
    if (提醒日 && !(到点 && !已选放回.has(p.id) && !本人在职(org, p.ownerId))) 并(上级行们, `${k}\n上级`, 天, p);
  }
  // 上级行和总管行装的是不同项目，各发一行不算重发；负责人本人收到哪一档的高档行，只扣掉负责人那一层里的那一档
  for (const [k, { 行, 线 }] of 总管行们) {
    const 前缀 = k.slice(0, -"\n总管".length);
    for (const u of 找条线总管理(org, 线, 行.负责人)) {
      取(u).总管.push(行);
      if (u === 行.负责人) 负责们.get(前缀)!.档.总管 = null;
    }
  }
  for (const [k, { 行, 线 }] of 上级行们) {
    const 前缀 = k.slice(0, -"\n上级".length);
    for (const u of 找直属上级(org, 线, 行.负责人)) {
      取(u).上级.push(行);
      if (u === 行.负责人) 负责们.get(前缀)!.档.上级 = null;
    }
  }
  for (const 负 of 负责们.values()) {
    const 剩 = Object.values(负.档).filter((x): x is 档计 => !!x);
    if (!剩.length) continue;
    const 行: 冷项目行 = { 客户名: 负.客户名, 负责人: 负.负责人, 数: 剩.reduce((a, x) => a + x.数, 0), 天: Math.max(...剩.map((x) => x.天)) };
    if (本人在职(org, 负.负责人)) 取(负.负责人).负责.push(行);
    else for (const u of 找直属上级(org, 负.线, 负.负责人)) 取(u).代管.push(行); // 负责人已停用：标冷提醒发原直属上级（E-907）
  }
  for (const 行 of 待选们.values()) 取(行.负责人).待选.push(行);
  await 收结果();
  return 出;
}

/** 汇总正文里的行（文案对齐三态每日汇总：「客户名」…，负责人 X）；上级那档抄送、总管理那档需裁决 */
export function 冷项目行文字(行: 冷项目行, 档: "负责" | "上级" | "总管" | "待选" | "代管", 名: (id: string) => string, 天数: { 标冷: number; 抄上级: number; 推总管理: number; 三选一?: number }): string {
  if (档 === "待选") return `需你处理：「${行.客户名}」有 ${行.数} 个冷项目超过 ${天数.三选一 ?? 180} 天没动静，到客户详情的项目页签选结束项目、放回公海${行.天 >= 三选一天(新节奏档, 顺延上限) ? "（继续跟已用满，只能结束或放回）" : "或继续跟"}`;
  if (档 === "代管") return `「${行.客户名}」有 ${行.数} 个冷项目超过 ${天数.标冷} 天没动静，负责人 ${名(行.负责人)}，请安排项目转让`;
  if (档 === "负责") return `「${行.客户名}」有 ${行.数} 个冷项目超过 ${天数.标冷} 天没动静，记一条沟通或推进节点即可${行.天 >= 天数.推总管理 ? "（项目停滞）" : "（项目即将停滞）"}`;
  const 说 = 档 === "总管" ? `项目停滞，需裁决` : 行.天 >= 天数.推总管理 ? `项目停滞，抄送你` : `项目即将停滞，抄送你`;
  const 满 = 档 === "总管" ? 天数.推总管理 : 天数.抄上级; // 新节奏下 抄上级 = 标冷 = 21
  return `「${行.客户名}」有 ${行.数} 个冷项目超过 ${满} 天没动静（${说}），负责人 ${名(行.负责人)}`;
}
