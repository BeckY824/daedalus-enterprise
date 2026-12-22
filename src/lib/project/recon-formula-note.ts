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

/** 脚本 --continue 接着写时（T-0833）：开批时开关关着、续写时开着，一样会拿旧数固定，带确认的批次也拒。早先的批次没记「带确认」，看有没有确认结算那一步或会固定的单 */
export async function 接着写拒话(批次Id: string): Promise<string | null> {
  if (!每人选口径开着()) return null;
  const b = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { kind: true, plan: true, report: true } });
  if (b?.kind !== "recon") return null; // 找不到、不是核对表：写核对批次 自己会拒
  const 报告 = JSON.parse(b.report || "{}") as { 带确认?: boolean; 会固定单?: string[] }, 步们 = JSON.parse(b.plan || "[]") as { 类: string }[];
  if (!(报告.带确认 ?? (步们.some((x) => x.类 === "结算确认") || !!报告.会固定单?.length))) return null;
  return "「每人选结算口径」开着，这一批带着 --with-confirm，不能接着写：按公式提成的单会在可开票金额写进去之前就固定，数会错。先用 --undo 撤回这一批，去掉 --with-confirm 重新导入，再到页面上确认结算";
}
