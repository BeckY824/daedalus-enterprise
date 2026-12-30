/**
 * 冷项目列表（E-990 三，1213A-cold180 起、1214A-cold-21-43 改 21 到 43 天）：列全部冷项目（从「标冷」那档起，不只是到三选一的），按冷了多少天从多到少排，每行写现在在哪个节点。
 * 范围沿用现有可见口径，不新造：负责人看自己的、上级看下属（首页卡的人：最下级只有自己，上级自己 + 下属整条链）、
 * 条线总管理看本线（条线范围of）、不带线的总管理 / 系统管理员看全部；库查询走带限定的 prisma，看不到的项目本来就读不出。
 * 列：客户名、项目名、负责人、冷了几天、现在哪个节点、能不能选（没到三选一档的写「还差 N 天」）。
 * 候选分页取完（不截断、不悄悄漏）：约 1.16 万个候选、单人最多约 7600；没动静天数按 450 个一批串行算（读冷项目 一句 SQL 带两份 id，450 × 2 = 900 个参数在 SQLite 的 999 以内）。
 * 开关关着：直接回空、不查库。负责人已停用的项目只给他的直属上级 / 条线总管理列（同汇总「已停用，请安排交接」那一行点得到名单，写「负责人已停用」、不出三选一）；驻场暂缓 / 离职交接中的客户不出（同汇总，暂不出的客户们）。现在可注入。
 */
import { prisma } from "@/lib/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 首页卡的人 } from "@/lib/project/home-cards-db";
import { 露客户条件 } from "@/lib/project/list";
import { 分段查 } from "@/lib/sql-chunk";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读组织 } from "./org";
import { 条线范围of } from "./line-viewer";
import { 催办线, 本人在职, 找条线总管理, 找直属上级 } from "./tri-state-people";
import { 读冷项目们 } from "./tri-state-detail";
import { 冷项目客户条件 } from "./cold-days";
import { 分批 } from "./tri-state-db";
import { 通知里的客户名 } from "./notice-mask";
import { 冷项目三选一开关, 冷档, 本轮三选一, 暂不出的客户们, 看不到客户写法, 顺延上限, 能再顺延, 验证中的项目们 } from "./cold-choice";
import { 同日进公海的项目们, 到档起日 } from "./cold-same-day";
import { beijingDay } from "@/lib/business-clock";
import { 加天 } from "./tri-state";

export type 冷项目表行 = {
  id: string;
  项目: string;
  客户id: string;
  /** 客户不露给他的（只负责项目的人 / 圈外）写「—」（同汇总的写法，看不到客户写法） */
  客户: string;
  负责人id: string;
  负责人: string;
  天: number;
  /** 现在哪个节点：已标冷 / 已抄直属上级 / 继续跟中 / 等负责人三选一 / 继续跟已用完 */
  节点: string;
  已顺延: number;
  /** 到了三选一档（卡出着）；false = 还没到、或选了继续跟正在推的那 30 天 */
  到三选一: boolean;
  /** 还差几天出三选一卡（到了 = 0） */
  还差: number;
  能继续跟: boolean;
  抄总管理: boolean;
  能选: boolean;
  /** 线索验证没走完（等复核 / 等负责人处理复核结果）：不用三选一，节点写在等什么（T-0884） */
  验证中?: boolean;
  /** 负责人已停用（只给他的直属上级 / 条线总管理看，请安排交接；不出三选一卡，不能选） */
  已停用?: boolean;
};

const 候选页 = 1000;
/** 读冷项目 一批多少个项目：SQL 里项目 id 出现两遍，450 × 2 = 900 < 999 */
export const 冷天数一批 = 450;

/** 候选分页取完（按 id 游标，不用 take 截断）：读 = 给游标读下一页 */
async function 页读<T extends { id: string }>(读: (游标: string | undefined) => Promise<T[]>): Promise<T[]> {
  const 出: T[] = [];
  let 游标: string | undefined;
  for (;;) {
    const 页 = await 读(游标);
    出.push(...页);
    if (页.length < 候选页) break;
    游标 = 页[页.length - 1].id;
  }
  return 出;
}

export async function 读冷项目列表(me: { id: string; role: string }, 现在: Date = new Date()): Promise<冷项目表行[]> {
  if (!新功能开着(冷项目三选一开关)) return [];
  const 规则 = await 生效组织规则();
  const 档 = 冷档(规则);
  const org = await 读组织();
  let 圈 = await 首页卡的人(me);
  if (!圈) { const 线 = 条线范围of(org, me.id); if (线) 圈 = 线.人们; }
  // 没动静天数不会比「建档到现在」更长：建档的北京日晚于（今天 − 标冷天数）的一定没冷，库里先筛掉（按北京日，和 读冷项目 / 提醒同一把尺，不按钟点，T-0852）
  const 早于 = new Date(`${加天(beijingDay(现在), 1 - 档.标冷)}T00:00:00+08:00`);
  const where = {
    phase: { in: ["线索", "商机"] as string[] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" }, createdAt: { lt: 早于 },
    customer: 冷项目客户条件(),
  };
  const select = { id: true, name: true, ownerId: true, customerId: true, bizLine: true, customer: { select: { name: true, shortName: true, customerNo: true, salesOwnerId: true, bizLine: true } } };
  const 页 = (游标: string | undefined) => ({ select, orderBy: { id: "asc" as const }, take: 候选页, ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}) });
  const 项目们 = 圈 ? await 分段查([...圈], (段) => 页读((游标) => prisma.project.findMany({ where: { ...where, ownerId: { in: 段 } }, ...页(游标) }))) : await 页读((游标) => prisma.project.findMany({ where, ...页(游标) }));
  // 负责人已停用的：不受「圈」限制，只要我是他的直属上级 / 条线总管理（汇总里「已停用，请安排交接」发给的就是这几位）就列出来
  const 停用主 = (await prisma.project.groupBy({ by: ["ownerId"], where })).map((x) => x.ownerId).filter((id) => !本人在职(org, id));
  const 停用候选 = 停用主.length ? (await 分段查(停用主, (段) => 页读((游标) => prisma.project.findMany({ where: { ...where, ownerId: { in: 段 } }, ...页(游标) })))) : [];
  const 停用们 = [...new Map(停用候选.map((p) => [p.id, p])).values()].filter((p) => 找直属上级(org, 催办线(p.bizLine, p.customer.bizLine), p.ownerId).includes(me.id) || 找条线总管理(org, 催办线(p.bizLine, p.customer.bizLine), p.ownerId).includes(me.id));
  const 不出 = await 暂不出的客户们([...项目们.filter((p) => 本人在职(org, p.ownerId)), ...停用们], 现在);
  const 在职的 = 项目们.filter((p) => 本人在职(org, p.ownerId) && !不出.has(p.customerId));
  const 停的 = 停用们.filter((p) => !不出.has(p.customerId));
  if (!在职的.length && !停的.length) return [];
  const 天们: Record<string, number> = {};
  const 动静们: Record<string, string> = {};
  for (const 批 of 分批([...在职的, ...停的].map((p) => p.id), 冷天数一批)) for (const [id, x] of Object.entries(await 读冷项目们(批, 现在))) { 天们[id] = x.天; 动静们[id] = x.动静日; }
  const 冷的 = [...在职的, ...停的].filter((p) => (天们[p.id] ?? -1) >= 档.标冷);
  if (!冷的.length) return [];
  const 轮们 = new Map<string, { coldDay: string; deferCount: number; deferNext: number | null }>();
  for (const r of await 分段查(冷的.filter((p) => 天们[p.id] >= 档.三选一).map((p) => p.id), (段) => prisma.entProjectCold.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, coldDay: true, deferCount: true, deferNext: true } }))) 轮们.set(r.projectId, r);
  // 客户不露给我的（圈外 / 只是项目负责人）：客户名写「—」，不借列表露出
  const 露 = await 露客户条件(me);
  const 露的 = new Set<string>();
  if (!露) for (const p of 冷的) 露的.add(p.id);
  else for (const r of await 分段查(冷的.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...露 }, select: { id: true } }))) 露的.add(r.id);
  const 名们 = new Map((await 分段查([...new Set(冷的.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 行们: 冷项目表行[] = [];
  const 停id = new Set(停的.map((p) => p.id));
  const 本们 = new Map(冷的.map((p) => [p.id, 天们[p.id] >= 档.三选一 ? 本轮三选一(档, 轮们.get(p.id), 天们[p.id], 现在, 动静们[p.id]) : { n: 0, 起: 档.三选一 }]));
  // 客户同一天进公海的（E-1279 1A）：项目跟客户一起进，不等负责人选；只对到了三选一那天的几个算
  const 今天 = beijingDay(现在);
  const 同日 = await 同日进公海的项目们(冷的.filter((p) => 本们.get(p.id)!.n <= 顺延上限 && 天们[p.id] >= 本们.get(p.id)!.起).map((p) => ({ id: p.id, customerId: p.customerId, 起日: 到档起日(今天, 天们[p.id], 本们.get(p.id)!.起) })), 现在);
  // 线索验证没走完的：结束 / 放回都会被拦，不用三选一（同卡、同提醒）
  const 验证 = await 验证中的项目们(冷的.filter((p) => 天们[p.id] >= 本们.get(p.id)!.起).map((p) => p.id));
  for (const p of 冷的) {
    const 天 = 天们[p.id];
    if (停id.has(p.id)) {
      行们.push({ id: p.id, 项目: p.name, 客户id: p.customerId, 客户: 露的.has(p.id) ? 通知里的客户名(p.customer) : 看不到客户写法, 负责人id: p.ownerId, 负责人: 名们.get(p.ownerId) ?? "", 天, 节点: "负责人已停用，请安排交接", 已顺延: 0, 到三选一: false, 还差: 0, 能继续跟: false, 抄总管理: false, 能选: false, 已停用: true });
      continue;
    }
    const { n, 起 } = 本们.get(p.id)!;
    if (n > 顺延上限) continue;
    const 验 = 同日.has(p.id) ? undefined : 验证.get(p.id);
    const 到 = 天 >= 起 && !同日.has(p.id) && !验;
    const 节点 = 验 ? 验 : 同日.has(p.id) ? "客户同日进公海，项目跟着进" : 到 ? (能再顺延(n) ? "等负责人三选一" : "继续跟已用完，只能结束或退回公海") : n > 0 ? `继续跟中（第 ${n} 次，第 ${起} 天再选）` : 天 >= 档.推总管理 ? "项目停滞" : "项目即将停滞";
    行们.push({ id: p.id, 项目: p.name, 客户id: p.customerId, 客户: 露的.has(p.id) ? 通知里的客户名(p.customer) : 看不到客户写法, 负责人id: p.ownerId, 负责人: 名们.get(p.ownerId) ?? "", 天, 节点, 已顺延: n, 到三选一: 到, 还差: Math.max(0, 起 - 天), ...(验 ? { 验证中: true } : {}), 能继续跟: 能再顺延(n), 抄总管理: 到 && !能再顺延(n), 能选: p.ownerId === me.id });
  }
  return 行们.sort((a, b) => b.天 - a.天 || (a.id < b.id ? -1 : 1));
}
