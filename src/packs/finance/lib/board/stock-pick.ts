/**
 * T-1414：「已备货」手上点不了时，下拉里那一项灰着，旁边一句话写现在该谁办什么。点不点得了只问 备货点不了（和服务端拦的是同一处）。
 * 那句话按在走的发货单走到哪步说（同 states.ts 发货表 谁能从哪一步点），对谁都是同一句
 */
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 已备货的备货状态, type 状态下拉行 } from "@/lib/project/proj-fields";
import { 备货找管理员话, 备货点不了, 生产名单空话 } from "@/packs/finance/lib/board/shipment-gate";
import { 老单吗 } from "@/packs/finance/lib/board/stage-receivable";
import { 原状态, type 发货原状态 } from "@/lib/project/finance-board/states";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 在岗位待办里 } from "./shipment-read";

const prisma = 包库("财务");

const 等生产点话 = "等生产管理在「发货待办」点「货已备好」";
const 先需要发货话 = "要负责人先点「需要发货」";
const 老单话 = "要负责人在「财务办理」的发货里点：开通前发过货的点「开通前已发货」，没发过的点「需要发货」";
const 要再提话 = "要负责人在「财务办理」的发货里点「再提」";
const 先撤回话 = "要负责人先点「撤回」，再点「再提」";

const 单上的话: Partial<Record<发货原状态, string>> = {
  没提待备货: 等生产点话, 待备货: 等生产点话,
  没提已备好: 先需要发货话, 已备好: 要再提话, 不同意: 要再提话,
  待放行: 先撤回话, 已放行: 先撤回话, 已安排: 先撤回话,
};

type 项 = { id: string; phase: string; node: string; result: string | null; stockStatus: string | null };

type 结果<T> = T & { 备货去哪?: string; /** 有 = 这个人改不了备货状态，只显示；话 = 下一步谁点、点哪里 */ 备货只看?: { 话?: string }; /** 改不了的人只能补成「已备货」 */ 备货只能补?: boolean };

/** T-1756：备货状态归生产管理（名单里的人和系统管理员，同 发货堵改）。别人只显示；发过货、这一格不是「已备货」的仍能补成「已备货」 */
export async function 挂备货灰项<T extends { 备货选项: 状态下拉行[] }>(格: T, p: 项, 人: { me: 谁; org: 组织 | null }): Promise<结果<T>> {
  const 灰后 = await 挂灰项(格, p);
  if (p.phase !== "订单" || !财务板块开着() || 能办("生产", 人.me, 人.org)) return 灰后;
  if (p.stockStatus !== 已备货的备货状态 && !(await 看全部(() => 备货点不了(prisma, p.id)))) return { ...灰后, 备货只能补: true, 备货选项: 格.备货选项.map((o) => (o.value === 已备货的备货状态 ? o : { ...o, disabled: true })) };
  // 已备货、有了结局的不写话：没有下一步要办的
  if (p.stockStatus === 已备货的备货状态 || p.result) return { ...灰后, 备货只看: {} };
  return { ...灰后, 备货只看: { 话: 人.org?.指定人?.生产?.size ? (灰后.备货去哪 ?? 备货找管理员话) : 生产名单空话 } };
}

async function 挂灰项<T extends { 备货选项: 状态下拉行[] }>(格: T, p: 项): Promise<T & { 备货去哪?: string }> {
  // 交付那几格只在订单阶段摆；先判不查库的，客户详情有查询条数上限
  if (p.phase !== "订单" || p.stockStatus === 已备货的备货状态) return 格;
  if (!(await 看全部(() => 备货点不了(prisma, p.id)))) return 格;
  const 灰 = { ...格, 备货选项: 格.备货选项.map((o) => (o.value === 已备货的备货状态 ? { ...o, disabled: true } : o)) };
  // 有了结局（交付结清、丢单、取消）只灰不写话：没单时发货卡上没有钮，还有在走的单也不指人去再提，免得多备一遍货
  if (p.result) return 灰;
  const 在走 = await 看全部(() => prisma.entShipment.findFirst({
    where: { projectId: p.id, status: { notIn: ["已取消", "已签收"] } }, orderBy: { seq: "desc" }, select: { id: true, status: true, requestedAt: true },
  }));
  // 没提的待备货单，项目离开「生产备货」、进公海了就不在发货待办里：不指过去
  if (在走) return 原状态(在走) === "没提待备货" && !(await 在岗位待办里(在走.id)) ? 灰 : { ...灰, 备货去哪: 单上的话[原状态(在走)] };
  if (!(await 老单吗(p.id))) return { ...灰, 备货去哪: 先需要发货话 };
  // 开通财务板块前的老单：「开通前已发货」只在这两步有（shipment-card.ts 可补录），再往后的不指路，免得让生产重备一遍
  return ["生产备货", "物流运输"].includes(p.node) ? { ...灰, 备货去哪: 老单话 } : 灰;
}
