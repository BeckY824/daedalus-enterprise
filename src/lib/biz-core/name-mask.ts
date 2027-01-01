/**
 * 名字里的手机号按看的人打码（T-1099）。谁能看这位客户的电话沿用 phone-mask.ts 的判断，不另立：
 *   - 字段权限电话「藏」（销售教练写死）：打；
 *   - 兼教练（P-教练-27 / E-821）：别的角色看得到的客户不打，其余打；
 *   - 只因市场下级建过项目才看得到的客户（T-0527）：打。
 * 公海客户名走 公海名打码（pool-phone-mask.ts），不在这里。
 * 只在读数出口用（页面、搜索、导出、AI 读数），存库、比对一律用原名；看得到电话的人拿到的是原对象。
 */
import { cloneElement, isValidElement, type ReactElement } from "react";
import type { 历史事件, 历史行 } from "@/lib/biz-core/history-types";
import { 名字号打码 } from "@/lib/name-phone";
import { 分片 } from "@/lib/sql-chunk";
import { 主渠道入口前缀, 渠道显示名 } from "@/lib/biz-core/channel-main-core";
import { 字段权限of } from "@/lib/biz-core/field-perm";
import { 按教练字段 } from "@/lib/biz-core/field-perm-table";
import { 兼教练放行号码 } from "@/lib/biz-core/phone-mask";
import { 去序号, 同名编号 } from "@/lib/biz-core/same-name";
import { 正文键, 正文号打码 } from "@/lib/biz-core/talk-mask";
import { 是同号留痕, 同号首行打码 } from "@/lib/project-core/same-number-mark";

/** 这些键装的是名字（客户、项目、联系人、介绍人、渠道、主渠道），或由名字拼的一行（待办、跟进计划的标题） */
const 名字键 = /(?:names?|title)$|^(?:label|subject|标题|customer|project|客户|项目|所属客户|所属项目|联系人|附注|全称|简称|付款方们)$|名称$|名$|名字|显名|抬头$|^学员$|^platform$|^项目来源$/i;
/** 行里平铺着别家客户名的键 → 那位客户编号所在的键（编号是空的 = 渠道名，仍按本行） */
const 对方编号键: Record<string, string> = { referrerName: "referrerCustomerId", colReferrerName: "referrerCustomerId", attributionName: "attributionCustomerId" };
/**
 * 系统拼的合并句（「…并入「X」」「「X」已并入…」）：名字在整句里、键名认不出。只在下面这些装系统句的键上、且整句是系统的开头时认：
 * 人写的正文（沟通、备注、说明这类能再编辑保存的字）按句子打了，打开再保存就把星号写回库。新的系统句出口用这些键，或自己显式打
 */
const 系统句键 = /^(?:note|reason|finalNote|verifyNote|summary|并入话|已失效|说明|原因)$/;
// 整句对上系统真写的那几种才认，结尾多出人写的字就不算（T-1340）
const 系统句 = /^(?:(?:说明|原因|备注)：)*(?:(?:(?:无效原因：[^；]*；(?:系统：)?|系统：)并入(?: → )?|撤回并入|已并入)「.*」|合并客户：已并入「.*」(?:NO\.\d+)?|合并项目：已并入「.*」，结束为重复线索（不退还已占线索名额）.*|合成联系人：把「.*」合成进这位联系人，\d+ 天内可撤回|合成联系人：「.*」合成进「.*」|(?:NO\.\d+)?「.*」已并入(?:「.*」|这位客户(?:，原来的链接都会跳到这里)?))$/;
/** 写库时按 200 / 500 字截过的长句没有结尾，只看开头 */
const 截过的系统句 = /^(?:(?:说明|原因|备注)：)*(?:系统：并入|无效原因：[^；]*；(?:系统：)?并入|撤回并入「|合并(?:客户|项目)：已并入「)/;
/** 项目列表悬停的验证全文：一步一行拼起来的只读字，系统句在行中间 */
const 拼名句 = (键: string, v: string) => (键 === "验证全文" ? /系统：并入[ →]*「/.test(v) : 系统句键.test(键) && (系统句.test(v) || (v.length >= 200 && 截过的系统句.test(v))));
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
  /** 看的人是纯教练时 = 他的编号（正文里别人手写的号也打，T-1209）；别的角色没有 */
  纯教练?: string;
  /** 看的人带教练身份（纯教练、兼教练）：下一步、备注这类文字按客户打；只因市场下级才看得到客户的账号没有 */
  是教练?: true;
  /** 一个名字；客户id 不给时按「说不清是哪位」从严打 */
  名: <T extends string | null | undefined>(name: T, 客户id?: string | null) => T;
  /** 一整份读数（对象、数组、Map、页面元素的 props）：名字键上的字打码；全部 = 每一段字都过（AI 读数） */
  /** 客户id = 兜底：读数里自己没带任何编号的字按这位（详情页抬头这类） */
  深: <T>(data: T, 客户id?: string | null, 全部?: boolean) => T;
};

/** AI 读数里整行都没带编号的名字：说不清是哪位，从严打（只藏得住隔级客户的市场账号原来会放过） */
export const 说不清 = "?";

/** 不打码的行：同事、自己的线索。记不打 过的那一层连同嵌着的字都原样（T-1099） */
const 不打 = "!";
export const 记不打 = <T extends object>(行: T): T => 记客户(行, 不打);

const 原样: 名字打码器 = { 要打: false, 打: () => false, 全藏: false, 名: (n) => n, 深: (d) => d };

export async function 名字打码器(userId?: string): Promise<名字打码器> {
  const 藏 = (await 字段权限of(userId))("电话") === "藏";
  const 放行 = await 兼教练放行号码(userId); // 里面认企业版、认人
  const { 现在的限定 } = await import("@/lib/team-scope");
  const { defaultClient } = await import("@/lib/prisma");
  const 仅 = (await 现在的限定(defaultClient)).市管建仅;
  if (!藏 && !放行 && !仅?.size) return 原样;
  await 放行?.补联系人?.();
  // 只带项目 / 联系人编号的读数（项目名单行这类）也要认得出（同兼教练放行集合）：编号只在服务端比，不下发
  const 仅下 = new Set(仅); // 不缓存：刚建的项目、联系人要当场认得出
  if (仅?.size) {
    for (const 段 of 分片([...仅])) {
      const 段查 = { where: { customerId: { in: 段 } }, select: { id: true } };
      for (const x of [...(await defaultClient.project.findMany(段查)), ...(await defaultClient.contact.findMany(段查))]) 仅下.add(x.id);
    }
  }
  // 自己负责的渠道给全名（总控口径）：渠道行认自己的编号；兼教练再认自己负责的主渠道（T-1382），含还没建子渠道的入口
  const 我 = userId ?? (await (await import("@/lib/auth")).getCurrentUser())?.id;
  const 自渠 = new Set(我 ? (await defaultClient.channel.findMany({ where: { channelOwnerId: 我 }, select: { id: true } })).map((c) => c.id) : []);
  if (我 && 放行) for (const m of await defaultClient.entChannelMain.findMany({ where: { ownerId: 我 }, select: { id: true } })) 自渠.add(m.id).add(主渠道入口前缀 + m.id);
  // 兼教练看全称「主渠道|子渠道」按段判（T-1382 二）：名字里带号的子渠道先认出来，出口不用各改各的
  const 分段表 = new Map<string, { id: string; mainId: string }>();
  const 渠道号 = new Set<string>();
  if (我 && 放行) for (const c of await defaultClient.channel.findMany({ where: { mainId: { not: null } }, select: { id: true, name: true, mainId: true } })) {
    渠道号.add(c.id).add(c.mainId!);
    if (/[|｜]/.test(c.name) && 名字号打码(c.name) !== c.name) for (const 全 of [c.name, 渠道显示名(c.name)]) 分段表.set(全, { id: c.id, mainId: c.mainId! });
  }
  const 分段: 分段打 | undefined = 分段表.size
    ? (全称, cid, 要藏) => {
        const [, 名, 尾] = /^([^]*?)((?:（已停用）|（历史渠道）)?)$/.exec(全称)!; // 来源筛选项带的尾注
        const c = 分段表.get(名);
        // 别人看得到的客户那一行照旧给全；渠道自己的行、要藏的行才分段
        return c && (要藏 || (!!cid && 渠道号.has(cid))) ? 按段打码(名, 自渠.has(c.mainId), 自渠.has(c.id)) + 尾 : null;
      }
    : undefined;
  const 纯 = 藏 && 我 && 按教练字段((await (await import("@/lib/biz-core/org")).读组织()).成员.get(我)?.角色们 ?? []) ? 我 : undefined;
  const 器 = 造打码器((cid) => cid === 说不清 || !(cid && 自渠.has(cid)) && (藏 || (!!放行 && !(cid && 放行.客户(cid))) || !!(cid && 仅下.has(cid))), 藏 && !放行, (id) => 自渠.has(id), 纯, 分段);
  return 纯 || 放行 ? { ...器, 是教练: true } : 器;
}

/** 渠道全称「主渠道|子渠道」按段打码：两段各判各的，分隔符原样（T-1382 二）。没有分隔符的不归这里管 */
export function 按段打码(全称: string, 主归本人: boolean, 子归本人: boolean): string {
  const m = /^(.*?)(\s*[|｜]\s*)(.*)$/.exec(全称);
  if (!m) return 全称;
  return (主归本人 ? m[1] : 名字号打码(m[1])) + m[2] + (子归本人 ? m[3] : 名字号打码(m[3]));
}

/** 认得出是渠道全称就给打过的字，认不出给 null（走原来整串那条） */
type 分段打 = (全称: string, 客户id: string | null | undefined, 要藏: boolean) => string | null;

const 标题键 = /^(?:title|subject|标题|主题)$/;

/** 打(客户id) = 这位客户的号对看的人要不要藏 */
/** 不下传 = 这个编号只认本行自己的字，不带给嵌着的对象（自己的渠道里嵌着别人的客户） */
export function 造打码器(藏谁: (客户id: string | null | undefined) => boolean, 全藏 = false, 不下传: (id: string) => boolean = () => false, 纯教练?: string, 分段?: 分段打): 名字打码器 {
  const 打 = (cid: string | null | undefined) => cid !== 不打 && 藏谁(cid);
  const 名 = <T extends string | null | undefined>(n: T, cid?: string | null): T => (n ? 分段?.(n, cid, 打(cid)) ?? (打(cid) ? 名字号打码(n) : n) : n) as T;
  let 兜底: string | null | undefined;
  const 走 = (v: unknown, cid: string | null | undefined, 键: string, 全部: boolean): unknown => {
    if (typeof v === "string") return (全部 && !编号键.test(键)) || (名字键.test(键) && !不动键.test(键)) || 拼名句(键, v) ? (纯教练 && /^(?:openTasks|nextPlan)$/.test(键) && 打(cid ?? 兜底) ? 正文号打码(v) /* 待办标题、计划主题拼的句子（get_customer） */ : 名(v, cid ?? 兜底)) : v;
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
    const 自 = [o.customerId, o.客户Id, o.客户id, o.学员id, 客?.id, 上级, o.项目id, o.id, typeof o.value === "string" && 不下传(o.value) ? o.value : null /* 筛选下拉 {value,label}：只认自己的渠道 */].find((x): x is string => typeof x === "string" && x.length > 0);
    let 出: Record<string, unknown> | null = null;
    for (const k of Object.keys(o)) {
      const 他 = o[对方编号键[k]];
      let 认 = typeof o[k] !== "string" && 自 && 不下传(自) ? null : 自;
      // 子渠道行里的「主渠道」那一格认主渠道：自己的主渠道、别人的子渠道，这格给全名
      // 反过来（别人的主渠道、自己的子渠道）这格也按主渠道判，不跟着行给全名（T-1382 二）
      if (k === "platform" && typeof o.mainId === "string" && (不下传(o.mainId) || (分段 && 自 && 不下传(自) && /[|｜]/.test(String(o.name))))) 认 = o.mainId;
      // 复盘看板把待办、计划的标题放在「内容」上；别处的「内容」是人写的正文，不动
      const 键 = k === "内容" && (o.kind === "plan" || o.kind === "task") ? "title" : k;
      const 归 = typeof 他 === "string" && 他 ? 他 : 认;
      // 纯教练看沟通正文（T-1209）：别人写的号码打码，自己那一行原样；行里没带 ownerId 的从严打
      // 同号再次录入的系统首行带整号（T-1406）：要打码的人一律打，不分记的人；行上带着别的标题的是人写的，不动
      const v = typeof o[k] === "string" && 打(归 ?? 兜底) && (typeof o.title !== "string" || 是同号留痕(o.title)) ? 同号首行打码(o[k] as string) : o[k];
      // 沟通行的标题和正文同一把尺（T-1209 丙）：带写的人、又有正文（或 记写的人 记过）的才算沟通行，别的表的标题照旧；自己写的走原来那条
      const 沟通行 = (k === "title" || k === "标题") && "ownerId" in o && (typeof o.content === "string" || typeof o.内容 === "string" || !Object.prototype.propertyIsEnumerable.call(o, "ownerId"));
      const 沟通标题 = 沟通行 && o.ownerId !== 纯教练;
      // 待办、计划等别的标题（T-1209 戊）：要按客户打时同用正文那把尺（含微信号、座机），不分谁写的
      const y = 纯教练 && typeof v === "string" && (沟通标题 || 正文键.test(键)) ? (o.ownerId !== 纯教练 && 打(归 ?? 兜底) ? 正文号打码(v) : v)
        : 纯教练 && typeof v === "string" && 标题键.test(键) && !沟通行 && 打(归 ?? 兜底) ? 正文号打码(v) : 走(v, 归, 键, 全部);
      if (y !== o[k]) (出 ??= { ...o })[k] = y;
    }
    return 出 ?? o;
  };
  return { 要打: true, 打, 全藏, 名, ...(纯教练 ? { 纯教练 } : {}), 深: <T>(d: T, cid?: string | null, 全部 = false) => { 兜底 = cid; return 走(d, null, "", 全部) as T; } };
}

/** 自由文字（通知、对话标题）里认不出是哪位客户：按「不是自己名下」打；认得出（客户 / 项目编号）按那位 */
export const 认不出也打 = <T extends string | null | undefined>(打: 名字打码器, 字: T, 编号?: string | null): T =>
  (打.要打 && (!编号 || 打.打(编号)) ? (打.纯教练 && 字 ? 正文号打码(字) : 名字号打码(字)) : 字) as T;

/** 发到站外的通知（飞书推送、提醒卡）：收件人是纯教练时过一遍站内读通知同一个打法（T-1209 戊），别人原样 */
export async function 按收件人打通知<T extends { title: string; body: string; link?: string | null }>(收件人: string, 行们: T[]): Promise<T[]> {
  const 打 = await 名字打码器(收件人);
  return 打.纯教练 ? 行们.map((r) => ({ ...r, title: 认不出也打(打, r.title, 链接编号(r.link)), body: 认不出也打(打, r.body, 链接编号(r.link)) })) : 行们;
}

/** 客户、联系人的备注（T-1368）：只对纯教练打手写的号码、微信号，规则同沟通正文。「备注」这个键别的表也用，不进走对象，出口自己调 */
export const 备注打码 = <T extends string | null | undefined>(打: 名字打码器, 字: T, 客户id: string): T =>
  (打.纯教练 && 字 && 打.打(客户id) ? 正文号打码(字) : 字) as T;

/** 教练（含兼教练）看别人客户的下一步、备注这类文字：手写的号码、微信号按这位客户打；自己名下、下属、进了组的照旧给全 */
export const 教练文字打码 = <T extends string | null | undefined>(打: 名字打码器, 字: T, 客户id: string): T =>
  (打.是教练 && 字 && 打.打(客户id) ? 正文号打码(字) : 字) as T;

/** 同上，给页面出口用：字们里真有号码才去认人，没有就不查库 */
export async function 教练文字打码法(字们: (string | null | undefined)[], userId: string): Promise<<T extends string | null | undefined>(字: T, 客户id: string) => T> {
  if (!字们.some((s) => s && 正文号打码(s) !== s)) return (字) => 字;
  const 打 = await 名字打码器(userId);
  return (字, 客户id) => 教练文字打码(打, 字, 客户id);
}

/** 客户列表行、导出行的备注一次打完（行的 id = 客户编号） */
export async function 行备注打过码<T extends { id: string; remark: string | null }>(行们: T[]): Promise<T[]> {
  const 打 = await 名字打码器();
  return 打.纯教练 ? 行们.map((r) => ({ ...r, remark: 备注打码(打, r.remark, r.id) })) : 行们;
}

/** 历史变更里「备注：原 → 新」那几行，对纯教练打手写的号码、微信号（T-1368）；节点、卡点的备注没有箭头，不动 */
export async function 历史备注打过码<T extends { 行们: 历史行[] }>(页: T, 客户id: string): Promise<T> {
  const 打 = await 名字打码器();
  if (!打.纯教练) return 页;
  const 行 = (s: string) => (/^[^：]*备注：[\s\S]*→/.test(s) ? 备注打码(打, s, 客户id) : s);
  const 件 = (e: 历史事件): 历史事件 => ({ ...e, 文: 行(e.文), 因: e.因.map(行) });
  return { ...页, 行们: 页.行们.map((r) => (r.种 === "事件" ? { ...r, 事件: 件(r.事件) } : { ...r, 事件们: r.事件们.map(件) })) };
}

/** 通知链接指向的客户 / 项目编号；指向名单页这类的不算 */
export const 链接编号 = (链接: string | null | undefined): string | null => {
  const id = /^\/(?:customers|projects)\/([^/?#]+)/.exec(链接 ?? "")?.[1];
  return id && !/^(?:cold|handover|attach|dupes|merge-requests|pre-shipped|new)$/.test(id) ? id : null;
};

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
  if (!卡们.some((c) => c.customerId)) return 卡们;
  const 打 = await 名字打码器();
  return 卡们.map((c) => (c.customerId ? { ...c, customerName: 打.名(c.customerName, c.customerId) } : c));
}

/** 键名认不出的单个名字、一句话（「到」「另一个」这类）：里面有号码才建打码器 */
export async function 单名打过码(字: string, 编号: string, userId?: string): Promise<string> {
  return 名字号打码(字) === 字 ? 字 : (await 名字打码器(userId)).名(字, 编号);
}

/** 拦话里点了名的那位按看的人打；话里没点名（项目跨线那种）原样。要在事务外调 */
export async function 点名打过码(话: string, 点: { 字?: string; 编号?: string }, userId: string): Promise<string> {
  if (!点.字 || !点.编号) return 话;
  const 打过 = await 单名打过码(点.字, 点.编号, userId);
  return 话.replace(点.字, () => 打过); // 用函数：名字里有 $ 也原样
}

/** 服务端页面整页套上：页面照常跑，交给浏览器的那份 props 里名字打码；详情页按地址里的客户 / 项目兜底认人 */
export function 名字打码页<A extends unknown[], R>(页: (...a: A) => Promise<R>): (...a: A) => Promise<R> {
  return async (...a) => {
    const 出 = await 页(...a);
    const 参 = (a[0] as { params?: Promise<{ id?: string }> } | undefined)?.params;
    return 名字打过码(出, 参 ? (await 参)?.id : null);
  };
}

/** 让工具结果里的一行在服务端认得出是哪位客户：这个编号不可枚举，打码时读得到，JSON.stringify 不带（不进模型读数、不下发） */
export const 记客户 = <T extends object>(行: T, 客户id: unknown): T => Object.defineProperty(行, "customerId", { value: 客户id });

/** 同上，记这一行是谁写的：纯教练自己写的正文原样（T-1209） */
export const 记写的人 = <T extends object>(写的人: string | null, 行: T): T => Object.defineProperty(行, "ownerId", { value: 写的人 });

/** 用户自己输入的词原样回显：只还原引号里 / 条件话里的回显和「词」「搜的词」两格，别处同样打码的字不动 */
function 回显原样<T>(出: T, 参: Record<string, unknown>): T {
  const 词们 = Object.values(参).flatMap((v) => (typeof v === "string" && 名字号打码(v.trim()) !== v.trim() ? [[名字号打码(v.trim()), v.trim()]] : []));
  if (!词们.length) return 出;
  const 走 = (v: unknown, 键: string): unknown => {
    if (typeof v === "string") return 词们.reduce((s, [码, 原]) => ((键 === "词" || 键 === "搜的词") && s === 码 ? 原 : ["「", "负责人 ", "渠道 "].reduce((t, 前) => t.split(前 + 码).join(前 + 原), s)), v);
    if (!v || typeof v !== "object") return v;
    const 型 = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && 型 !== Object.prototype && 型 !== null) return v;
    let 改了 = false;
    const 项 = Object.entries(v).map(([k, x]) => { const y = 走(x, Array.isArray(v) ? 键 : k); if (y !== x) 改了 = true; return [k, y] as const; });
    return !改了 ? v : Array.isArray(v) ? 项.map(([, y]) => y) : Object.fromEntries(项);
  };
  return 走(出, "") as T;
}

/** 打过码的（138****5678）两位不同的人看着可能一样：结果里写明，免得答成「姓名和电话相同」。放最前：结果太长时从后面切 */
function 注打码(出: unknown): unknown {
  const d = (出 as { data?: unknown } | null)?.data;
  if (!d || typeof d !== "object" || Array.isArray(d) || !/\d\*{4}|\*{4}\d/.test(JSON.stringify(d))) return 出;
  return { ...(出 as object), data: { 打码说明: "带 **** 的名字、号码是打过码的：看着一样不代表原文一样、也不代表是同一个人，不要因为打码后看着一样就说几位的姓名或电话相同", ...d } };
}

/** 只读数的 AI 工具（写入提议不动：提议里的字确认后要落库） */
const 读数工具 = new Set(["search_customers", "find_person", "get_customer", "query_metric", "my_recap", "get_watchlist", "get_my_plans", "list_channels", "list_leads", "list_projects", "list_contracts", "list_users", "search_followups", "query_records"]);

/** 这几个工具的行都带客户 / 项目编号：自由文字（备注、沟通、计划主题、下一步）也过，按行认人，本人名下的照旧给全 */
const 文字工具 = new Set(["get_customer", "get_my_plans", "get_watchlist", "search_followups", "list_projects", "list_contracts"]);

/** X³ 读数（首页对话、飞书、MCP 走同一张工具表）：结果里的名字打码；几位不同客户显示名一样的带序号（same-name.ts） */
export function 读数工具套打码(tools: { name: string; run: (args: Record<string, unknown>, ctx: never) => Promise<unknown> }[]): void {
  for (const t of tools) {
    const 原 = t.run;
    const 读 = 读数工具.has(t.name);
    t.run = async (入, c: never) => {
      const { args: a, 拒 } = await 去序号(t.name, 入, c);
      if (拒) return 拒;
      const 出 = await 原(a, c);
      if (!读) return 出;
      const 打 = await 名字打码器((c as { userId?: string }).userId);
      // 读单位客户：summary、沟通摘录这些自己不带编号，按这位认
      const 客 = t.name === "get_customer" ? (出 as { data?: { id?: unknown } } | null)?.data?.id : null;
      const 打过 = !打.要打 ? 出 : typeof 客 === "string" ? 打.深({ customerId: 客, d: 出 }, null, true).d : 打.深(出, 说不清, 打.全藏 || 文字工具.has(t.name));
      await 同名编号(出, 打过, c);
      return 注打码(打.要打 ? 回显原样(打过, a) : 打过);
    };
  }
}

/** 沟通拼成一整段（时间线、原文）给 AI 之前先逐条打：纯教练看别人写的，正文和原文里手写的号码、微信号打码。拼完再打认不出是谁写的（T-1209） */
export const 沟通打码 = <F extends { ownerId?: string | null; title?: string | null; content: string; source?: { text: string } | null }>(打: 名字打码器, f: F, 客户id: string): F =>
  !打.纯教练 || f.ownerId === 打.纯教练 || !打.打(客户id) ? f
    : { ...f, title: f.title && 正文号打码(f.title), content: 正文号打码(f.content), ...(f.source ? { source: { ...f.source, text: 正文号打码(f.source.text) } } : {}) };
