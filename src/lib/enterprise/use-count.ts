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
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { beijingDay, beijingWallIso } from "@/lib/business-clock";
import { getSetting, setSetting } from "@/lib/settings";
import { 系统写 } from "@/lib/team-scope";
import { 企业版 } from "./switch";
import { 在备份窗口, 前几天 } from "./scan-notice";
import { 登记了 } from "./use-count-registry";

export const 使用计数保留天数 = 180;
export const 使用计数清水位键 = "entUseCountPurgeDay";

export type 记结果 = "记了" | "没登记" | "不记" | "失败";

/** 记一笔：userId 由调用方给（服务端自己认出来的人）。不抛 */
export async function 记使用(userId: string, 功能: string, 现在: Date = new Date()): Promise<记结果> {
  try {
    if (!企业版() || !userId) return "不记";
    if (!登记了(功能)) return "没登记";
    const day = beijingDay(现在);
    await 系统写(
      () => prisma.$executeRaw`INSERT INTO "EntUseCount" ("userId", "feature", "day", "n") VALUES (${userId}, ${功能}, ${day}, 1)
        ON CONFLICT ("userId", "feature", "day") DO UPDATE SET "n" = "n" + 1`,
    );
    return "记了";
  } catch (e) {
    console.error("[使用计数] 写失败（不影响功能）", e instanceof Error ? e.message : e);
    return "失败";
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
  if (!企业版()) return null;
  if (在备份窗口(现在) || beijingWallIso(现在).slice(11, 16) < "00:05") return null;
  const 今天 = beijingDay(现在);
  if ((await getSetting<string>(使用计数清水位键)) === 今天) return null;
  const n = await prisma.$executeRaw`DELETE FROM "EntUseCount" WHERE "day" < ${前几天(今天, 使用计数保留天数)}`;
  await setSetting(使用计数清水位键, 今天);
  return Number(n);
}
