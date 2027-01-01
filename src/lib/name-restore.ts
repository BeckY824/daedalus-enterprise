/**
 * 打了码的名字绝不存进库（T-1099）。电话设藏的人在页面、AI 读数里拿到的客户名带星号，
 * 新建项目的默认名、编辑框回填、X³ 建卡这些都可能把它原样交回来。
 * 写名字时见到打码样子：库里本来就这么存着的照收；能从这条记录、它的客户认出原号的换回原号；认不出就整笔不写、说明原因。
 * 一处判断：限定层（team-scope.ts 加上限定）每一笔写都过这里，页面动作想先回一句人话的调 name-restore-gate.ts 的 入口名字把关。
 */
import { maskPhone } from "@/lib/utils";
import { 公海名打码, 公海打码号 } from "@/lib/pool-phone-mask";
import { 名字号打码, 名字里逐个号码, 名字号规整, 原号段 } from "@/lib/name-phone";
import { 全进程上下文 } from "@/lib/process-als";
import { 有规矩 } from "@/lib/house-rules";
import { 分段查 } from "@/lib/sql-chunk";

/** 装名字的列；关系键 → 它指向哪张表（嵌套写一起过） */
const 名字列: Record<string, readonly string[]> = {
  Customer: ["name", "shortName"], Contact: ["name"], UnassignedContact: ["name"], Project: ["name"],
  Lead: ["name", "contact"], Channel: ["name"], EntChannelMain: ["name"], Opportunity: ["name"],
};
/**
 * 客户无关或人写的标题类：页面、AI 读数里可能打过码，编辑后交回来。只换认得出的，认不出照写、不拒整笔
 * （系统自建待办的标题本来就可能带星号）。话术标题仍按看的人打（谁都能往里写客户号码），所以在这里认回
 */
const 宽列: Record<string, readonly string[]> = { Task: ["title"], FollowPlan: ["subject"], EntScript: ["title"], EntScriptScene: ["name"] };
const 列表 = { ...名字列, ...宽列 };
const 关系表: Record<string, string> = {
  customer: "Customer", referrerCustomer: "Customer", contacts: "Contact", contact: "Contact", projects: "Project", project: "Project",
  channel: "Channel", lead: "Lead", leads: "Lead", opportunities: "Opportunity",
};
const 写法 = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert"]);

/** 打码样子：星号两边挨着号码（138****5678、+97****4567、010-****、****56） */
const 样子 = /(?:\+?\d{1,4}[ -])?\+?\d{0,4}-?\*{4}\d{0,4}/g;
const 打码样子们 = (s: string) => (s.match(样子) ?? []).filter((t) => /\d/.test(t));
export const 有打码样子 = (s: unknown): s is string => typeof s === "string" && s.includes("****") && 打码样子们(s).length > 0;

export class 打码名错误 extends Error {
  /** 同 只读错误：不在了() 认这个码，话原样给人看 */
  code = "CRM_READONLY";
  constructor(名: string) {
    super(`「${名}」里的号码是打了码的（带 ****），认不出原号，没有保存。请填完整号码，或把号码删掉`);
    this.name = "打码名错误";
  }
}

type 行 = Record<string, unknown>;
/** 读库用的客户端（事务里就是那笔事务） */
export type 名字读 = Record<string, { findMany: (a: unknown) => Promise<行[]> }>;

const 字 = (行们: 行[], 列: readonly string[]) => 行们.flatMap((r) => 列.map((k) => r[k]).filter((v): v is string => typeof v === "string" && !!v));
const 串 = (v: unknown) => (typeof v === "string" && v ? v : null);

/** 这笔写能拿来认原号的库里现有名字：第一层是这条记录自己，第二层是它的客户和客户名下的；末一项是这条记录原样 */
async function 来源(读: 名字读, model: string, where: unknown, data: 行): Promise<[string[], string[], 行[]]> {
  const 查 = async (m: string, a: unknown) => (await 读[m]?.findMany(a).catch(() => [])) ?? [];
  const 现 = where ? await 查(model[0].toLowerCase() + model.slice(1), { where, take: 50 }) : [];
  const 连 = (k: string) => 串((data[k] as { connect?: { id?: unknown } } | null | undefined)?.connect?.id);
  const 客户们 = [...new Set([串(data.customerId), 连("customer"), ...现.map((r) => 串(model === "Customer" ? r.id : r.customerId))].filter((x): x is string => !!x))];
  const 联系人 = 串(data.contactId) ?? 连("contact");
  const 二: string[] = [];
  if (客户们.length) {
    二.push(...字(await 分段查(客户们, (段) => 查("customer", { where: { id: { in: 段 } } })), 名字列.Customer));
    二.push(...字(await 分段查(客户们, (段) => 查("contact", { where: { customerId: { in: 段 } }, take: 200 })), ["name"]));
    二.push(...字(await 分段查(客户们, (段) => 查("project", { where: { customerId: { in: 段 } }, take: 200 })), ["name"]));
  }
  if (联系人) 二.push(...字(await 查("contact", { where: { id: 联系人 } }), ["name"]));
  return [字(现, 列表[model] ?? []), 二, 现];
}

/** 出 里独立的那几处打码样子：两边挨着数字的是别的号的一截，不算；样子自己以加号开头的前面挨着什么都行（2+97****5678） */
const 找 = (t: string, 码: string) => [...t.matchAll(new RegExp(`${码.startsWith("+") ? "" : "(?<!\\d)"}${码.replace(/[*+]/g, "\\$&")}(?!\\d)`, "g"))].map((m) => m.index);
/** 切开后每一段字：头一段只看最后一个字，末一段只看头一个字（前后加字不算挪），中间的看整段、不计空格 */
const 段字 = (t: string, 码: string) => {
  const 处 = 找(t, 码);
  return [t.slice(0, 处[0]).trimEnd().slice(-1), ...处.slice(1).map((i, k) => t.slice(处[k] + 码.length, i).replace(/\s/g, "")), t.slice((处.at(-1) ?? 0) + 码.length).trimStart().slice(0, 1)];
};
const 没挪 = (甲: string[], 乙: string[]) => 甲.length === 乙.length && 甲.every((x, i) => x === 乙[i] || ((i === 0 || i === 甲.length - 1) && (!x || !乙[i])));
const 打过的 = (s: string) => [名字号打码(s), 公海名打码(s, true)];

/**
 * 一个名字换回原号；换不回：必须认出 = 抛 打码名错误，否则那一段照原样。层 从最该认的排起，第一层是这一列自己的原字。
 * 整串就是某个原字打过码的样子：直接写那个原字。改过字的逐个号认：这一层只有一个号打成这样才换；
 * 几个号打成同一个样子时，要这一层凡含它的原字都是同一串号、处数一样、号和号之间的字也没动，才按先后换回；否则 = 认不准，
 * 不再往下一层找（会换成别人的号）。认不准的是自己的号时一律抛：照写等于丢了原号
 */
function 换回(值: string, 层: string[][], 必须认出 = true): string {
  const 存着 = (l: string[], t: string) => l.some((s) => s.includes(t));
  /** 后面几层里有没有另一个号打码后也是这样：有就不能只凭「这一层只有一个号」认，前后的字也要对得上（T-1340 审查：不能存成别人的号） */
  const 后面有别号 = (第几层: number, 码: string, 号: Set<string>) => {
    let 有 = false;
    for (const s of 层.slice(第几层 + 1).flat()) if (!有) 名字里逐个号码(s, (h) => { const 规 = 名字号规整(h); if (!号.has(规) && [maskPhone(规), 公海打码号(规)].includes(码)) 有 = true; return h; });
    return 有;
  };
  let 出 = 值;
  const 认不准 = new Set<string>();
  层.forEach((源, 第几层) => {
    if (出 === 值 && !认不准.size && !层.slice(0, 第几层).some((l) => 打码样子们(值).some((t) => 存着(l, t)))) {
      const 整 = new Set(源.filter((s) => s === 值 || 打过的(s).includes(值)));
      if (整.size === 1) { 出 = [...整][0]; return; }
    }
    const 对 = new Map<string, { 号: Set<string>; 串: { 原: string; 段: string[] }[] }>(); // 打码样子 → 有哪几个号；含它的每段原字里依次是哪几个（原文）
    for (const s of new Set(源)) {
      const 本段 = new Map<string, string[]>();
      名字里逐个号码(s, (号) => {
        const 规 = 名字号规整(号);
        for (const 码 of new Set([maskPhone(规), 公海打码号(规)])) {
          if (!码.includes("****")) continue;
          本段.set(码, [...(本段.get(码) ?? []), 原号段(s, 号)]);
          const x = 对.get(码) ?? { 号: new Set<string>(), 串: [] };
          x.号.add(规);
          对.set(码, x);
        }
        return 号;
      });
      for (const [码, 段] of 本段) 对.get(码)!.串.push({ 原: s, 段 });
    }
    // 长的样子先换（+86 138****5678 含着 138****5678）
    for (const [码, { 号, 串 }] of [...对].sort((x, y) => y[0].length - x[0].length)) {
      const 处 = 找(出, 码);
      if (认不准.has(码) || !处.length || 层.slice(0, 第几层).some((l) => 存着(l, 码))) continue;
      const 首 = 串[0].段;
      const 一串 = 串.every((x) => x.段.join("\n") === 首.join("\n")) && 首.length === 处.length;
      const 写 = 串.find((x) => x.段.length === 处.length)?.段 ?? []; // 同一号两种写法：处数对得上就各用各的
      const 认得 = !存着(源, 码) && ((号.size === 1 && !后面有别号(第几层, 码, 号)) || (一串 && 串.some((x) => 打过的(x.原).some((t) => 没挪(段字(t, 码), 段字(值, 码))))));
      if (认得) 出 = 处.reduceRight((t, i, k) => t.slice(0, i) + (写[k] ?? 首[0]) + t.slice(i + 码.length), 出);
      else if (第几层 === 0) throw new 打码名错误(值);
      else 认不准.add(码);
    }
  });
  if (必须认出 && 打码样子们(出).some((t) => !层.some((l) => 存着(l, t)))) throw new 打码名错误(值);
  return 出;
}

/**
 * 不走限定层表名单的写（开票抬头、收货人、付款段名）：页面默认填的是打过码的字，服务层写库前认回原名。
 * 自己存 = 这张卡原来存着的；认不出再从这位客户和名下联系人、项目里认；还认不出回一句话，调用方整笔不写。
 */
export async function 认回打码名(读: 名字读, 客户id: string, 自己存: readonly (string | null)[], 值们: readonly string[]): Promise<{ ok: true; 值: string[] } | { ok: false; error: string }> {
  if (!值们.some(有打码样子)) return { ok: true, 值: [...值们] };
  const [客, 名下] = await 来源(读, "Customer", { id: 客户id }, {});
  const 层 = [自己存.filter((x): x is string => !!x), [...客, ...名下]];
  try {
    return { ok: true, 值: 值们.map((v) => (有打码样子(v) ? 换回(v, 层) : v)) };
  } catch (e) {
    if (e instanceof 打码名错误) return { ok: false, error: e.message };
    throw e;
  }
}

/**
 * 导入里要新建的那一行（预检、正式写入同一句）：名字是打码样子又认不出，说是哪一列、为什么。
 * 新客户库里还没有可认的名字；联系人名能照同一行的客户名认。行号由预检、结果页带着
 */
export function 导入打码名话(值: { name?: string; contactName?: string }, 方案: { 映射: readonly (string | null | undefined)[]; 表头: readonly string[] }): string | undefined {
  if (!有规矩("回收站")) return;
  for (const [字段, 同行] of [["name", []], ["contactName", [值.name ?? ""]]] as const) {
    const v = 值[字段];
    if (!有打码样子(v)) continue;
    try { 换回(v, [[...同行]]); } catch { return `「${方案.表头[方案.映射.indexOf(字段)] ?? 字段}」是打了码的名字（带 ****），认不出原号，这一行没有导。请填完整号码，或把号码删掉`; }
  }
}

/** data 里有没有打了码的名字（没有就一次库都不查） */
function 要看(model: string, d: unknown): boolean {
  if (Array.isArray(d)) return d.some((x) => 要看(model, x));
  if (!d || typeof d !== "object") return false;
  return Object.entries(d as 行).some(([k, v]) => {
    if (列表[model]?.includes(k) && typeof v !== "object") return 有打码样子(v);
    if (列表[model]?.includes(k)) return 有打码样子((v as { set?: unknown } | null)?.set);
    const 表 = 关系表[k];
    if (!表 || !v || typeof v !== "object") return false;
    const n = v as 行;
    return [n.create, (n.createMany as 行 | undefined)?.data, n.update, n.upsert, n.connectOrCreate].some((x) => {
      const 们 = Array.isArray(x) ? x : [x];
      return 们.some((y) => { const o = y as 行 | undefined; return 要看(表, o?.data ?? o?.create ?? o?.update ?? o); });
    });
  });
}

async function 过一条(读: 名字读, model: string, d: unknown, where: unknown, 上层: string[][]): Promise<unknown> {
  if (Array.isArray(d)) return Promise.all(d.map((x) => 过一条(读, model, x, where, 上层)));
  if (!d || typeof d !== "object") return d;
  const 原 = d as 行;
  const 查到 = await 来源(读, model, where, 原);
  const 层 = [查到[0], [...查到[1], ...(上层[0] ?? []), ...(上层[1] ?? [])]];
  // 先只认要写的这一列，再认这条记录别的列（全称和简称里的号可能不一样）
  const 列层 = (k: string) => [字(查到[2], [k]), 字(查到[2], (列表[model] ?? []).filter((x) => x !== k)), 层[1]];
  const 出: 行 = { ...原 };
  const 必须认出 = !宽列[model];
  for (const k of 列表[model] ?? []) {
    const v = 原[k];
    if (有打码样子(v)) 出[k] = 换回(v, 列层(k), 必须认出);
    else if (v && typeof v === "object" && 有打码样子((v as { set?: unknown }).set)) 出[k] = { set: 换回((v as { set: string }).set, 列层(k), 必须认出) };
  }
  for (const [k, v] of Object.entries(原)) {
    const 表 = 关系表[k];
    if (!表 || !v || typeof v !== "object") continue;
    const n: 行 = { ...(v as 行) };
    const 下 = (x: unknown, w?: unknown) => 过一条(读, 表, x, w, 层);
    const 逐 = async (x: unknown, f: (o: 行) => Promise<unknown>) => (Array.isArray(x) ? Promise.all(x.map((o) => f(o as 行))) : x ? f(x as 行) : x);
    if (n.create) n.create = await 下(n.create);
    if (n.createMany) n.createMany = { ...(n.createMany as 行), data: await 下((n.createMany as 行).data) };
    if (n.connectOrCreate) n.connectOrCreate = await 逐(n.connectOrCreate, async (o) => ({ ...o, create: await 下(o.create) }));
    if (n.upsert) n.upsert = await 逐(n.upsert, async (o) => ({ ...o, create: await 下(o.create), update: await 下(o.update, o.where) }));
    if (n.update) n.update = await 逐(n.update, async (o) => ("data" in o ? { ...o, data: await 下(o.data, o.where) } : ((await 下(o)) as 行)));
    出[k] = n;
  }
  return 出;
}

/** 这笔写里有没有打了码的名字 */
export function 写里有打码名(model: string, operation: string, args: unknown): boolean {
  if (!写法.has(operation)) return false;
  const a = args as { data?: unknown; create?: unknown; update?: unknown } | undefined;
  return operation === "upsert" ? 要看(model, a?.create) || 要看(model, a?.update) : 要看(model, a?.data);
}

/** 写之前过一遍：回换好原号的参数；换不回抛 打码名错误。读 要能看到全部（调用方包 看全部） */
export async function 名字写前把关<T>(读: 名字读, model: string, operation: string, args: T): Promise<T> {
  const a = args as { data?: unknown; create?: unknown; update?: unknown; where?: unknown };
  if (operation === "upsert") {
    return { ...a, create: await 过一条(读, model, a.create, a.where, []), update: await 过一条(读, model, a.update, a.where, []) } as T;
  }
  return { ...a, data: await 过一条(读, model, a.data, a.where, []) } as T;
}

/** 交互式事务那笔的客户端：要查原名时走它（SQLite 只有一条连接，事务外查会等到超时） */
const 当前事务 = 全进程上下文<名字读>("打码名把关的当前事务");
/** $transaction 的参数：交互式的回调里记下这笔事务的客户端 */
export function 带着事务(a: unknown[]): unknown[] {
  const fn = a[0];
  return typeof fn === "function" ? [(tx: 名字读) => 当前事务.run(tx, async () => await fn(tx)), ...a.slice(1)] : a;
}

const 照原样 = 全进程上下文<true>("打码名照原样搬");
/** 服务端自己从库里、服务端记录里读出的名字搬到别处（移出、挂回、撤销删除、导入撤回、线索转客户）：原样写。人交来的字不许走这里 */
export function 照原样搬<T>(fn: () => Promise<T>): Promise<T> {
  return 照原样.run(true, async () => await fn());
}

/** 限定层每一笔写的入口：只有带打码样子时才查库；成批事务（数组式）里没法另查，直接按认不出办 */
export async function 打码名把关<T>(db: unknown, 在事务里: boolean, 看全部: <R>(f: () => Promise<R>) => Promise<R>, model: string, operation: string, args: T): Promise<T> {
  if (!有规矩("回收站") || 照原样.getStore() || !写里有打码名(model, operation, args)) return args;
  const 读 = 当前事务.getStore() ?? (在事务里 ? ({} as 名字读) : (db as 名字读));
  return 看全部(() => 名字写前把关(读, model, operation, args));
}
