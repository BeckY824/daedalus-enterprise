/** 核对表导入和提成公式碰在一起的两件事（T-0699）：补齐了也不自动固定，要先说；带确认的脚本先不让跑。T-0826 做完再拆 */
import { prisma } from "@/lib/prisma";
import { 事务里负责人的口径 } from "./commission-db";
import { 结算状态值 } from "./order-amount";
import { 每人选口径开着 } from "./settle-pick-switch";

const 会影响公式的头: ReadonlySet<string> = new Set(["合同金额", "合同币种", "居间费", "可开票金额", "状态"]);
export const 补齐不固定话 = (单数: number) => `有 ${单数} 单已确认结算、按公式提成还没固定：这次补齐的合同金额、费用不会自动固定提成，要请系统管理员撤销结算确认、再确认一次`;

/** 这次要写合同金额、费用的单里，已确认、按公式提成、提成还没固定的有几单；开关关着 = 一句不查 */
export async function 补齐不固定提示(写格: readonly { 订单编号: string; 字段: string }[], 单们: ReadonlyMap<string, { ownerId: string; settleStatus?: string | null }>, 不算: (id: string) => boolean): Promise<string[]> {
  if (!每人选口径开着()) return [];
  const 口径 = new Map<string, string>();
  let n = 0;
  for (const id of new Set(写格.filter((g) => 会影响公式的头.has(g.字段)).map((g) => g.订单编号))) {
    const p = 单们.get(id);
    if (!p || p.settleStatus !== 结算状态值.已确认 || 不算(id)) continue;
    if (!口径.has(p.ownerId)) 口径.set(p.ownerId, (await 事务里负责人的口径(prisma, p.ownerId)).口径);
    if (口径.get(p.ownerId) === "公式") n++;
  }
  return n ? [补齐不固定话(n)] : [];
}

/** 脚本带 --with-confirm 时：已确认的单先补底价（当场固定）、后写可开票金额，按公式的会拿旧数固定。开关开着直接拒 */
export const 带确认拒话 = (): string | null => (每人选口径开着() ? "「每人选结算口径」开着，不能带 --with-confirm：按公式提成的单会在可开票金额写进去之前就固定，数会错。去掉这个参数导入，再到页面上确认结算" : null);
