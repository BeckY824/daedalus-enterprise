/** 核对表导入和提成公式碰在一起的两件事（T-0699）：补齐了也不自动固定，要先说；带确认的脚本先不让跑。T-0826 做完再拆 */
import { 查批们 } from "@/lib/pack-write/import-batch";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 事务里负责人的口径 } from "@/packs/finance/lib/commission-db";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 每人选口径开着 } from "@/lib/project-core/settle-pick-switch";

const prisma = 包库("财务");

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
    if (!口径.has(p.ownerId)) 口径.set(p.ownerId, (await 事务里负责人的口径(包库("财务"), p.ownerId)).口径);
    if (口径.get(p.ownerId) === "公式") n++;
  }
  return n ? [补齐不固定话(n)] : [];
}

const 数会错话 = "按公式提成的单会在可开票金额写进去之前就固定，数会错";
type 口气 = "脚本" | "页面";
/** 新开带确认的批次（脚本 --with-confirm、页面放开确认以后）：已确认的单先补底价（当场固定）、后写可开票金额，按公式的会拿旧数固定。开关开着直接拒 */
export const 带确认拒话 = (给: 口气 = "脚本"): string | null => (!每人选口径开着() ? null
  : 给 === "脚本" ? `「每人选结算口径」开着，不能带 --with-confirm：${数会错话}。去掉这个参数导入，再到页面上确认结算`
  : `「每人选结算口径」开着，不能连确认结算一起写：${数会错话}。请先导入别的格，再到项目页上确认结算`);

/**
 * 接着写时（T-0833、T-0836）：开批时开关关着、续写时开着，一样会拿旧数固定，带确认的批次也拒。回不能写的批次 → 原因；开关关着一句不查。
 * 写核对批次 每一段都过这里，脚本、页面一样；脚本另在备份之前先问一次，页面列表拿它灰掉「接着写」。
 * 早先的批次没记「带确认」，看有没有确认结算那一步或会固定的单。只管还在写的：写完的照常看结果，不叫人撤回；撤回了的、找不到的、不是核对表的，写核对批次 自己会说
 */
export async function 接着写拒们(ids: readonly string[], 给: 口气 = "页面"): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!ids.length || !每人选口径开着()) return 出;
  for (const b of await 分段查([...ids], (段) => 查批们("财务", prisma, { where: { kind: "recon", status: "applying", id: { in: 段 } }, select: { id: true, plan: true, report: true, cursor: true, total: true } }))) {
    if (b.cursor >= b.total) continue; // 步骤都写完、只差收尾：续写不再写任何一步，放行去收尾
    const 报告 = JSON.parse(b.report || "{}") as { 带确认?: boolean; 会固定单?: string[] }, 步们 = JSON.parse(b.plan || "[]") as { 类: string }[];
    if (报告.带确认 ?? (步们.some((x) => x.类 === "结算确认") || !!报告.会固定单?.length)) 出.set(b.id, 给 === "脚本"
      ? `「每人选结算口径」开着，这一批带着 --with-confirm，不能接着写：${数会错话}。先用 --undo 撤回这一批，去掉 --with-confirm 重新导入，再到页面上确认结算`
      : `「每人选结算口径」开着，这一批里带着确认结算，不能接着写：${数会错话}。请先撤回这一批，再重新导入核对表，最后到项目页上确认结算`);
  }
  return 出;
}
export const 接着写拒话 = async (批次Id: string, 给: 口气 = "页面"): Promise<string | null> => (await 接着写拒们([批次Id], 给)).get(批次Id) ?? null;
