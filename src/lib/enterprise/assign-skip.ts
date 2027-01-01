/**
 * 停接照记（T-1814）：本人关了「接收新线索」的人，自动分配轮到 TA 时照记一条、给下一位；打开后接着大家的轮次排，不连着补派。
 * 管理员暂停、禁止、回收次数满的人不照记；休息日没开接收、这天设了不接收的也不照记（那几种不是「停接」）。
 * 照记只影响排序、不占配额（读的时候同时加进 已分 和 补）；夜间 / 休息日轮次比的是时刻，照记的是这一刻。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 挑接手人, type 候选人 } from "@/lib/biz-core/lead-assign";

export const 照记key = "enterprise.lead_assign.skips";
/** 时刻 = 本月那些日常照记各在哪一刻（毫秒，按写入先后），起算补 只认起算以前的；可能比 日常 少，缺的当不在起算以前 */
export type 一人照记 = { 日常: number; 时刻?: number[]; 非日常末?: number };
export type 照记表 = Record<string, 一人照记>;
/** 一次分配写的照记（行 = 分配记录 id），撤销那次分配时按它退；原末 = 这次改写之前的夜间 / 休息日时刻 */
type 一次照记 = { 行: string; 人: Record<string, { 日常: number; 末?: number; 原末?: number }> };
type 存的 = { 月: string; 人: 照记表; 次: 一次照记[] };
const 留几次 = 200;
type 设置库 = Pick<Prisma.TransactionClient, "setting">;

/**
 * 挑谁、顺路给哪些停接的人照记。谁 和「直接去掉停接的人再挑」一样，照记不会改变这一条给谁。
 * 这一刻（毫秒）给夜间 / 休息日轮次用；同一刻照记多位时往后错一毫秒，先后不乱、也不会反复挑到同一位
 */
export function 挑并照记(
  候选: readonly 候选人[], 管理员不参与: ReadonlySet<string>, 本人停接: ReadonlySet<string>, 查满: boolean, 不限额 = false, 这一刻 = 0,
): { 谁: string | null; 照记: 照记表 } {
  const 能接的 = 候选.filter((c) => !本人停接.has(c.userId));
  if (!挑接手人(能接的, 管理员不参与, 查满, 不限额)) return { 谁: null, 照记: {} };
  // 停接的人不拿待补排队：待补留着，打开以后照旧优先补
  const 们 = 候选.map((c): 候选人 => (本人停接.has(c.userId) ? { ...c, 待补: undefined, 待补种: undefined } : { ...c }));
  const 照记: 照记表 = {};
  let 刻 = Math.max(这一刻 - 1, ...们.map((c) => c.非日常末 ?? 0));
  for (;;) {
    const 谁 = 挑接手人(们, 管理员不参与, 查满, 不限额);
    if (!谁 || !本人停接.has(谁)) return { 谁, 照记 };
    const 中 = 们.find((c) => c.userId === 谁)!;
    const 记 = (照记[谁] ??= { 日常: 0 });
    if (中.本次非日常) {
      刻 += 1;
      中.非日常末 = 刻;
      记.非日常末 = 刻;
    } else {
      中.已分 += 1;
      中.补 = (中.补 ?? 0) + 1;
      记.日常 += 1;
    }
  }
}

/** 拼一人那格：没有时刻 / 夜间时刻的就不带那一项 */
const 一格 = (日常: number, 时刻: readonly number[], 末?: number): 一人照记 => ({ 日常, ...(时刻.length ? { 时刻: [...时刻] } : {}), ...(末 !== undefined ? { 非日常末: 末 } : {}) });

/** 存着的值规整一遍；存坏了当没记过 */
function 认照记(原: string | undefined): 存的 {
  const 人: 照记表 = {};
  let v: { 月?: unknown; 人?: unknown; 次?: unknown } | null = null;
  try {
    v = 原 ? JSON.parse(原) : null;
  } catch {
    // 坏了当空
  }
  if (!v || typeof v !== "object" || !v.人 || typeof v.人 !== "object") return { 月: "", 人, 次: [] };
  for (const [id, x] of Object.entries(v.人 as Record<string, Partial<一人照记> | null>)) {
    const 日常 = Number.isInteger(x?.日常) && x!.日常! > 0 ? x!.日常! : 0;
    const 末 = Number.isFinite(x?.非日常末) ? x!.非日常末! : undefined;
    if (日常 || 末 !== undefined) 人[id] = 一格(日常, Array.isArray(x?.时刻) ? x.时刻.filter((t) => Number.isFinite(t)) : [], 末);
  }
  const 次 = Array.isArray(v.次)
    ? (v.次 as (一次照记 | null)[]).filter((c): c is 一次照记 => typeof c?.行 === "string" && !!c.人 && typeof c.人 === "object")
    : [];
  return { 月: typeof v.月 === "string" ? v.月 : "", 人, 次 };
}
const 清日常 = (人: 照记表): 照记表 => Object.fromEntries(Object.entries(人).map(([id, x]) => [id, 一格(0, [], x.非日常末)]));
const 读行 = async (db: 设置库) => 认照记((await db.setting.findUnique({ where: { key: 照记key } }))?.value);
async function 存(tx: 设置库, 要存: 存的): Promise<void> {
  const value = JSON.stringify({ ...要存, 次: 要存.次.slice(-留几次) });
  await tx.setting.upsert({ where: { key: 照记key }, update: { value }, create: { key: 照记key, value } });
}

/** 这个月的照记：不是这个月记的，日常条数当 0，夜间 / 休息日的先后跨月留着。直接读库、不走设置缓存（事务里复核、别的进程刚写的都要读得到） */
export async function 读照记(月: string, db: 设置库 = prisma): Promise<照记表> {
  const 存着 = await 读行(db);
  return 存着.月 === 月 ? 存着.人 : 清日常(存着.人);
}

/** 排序用的候选加上照记：日常条数进 已分 和 补（补 不占配额），夜间 / 休息日的时刻取晚的那个 */
export function 加照记(候选: readonly 候选人[], 表: 照记表): 候选人[] {
  return 候选.map((c) => {
    const 记 = 表[c.userId];
    if (!记) return { ...c };
    const 末 = Math.max(c.非日常末 ?? -Infinity, 记.非日常末 ?? -Infinity);
    return {
      ...c,
      ...(记.日常 ? { 已分: c.已分 + 记.日常, 补: (c.补 ?? 0) + 记.日常, 照记: 记.日常 } : {}),
      ...(末 > -Infinity ? { 非日常末: 末 } : {}),
    };
  });
}

/**
 * 写照记：和分配记录同一个事务，分配退回照记也退回。上个月开始、这个月才写到的不冲掉这个月的条数。
 * 行id = 这次的分配记录，撤销时 退照记 按它认；换月以后上个月的那些次不留（跨月撤销不减）。刻 = 日常照记记在哪一刻
 */
export async function 写照记(tx: 设置库, 照记: 照记表, 月: string, 行id: string, 刻: number = Date.now()): Promise<void> {
  if (!Object.keys(照记).length) return;
  const 存着 = await 读行(tx);
  const 过月了 = 存着.月 > 月;
  const 换月 = 存着.月 < 月;
  const 人 = 换月 ? 清日常(存着.人) : { ...存着.人 };
  const 这次: 一次照记 = { 行: 行id, 人: {} };
  for (const [id, x] of Object.entries(照记)) {
    const 旧 = 人[id];
    const 原末 = 旧?.非日常末;
    const 末 = Math.max(原末 ?? -Infinity, x.非日常末 ?? -Infinity);
    const 加 = 过月了 ? 0 : x.日常;
    人[id] = 一格((旧?.日常 ?? 0) + 加, [...(旧?.时刻 ?? []), ...Array<number>(加).fill(刻)], 末 > -Infinity ? 末 : undefined);
    const 改了末 = 末 > -Infinity && 末 !== 原末;
    这次.人[id] = { 日常: 加, ...(改了末 ? { 末, ...(原末 !== undefined ? { 原末 } : {}) } : {}) };
  }
  // 上个月晚到的那次不留：撤销时已经跨月，不减
  const 次 = 过月了 ? 存着.次 : [...(换月 ? [] : 存着.次), 这次];
  await 存(tx, { 月: 过月了 ? 存着.月 : 月, 人, 次 });
}

/**
 * 撤销自动分配：把那次分配写的照记退回去（T-1814），和撤销同一个事务。退过就从 次 里去掉，再撤认不到、不多退。
 * 月 = 撤销这一刻的月份，和存着的不是同一个月就不减；那次没写过照记、早就挤出最近 200 次的也不动
 */
export async function 退照记(tx: 设置库, 行id: string, 月: string): Promise<void> {
  const 存着 = await 读行(tx);
  const 那次 = 存着.次.find((c) => c.行 === 行id);
  if (!那次 || 存着.月 !== 月) return;
  const 人 = { ...存着.人 };
  let 次 = 存着.次.filter((c) => c !== 那次);
  for (const [id, x] of Object.entries(那次.人)) {
    const 现 = 人[id];
    if (!现) continue;
    const 末 = x.末 !== undefined && 现.非日常末 === x.末 ? x.原末 : 现.非日常末;
    // 时刻和条数一起退最后那几条
    人[id] = 一格(Math.max(0, 现.日常 - x.日常), (现.时刻 ?? []).slice(0, Math.max(0, (现.时刻?.length ?? 0) - x.日常)), 末);
    if (x.末 === undefined) continue;
    // 后面又照记过的：那次的「原末」指着这次，改指更早的，接着撤也退得到头
    次 = 次.map((c) => {
      const 他 = c.人[id];
      if (!他 || 他.原末 !== x.末) return c;
      return { ...c, 人: { ...c.人, [id]: { ...他, 原末: x.原末 } } };
    });
  }
  await 存(tx, { 月: 存着.月, 人, 次 });
}

/** 管理员把人拨回正常：起算补 会按那一刻同池最少的条数起算，之前照记的日常条数清掉，不重复加；之前那几次再撤也不从清掉以后新记的里减 */
export async function 清照记日常(tx: 设置库, userId: string): Promise<void> {
  const 存着 = await 读行(tx);
  if (!存着.人[userId]?.日常) return;
  const 次 = 存着.次.map((c) => (c.人[userId] ? { ...c, 人: { ...c.人, [userId]: { ...c.人[userId], 日常: 0 } } } : c));
  await 存(tx, { 月: 存着.月, 人: { ...存着.人, [userId]: 一格(0, [], 存着.人[userId].非日常末) }, 次 });
}
