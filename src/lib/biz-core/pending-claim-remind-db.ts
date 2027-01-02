/** 待认领提醒开没开、项目页「待认领」筛选条件（从 pending-claim-remind 拆出来）；提醒本身仍在 enterprise */
import type { Prisma } from "@/generated/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 还在走 } from "@/lib/project-core/pending-claim-db";
import { 算持有底 } from "@/lib/project-core/db";
import { 待认领提醒开关key, 待认领提醒起点key, 满N天的界, 提醒天数 } from "@/lib/biz-core/pending-claim-remind-core";

export async function 待认领提醒开着(): Promise<boolean> {
  return (await getSetting<boolean>(待认领提醒开关key)) === true;
}

/** 打开时刻；开着但没记（不应出现）时当没有 = 不起算 */
export async function 读打开时刻(): Promise<Date | null> {
  const v = await getSetting<string>(待认领提醒起点key);
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** 还没人真接手的、还在走的项目（线索 / 商机，同持有口径去掉「待认领」那一条） */
export const 待认领在走条件 = (): Prisma.ProjectWhereInput => ({ AND: [算持有底, 还在走, 待认领条件()] });

/**
 * 项目页「待认领」筛选的 where（pc=1 / pc=14）。pc=14：起算时刻满 14 天 = 打开时刻和建档时刻都在界内；
 * 开关关着 / 没记打开时刻 / 还没满的 = 一条不列
 */
export async function 待认领筛条件(pc: "1" | "14", 现在: Date = new Date()): Promise<Prisma.ProjectWhereInput> {
  const base = 待认领在走条件();
  if (pc === "1") return base;
  const 打开 = (await 待认领提醒开着()) ? await 读打开时刻() : null; // 关着时调用方已把 pc=14 当没填；这里兜底一条不列
  const 界 = 满N天的界(提醒天数, 现在);
  if (!打开 || 打开.getTime() >= 界.getTime()) return { id: { in: [] } };
  return { AND: [base, { createdAt: { lt: 界 } }] };
}

/** 拨开关：打开时记下此刻（运行时取），关掉不动起点（再打开会重记）。调用方先做权限和操作日志 */
export async function 写待认领提醒开关(on: boolean, 现在: Date = new Date()): Promise<void> {
  if (on) await setSetting(待认领提醒起点key, 现在.toISOString());
  await setSetting(待认领提醒开关key, on);
}
