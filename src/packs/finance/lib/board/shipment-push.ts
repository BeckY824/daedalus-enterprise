/**
 * 发货几步点完当场推节点（T-1056）：用「按必填自动推」同一个函数，操作人记真人；推不动留在原节点、说还差什么，不报错。
 * 撤回 / 取消 / 退回以后没有别的放行依据的退回「生产备货」；还有别的依据的只把这张单推过的退回原节点（推了哪一步记在操作日志里）。
 * 两个退回都在调用方的事务里跑（单子改了、节点一定跟着退），回要重算状态的客户
 */
import { 改项目 } from "@/lib/pack-write/project";
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import { 包库带原始, type 包库型 } from "@/lib/pack-db";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 记操作, 查操作, 查一条操作, 数操作 } from "@/lib/pack-write/notice";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 项目变了重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 节点推进生效, 节点必填, 还差, 必填叫法 } from "@/lib/biz-core/required";
import { 按必填推进详, 读必填数据 } from "@/lib/project/db";
import { 改项目节点 } from "@/lib/project/node-write";
import { 本套位置, 是交付 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 发货堵走, 过了备货, 备货位, 查真发过 } from "@/packs/finance/lib/board/shipment-gate"; import { 发货撤回理由 } from "@/lib/biz-core/stage-gates";

const prisma = 包库带原始("财务");

export type 推进结果 = { 推到?: string; 还差?: string[] };
type 人 = { id: string; name: string };
const 推记号 = "shipment-push";

/** 推了哪一步：撤回时照它退回。来由 = 发货单号，或 "开通前已发货" */
export const 记推过 = (tx: { auditLog: typeof prisma.auditLog }, me: 人, projectId: string, 来由: string, 从: { phase: string; node: string }, 到: { phase: string; node: string }) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action: 推记号, entity: "Project", entityId: projectId, summary: `发货这一步带动节点：${从.node} → ${到.node}`, detail: JSON.stringify({ 来由, 从: { phase: 从.phase, node: 从.node }, 到: { phase: 到.phase, node: 到.node } }) });

export async function 当场推进(me: 人, projectId: string, 来由: string): Promise<推进结果> {
  try {
    const 规则 = await 生效组织规则();
    if (!节点推进生效(规则) || (await 视图中跳过())) return {};
    const r = await 系统写(() => 看全部(() => prisma.$transaction(async (tx): Promise<推进结果 & { customerId?: string }> => {
      const { 到, 推前 } = await 按必填推进详(tx, 规则, me, projectId);
      const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId } });
      if (!p) return {};
      if (到.length && 推前) {
        await 记推过(tx, me, projectId, 来由, 推前, p);
        return { 推到: 到[0], customerId: p.customerId };
      }
      if (p.phase !== "订单" || p.result || !节点必填(规则, p.node).length) return {};
      const 缺 = 还差(规则, await 读必填数据(tx, p, 规则)).map(必填叫法);
      const 堵 = p.node === "生产备货" ? await 发货堵走(tx, p, { phase: "订单", node: "物流运输" }) : null;
      const 全 = [...缺, ...(堵 ? ["财务同意发货"] : [])];
      return 全.length ? { 还差: 全 } : {};
    })));
    if (r.customerId) await 系统写(() => 项目变了重算([r.customerId!]));
    return { ...(r.推到 ? { 推到: r.推到 } : {}), ...(r.还差 ? { 还差: r.还差 } : {}) };
  } catch (e) {
    console.warn("[发货] 节点没推动：", e);
    return {};
  }
}

type 事务 = 包库型<"财务">;
const 退节点 = async (tx: 事务, me: 人, projectId: string, 从: { phase: string; node: string }, 到: { phase: string; node: string }, 结局: string | null = null) =>
  // 底座要写节点记录（财务只看那张表），要整个事务客户端：只当参数传，还是同一个事务
  改项目节点(tx as Prisma.TransactionClient, { projectId, 从: { ...从, result: 结局 }, 到: { ...到, result: 结局 }, 操作人: me, 另写: {}, 留痕: { userId: me.id, reason: 发货撤回理由 }, 不提醒点评人: true });

/** 项目还停在当初推到的那一格才退；后来又往下走过的不动 */
export async function 退回推进(tx: 事务, me: 人, projectId: string, 来由: string): Promise<string | null> {
  if (await 视图中跳过()) return null;
  return 系统写(() => 看全部(async () => {
    const 行 = (await 查操作("财务", tx, { where: { action: 推记号, entity: "Project", entityId: projectId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } }))
      .map((x) => JSON.parse(x.detail ?? "{}") as { 来由?: string; 从?: { phase: string; node: string }; 到?: { phase: string; node: string } })
      .find((x) => x.来由 === 来由);
    if (!行?.从 || !行.到) return null;
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId } });
    if (!p || p.result || p.phase !== 行.到.phase) return null;
    const 在 = 本套位置({ phase: p.phase, node: p.node, result: null }, 企业版字典);
    if (在.node !== 行.到.node) return null;
    await 退节点(tx, me, projectId, { phase: p.phase, node: 在.node }, 行.从);
    return p.customerId;
  }));
}

/** 没有放行依据了：不论节点、物流是谁推的，退回「生产备货」；没真发过货的，物流状态、单号一起清。异常结局的节点照退、结局原样带着 */
export async function 强退备货(tx: 事务, me: 人, projectId: string): Promise<string | null> {
  if (await 视图中跳过()) return null;
  return 系统写(() => 看全部(async () => {
    // 真发过货的：物流状态和单号说的是发出去的那批，不清
    if (!(await 查真发过(tx, projectId))) await 改项目("财务", tx, projectId, { logisticsStatus: null, trackingNo: null });
    const p = await 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId } });
    if ((p.result && 是交付(p.result)) || !过了备货(p)) return null;
    await 退节点(tx, me, projectId, { phase: p.phase, node: 本套位置({ phase: p.phase, node: p.node, result: null }, 企业版字典).node }, 备货位, p.result);
    return p.customerId;
  }));
}

/**
 * 开通前就走过备货的老单放行时记一笔：撤回 / 取消这一次放行不往「生产备货」退（放行不是它走到现在这一格的依据）。
 * 带上放行时刻，只认自己那一次
 */
const 过记号 = (单号: string, 放行于: Date | null) => JSON.stringify({ 来由: `past:${单号}:${放行于?.getTime() ?? 0}` });
export const 记放行时已过 = (tx: { auditLog: typeof prisma.auditLog }, me: 人, projectId: string, 单号: string, 放行于: Date) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action: 推记号, entity: "Project", entityId: projectId, summary: "放行时这一单已经过了生产备货（开通前的单）", detail: 过记号(单号, 放行于) });
export const 放行时已过 = async (tx: 事务, projectId: string, 单号: string, 放行于: Date | null): Promise<boolean> =>
  (await 看全部(() => 数操作("财务", tx, { action: 推记号, entity: "Project", entityId: projectId, detail: 过记号(单号, 放行于) }))) > 0;

/** 放行这一刻别的单已经真发过货：记下项目上的物流状态、单号，这次放行撤掉时拿来比有没有被改过 */
const 前记号 = (单号: string, 放行于: Date | null) => `before:${单号}:${放行于?.getTime() ?? 0}`;
export async function 记放行前货(tx: 事务, me: 人, projectId: string, 单号: string, 放行于: Date) {
  if (!(await 看全部(() => 查真发过(tx, projectId)))) return;
  const p = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true, trackingNo: true } }));
  await 记操作("财务", tx, { userId: me.id, userName: me.name, action: 推记号, entity: "Project", entityId: projectId, summary: "放行时记下上一批的物流状态和单号", detail: JSON.stringify({ 来由: 前记号(单号, 放行于), 物流: p.logisticsStatus, 单号: p.trackingNo }) });
}
export async function 放行前的货(tx: 事务, projectId: string, 单号: string, 放行于: Date | null): Promise<{ logisticsStatus: string | null; trackingNo: string | null } | null> {
  const 行 = await 看全部(() => 查一条操作("财务", tx, { where: { action: 推记号, entity: "Project", entityId: projectId, detail: { startsWith: JSON.stringify({ 来由: 前记号(单号, 放行于) }).slice(0, -1) } }, select: { detail: true } }));
  if (!行) return null;
  const x = JSON.parse(行.detail!) as { 物流: string | null; 单号: string | null };
  return { logisticsStatus: x.物流, trackingNo: x.单号 };
}

export async function 退完重算(客户: string | null): Promise<void> {
  if (!客户 || (await 视图中跳过())) return;
  try { await 系统写(() => 项目变了重算([客户])); } catch (e) { console.warn("[发货] 客户状态没重算：", e); }
}
