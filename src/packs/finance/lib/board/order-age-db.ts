/**
 * 从库里取判新老单的三个时刻（T-1056），结果直接喂 order-age.ts 是老单。批量取，查询分段。
 *   - 首次签约：最早一份合同的录入时刻（含作废）
 *   - 首次进订单：节点记录（kind=node）里最早一次进订单阶段
 *   - 没记到时刻但现在已在订单阶段或已签约（老数据）：记成最早，一律当老单。记录里最早一条本来就在订单阶段里挪的，进去的时刻一样算没记到
 * 开关关着不查库，三个时刻全空（是老单 对没有启用时间的一律回老单）。系统判定用，看全部、连回收站里的一起取
 * 打开前就建好、签过约（签约日期在打开前，或打开前已到首款到账）的单，首次签约钉成最早：打开后补录合同、往下推进都不翻成新单
 * 打开后新建或导入的单一律是新单，不吃任何兜底。
 * 「签约日期在打开前」三条同时满足才算：建在打开前；按北京日严格早于打开那天（当天签的靠合同、节点记录认）；
 * 打开前就填下的（改动记录查得到第一次写成早日期是在打开后 = 不算；没记录可查按前两条）
 */
import { 查操作 } from "@/lib/pack-write/notice";
import { 包库, type 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 分段查 } from "@/lib/sql-chunk";
import { 签了合同 } from "@/lib/enterprise/project-merge";
import { 是交付, 同名们 } from "@/lib/project-core/stage-dict";
import { beijingDay } from "@/lib/business-clock";
import { 首款节点 } from "@/packs/finance/lib/finance-required";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 启用时间 } from "@/packs/finance/lib/board/settings";

const prisma = 包库("财务");

export type 新老单时刻 = { 启用时间: Date | null; 首次签约: Date | null; 首次进订单: Date | null };
const 很早 = new Date(0);
type 读库 = Pick<包库型<"财务">, "entProjectContract" | "projectNodeLog" | "project" | "auditLog" | "entLegacyTransfer">;
/** 系统判定用：看全部、连回收站里的一起取 */
const 全 = <T,>(fn: () => Promise<T>) => 看全部(() => 看已删(fn));

/** 节点记录里和某一段节点沾边的（两道拦、方案敲定的建议价共用）：打开前就沾过 / 沾过 / 有「从外面进来」的那一下 / 最早那一下本来就在里面 */
async function 沾节点(ids: readonly string[], 在内: (phase: string | null, node: string | null) => boolean, 条件: Prisma.ProjectNodeLogWhereInput[], 开: Date, db: Pick<读库, "projectNodeLog">) {
  const 前沾 = new Set<string>(), 沾过 = new Set<string>(), 进过 = new Set<string>(), 本在 = new Set<string>();
  for (const r of await 分段查(ids, (s) => 全(() => 事务里读("财务", "项目", db).projectNodeLog.findMany({ where: { projectId: { in: s }, kind: "node", ...(条件.length ? { OR: 条件 } : { id: { in: [] } }) }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { projectId: true, at: true, fromPhase: true, fromNode: true, toPhase: true, toNode: true } })))) {
    const 从 = 在内(r.fromPhase, r.fromNode), 到 = 在内(r.toPhase, r.toNode);
    if (从 && !沾过.has(r.projectId)) 本在.add(r.projectId);
    沾过.add(r.projectId);
    if (到 && !从) 进过.add(r.projectId);
    if (r.at <= 开) 前沾.add(r.projectId);
  }
  return { 前沾, 沾过, 进过, 本在 };
}

/**
 * 停在「方案敲定」、打开前就进来了的单（建议成交价没填只提醒，T-1056）。和 是老单 口径不同：只看进这个节点的时刻；
 * 没记到进来那一下的按建立时刻算。打开前进过、退回去又进来的仍算。板块关着、没记启用时间、不停在这步一律 false（照旧必填）
 */
export async function 方案敲定老单(projectId: string, db: Pick<读库, "projectNodeLog" | "project"> & Pick<包库型<"财务">, "setting">): Promise<boolean> {
  return (await 方案敲定老单们([projectId], db)).has(projectId);
}

/** 同上，一批一次（财务待办用）：回里面是老单的那些 */
export async function 方案敲定老单们(projectIds: readonly string[], db: Pick<读库, "projectNodeLog" | "project"> & Pick<包库型<"财务">, "setting">): Promise<Set<string>> {
  if (!财务板块开着() || !projectIds.length) return new Set();
  const 开 = await 启用时间(db);
  if (!开) return new Set();
  const 名们 = 同名们("方案敲定");
  const 项目们 = await 分段查(projectIds, (s) => 全(() => 事务里读("财务", "项目", db).project.findMany({ where: { id: { in: s }, ...(名们.length ? { OR: 名们.map((n) => ({ node: n })) } : { id: { in: [] } }) }, select: { id: true, createdAt: true } })));
  const { 前沾, 进过, 本在 } = await 沾节点(项目们.map((p) => p.id), (_, node) => !!node && 名们.includes(node), 名们.flatMap((n) => [{ toNode: n }, { fromNode: n }]), 开, db);
  return new Set(项目们.filter((p) => 前沾.has(p.id) || (p.createdAt <= 开 && (本在.has(p.id) || !进过.has(p.id)))).map((p) => p.id));
}

export async function 取新老单时刻(projectIds: readonly string[], db: 读库 = 包库("财务")): Promise<Map<string, 新老单时刻>> {
  return (await 取(projectIds, db)).出;
}

/**
 * 首款 / 结清两道拦认不认老单（T-1056）：打开前已到首款到账或更后面的、打开前有合同 / 进过订单 / 签约的。
 * 和 是老单 只差一处：签约日期没填（或填在打开后）、只凭合同状态「已生效」兜底的不算，否则打开后新签的单全放过了。
 * 板块关着、没记启用时间一律 false（照原样拦）。在事务里调要把 tx 传进来
 */
export async function 两道拦老单(projectId: string, db: 读库): Promise<boolean> {
  if (!财务板块开着()) return false;
  const { 出, 到过, 签在前 } = await 取([projectId], db);
  const x = 出.get(projectId)!;
  const 开 = x.启用时间;
  // 很早 是兜底值，这里只认记到了时刻的合同（兜底的两种已在 到过 / 签在前 里）；进订单的兜底照认（导入的在订单阶段的单）
  return !!开 && (到过.has(projectId) || 签在前.has(projectId) || (!!x.首次进订单 && x.首次进订单 <= 开) || (!!x.首次签约 && x.首次签约 > 很早 && x.首次签约 <= 开));
}

async function 取(projectIds: readonly string[], db: 读库): Promise<{ 出: Map<string, 新老单时刻>; 到过: Set<string>; 签在前: Set<string> }> {
  const ids = [...new Set(projectIds)];
  const 开 = 财务板块开着() ? await 启用时间() : null;
  const 出 = new Map<string, 新老单时刻>(ids.map((id) => [id, { 启用时间: 开, 首次签约: null, 首次进订单: null }]));
  const 到过 = new Set<string>(), 签在前 = new Set<string>();
  if (!开) return { 出, 到过, 签在前 };
  for (const r of await 分段查(ids, (s) => 全(() => 事务里读("财务", "金额", db).entProjectContract.findMany({ where: { projectId: { in: s } }, select: { projectId: true, createdAt: true } })))) {
    const x = 出.get(r.projectId)!;
    if (!x.首次签约 || r.createdAt < x.首次签约) x.首次签约 = r.createdAt;
  }
  const 记过 = new Set<string>();
  for (const r of await 分段查(ids, (s) => 全(() => 事务里读("财务", "项目", db).projectNodeLog.findMany({ where: { projectId: { in: s }, kind: "node", toPhase: "订单" }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { projectId: true, at: true, fromPhase: true } })))) {
    if (记过.has(r.projectId)) continue;
    记过.add(r.projectId);
    出.get(r.projectId)!.首次进订单 = r.fromPhase === "订单" ? 很早 : r.at;
  }
  const 首款名们 = 同名们(首款节点);
  const 在内 = (phase: string | null, node: string | null) => phase === "订单" || (!!node && 首款名们.includes(node));
  // 节点记录里和首款到账（及以后）沾边的
  const { 前沾, 沾过, 进过 } = await 沾节点(ids, 在内, [{ toPhase: "订单" }, { fromPhase: "订单" }, ...首款名们.flatMap((n) => [{ toNode: n }, { fromNode: n }])], 开, db);
  const 项目们 = await 分段查(ids, (s) => 全(() => 事务里读("财务", "项目", db).project.findMany({ where: { id: { in: s } }, select: { id: true, phase: true, node: true, result: true, contractStatus: true, signDate: true, createdAt: true } })));
  const 开日 = beijingDay(开);
  const 日期在前 = 项目们.filter((p) => p.createdAt <= 开 && p.signDate && beijingDay(p.signDate) < 开日).map((p) => p.id);
  // 只有打开后才从外面进订单的单，「改到 订单，签约日期 …」那条才可能是推进弹窗第一次写下的
  const 后进订单 = new Set(日期在前.filter((id) => { const t = 出.get(id)!.首次进订单; return !!t && t > 开; }));
  const 后填 = await 打开后才填的(日期在前, 后进订单, 开, db);
  for (const p of 项目们) {
    const x = 出.get(p.id)!;
    const 建在前 = p.createdAt <= 开;
    // 进入时刻查不到（没有「进来」那一下的记录）按建立时刻算
    if (建在前 && (前沾.has(p.id) || (!进过.has(p.id) && (沾过.has(p.id) || 在内(p.phase, p.node) || 是交付(p.result))))) 到过.add(p.id);
    if (日期在前.includes(p.id) && !后填.has(p.id)) 签在前.add(p.id);
    if (建在前 && (签在前.has(p.id) || 到过.has(p.id))) x.首次签约 = 很早;
    if (!建在前) { if (x.首次进订单 === 很早) x.首次进订单 = null; continue; }
    if (!x.首次进订单 && (p.phase === "订单" || 是交付(p.result))) x.首次进订单 = 很早;
    // 只剩合同状态可认的老数据（没有签约日期）：总览当老单，两道拦不认
    if (!x.首次签约 && !x.首次进订单 && (签在前.has(p.id) || (!p.signDate && 签了合同(p)))) x.首次签约 = 很早;
  }
  return { 出, 到过, 签在前 };
}

/**
 * 这些单的签约日期早于打开那天，查它第一次写成早日期是什么时候，回「打开后才写的」那几单。
 * 记录来源：操作日志（项目页改签约日期、推进弹窗填的）、历史留存划转带进来的日期。查不到记录、
 * 或最早一条的改前值就已经是早日期（原值怎么来的没记到）不算后填
 */
async function 打开后才填的(ids: readonly string[], 后进订单: ReadonlySet<string>, 开: Date, db: Pick<读库, "auditLog" | "entLegacyTransfer">): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!ids.length) return 出;
  const 开日 = beijingDay(开);
  const 早 = (日: string) => /^\d/.test(日) && 日 < 开日;
  const 记录: { id: string; at: Date; 前?: string; 后: string }[] = [];
  for (const r of await 分段查(ids, (s) => 全(() => 查操作("财务", db, { where: { entity: "Project", entityId: { in: s }, summary: { contains: "签约日期" } }, select: { entityId: true, at: true, summary: true } })))) {
    const id = r.entityId!;
    // 只认句尾：项目名在前面，里面写成同样的话也不算
    const 改 = /」签约日期：(没填|\d{4}-\d{2}-\d{2}) → (清空|\d{4}-\d{2}-\d{2})$/.exec(r.summary);
    if (改) 记录.push({ id, at: r.at, 前: 改[1], 后: 改[2] });
    const 推 = 后进订单.has(id) ? /」改到 .*，签约日期 (\d{4}-\d{2}-\d{2})$/.exec(r.summary) : null;
    if (推) 记录.push({ id, at: r.at, 后: 推[1] });
  }
  for (const r of await 分段查(ids, (s) => db.entLegacyTransfer.findMany({ where: { projectId: { in: s }, status: "已生效", signDate: { not: null }, decidedAt: { not: null } }, select: { projectId: true, signDate: true, decidedAt: true } }))) {
    记录.push({ id: r.projectId, at: r.decidedAt!, 后: beijingDay(r.signDate!) });
  }
  const 定了 = new Set<string>();
  for (const r of 记录.sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (定了.has(r.id)) continue;
    if (r.前 && 早(r.前)) 定了.add(r.id);
    else if (早(r.后)) { 定了.add(r.id); if (r.at > 开) 出.add(r.id); }
  }
  return 出;
}
