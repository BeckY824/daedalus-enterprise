/**
 * 每周放回名单（T-1914）：周一北京 08:00 后推一条，列出上一周「导入后未沟通放回」超过 20 条的人和条数。推给谁在系统设置里选，空着不推。
 * 数法照手工脚本（T-1913），两个数哪个超了都列，条数取大的：
 *   现标 = 现在还带着小标的项目（被领走的小标已清）；重算 = 按放回记录逐笔用打小标的同一个判定重算，含已被领走的。
 *   只算本人放回；系统收回、别人批量放、成员停用放回、建项目向导放进去的不算；同一人同一项目放回多次算一条；现在已删除的项目不算。
 */
import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { 能力, 能力表 } from "@/lib/capability";
import { 看全部 } from "@/lib/team-scope";
import { beijingWallClock } from "@/lib/business-clock";
import { 在夜里 } from "@/lib/biz-core/quiet-hours";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 导入的项目们, 该带小标的 } from "@/lib/biz-core/import-history-read";
import { 取小标上线时刻, 小标上线key } from "@/lib/pending-claim-start";
import { 附件文件 } from "@/lib/biz-core/attachments";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { notify } from "./notify";

export const 名单接收人key = "entWeeklyPoolReleaseTo";
export const 名单水位key = "entWeeklyPoolReleaseWeek";
/** 超过这个数才列（21 条起） */
export const 名单阈值 = 20;

const 八时 = 8 * 3600e3, 天 = 86400e3;
/** 现在所在那一周的北京周一 0 点 */
export function 本周一(现在: Date): Date {
  const d = beijingWallClock(现在);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) - 八时);
}

export async function 读名单接收人(): Promise<string[]> {
  const v = await getSetting<unknown>(名单接收人key);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export type 名单行 = { 人: string; 现: number; 重: number | null };

/** 放回那一刻之后记的沟通不看；顺手记下看过哪些沟通 */
function 截到(时刻: Date, 看过: Set<string>): typeof prisma {
  const 沟通 = {
    findMany: async (a: { where: object }) => {
      const 行 = await prisma.followUp.findMany({ ...a, where: { ...a.where, createdAt: { lte: 时刻 } } } as never);
      for (const f of 行) 看过.add(f.id);
      return 行;
    },
  };
  return new Proxy(prisma, { get: (库, k) => (k === "followUp" ? 沟通 : Reflect.get(库, k)) });
}

async function 附件读不全(沟通ids: readonly string[]): Promise<boolean> {
  const 附 = await 分段查(沟通ids, (段) => 看全部(() => prisma.attachment.findMany({ where: { followUpId: { in: 段 } }, select: { id: true } })));
  for (const a of 附) {
    try { await readFile(附件文件(a.id)); } catch { return true; }
  }
  return false;
}

/** 上一个整周（周一 0 点到下周一 0 点，北京时间）超线的人 */
export async function 算每周名单(现在: Date): Promise<名单行[]> {
  const 止 = 本周一(现在), 起 = new Date(止.getTime() - 7 * 天);
  const 记录 = await 看全部(() => prisma.projectNodeLog.findMany({
    where: { kind: "pool-release", at: { gte: 起, lt: 止 }, fromOwnerId: { not: null } },
    select: { projectId: true, userId: true, fromOwnerId: true, at: true, reason: true, toPhase: true },
  }));
  const 本人 = 记录.filter((l) => l.userId === l.fromOwnerId && l.userId !== "system" && l.userId !== "history-analysis" && l.reason !== "成员停用，放回项目公海");
  const 项目 = new Map((await 分段查([...new Set(本人.map((l) => l.projectId))], (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null },
    select: { id: true, customerId: true, importedAt: true, createdAt: true, assignMode: true, pooledAt: true, poolTagAt: true },
  })))).map((p) => [p.id, p]));
  const 按人 = new Map<string, typeof 本人>();
  for (const l of 本人) if (项目.has(l.projectId)) 按人.set(l.userId, [...(按人.get(l.userId) ?? []), l]);

  await getSetting(小标上线key); // 读设置时会把小标上线时刻换进进程
  const 上线 = 取小标上线时刻();
  const 出: 名单行[] = [];
  for (const [人, 们] of 按人) {
    // 放回的项目本来就不超线的人，两个数都超不了，不用逐笔重算
    if (new Set(们.map((l) => l.projectId)).size <= 名单阈值) continue;
    const 现 = new Set<string>(), 重 = new Set<string>();
    for (const l of 们) {
      const p = 项目.get(l.projectId)!, t = l.at.getTime();
      const 带标 = p.pooledAt?.getTime() === t && p.poolTagAt?.getTime() === t;
      if (带标) 现.add(p.id);
      if (!上线 || l.toPhase !== "线索") continue;
      const 一个 = { id: p.id, customerId: p.customerId, importedAt: p.importedAt, pooledAt: l.at };
      if (!(await 导入的项目们(prisma, [一个])).has(p.id)) continue;
      const 看过 = new Set<string>();
      const 该 = (await 该带小标的(截到(l.at, 看过), [一个], true)).length > 0;
      // 附件读不到时判定会偏向「算有效」：这种照现标
      if (!该) {
        if (带标 && (await 附件读不全([...看过]))) 重.add(p.id);
        continue;
      }
      // 建项目向导「公海捞取」和手动放回记同一种记录，认得准和认不准的都不算到个人头上
      if (!带标) {
        const 早有 = await 看全部(() => prisma.projectNodeLog.findFirst({ where: { projectId: p.id, kind: { in: ["pool-claim", "transfer"] }, at: { lt: l.at } }, select: { id: true } }));
        const 隔 = t - p.createdAt.getTime();
        if (!早有 && ((隔 >= 0 && 隔 <= 600e3) || p.assignMode === "公海捞取")) continue;
      }
      重.add(p.id);
    }
    if (现.size > 名单阈值 || 重.size > 名单阈值) 出.push({ 人, 现: 现.size, 重: 上线 ? 重.size : null });
  }
  return 出.sort((a, b) => (b.重 ?? b.现) - (a.重 ?? a.现));
}

/** 钟上那一遍（nightly.ts 调）。只在周一 08:00 后跑，一周一次（设置里记水位；通知去重键按周，两个进程也只记一条）。返回发了几条 */
export async function 钟上每周放回名单(现在: Date = new Date()): Promise<number> {
  if (!能力(能力表.项目)) return 0;
  const 墙 = beijingWallClock(现在);
  if (墙.getUTCDay() !== 1 || 墙.getUTCHours() < 8) { 记夜扫没跑("每周放回名单"); return 0; }
  const 周 = beijingWallClock(本周一(现在)).toISOString().slice(0, 10);
  if ((await getSetting<string>(名单水位key)) === 周) return 0;
  const 选了 = await 读名单接收人();
  if (!选了.length) return 0;
  const 收 = (await 分段查(选了, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }))).map((u) => u.id);
  if (!收.length) return 0;
  await 刷新公司自定日(); // 免打扰时段先读到位
  const 行 = await 算每周名单(现在);
  let 发了 = 0;
  if (行.length) {
    const 名 = new Map((await 分段查(行.map((x) => x.人), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
    发了 = await notify(收, {
      kind: "放回名单",
      title: `上周导入后未沟通放回超过 ${名单阈值} 条的有 ${行.length} 人`,
      body: 行.map((x) => `${名.get(x.人) ?? "（已删除的成员）"}：${Math.max(x.现, x.重 ?? 0)} 条`).join("\n"),
      link: "/pool",
      key: `poolweek:${周}`,
      早上再推: 在夜里(现在), // 还在免打扰里：站内先有，飞书等免打扰结束再推
    });
    // notify 写库失败只记日志、不往外抛：每位都真有这一行才算推过；缺了就报错，下一分钟再来，已收到的人靠去重键不重复
    const 有了 = new Set((await prisma.entNotice.findMany({ where: { dedupeKey: `poolweek:${周}` }, select: { userId: true } })).map((n) => n.userId));
    if (收.some((id) => !有了.has(id))) throw new Error("每周放回名单有人没收到，下一分钟再推");
  }
  await setSetting(名单水位key, 周);
  return 发了;
}
