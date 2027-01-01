import { 分片 } from "@/lib/sql-chunk";
import { 全部里的一行 } from "@/lib/request-rows";
import { 看全部 } from "@/lib/team-scope";
/**
 * 号码出口的打码：企业版字段权限里电话设成「看不到」（藏）的角色，号码打码；其余原样返回。
 *
 * 页面、导出、AI 助手、MCP 出号码都过这一个出口。返回的是函数而不是布尔值，调用点就不必各写一遍三元表达式，
 * 也不会出现「这一页记得打码、那一页忘了」的漂移。
 *
 * 规则「字段权限」没开时 字段权限of 不读库、全是「改」，这里就原样返回。
 * 不走 cookie 的入口（MCP 令牌）必须传 userId：不传就按 cookie 认人，认不到 = 全能改 = 不打码。
 *
 * （原在 lib/shared-ws/current.ts，连同网页共享试用区那一半打码；企业版没有共享区，那一半随之去掉。）
 */
import { 字段权限of } from "@/lib/biz-core/field-perm";
import { 按教练字段 } from "@/lib/biz-core/field-perm-table";
import { 有规矩 } from "@/lib/house-rules";
import { maskPhone } from "@/lib/utils";
import { prisma, defaultClient } from "@/lib/prisma";
import { 公海打码号, 公海打码文字, 号码类种类, 号码型名打码 } from "@/lib/pool-phone-mask";
import { 逐个号码, 逐个微信号 } from "@/lib/biz-core/notice-mask";

export async function 兼教练放行号码(userId?: string): Promise<import("@/lib/biz-core/coach-union-phone").放行号码 | null> {
  if (!有规矩("权限")) return null;
  let id = userId;
  if (id === undefined) {
    try { id = (await (await import("@/lib/auth")).getCurrentUser())?.id; } catch (e) { if (e && typeof e === "object" && "digest" in e) throw e; return null; }
  }
  return (await import("@/lib/biz-core/coach-union-phone")).兼教练可见号码(id);
}

export type 微信出口 = <T extends string | null | undefined>(p: T) => T;

/**
 * 微信号的出口（T-1421）：返回 (客户id) => 出口。纯教练一律只留前 2 位；兼教练只有别的角色看得到的客户看全（没挂客户的也打码）；别的角色原样。
 * 和公海码叠着用不会打两遍（公海打码文字 见 * 就原样）。不传 userId 按 cookie 认人。
 */
export async function 微信脱敏器(userId?: string): Promise<(customerId: string | null | undefined) => 微信出口> {
  const 原样: 微信出口 = (p) => p;
  const 打: 微信出口 = <T extends string | null | undefined>(p: T): T => (p ? (公海打码文字(p) as T) : p);
  if (!有规矩("权限")) return () => 原样;
  let id = userId;
  if (id === undefined) {
    try { id = (await (await import("@/lib/auth")).getCurrentUser())?.id; } catch (e) { if (e && typeof e === "object" && "digest" in e) throw e; return () => 原样; }
  }
  if (!id) return () => 原样;
  const 角色们 = (await (await import("@/lib/biz-core/org")).读组织()).成员.get(id)?.角色们;
  if (角色们 && 按教练字段(角色们)) return () => 打;
  const 放行 = await 兼教练放行号码(id);
  if (!放行) return () => 原样;
  return (cid) => (cid && 放行.客户(cid) ? 原样 : 打);
}

export async function 号码脱敏器(userId?: string): Promise<<T extends string | null>(p: T) => T> {
  const 藏 = (await 字段权限of(userId))("电话") === "藏";
  // 兼教练（E-821）：别的角色给得到的客户的号码按别的角色的字段权限走，其余照教练打码
  const 放行 = await 兼教练放行号码(userId);
  if (放行) return <T extends string | null>(p: T): T => (p && (藏 || !放行.has(p)) ? (maskPhone(p) as T) : p);
  return <T extends string | null>(p: T): T => (藏 && p ? (maskPhone(p) as T) : p);
}

/**
 * 按客户版：这批客户里只因市场下级（含隔级）建过项目才看得到的（T-0527），号码一律藏（不看角色电话权限）；其余照 号码脱敏器。
 * 返回 (客户id) => 出口；没带客户 id（或不在这批里）按原脱敏器。客户号码的出口（列表、搜索、导出、详情、AI、选客户……）都过它，不再直接用 号码脱敏器()
 */
export async function 号码脱敏器按客户(ids: readonly string[], userId?: string): Promise<(customerId: string | null | undefined) => 号码出口> {
  const 基础 = await 号码脱敏器(userId);
  if (!ids.length) return () => 基础 as 号码出口;
  const { 仅市管建项目看得到的 } = await import("@/lib/biz-core/market-built-scope");
  const 仅 = await 仅市管建项目看得到的(defaultClient, [...new Set(ids)]);
  return (cid) => (cid && 仅.has(cid) ? 藏全部号 : 基础) as 号码出口;
}

/**
 * 按客户版（不预知客户 id 的入口：AI 助手、MCP、飞书）：一次取出「这个人名下只因市场下级建过项目才看得到的」全部客户，之后逐客户出口同上。
 * 范围按当前请求的身份算（cookie，或 以谁的身份 包住的令牌 / 飞书发送人），和工具里查客户的限定是同一个人。
 */
export async function 号码脱敏器按客户全集(userId?: string): Promise<(customerId: string | null | undefined) => 号码出口> {
  const 基础 = await 号码脱敏器(userId);
  const { 现在的限定 } = await import("@/lib/team-scope");
  const 仅 = (await 现在的限定(defaultClient)).市管建仅;
  return (cid) => (cid && 仅?.has(cid) ? 藏全部号 : 基础) as 号码出口;
}

/** 一律打码的出口（只因市场下级建过项目才看得到的客户，不看角色电话权限） */
export const 藏全部号 = <T extends string | null>(p: T): T => (p ? (maskPhone(p) as T) : p);

// ———— 公海客户的号码（E-628 三）————
export type 号码出口 = <T extends string | null>(p: T) => T;

/**
 * 公海里的客户号码在服务端打码：前 3 后 4 / 座机只留区号（规则见 lib/pool-phone-mask.ts），领回或分到自己名下（不在公海了）才看全。
 * 「看不到」的角色照旧先走 号码脱敏器（藏优先，比公海码更严也不变）：藏过的值和原值不一样，原样用藏的结果；没藏才按公海码。
 * 在公海为 false 时原样返回传进来的出口。管理角色没有例外：总管理、系统管理员在公海里一样打码，领回才看全。
 * 所有出口（详情、联系人卡片、列表、搜索、选客户、导出、AI、复制、拨号）都过这一个函数，不各写一份。
 */
export function 公海脱敏(号: (p: string | null) => string | null, 在公海: boolean, 种类?: string): 号码出口 {
  if (!在公海) return 号 as 号码出口;
  return <T extends string | null>(p: T): T => {
    if (!p) return p;
    const 藏后 = 号(p);
    if (藏后 !== p) return 藏后 as T;
    return 公海打码号(p, 种类) as T;
  };
}

/** 微信、邮箱、旺旺这类非电话的联系方式：公海里只留前 2 位，其余原样 */
export function 公海脱敏文字(在公海: boolean): <T extends string | null | undefined>(p: T) => T {
  return <T extends string | null | undefined>(p: T): T => (在公海 && p ? (公海打码文字(p) as T) : p);
}

/** 微信，或设置里自己加的、叫法带「微信」的类型（如「企业微信」）：打码同一把尺 */
export const 微信类 = (kind: string): boolean => kind === "wechat" || (kind.startsWith("custom:") && kind.includes("微信"));

/** 联系方式子表一行（kind + value）出口：号码类走 号（含藏，公海里再打公海码），非号码类公海里打前 2 位 */
export function 联系方式脱敏(号: (p: string | null) => string | null, 在公海: boolean, 微?: 微信出口): (kind: string, value: string) => string {
  return (kind, value) => {
    if (号码类种类.has(kind)) return 公海脱敏(号, 在公海, kind)(value);
    const 出 = 微信类(kind) && 微 ? 微(value) : value;
    return 在公海 ? 公海打码文字(出) : 出;
  };
}

/**
 * 公海里的客户名：整串是号码才打码（号码型名打码），正常名字原样。不在公海原样返回。
 * 和号码用同一个「在不在公海」判断，不另起口径。管理角色没有例外。
 */
export { 公海名打码 } from "@/lib/pool-phone-mask";

/**
 * 这些客户里哪几位在公海里（有 CustomerPool 那一行）；按批点名，不拉全表。
 * 在不在公海只看库里有没有这一行，不看打开的人看不看得到这位客户：原负责人回避会把公海行藏起来，
 * 异议页仍拿得到当时的名字，打码必须认得出这一行。调用方已经有这些 id，这里不另拉别人的客户。
 */
export async function 在公海的客户们(ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 去重 = [...new Set(ids.filter(Boolean))];
  for (const 段 of 分片(去重, 500)) {
    const 查 = () => 看全部(() => prisma.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }));
    const 行 = 段.length === 1 ? await 全部里的一行(prisma, "在公海", 段[0], 查) : await 查(); // 单个客户一次打开里会问好几回（T-1759）
    for (const r of 行) 出.add(r.customerId);
  }
  return 出;
}

/**
 * 公海客户的自由文本（备注、沟通内容、历史变更理由、导出备注列、AI 读到的备注）里写的号码也打公海码（E-628 三 审查必改 1）。
 * 认号码复用 notice-mask 的 逐个号码（通知文字打码那一套），打码样子用 公海打码号；不在公海原样返回。客户名、项目名不过这里（整串是号码的走 公海名打码）。
 */
export function 公海文字打码<T extends string | null | undefined>(s: T, 在公海: boolean): T {
  if (!在公海 || !s) return s;
  let 出: string = s;
  let 换了 = false;
  // 先逐个微信号、再逐个号码（E-815）：「wxid_13812345678」整个账号先按账号打，不会被号码规则先咬掉中间一段变成 wx********5678。
  // 账号含字母 / 下划线（wxid_…、zhang_san）按公海打码文字；纯数字 5 位以上（微信 1234567、QQ 12345678）按号码形状打（手机 138****5678、其余只留后 2 位），不漏出。
  // 日期、年份区间（2024-2025）含横线、不含字母，不是账号，也不碰。
  const 带账号 = 逐个微信号(出, (账号) => (/[A-Za-z_]/.test(账号) ? 公海打码文字(账号) : /^\d{5,}$/.test(账号) ? 公海打码号(账号) : 账号));
  if (带账号 !== 出) { 出 = 带账号; 换了 = true; }
  if (/\d|[０-９]/.test(出)) {
    // 全角括号区号：交给 公海打码号 前括号换成半角，（０２１）５５５５１２３４ 和 (021)55551234 一个样子（不然认不出座机，整段只留后 2 位）
    出 = 逐个号码(出, (m) => { const 码 = 公海打码号(m.replace(/（/g, "(").replace(/）/g, ")")); if (码 !== m) 换了 = true; return 码; });
  }
  // 一个号码、账号都没换（文字里没有像的）原样返回，不做全角转半角之类的顺手改动
  return (换了 ? 出 : s) as T;
}
