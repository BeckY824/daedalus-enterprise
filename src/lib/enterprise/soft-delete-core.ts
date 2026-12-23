/**
 * 企业版软删 · 读的时候统一滤掉（P9，2026-10-29）。
 *
 * 客户、项目、联系人、沟通记录删了不真删，只记 deletedAt，进设置 → 回收站，30 天后自动清掉（见 soft-delete.ts）。
 * 读的时候不让每个页面各写一遍 deletedAt: null：lib/team-scope.ts 的 加上限定 里先过 去掉已删()，
 * 企业版的 prisma（含读池、测试里套同一层的库）每条查询都经过这里：
 *
 *   - 查 / 数 / 聚合 / 分组（findMany、findFirst、findUnique 含 OrThrow、count、aggregate、groupBy）：
 *     软删表补 deletedAt: null；挂在它们下面的表（任务、合同、项目节点日志、卡点……）补「父行没删」
 *   - include / select 带出来的关联、_count：列表关联和可空单关联同样补（必填单关联由父模型那一层保证）
 *   - where 里的关联条件（some / none / every）：只认没删的子行，「名下有没删的项目」才算有项目
 *   - 改 / 删（update、updateMany、delete、deleteMany）：软删表只碰没删的，回收站里的行改不到
 *   - create / upsert 不动
 *
 * 要看回收站里的（恢复、彻底删除、到期清理、回收站列表）包在 看已删() 里。
 * 裸 SQL（$queryRaw）不经过扩展：读这四张表的那几句各自带了 "deletedAt" IS NULL（客户列表、范围计数、同号查重……）。
 * 不是企业版这里什么都不做：deletedAt 一直是空，加了条件也只是白查。
 */
import { 全进程上下文 } from "@/lib/process-als";
import { Prisma } from "@/generated/prisma";

/** 有 deletedAt 的四张表 */
export const 软删表 = ["Customer", "Project", "Contact", "FollowUp"] as const;
export type 软删表名 = (typeof 软删表)[number];
/** 回收站留几天，过了自动清掉 */
export const 回收站保留天数 = 30;
/** 删一位客户时一起进回收站的（同一个 deletedAt），恢复客户时按同一个时刻一起回来 */
export const 客户连带: readonly 软删表名[] = ["Contact", "Project", "FollowUp"];
/** 父行删了照样看得到的表：线索转过客户也还是线索（客户进回收站，线索页照旧在） */
const 不随父滤 = new Set(["Lead"]);
/** 某张表的某条父关联不跟着滤（11-01 卡点 B13：沟通删了卡点照旧在，项目进回收站卡点照旧跟项目走） */
const 不随父滤关联 = new Set(["EntBlocker.followUp"]);

const 软 = new Set<string>(软删表);
type 参数 = Record<string, unknown>;
type 关系字段 = { name: string; type: string; isList: boolean; isRequired: boolean; relationFromFields?: readonly string[] };
const 关系们 = new Map<string, Map<string, 关系字段>>(
  Prisma.dmmf.datamodel.models.map((m) => [
    m.name,
    new Map(m.fields.filter((f) => f.kind === "object").map((f) => [f.name, f as unknown as 关系字段])),
  ]),
);

const 看删 = 全进程上下文<true>("看已删");
/** 这一段里的查询连回收站里的一起看（恢复、彻底删除、到期清理、回收站列表） */
export function 看已删<T>(fn: () => Promise<T>): Promise<T> {
  // 和 看全部 一样在 run 里 await：Prisma 的查询是懒的
  return 看删.run(true, async () => await fn());
}
export function 在看已删(): boolean {
  return 看删.getStore() === true;
}

/** 这张表「没删」的条件：软删表看自己的 deletedAt；挂在软删表下面的看父行（自己持外键的那几条单关联）；别的表 null */
const 条件缓存 = new Map<string, 参数 | null>();
export function 未删条件(model: string): 参数 | null {
  if (软.has(model)) return { deletedAt: null };
  if (不随父滤.has(model)) return null;
  if (条件缓存.has(model)) return 条件缓存.get(model)!;
  const 条: 参数[] = [];
  for (const f of 关系们.get(model)?.values() ?? []) {
    if (f.isList || !软.has(f.type) || !f.relationFromFields?.length) continue;
    if (不随父滤关联.has(`${model}.${f.name}`)) continue;
    // 可空的外键：没挂（空）也算没删
    条.push(f.isRequired ? { [f.name]: { is: { deletedAt: null } } } : { OR: [{ [f.relationFromFields[0]]: null }, { [f.name]: { is: { deletedAt: null } } }] });
  }
  const r = 条.length === 0 ? null : 条.length === 1 ? 条[0] : { AND: 条 };
  条件缓存.set(model, r);
  return r;
}

function 并上(where: unknown, 条件: 参数): 参数 {
  const w = (where ?? {}) as 参数;
  const 旧 = w.AND ? (Array.isArray(w.AND) ? w.AND : [w.AND]) : [];
  // 原来的 where 原样摊开、条件并进 AND：findUnique / update / delete 要求唯一键留在最外层
  return { ...w, AND: [...旧, 条件] };
}

/**
 * 写库总闸（T-0979）：套在 AND / OR / NOT 里的空「或」（{ AND: [甲, { OR: [] }] }）会被 Prisma 丢掉，条件变宽甚至变成整张表。
 * 批量改、批量删碰到就抛错、不写；读和按主键的改删只记一条日志（有合法的空「或」，见 project/home-cards.ts 的即将逾期紧筛）。
 * 顶层的、关联里直接放的空「或」查到 0，不算。日志和报错只写表名、操作名，不写条件的值。
 */
type 空或记 = { 有: boolean };
const 批量写 = new Set(["updateMany", "updateManyAndReturn", "deleteMany"]);
function 报空或(model: string, operation: string, 记: 空或记): void {
  if (!记.有) return;
  if (批量写.has(operation)) {
    const 话 = `写库条件里套着空的「或」，会变成不限，已拦下没写：${model}.${operation}`;
    console.error(`[空的或] ${话}`); // 有的调用方会吞掉错，这里先留一条
    throw new Error(话);
  }
  console.warn(`[空的或] 条件里套着空的「或」，这一层没生效：${model}.${operation}`);
}

/**
 * 拦不住的三种（都会变成不限，批量写会动全表；这里只认空数组的「或」），写条件时自己当心：
 *   1. 「或」里是空对象：{ AND: [{ OR: [{}] }] }
 *   2. 「或」里只有 undefined：{ AND: [{ OR: [{ name: undefined }] }] }
 *   3. 编号是 undefined：{ id: undefined }
 */
/** where 里的关联条件只认没删的子行；AND / OR / NOT 一层层往下走，顺路记下套着的空「或」（套着 = 在 AND / OR / NOT 里；进了关联重新算） */
function 改条件(model: string, w: unknown, 记: 空或记, 套着 = false): unknown {
  if (!w || typeof w !== "object" || Array.isArray(w)) return w;
  const 关系 = 关系们.get(model);
  const out: 参数 = {};
  for (const [k, v] of Object.entries(w as 参数)) {
    if (k === "AND" || k === "OR" || k === "NOT") {
      if (套着 && k === "OR" && Array.isArray(v) && v.length === 0) 记.有 = true;
      out[k] = Array.isArray(v) ? v.map((x) => 改条件(model, x, 记, true)) : 改条件(model, v, 记, true);
      continue;
    }
    const f = 关系?.get(k);
    if (!f || !v || typeof v !== "object") {
      out[k] = v;
      continue;
    }
    if (f.isList) {
      const 子 = 未删条件(f.type);
      const o: 参数 = {};
      for (const [op, inner] of Object.entries(v as 参数)) {
        const 里 = 改条件(f.type, inner, 记);
        if (!子) o[op] = 里;
        else if (op === "some" || op === "none") o[op] = 并上(里, 子);
        else if (op === "every") o[op] = { OR: [{ NOT: 子 }, 里 ?? {}] }; // 删了的子行不拦「每一条都……」
        else o[op] = 里;
      }
      out[k] = o;
    } else {
      const x = v as 参数;
      out[k] = "is" in x || "isNot" in x
        ? Object.fromEntries(Object.entries(x).map(([op, inner]) => [op, inner === null ? null : 改条件(f.type, inner, 记)]))
        : 改条件(f.type, x, 记);
    }
  }
  return out;
}

/** include / select 带出来的关联、_count：列表关联和可空单关联补「没删」；必填单关联由父模型保证 */
function 改关联(model: string, args: 参数, 记: 空或记): 参数 {
  const 关系 = 关系们.get(model);
  if (!关系) return args;
  let out = args;
  for (const 模式 of ["include", "select"] as const) {
    const 原 = args[模式];
    if (!原 || typeof 原 !== "object") continue;
    const 选 = { ...(原 as 参数) };
    for (const f of 关系.values()) {
      const v = 选[f.name];
      if (!v) continue;
      let a = 改关联(f.type, v === true ? {} : { ...(v as 参数) }, 记);
      if (a.where) a = { ...a, where: 改条件(f.type, a.where, 记) };
      const 子 = 未删条件(f.type);
      if (子 && (f.isList || !f.isRequired)) a = { ...a, where: 并上(a.where, 子) };
      选[f.name] = a;
    }
    if (选._count) {
      const 计数 = 选._count === true ? {} : (选._count as 参数);
      const 原计数 = 计数.select as 参数 | undefined;
      const 列表 = [...关系.values()].filter((f) => f.isList);
      const 数 = { ...(原计数 ?? Object.fromEntries(列表.map((f) => [f.name, true]))) };
      for (const f of 列表) {
        const v = 数[f.name];
        const 子 = 未删条件(f.type);
        if (!v || !子) continue;
        const a = v === true ? {} : (v as 参数);
        数[f.name] = { ...a, where: 并上(改条件(f.type, a.where, 记), 子) };
      }
      选._count = { ...计数, select: 数 };
    }
    out = { ...out, [模式]: 选 };
  }
  return out;
}

const 读操作 = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]);
const 带条件的写 = new Set(["update", "updateMany", "updateManyAndReturn", "delete", "deleteMany"]);

/** lib/team-scope.ts 的扩展在每条查询最前面调：企业版、不在 看已删() 里才改参数 */
export function 去掉已删(model: string | undefined, operation: string, args: unknown): unknown {
  if (!model) return args;
  const 记: 空或记 = { 有: false }, 带出记: 空或记 = { 有: false };
  let a = 改关联(model, (args ?? {}) as 参数, 带出记);
  if (a.where && (读操作.has(operation) || 带条件的写.has(operation))) a = { ...a, where: 改条件(model, a.where, 记) };
  报空或(model, operation, 记);
  if (!记.有) 报空或(model, "带出的关联", 带出记); // include / select 里的是读，写操作带着也只记日志
  // 按主键取没删的（见下）：这一句顶层的「没删」留给调用方在内存里滤，关联、关联条件照常补
  if (顶层留给调用方(model, operation, a)) return a;
  const 条件 = 读操作.has(operation) ? 未删条件(model) : 带条件的写.has(operation) && 软.has(model) ? { deletedAt: null } : null;
  return 条件 ? { ...a, where: 并上(a.where, 条件) } : a;
}

/**
 * 共享确认（1213A-H10）：自建项目用了别人客户时，项目和它的首条沟通在「待确认」期间借软删藏起来（deletedAt = 申请那一刻，EntShareConfirm 有一行）。
 * 这些行不是被人删进回收站的：看已删() 里（回收站、历史变更里的「已删项目」、恢复）也不该露出来，所以在看已删 里并一个「不是待确认借的软删」条件。
 * 只有 看待确认()（lib/enterprise/share-confirm.ts 的同意 / 拒绝 / 钟 / 精简页）能看到。同意后 deletedAt 清掉，就是普通未删项目
 */
const 看待确认上下文 = 全进程上下文<true>("看待确认");
export function 看待确认<T>(fn: () => Promise<T>): Promise<T> {
  return 看删.run(true, () => 看待确认上下文.run(true, async () => await fn()));
}
export function 在看待确认(): boolean {
  return 看待确认上下文.getStore() === true;
}
/** 只有这三种状态的软删是「借的」（项目还没成立 / 没成立）；已同意的项目 = 普通项目，删了就是普通的回收站项目（恢复、满 30 天清理、附件、补培育都照普通的算） */
const 不是借的软删: Record<string, 参数> = {
  Project: { OR: [{ deletedAt: null }, { shareConfirm: { is: null } }, { shareConfirm: { is: { state: { notIn: ["待确认", "已拒绝", "已作废"] } } } }] },
  FollowUp: { OR: [{ deletedAt: null }, { shareConfirms: { none: { state: { in: ["待确认", "已拒绝", "已作废"] } } } }] },
};
/** lib/team-scope.ts 的扩展在 看已删() 里调：先过写库总闸（彻底删除走这里）；不在 看待确认() 里的，项目、沟通查询再并上「不是待确认借的软删」 */
export function 去掉待确认(model: string | undefined, operation: string, args: unknown): unknown {
  if (model && 批量写.has(operation)) {
    const 记: 空或记 = { 有: false };
    改条件(model, (args as 参数 | undefined)?.where, 记); // 只查，不用改过的条件
    报空或(model, operation, 记);
  }
  const 条件 = model && !在看待确认() ? 不是借的软删[model] : undefined;
  if (!条件) return args;
  const a = (args ?? {}) as 参数;
  if (!(读操作.has(operation) || 带条件的写.has(operation))) return args;
  return { ...a, where: 并上(a.where, 条件) };
}

/** 按主键取没删的 那一段：只认里面第一句 findMany（一次性），之后的查询照常补「没删」 */
const 主键取 = 全进程上下文<{ 用过: boolean }>("按主键取没删的");

function 顶层留给调用方(model: string, operation: string, a: 参数): boolean {
  const 段 = 主键取.getStore();
  if (!段 || 段.用过 || operation !== "findMany" || !软.has(model)) return false;
  段.用过 = true;
  // 分页 / 去重 / 游标的在库里滤和在内存里滤结果不一样：照常补
  return a.take === undefined && a.skip === undefined && a.cursor === undefined && a.distinct === undefined;
}

/**
 * 按 id 名单取几行软删表的行（8.5 万客户提速第四轮，11-14）：顶层不并 deletedAt IS NULL，取回来在内存里按 deletedAt 滤。
 *
 * 为什么：没统计信息的 SQLite 估「deletedAt IS NULL」只剩 ~10 行，「id IN (超过 4 个)」反倒估得多，于是放着主键不走、
 * 顺 Customer_deletedAt_idx 把 8.5 万位没删的客户逐个比 id（单句 ~10 ms）；不带 deletedAt 就只能走主键（0.05 ms）。
 * 不写 sqlite_stat1（整库 ANALYZE 把搜索、列表带慢了，第三轮实测）、也不动索引。
 *
 * 口径和直接查一样：限定层（业务员范围、原负责人回避）照样加，关联（select / include 带出来的、where 里的 some / none）照样只认没删的，
 * 只有顶层这一个 AND 挪到内存里做，AND 在库里滤和在内存里滤是同一批行。
 *   - 查 必须是**一句** findMany、select 里要带 deletedAt（类型上卡住）；带 take / skip / cursor / distinct 的照常在库里滤（结果仍对，只是不省）
 *   - 已经在 看已删() 里（要连回收站一起看）、或不是企业版（去掉已删 不跑）：原样返回，不滤
 * 返回的行去掉 deletedAt，和不带它时取到的一样
 */
export async function 按主键取没删的<T extends { deletedAt: Date | null }>(查: () => Promise<T[]>): Promise<Omit<T, "deletedAt">[]> {
  const 滤 = !在看已删();
  const 行们 = await 主键取.run({ 用过: false }, async () => await 查());
  const 出: Omit<T, "deletedAt">[] = [];
  for (const r of 行们) {
    if (!("deletedAt" in r)) throw new Error("按主键取没删的：select 里要带 deletedAt");
    if (滤 && r.deletedAt !== null) continue;
    const { deletedAt: _删, ...余 } = r;
    void _删;
    出.push(余);
  }
  return 出;
}
