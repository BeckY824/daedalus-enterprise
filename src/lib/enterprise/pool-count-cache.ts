/**
 * 公海页分组计数的短时缓存（8.5 万客户提速第二轮，11-14）。
 *
 * 那句（unified-pool-sql.ts 分组数SQL）要把 6.6 万位公海客户逐位连回客户表再分组，没关键词时单句 55–76 ms，30 人并发时占每请求 SQL 时间的 12%；
 * 改写试过（两层分组、只分原始列再在外层算快捷）都下不去：连表 + 分组本身就要 ~20 ms 以上，所以缓存几秒。
 *
 * 键 = 整句 SQL + 全部参数（属性名单、这个人回避掉的客户、来源、号码不全……）原样拼起来：结果只是这几样输入加库里数据的函数，
 * 输入一样的两个人拿到的本来就是同一个数；回避的人「排掉」不同，键就不同，不会拿到按别人范围数出来的数。
 * 陈旧窗口：经限定层（lib/prisma 的 prisma）的任何写、任何 $executeRaw 都把版本号加一，之后的读不再用旧的（team-scope 写了库）；
 * 跨进程（PR-E，12-xx）：存下的同时带上库指纹（lib/home-cache 库指纹，-shm 里 WAL 索引头，任何进程、任何脚本、不经限定层的提交都会变），
 * 两层判定：存下后 3 秒内照改前（命中就用、不取指纹，陈旧上限仍 3 秒）；3–30 秒只有指纹没变才用、变了重算（写密时不比改前多查）；
 * 指纹先取、再查（查的过程中有人提交，存下的是旧指纹，下一次一比就重查）。拿不到指纹（相对路径、非 WAL、托管版）只有 3 秒那层；显式给的存活（下拉 60 秒）照改前、不看指纹。进程内的 写库版本 照留（交互式事务里写了还没提交，指纹不动）。只缓存数，不缓存行。
 * 同一时刻同样的几句只发一次（正在算的那个 promise 大家一起等）。
 * 多租户（托管版）不缓存：键里没有工作区。测试里默认关（测试常拿底层客户端改数据再读），要测它的用 测试里开公海分组缓存
 *
 * 压测用的统计（只数不改行为）：命中 / 未命中（没有或过期）/ 作废（没过期但写过库）三个进程内计数，公海分组缓存统计() 读；
 * 设 CRM_POOL_CACHE_STATS=1 时每 30 秒（有变化才）打一行日志。默认关
 */
import { multiTenant } from "@/lib/tenant/context";
import { 库指纹 } from "@/lib/home-cache";

/** 近层：存下后这么久内照改前，命中就用、不看指纹（陈旧上限 3 秒，和改前一样） */
const 存活毫秒 = 3000;
/** 远层：近层过了、到这么久之前，只有库指纹没变才用，变了重算（拿不到指纹则没有这一层） */
const 有指纹存活毫秒 = 30_000;
const 最多几条 = 256;

type 项 = { 存于: number; 到: number; 版本: number; 指纹: string | null; 值: Promise<unknown> };
type 统计 = { 命中: number; 未命中: number; 作废: number };
const g = globalThis as unknown as { __公海分组缓存?: Map<string, 项>; __写库版本?: number; __公海分组缓存测试?: boolean; __公海分组统计?: 统计; __公海分组统计计时?: ReturnType<typeof setInterval> };
const 表 = () => (g.__公海分组缓存 ??= new Map());
const 计 = () => (g.__公海分组统计 ??= { 命中: 0, 未命中: 0, 作废: 0 });

/** 进程启动以来的命中 / 未命中 / 作废次数（压测看缓存起没起作用） */
export function 公海分组缓存统计(): 统计 {
  return { ...计() };
}

function 开统计日志() {
  if (process.env.CRM_POOL_CACHE_STATS !== "1" || g.__公海分组统计计时) return;
  let 上次 = "";
  g.__公海分组统计计时 = setInterval(() => {
    const { 命中, 未命中, 作废 } = 计();
    const 行 = `[公海分组缓存] 命中 ${命中} 未命中 ${未命中} 作废 ${作废}`;
    if (行 !== 上次) console.log(行);
    上次 = 行;
  }, 30_000);
  g.__公海分组统计计时.unref?.();
}

/** 写库版本：限定层每次写都加一（team-scope 写了库） */
export function 写库版本(): number {
  return g.__写库版本 ?? 0;
}
export function 记一次写库() {
  g.__写库版本 = 写库版本() + 1;
}

export function 测试里开公海分组缓存(开: boolean) {
  g.__公海分组缓存测试 = 开;
  表().clear();
}

function 开着(): boolean {
  if (multiTenant()) return false;
  if (process.env.NODE_ENV === "test") return !!g.__公海分组缓存测试;
  return true;
}

/**
 * 按 SQL + 参数缓存一句只读查询的结果，存活 活多久 毫秒（默认 3 秒；3–30 秒指纹没变才用）、本进程写过库就作废。
 * 第三轮（11-14）起也给：跟进数公海那一路（scope-sql 公海跟进数，键 = 整句 + 参数）、客户页国家 / grade 下拉（scope-sql 看得到的下拉值，
 * 键 = 列名 + 这个人读客户时限定层并进去的整句条件，活 60 秒）。键要把「结果取决于的全部输入」放进去，不同范围不会拿到同一份
 */
export function 缓存分组数<T>(sql: string, 值: readonly unknown[], 查: () => Promise<T>, 活多久?: number, 每次比指纹?: boolean): Promise<T> {
  if (!开着()) return 查();
  // 每次比指纹：改前每次现数的几句（全库客户数、未删公海数）0–3 秒档也比一次库指纹，指纹变了就现数、和 main 一样不陈旧；
  // 取不到指纹就照 main 现数（不走 3 秒档、不存）
  let 先取: string | null | undefined;
  if (每次比指纹) {
    先取 = 库指纹();
    if (先取 === null) return 查();
  }
  const 键 = JSON.stringify([sql, 值]);
  const 现 = Date.now();
  const 版本 = 写库版本();
  const 有 = 表().get(键);
  开统计日志();
  // 两层判定：近层（3 秒，或显式给的存活）= 改前，只看本进程写库版本、不取指纹；远层（3–30 秒）才取指纹，没变才用。
  // 指纹只在近层过了才取：写密时近层照改前命中，不比改前多一次 stat / pread、也不比改前多查
  let 指纹: string | null | undefined;
  if (每次比指纹) {
    指纹 = 先取;
    if (有 && 有.版本 === 版本 && 有.指纹 === 指纹 && 现 < 有.存于 + 有指纹存活毫秒) {
      计().命中++;
      return 有.值 as Promise<T>;
    }
  } else if (有 && 有.版本 === 版本 && 现 < 有.到) {
    计().命中++;
    return 有.值 as Promise<T>;
  }
  if (!每次比指纹 && 有 && 活多久 === undefined && 有.版本 === 版本 && 有.指纹 !== null && 现 < 有.存于 + 有指纹存活毫秒) {
    指纹 = 库指纹();
    if (指纹 === 有.指纹) {
      计().命中++;
      return 有.值 as Promise<T>;
    }
  }
  if (有 && 现 < 有.存于 + (活多久 ?? 有指纹存活毫秒)) 计().作废++;
  else 计().未命中++;
  if (表().size >= 最多几条) {
    for (const [k, v] of 表()) if (现 >= v.到 || v.版本 !== 版本) 表().delete(k);
    if (表().size >= 最多几条) 表().clear();
  }
  // 先取指纹再查：查的过程中有人提交，存下的是旧指纹，远层下一次一比就重查（显式存活不用指纹）
  if (活多久 === undefined && 指纹 === undefined) 指纹 = 库指纹();
  const 寿命 = 活多久 ?? 存活毫秒;
  const p = 查();
  表().set(键, { 存于: 现, 到: 现 + 寿命, 版本, 指纹: 活多久 === undefined ? (指纹 ?? null) : null, 值: p });
  // 出错的不留：下一次照常重查
  p.catch(() => {
    if (表().get(键)?.值 === p) 表().delete(键);
  });
  return p;
}
