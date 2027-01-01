/**
 * 按公式提成、结算已确认却没固定的单：缺的那一格补齐时，在写它的同一事务里自动固定（T-0699）。
 *   - 触发：合同（录、改、作废）、项目上的合同金额 / 居间费、自定义费用值、可开票手改值、费用项重新启用
 *   - 能不能固定只看 固定实际提成 那一道门：已固定的不动，还算不出的照旧不固定；负责人不按公式提成的一律不碰
 *   - 没人核对，所以公式用到的费用有一项空着（不是 0）就先不固定，等填上（先补合同、后补居间费的，不能按居间费 0 固定）
 *   - 是系统在补，写的人有没有结算权限都一样；留痕写清哪次改动触发的，只写合计，不写底价、各项的值
 *   - 核对表导入（带钩写）里不触发：一单分好几步写，写到一半就固定会拿半新半旧的数，预演也没数进去
 */
import { 在带钩写里 } from "@/lib/check-then-write"; import { 事务里读 } from "@/lib/pack-read";
import { 看全部, 结算写 } from "@/lib/team-scope";
import { 补固定名下, type 补固定条 } from "@/packs/finance/lib/commission-autofix";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 每人选口径开着 } from "@/lib/project-core/settle-pick-switch";
import type { 包库型 } from "@/lib/pack-db";

type 操作人 = { id: string; name?: string };

async function 补(tx: 包库型<"财务">, me: 操作人, ownerId: string, 触发: string, 现在: Date, 只这单?: string): Promise<补固定条[]> {
  // 动态引：commission-db → commission-formula-calc → contracts-db → 本文件
  const { 固定实际提成, 事务里负责人的口径 } = await import("@/packs/finance/lib/commission-db");
  if ((await 事务里负责人的口径(tx, ownerId)).口径 !== "公式") return [];
  const 名 = me.name ?? (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name;
  return 补固定名下(tx, { id: me.id, name: 名 }, ownerId, (t, id) => 固定实际提成(t, id, 现在), (项目名, 钱) => ({
    summary: `系统补固定（${触发}触发）：项目「${项目名}」按公式的提成已固定：${钱}`, detail: { 触发 },
  }), { settleStatus: 结算状态值.已确认, ...(只这单 ? { id: 只这单 } : {}) });
}

/** 这一单补齐了一格。触发 = 哪次改动，像「改合同」 */
export async function 公式补齐补固定(tx: 包库型<"财务">, me: 操作人, projectId: string, 触发: string, 现在: Date = new Date()): Promise<补固定条[]> {
  if (!每人选口径开着() || 在带钩写里()) return [];
  return 结算写(() => 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { ownerId: true, phase: true, settleStatus: true } });
    return p?.ownerId && p.phase === "订单" && p.settleStatus === 结算状态值.已确认 ? 补(tx, me, p.ownerId, 触发, 现在, projectId) : [];
  }));
}

/** 费用项停用后又启用：公式里用到它的人，名下卡住的单一起补 */
export async function 费用项启用补固定(tx: 包库型<"财务">, me: 操作人, 字段Id: string, 现在: Date): Promise<补固定条[]> {
  if (!每人选口径开着()) return [];
  const [{ 读按人公式 }, { 公式引用 }] = [await import("@/packs/finance/lib/commission-formula-calc"), await import("@/packs/finance/lib/commission-formula")];
  return 结算写(() => 看全部(async () => {
    const 出: 补固定条[] = [];
    for (const [uid, f] of Object.entries(await 读按人公式(tx)))
      if (f !== "坏" && 公式引用(f).费用Ids.includes(字段Id)) 出.push(...await 补(tx, me, uid, "启用费用项", 现在));
    return 出;
  }));
}
