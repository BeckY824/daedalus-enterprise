/**
 * 批量「开通前已发货」页（T-1056）可点的单：订单阶段、无结局、停在生产备货 / 物流运输、老单、没标过、没有在走的发货单。
 * 谁看得到和 开通前已发货 同一套：自己负责的；系统管理员另看负责人已停用的。只取名字，金额、合同在查库那一步就不取
 */
import { 读人员, 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 取新老单时刻 } from "@/packs/finance/lib/board/order-age-db";
import { 是老单 } from "@/packs/finance/lib/board/order-age";
import { 分段查 } from "@/lib/sql-chunk";
import { 名字打码器 } from "@/lib/enterprise/name-mask";

const prisma = 包库("财务");

export type 可点的单 = { id: string; 项目: string; 客户: string | null; 节点: string; /** 代停用的负责人点时是他的名字，自己的单是 null */ 代: string | null };

export async function 开通前可点的单(me: 谁, org: 组织 | null): Promise<可点的单[]> {
  if (!财务板块开着()) return [];
  const 管 = !!org && 是系统管理员(me, org);
  const 停用 = new Map(管 ? (await 读人员("财务").user.findMany({ where: { active: false }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : []);
  const 人们 = [me.id, ...停用.keys()];
  const 行们 = await 看全部(() => 分段查(人们, (段) => 读项目("财务").project.findMany({ where: { ownerId: { in: 段 }, deletedAt: null, phase: "订单", result: null, node: { in: ["生产备货", "物流运输"] }, ...项目不在公海 },
    select: { id: true, name: true, node: true, ownerId: true, customerId: true, customer: { select: { name: true } } },
  })));
  // 停用的人多时分段读，读完再排
  const 比 = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  行们.sort((a, b) => 比(a.node ?? "", b.node ?? "") || 比(a.name, b.name) || 比(a.id, b.id));
  if (!行们.length) return [];
  const ids = 行们.map((p) => p.id);
  const [标过, 在走, 时刻] = await Promise.all([
    看全部(() => 分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 }, preShipped: true }, select: { projectId: true } }))),
    看全部(() => 分段查(ids, (段) => prisma.entShipment.findMany({ where: { projectId: { in: 段 }, status: { notIn: ["已取消", "已签收"] } }, select: { projectId: true } }))),
    取新老单时刻(ids),
  ]);
  const 不列 = new Set([...标过, ...在走].map((x) => x.projectId));
  const 打 = await 名字打码器(me.id); // 页面读数出口：项目名、客户名里的号按行上的客户认（T-1099）
  return 行们
    .filter((p) => !不列.has(p.id) && 是老单(时刻.get(p.id)!))
    .map((p) => ({ id: p.id, 项目: 打.名(p.name, p.customerId), 客户: 打.名(p.customer?.name ?? null, p.customerId), 节点: p.node, 代: p.ownerId === me.id ? null : (停用.get(p.ownerId) ?? "—") }));
}
