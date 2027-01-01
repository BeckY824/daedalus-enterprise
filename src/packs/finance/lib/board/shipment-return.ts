/**
 * 客户退回（T-1386-五）：只在发货单上记一笔，单子状态、应收日、到账、业绩、提成都不动。
 * 负责人记（停用时系统管理员代办）；原因给 null = 记错了，去掉
 */
import { 读人员 } from "@/lib/pack-read";
import { 是系统管理员, 能编辑项目 } from "@/lib/enterprise/permissions";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 包库带原始 } from "@/lib/pack-db";
import { 收起通知 } from "@/lib/pack-write/notice";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 单开头, 记日志, 补记签收, type 发货操作人 } from "@/packs/finance/lib/board/shipment-db";
import { 写退回, 发货话 } from "@/packs/finance/lib/board/shipment-write";
import { 当场推进 } from "@/packs/finance/lib/board/shipment-push";
import { 重算发货应收 } from "@/packs/finance/lib/board/stage-db";
import { 告诉退回, 告诉退回记错 } from "@/packs/finance/lib/board/shipment-notify";

const prisma = 包库带原始("财务");

export async function 客户退回(me: 发货操作人, shipmentId: string, 原因: unknown, 现在: Date = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const 拒 = (error: string) => ({ ok: false as const, error });
  if (await 视图中跳过()) return 拒("切换视图时不能记客户退回");
  const 头 = await 单开头(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  const 代 = !!org && 是系统管理员(me, org) && !(await 读人员("财务").user.count({ where: { id: p.ownerId, active: true } }));
  if (!(me.id === p.ownerId && 能编辑项目(me, p, org)) && !代) return 拒(发货话.只负责人);
  const 去掉 = 原因 === null;
  const 因 = typeof 原因 === "string" ? 原因.trim().slice(0, 200) : "";
  if (!去掉 && !因) return 拒("写退回原因");
  if (单.status !== "已发货" && 单.status !== "已签收") return 拒("发出去的单才能记客户退回");
  // 回包丢了重点的：已经是要的样子就算成
  if (去掉 ? !单.returnedAt : !!单.returnedAt && 单.returnReason === 因) return { ok: true };
  if (!去掉 && 单.returnedAt) return 拒(发货话.处理过);
  const r = await 系统写(() => 看全部(() => prisma.$transaction(async (tx) => {
    const 赢 = await 写退回(tx, 单, 去掉 ? { returnedAt: null, returnedById: null, returnReason: null } : { returnedAt: 现在, returnedById: me.id, returnReason: 因 });
    if (!赢) return null;
    if (!去掉) await 收起通知("财务", tx, { dedupeKey: { startsWith: `ship-stop:${单.id}:` } }, 现在); // 取消后说的「货在路上」（T-1880）
    await 记日志(tx, me, p, 去掉 ? "去掉了客户退回" : `记了客户退回：${因}`);
    return { 补签: !去掉 && (await 补记签收(tx, me, p.id)) };
  })));
  if (!r) return 拒(发货话.处理过);
  if (!去掉) await 告诉退回(me.id, 单, p, 因, 现在);
  else if (单.returnedAt) await 告诉退回记错(me.id, 单, p, 单.returnedAt, 现在);
  if (去掉) await 系统写(() => 看全部(() => 重算发货应收(me, p.id))); // 不算换货了，重发那张是新的一批
  if (r.补签) await 当场推进(me, p.id, 单.id);
  return { ok: true };
}
