/**
 * 功能使用计数 · 服务端（1215A-15）：「每个功能几个人用、用了几次、哪些是 0」。
 *
 *   - 一行 = 同一人同一功能同一北京日（EntUseCount 主键），当天再用就地 +1：裸 SQL 的 INSERT … ON CONFLICT DO UPDATE SET n = n + 1，
 *     一条语句原子完成，并发不丢（Prisma upsert 在 SQLite 上先查再插，并发会撞唯一约束）
 *   - 功能名必须在登记表（use-count-registry.ts）里，没登记的拒收；只记人、功能、日期、次数，不记内容 / 客户 / 文件名 / 网址参数
 *   - 人只认服务端的登录人（getCurrentUser），不收客户端传来的人；未登录不记；切换视图（view-as）期间不记；只读管理员照计（走 系统写）
 *   - 任何失败只打日志、绝不抛：不能影响功能本身；产品路径上调用方不 await（void）
 *   - 保留 180 天，夜里清理（钟上清使用计数，一天一次，北京 00:05 后、避开备份窗口）；时钟由参数注入
 *   - 只做不给员工看、不做排名：查数用 scripts/sql/use-count-*.sql 只读 SQL，没有页面
 */
import { defaultClient, prisma } from "@/lib/prisma"; import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { getCurrentUser } from "@/lib/auth";
import { beijingDay, beijingWallIso } from "@/lib/business-clock";
import { getSetting, setSetting } from "@/lib/settings";
import { 有规矩 } from "@/lib/house-rules";
import { 在备份窗口, 前几天 } from "./scan-notice";
import { 登记了 } from "./use-count-registry";

export const 使用计数保留天数 = 180;
export const 使用计数清水位键 = "entUseCountPurgeDay";

export type 记结果 = "记了" | "没登记" | "不记" | "失败";

/**
 * 先攒在进程内存里，隔 刷入间隔毫秒 成批写一次（15b-1）：计数不能每次都去提交库——首页缓存（lib/home-cache.ts）认库的任何提交，
 * 公海分组缓存认限定层的写库版本，每记一次就都重算。成批写走底层客户端（不过限定层：不加写库版本、不受只读 / 切换视图拦，
 * 人在 记当前人使用 里已判过），一批一个事务、只提交一次。进程中途挂掉最多丢一个间隔的数（只是统计，不补）。
 */
export const 刷入间隔毫秒 = 5 * 60_000;
type 缓冲 = { 缓: Map<string, number>; 计时?: ReturnType<typeof setTimeout> };
const g = globalThis as unknown as { __使用计数缓冲?: 缓冲 };
const 缓冲区 = (): 缓冲 => (g.__使用计数缓冲 ??= { 缓: new Map() });
const 分隔 = "\u0000";
/** 写库失败时把这一批并回内存、下次再写；内存里最多攒这么多个键（人 × 功能 × 日），超了的新键丢掉，库一直坏也不会涨爆进程 */
export const 并回上限键数 = 5000;

/** 记一笔：userId 由调用方给（服务端自己认出来的人）。只入内存、不碰库、不抛 */
export async function 记使用(userId: string, 功能: string, 现在: Date = new Date()): Promise<记结果> {
  try {
    if (!有规矩("首页和外壳") || !userId) return "不记";
    if (!登记了(功能)) return "没登记";
    const b = 缓冲区();
    const 键 = [userId, 功能, beijingDay(现在)].join(分隔);
    b.缓.set(键, (b.缓.get(键) ?? 0) + 1);
    if (!b.计时 && process.env.NODE_ENV !== "test") {
      b.计时 = setTimeout(() => { b.计时 = undefined; void 刷入使用计数(); }, 刷入间隔毫秒);
      b.计时.unref?.();
    }
    return "记了";
  } catch (e) {
    console.error("[使用计数] 记失败（不影响功能）", e instanceof Error ? e.message : e);
    return "失败";
  }
}

/** 把攒着的一次写进库（一个事务、一次提交）。回写了几行；没有要写的 = 0；写失败只打日志、这一批并回内存（有上限）下次再写、回 null，不抛 */
export async function 刷入使用计数(): Promise<number | null> {
  const b = 缓冲区();
  if (b.缓.size === 0) return 0;
  const 批 = [...b.缓];
  b.缓 = new Map();
  try {
    await defaultClient.$transaction(
      批.map(([键, n]) => {
        const [u, f, d] = 键.split(分隔);
        return defaultClient.$executeRaw`INSERT INTO "EntUseCount" ("userId", "feature", "day", "n") VALUES (${u}, ${f}, ${d}, ${n})
          ON CONFLICT ("userId", "feature", "day") DO UPDATE SET "n" = "n" + ${n}`;
      }),
    );
    return 批.length;
  } catch (e) {
    console.error("[使用计数] 写失败（不影响功能，这一批并回内存下次再写）", e instanceof Error ? e.message : e);
    try {
      for (const [键, n] of 批) {
        if (b.缓.has(键)) b.缓.set(键, b.缓.get(键)! + n);
        else if (b.缓.size < 并回上限键数) b.缓.set(键, n);
      }
      if (!b.计时 && b.缓.size > 0 && process.env.NODE_ENV !== "test") {
        b.计时 = setTimeout(() => { b.计时 = undefined; void 刷入使用计数(); }, 刷入间隔毫秒);
        b.计时.unref?.();
      }
    } catch { /* 并回失败就算了，只是统计 */ }
    return null;
  }
}

/** 服务端代码里记「当前登录人」用了某功能：未登录、切换视图（视图由）期间不记。不抛 */
export async function 记当前人使用(功能: string, 现在: Date = new Date()): Promise<记结果> {
  try {
    if (!登记了(功能)) return "没登记";
    const me = await getCurrentUser();
    if (!me || me.视图由) return "不记";
    return await 记使用(me.id, 功能, 现在);
  } catch (e) {
    console.error("[使用计数] 认人失败（不影响功能）", e instanceof Error ? e.message : e);
    return "失败";
  }
}

/**
 * 180 天清理：删 day < 今天 − 180 天的行（正好 180 天前那天还留，181 天前删）。一天一次（Setting 水位），
 * 北京 00:05 后、避开备份窗口；停机几天后开机第一遍一次删光。不是企业版 = null
 */
export async function 钟上清使用计数(现在: Date = new Date()): Promise<number | null> {
  if (!有规矩("首页和外壳")) return null;
  if (在备份窗口(现在) || beijingWallIso(现在).slice(11, 16) < "00:05") { 记夜扫没跑("使用计数清理"); return null; }
  const 今天 = beijingDay(现在);
  if ((await getSetting<string>(使用计数清水位键)) === 今天) return null;
  const n = await prisma.$executeRaw`DELETE FROM "EntUseCount" WHERE "day" < ${前几天(今天, 使用计数保留天数)}`;
  await setSetting(使用计数清水位键, 今天);
  return Number(n);
}
