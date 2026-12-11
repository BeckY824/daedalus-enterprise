/**
 * 冷项目分档提醒（M-公海-22 / 26 / 44）：项目没动静满「抄上级」天（默认 120）起抄直属上级，满「推总管理」天（默认 210）起推条线总管理裁决（三档都走到档一次、没处理每满 7 天再提）。
 * 只出行、不发：每天 08:00 那一遍三态每日汇总（tri-state-notice.ts 发三态提醒）并进同一条，一人一天一条（M-公海-26）；没有自己的水位和表，
 * 每天按当天的事实现算，同一项目同一档一天只进一行（合并 key 带档，N 只数本档项目）；客户负责人驻场暂缓中的客户不出行（同客户页，判客户负责人而非项目负责人）；清冷（记了挂项目的沟通 / 换节点）后下一天算不出来，自然停。
 * 提醒节奏（E-907 三，M-公海-22）：负责人那一层从「标冷」天起、抄上级那一层从「抄上级」天起、推总管理那一层从「推总管理」天起，各自到档当天提一次，没处理每满 7 天再提（冷命中，夜扫漏跑次日补、同一坎不重复）；
 * 第 210 天起抄上级那一层停发，只剩总管理那一行（设计取舍）。处理（记挂项目的沟通 / 换节点）后天数归零，自然停。
 * 负责人那一层发项目当前负责人，同一客户同一负责人合一行；负责人已停用的，这一行改发他停用前的直属上级（代收，找人同 T12，tri-state-people.ts），不发给停用账号；
 * 同一人同一项目当天只出一行：他同时收到上级 / 总管理那档行的项目，从负责人行（代收行）里扣掉，其余合成一行（数相加，天取最大）。
 * 天数用组织规则里的配置值（含端点 >=，M-公海-41）。只在项目能力开着、客户活跃时有（冷项目只在客户活跃时标）。
 */
import { prisma } from "@/lib/prisma";
import { 能力, 能力表 } from "@/lib/capability";
import type { 组织规则 } from "@/lib/project/org-rules";
import { 默认三态规则 } from "@/lib/project/org-rules";
import type { 组织 } from "./org";
import { 通知里的客户名 } from "./notice-mask";
import { 读冷项目 } from "./tri-state-detail";
import { 分批, 离职交接中的 } from "./tri-state-db";
import { 读驻场暂缓, 客户在暂缓, 现在暂缓中们 } from "./tri-state-onsite";
import { beijingDay } from "@/lib/business-clock";
import { 找条线总管理, 找直属上级, 本人在职 } from "./tri-state-people";

/** 一行：某位客户名下、同一位负责人的几个冷项目（同一档） */
/** 天 = 本行项目里最久没动静的实际天数（读冷项目 的北京日界算法，不另算）；序 = 本行最小项目 id，同天数排序的稳定次序 */
export type 冷项目行 = { 客户名: string; 负责人: string; 数: number; 天: number; 序: string };
/** 代收 = 负责人已停用，原发给负责人的那一行改发他停用前的直属上级（找不到往条线总管理、系统管理员兜） */
export type 冷项目收件 = { 负责: 冷项目行[]; 代收: 冷项目行[]; 上级: 冷项目行[]; 总管: 冷项目行[] };

/** 冷项目提醒的再提间隔：到档当天提一次，没处理每满 7 天再提（E-907 三） */
export const 冷项目再提间隔 = 7;

/**
 * 今天该不该提这一档：项目没动静 天 天，这一档从 起 天起算。到档当天（天 = 起）、之后每满 7 天（起 + 7k）命中；
 * 间隔 = 距上次扫成那天隔了几天（夜扫漏跑补扫）：(天 - 间隔, 天] 之间跨过任一个坎就命中一次，水位前进后同一个坎不重复（同待认领提醒 今天命中 的写法）。
 * 处理（记挂项目的沟通 / 换节点）后天数回到 0，自然不再命中。
 */
export const 冷命中 = (天: number, 起: number, 间隔 = 1): boolean => {
  if (天 < 起) return false;
  const 前 = 天 - Math.max(1, 间隔);
  return 前 < 起 || Math.floor((天 - 起) / 冷项目再提间隔) > Math.floor((前 - 起) / 冷项目再提间隔);
};

/**
 * 补扫间隔封顶（防上线 / 恢复当天集中补发）：间隔 >= 7 会让 (天 - 间隔, 天] 必跨过每个项目的某个 7 天坎，在档存量当天全部命中。
 * 封顶 2 = 只补「昨天漏扫」那一天：上线那刻已在途的冷项目（早已超阈值）、钟停摆 / 能力关过 / 水位很旧后恢复，当天每个项目只在自己的 7 天坎上命中（约 1/7，按各自天数错开），
 * 之后每天都是这样，不会一天把所有存量都补发；停机漏掉的提醒只补最近一天（M-公海-26）。同一坎仍只命中一次。
 */
export const 冷补扫封顶 = 2;

type 并行 = { 行: 冷项目行; 线: string | null; ids: string[] };
const 小 = (a: string, b: string) => (a < b ? a : b);

/**
 * 算今天每个收件人该收的冷项目行（项目能力关着 / 没有冷项目 = 空 Map）。规则里没有冷项目那块（老记号）按默认。
 * 间隔 = 距上次扫成那天隔了几天（没有水位 = 1，只算今天）
 */
export async function 冷项目分档(org: 组织, 规则: 组织规则, 现在: Date, 间隔 = 1): Promise<Map<string, 冷项目收件>> {
  间隔 = Math.min(Math.max(1, 间隔), 冷补扫封顶);
  const 出 = new Map<string, 冷项目收件>();
  if (!能力(能力表.项目)) return 出;
  const 档 = 规则.三态.冷项目 ?? 默认三态规则.冷项目;
  const 项目们 = await prisma.project.findMany({
    where: {
      phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" },
      customer: { deletedAt: null, pool: { is: null }, poolInvalidAt: null, entClock: { is: { state: "活跃" } } },
    },
    select: { id: true, ownerId: true, customerId: true, customer: { select: { id: true, salesOwnerId: true, name: true, shortName: true, customerNo: true, bizLine: true } } },
  });
  if (!项目们.length) return 出;
  // 驻场暂缓（E-671）：客户负责人今天在暂缓中的客户不计冷项目（同客户页 tri-state-detail 用客户.salesOwnerId 判，不是项目负责人）；存档只读一遍
  const 暂缓存 = await 读驻场暂缓();
  const 今天 = beijingDay(现在);
  const 暂缓中 = 现在暂缓中们(暂缓存, 今天).length > 0;
  const 挂起 = await 离职交接中的(prisma, [...new Set(项目们.map((p) => p.customerId))]);
  const 天们: Record<string, number> = {};
  for (const 批 of 分批(项目们.filter((p) => !挂起.has(p.customerId) && !(暂缓中 && 客户在暂缓(暂缓存, 今天, p.customer.salesOwnerId, p.customerId))).map((p) => p.id), 300)) Object.assign(天们, await 读冷项目(批, 现在));
  // 每个项目按天数定档：>=推总管理 且今天命中节奏 进总管行；>=抄上级 且今天命中节奏 进上级行；负责人那一层从「标冷」天起、今天命中节奏才进。
  // 合并 key = 客户 + 负责人 + 档，N 只数本档项目
  const 上级行们 = new Map<string, 并行>();
  const 总管行们 = new Map<string, 并行>();
  const 负责们 = new Map<string, { 客户名: string; 负责人: string; 线: string | null; 项: Map<string, number> }>();
  const 并 = (m: Map<string, 并行>, k: string, 天: number, p: (typeof 项目们)[number]) => {
    const 有 = m.get(k);
    if (有) { 有.行.数++; 有.行.天 = Math.max(有.行.天, 天); 有.行.序 = 小(有.行.序, p.id); 有.ids.push(p.id); return; }
    m.set(k, { 行: { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 数: 1, 天, 序: p.id }, 线: p.customer.bizLine, ids: [p.id] });
  };
  for (const p of 项目们) {
    const 天 = 天们[p.id];
    if (天 === undefined || 天 < 档.标冷) continue;
    const k = `${p.customerId}\n${p.ownerId}`;
    if (天 >= 档.推总管理) { if (冷命中(天, 档.推总管理, 间隔)) 并(总管行们, `${k}\n总管`, 天, p); }
    else if (天 >= 档.抄上级 && 冷命中(天, 档.抄上级, 间隔)) 并(上级行们, `${k}\n上级`, 天, p);
    if (冷命中(天, 档.标冷, 间隔)) {
      let 负 = 负责们.get(k);
      if (!负) { 负 = { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 线: p.customer.bizLine, 项: new Map() }; 负责们.set(k, 负); }
      负.项.set(p.id, 天);
    }
  }
  const 取 = (u: string) => { let s = 出.get(u); if (!s) { s = { 负责: [], 代收: [], 上级: [], 总管: [] }; 出.set(u, s); } return s; };
  // 一人同一项目一天只出一行：先记下谁已经收到哪些项目的高档行，负责人那一层（含代收）再扣掉
  const 已收 = new Map<string, Set<string>>();
  const 记 = (u: string, ids: string[]) => { let s = 已收.get(u); if (!s) { s = new Set(); 已收.set(u, s); } for (const id of ids) s.add(id); };
  for (const { 行, 线, ids } of 总管行们.values()) for (const u of 找条线总管理(org, 线, 行.负责人)) { 取(u).总管.push(行); 记(u, ids); }
  for (const { 行, 线, ids } of 上级行们.values()) for (const u of 找直属上级(org, 线, 行.负责人)) { 取(u).上级.push(行); 记(u, ids); }
  for (const 负 of 负责们.values()) {
    // 负责人在职发本人；已停用不发给他，改发他停用前的直属上级（E-907 三；上级也停用 / 没有往条线总管理、系统管理员兜）
    const 在职 = 本人在职(org, 负.负责人);
    for (const u of 在职 ? [负.负责人] : 找直属上级(org, 负.线, 负.负责人)) {
      const 剩 = [...负.项].filter(([id]) => !已收.get(u)?.has(id));
      if (!剩.length) continue;
      取(u)[在职 ? "负责" : "代收"].push({ 客户名: 负.客户名, 负责人: 负.负责人, 数: 剩.length, 天: Math.max(...剩.map(([, 天]) => 天)), 序: 剩.map(([id]) => id).reduce(小) });
    }
  }
  return 出;
}

/** 汇总正文里的行（文案对齐三态每日汇总：「客户名」…，负责人 X）；上级那档抄送、总管理那档需裁决。天数写本行实际最久没动静天数，不写档位门槛（只影响之后生成的正文，已发出的不补发） */
export function 冷项目行文字(行: 冷项目行, 档: "负责" | "代收" | "上级" | "总管", 名: (id: string) => string): string {
  const 久 = 行.数 > 1 ? `最久 ${行.天} 天` : `${行.天} 天`;
  if (档 === "负责") return `「${行.客户名}」有 ${行.数} 个冷项目（${久}没动静），记一条沟通或推进节点即可`;
  if (档 === "代收") return `「${行.客户名}」有 ${行.数} 个冷项目（${久}没动静），负责人 ${名(行.负责人)} 已停用，请安排跟进`;
  const 说 = 档 === "总管" ? `需裁决` : `抄送你`;
  return `「${行.客户名}」有 ${行.数} 个冷项目（${久}没动静，${说}），负责人 ${名(行.负责人)}`;
}

/** 冷项目行排序：实际天数降序，同天数按项目 id（序）再客户名，稳定 */
export function 冷项目行排序<T extends 冷项目行>(行们: readonly { 行: T }[]): typeof 行们 {
  return [...行们].sort((a, b) => b.行.天 - a.行.天 || (a.行.序 < b.行.序 ? -1 : a.行.序 > b.行.序 ? 1 : 0) || a.行.客户名.localeCompare(b.行.客户名));
}
