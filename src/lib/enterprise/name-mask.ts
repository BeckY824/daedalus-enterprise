/**
 * 名字里的手机号按看的人打码（T-1099）。谁能看这位客户的电话沿用 phone-mask.ts 的判断，不另立：
 *   - 字段权限电话「藏」（销售教练写死）：打；
 *   - 兼教练（P-教练-27 / E-821）：别的角色看得到的客户不打，其余打；
 *   - 只因市场下级建过项目才看得到的客户（T-0527）：打。
 * 公海客户名走 公海名打码（pool-phone-mask.ts），不在这里。
 * 只在读数出口用（页面、搜索、导出、AI 读数），存库、比对一律用原名；看得到电话的人拿到的是原对象。
 */
import { cloneElement, isValidElement, type ReactElement } from "react";
import { 名字号打码 } from "@/lib/name-phone";
import { 字段权限of } from "./field-perm";
import { 兼教练放行号码 } from "./phone-mask";

/** 这些键装的是名字（客户、项目、联系人、介绍人、渠道），或由名字拼的一行 */
const 名字键 = /(?:names?|title)$|^(?:label|customer|project|客户|项目|联系人|附注|全称|简称|名称|付款方们)$|名$|名字|显名|抬头$|^学员$/i;
/** 行里平铺着别家客户名的键 → 那位客户编号所在的键（编号是空的 = 渠道名，仍按本行） */
const 对方编号键: Record<string, string> = { referrerName: "referrerCustomerId", colReferrerName: "referrerCustomerId", attributionName: "attributionCustomerId" };
/** 账号类的键虽带 name 也不动 */
const 不动键 = /^(?:username|loginName|fileName|className)$/i;
/** 全部 模式（AI 读数）里也不动的键：编号、地址 */
const 编号键 = /^(?:id|href|url|去)$|Ids?$/;

export type 名字打码器 = {
  /** 这位看的人有没有要打码的客户；false 时下面两个都原样返回 */
  要打: boolean;
  /** 这位客户要不要打码 */
  打: (客户id: string) => boolean;
  /** 看的人的电话整个是「藏」（纯教练这类）：AI 读数里每一段字都过 */
  全藏: boolean;
  /** 一个名字；客户id 不给时按「说不清是哪位」从严打 */
  名: <T extends string | null | undefined>(name: T, 客户id?: string | null) => T;
  /** 一整份读数（对象、数组、Map、页面元素的 props）：名字键上的字打码；全部 = 每一段字都过（AI 读数） */
  /** 客户id = 兜底：读数里自己没带任何编号的字按这位（详情页抬头这类） */
  深: <T>(data: T, 客户id?: string | null, 全部?: boolean) => T;
};

const 原样: 名字打码器 = { 要打: false, 打: () => false, 全藏: false, 名: (n) => n, 深: (d) => d };

export async function 名字打码器(userId?: string): Promise<名字打码器> {
  const 藏 = (await 字段权限of(userId))("电话") === "藏";
  const 放行 = await 兼教练放行号码(userId); // 里面认企业版、认人
  const { 现在的限定 } = await import("@/lib/team-scope");
  const { defaultClient } = await import("@/lib/prisma");
  const 仅 = (await 现在的限定(defaultClient)).市管建仅;
  if (!藏 && !放行 && !仅?.size) return 原样;
  await 放行?.补联系人?.();
  return 造打码器((cid) => 藏 || (!!放行 && !(cid && 放行.客户(cid))) || !!(cid && 仅?.has(cid)), 藏 && !放行);
}

/** 打(客户id) = 这位客户的号对看的人要不要藏 */
export function 造打码器(打: (客户id: string | null | undefined) => boolean, 全藏 = false): 名字打码器 {
  const 名 = <T extends string | null | undefined>(n: T, cid?: string | null): T => (n && 打(cid) ? 名字号打码(n) : n) as T;
  let 兜底: string | null | undefined;
  const 走 = (v: unknown, cid: string | null | undefined, 键: string, 全部: boolean): unknown => {
    if (typeof v === "string") return (全部 && !编号键.test(键)) || (名字键.test(键) && !不动键.test(键)) ? 名(v, cid ?? 兜底) : v;
    if (!v || typeof v !== "object") return v;
    if (Array.isArray(v)) {
      let 改了 = false;
      const 出 = v.map((x) => { const y = 走(x, cid, 键, 全部); if (y !== x) 改了 = true; return y; });
      return 改了 ? 出 : v;
    }
    if (isValidElement(v)) {
      const e = v as ReactElement<Record<string, unknown>>;
      const p = 走对象(e.props, cid, 全部);
      if (p === e.props) return e;
      // 多个静态子节点照原样一个个交回，免得变成要 key 的数组
      const { children, ...别的 } = p;
      return Array.isArray(children) ? cloneElement(e, 别的, ...children) : cloneElement(e, p);
    }
    if (v instanceof Map) {
      let 改了 = false;
      const 出 = new Map([...v].map(([k, x]) => { const y = 走(x, cid, 键, 全部); if (y !== x) 改了 = true; return [k, y]; }));
      return 改了 ? 出 : v;
    }
    const 型 = Object.getPrototypeOf(v);
    if (型 !== Object.prototype && 型 !== null) return v;
    return 走对象(v as Record<string, unknown>, cid, 全部);
  };
  const 走对象 = (o: Record<string, unknown>, 上级: string | null | undefined, 全部: boolean): Record<string, unknown> => {
    const 客 = o.customer as { id?: unknown } | null | undefined;
    const 自 = [o.customerId, o.客户Id, o.客户id, o.学员id, 客?.id, 上级, o.id].find((x): x is string => typeof x === "string" && x.length > 0);
    let 出: Record<string, unknown> | null = null;
    for (const k of Object.keys(o)) {
      const 他 = o[对方编号键[k]];
      const y = 走(o[k], typeof 他 === "string" && 他 ? 他 : 自, k, 全部);
      if (y !== o[k]) (出 ??= { ...o })[k] = y;
    }
    return 出 ?? o;
  };
  return { 要打: true, 打, 全藏, 名, 深: <T>(d: T, cid?: string | null, 全部 = false) => { 兜底 = cid; return 走(d, null, "", 全部) as T; } };
}

/** 读数出口一行套上：当前看的人 */
export async function 名字打过码<T>(data: T, 客户id?: string | null): Promise<T> {
  return (await 名字打码器()).深(data, 客户id);
}

/** 整份读数（通知标题、正文这类键上认不出的字）：电话整个是「藏」的人每一段字都过 */
export async function 读数打过码<T>(data: T, userId?: string): Promise<T> {
  const 打 = await 名字打码器(userId);
  return 打.深(data, null, 打.全藏);
}

/** 一位客户名下的读数（历史、记录翻页、回执）：行自己的编号不是客户编号，一律按这位认；全部 = 自由文字也过 */
export async function 按客户打过码<T>(data: T, 客户id: string, 全部 = false): Promise<T> {
  return (await 名字打码器()).深({ customerId: 客户id, d: data }, null, 全部).d;
}

/** X³ 写入提议卡：只改卡上显示的客户名（提交按客户编号从库里取名）；新客户卡没编号，名字要落库，不动 */
export async function 提议卡打过码<T extends { customerId: string; customerName: string }>(卡们: T[]): Promise<T[]> {
  return Promise.all(卡们.map(async (c) => (c.customerId ? { ...c, customerName: (await 按客户打过码({ customerName: c.customerName }, c.customerId)).customerName } : c)));
}

/** 服务端页面整页套上：页面照常跑，交给浏览器的那份 props 里名字打码；详情页按地址里的客户 / 项目兜底认人 */
export function 名字打码页<A extends unknown[], R>(页: (...a: A) => Promise<R>): (...a: A) => Promise<R> {
  return async (...a) => {
    const 出 = await 页(...a);
    const 参 = (a[0] as { params?: Promise<{ id?: string }> } | undefined)?.params;
    return 名字打过码(出, 参 ? (await 参)?.id : null);
  };
}

/** 只读数的 AI 工具（写入提议不动：提议里的字确认后要落库） */
const 读数工具 = new Set(["search_customers", "find_person", "get_customer", "query_metric", "my_recap", "get_watchlist", "get_my_plans", "list_channels", "list_leads", "list_projects", "list_contracts", "list_users", "search_followups", "query_records"]);

/** X³ 读数（首页对话、飞书、MCP 走同一张工具表）：结果里的名字打码 */
export function 读数工具套打码(tools: { name: string; run: (args: Record<string, unknown>, ctx: never) => Promise<unknown> }[]): void {
  for (const t of tools) {
    if (!读数工具.has(t.name)) continue;
    const 原 = t.run;
    t.run = async (a, c: never) => {
      const 出 = await 原(a, c);
      const 打 = await 名字打码器((c as { userId?: string }).userId);
      return 打.深(出, null, 打.全藏);
    };
  }
}
