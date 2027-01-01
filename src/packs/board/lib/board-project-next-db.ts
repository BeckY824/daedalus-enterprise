import { 读项目, 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 统计按未收窄范围算 } from "@/lib/enterprise/coach-scope-stats";
import { 北京今天零点 } from "@/lib/roster-week";
import { calendarDay } from "@/lib/schedule-date";
import { 进行中有下一步, 下一步有效时刻, 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { 分段查 } from "@/lib/sql-chunk";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { 公海文字打码 } from "@/lib/enterprise/phone-mask";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 项目下一步 } from "@/app/(app)/follow-ups/plans/PlansView";

const prisma = 包库("看板");

/**
 * 复盘页「任务」页签的「项目下一步逾期」（T-0562 联动-C，F-085 延伸；只在按项目数的复盘页里调用，那一段本身就是企业版）：范围里的人（看板的人 的 谁，同这页的计划 / 待办）
 * 名下进行中项目、下一步时间早于北京今天零点的那些。口径与日程页项目下一步（follow-ups/plans/load.ts）、红数（reminders-db.ts）同一套：
 *   条件 = 进行中有下一步（共用常量）+ 没软删（待确认共享借软删，明写 deletedAt: null 在看已删时也不漏）；
 *   公海客户的项目保留、项目名与下一步文字按公海口径打码；市场进不了详情的只写名字不给链接；北京 00:00 老数据与当天 08:30 同日，直接比零点；
 *   范围在服务端按负责人 in 谁 筛（谁 undefined = 不限，总管理 / 管理员；[] = 谁都不数）。
 * 排序同日程页逾期段：时间降序（最近逾期的先摆）。读量：一次轻取 + 分段取详情（最多 复盘项目下一步上限 行）+ 两个可见性查询。
 */
export const 复盘项目下一步上限 = 600;

export type 复盘项目逾期 = { 总数: number; 行: 项目下一步[] };

export const 复盘项目下一步逾期of = (...a: Parameters<typeof 内>): ReturnType<typeof 内> => 统计按未收窄范围算(() => 内(...a));

async function 内(只看: string | readonly string[] | undefined, 我: 谁, now: Date = new Date()): Promise<复盘项目逾期> {
  // 只看 同复盘待办：一个 id 或一组 id（看板的人 的 只看 ?? 谁）；undefined = 不限
  const 范围 = 只看 === undefined ? undefined : typeof 只看 === "string" ? [只看] : 只看;
  if (范围 && !范围.length) return { 总数: 0, 行: [] };
  // 范围里的人可能很多（in 会过 SQLite 参数上限）：同日程页，先轻取「进行中有下一步 + 早于零点」的 id / 负责人（逾期约几百行），在内存里按范围筛、排、截，再分段取详情
  const 人 = 范围 ? new Set(范围) : null;
  // 「我的」视角（只看 = 单个 id 且就是我）不含公海客户的项目（P-看-03，同日程页与红数）；团队 / 所选成员照旧保留并打码
  const 只有我 = !!范围 && 范围.length === 1 && 范围[0] === 我.id;
  const 轻 = (await 读项目("看板").project.findMany({ where: { ...进行中有下一步, deletedAt: null, nextStepAt: { lt: 北京今天零点(now) } }, select: { id: true, nextStepAt: true, ownerId: true, customer: { select: { pool: { select: { customerId: true } } } } } }))
    .filter((r) => !人 || 人.has(r.ownerId))
    .filter((r) => !只有我 || !r.customer.pool)
    .sort((x, y) => (y.nextStepAt!.getTime() - x.nextStepAt!.getTime()) || (x.id < y.id ? 1 : x.id > y.id ? -1 : 0));
  const 总数 = 轻.length;
  const 选 = 轻.slice(0, 复盘项目下一步上限).map((r) => r.id);
  const 详情选 = { id: true, name: true, nextStepAt: true, nextStepText: true, ownerId: true, customer: { select: { pool: { select: { customerId: true } } } } } as const;
  const 详 = new Map((await 分段查(选, (段) => 读项目("看板").project.findMany({ where: { id: { in: 段 } }, select: 详情选 }))).map((r) => [r.id, r]));
  // 轻取与取详情之间项目被删：详情缺的行直接不出现
  const rows = 选.flatMap((id) => { const d = 详.get(id); return d ? [d] : []; });
  const ids = rows.map((r) => r.id);
  const 名 = new Map((await 分段查([...new Set(rows.map((r) => r.ownerId))], (段) => 读人员("看板").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const [进不了, 链] = ids.length ? await Promise.all([市场进不了详情的(我.id, ids), 项目链接们(我, ids)]) : [new Set<string>(), new Map<string, string>()];
  return {
    总数,
    行: rows.map((r) => {
      const 公 = !!r.customer.pool;
      return {
        key: `project:${r.id}`, id: r.id, 项目名: 公海文字打码(r.name, 公), 下一步: 公海文字打码(r.nextStepText, 公), 在公海: 公,
        时间: calendarDay(r.nextStepAt!), 有效时刻: 下一步有效时刻(r.nextStepAt)!.toISOString(), 墙钟: 下一步墙钟(r.nextStepAt), 能改下一步: false,
        ownerId: r.ownerId, ownerName: 名.get(r.ownerId) ?? "已不在的成员", 进不了: 进不了.has(r.id), 地址: 链.get(r.id),
      };
    }),
  };
}
