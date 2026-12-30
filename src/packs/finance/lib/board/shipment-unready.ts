/**
 * 生产点错「货已备好」当场撤销（T-1194）。只有点的那个人或系统管理员；财务放行以后撤不了。
 * 发货单回待备货、项目备货状态和备着的货回到点之前、清备好人和时刻；财务那条待办消掉、告诉负责人
 */
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 岗位开头, 记日志, 放行办结, type 发货操作人 } from "@/packs/finance/lib/board/shipment-db";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 改单, 写项目货, 发货话 } from "@/packs/finance/lib/board/shipment-write";
import { 记备着的货 } from "@/packs/finance/lib/board/shipment-gate";
import { 退回推进, 退完重算 } from "@/packs/finance/lib/board/shipment-push";
import { 给负责人, 收件 } from "@/packs/finance/lib/board/shipment-notify";
import { 找点前 } from "@/packs/finance/lib/board/shipment-ready-before";

const 已放行了 = ["已放行", "已安排", "已发货", "已签收"];
export const 撤备话 = {
  放行了: "财务已经放行了，找财务退回",
  只本人: "只有点「货已备好」的人或系统管理员能撤",
  财务处理过: "财务已经处理过了，在发货单上看原因",
} as const;

/** version = 点「货已备好」时页面上那一版；连点、重发时单子已经撤回了就直接算成 */
export async function 撤销备好(me: 发货操作人, shipmentId: string, version: string, 现在: Date = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const 拒 = (error: string) => ({ ok: false as const, error });
  if (await 视图中跳过()) return 拒("切换视图时不能撤销");
  const 头 = await 岗位开头("生产", me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (已放行了.includes(单.status)) return 拒(撤备话.放行了);
  if (单.status === "不同意") return 拒(撤备话.财务处理过);
  if (version !== 内容版本(单)) return 拒(发货话.内容改过);
  if (单.status === "待备货" && !单.readyAt) return { ok: true };
  const 代 = 单.readyById !== me.id;
  if (代 && !(org && 是系统管理员(me, org))) return 拒(撤备话.只本人);
  const r = await 头.写(async (tx) => {
    const { content, method, address, receiverName, receiverPhone, expectedAt, requestedAt, readyById, readyAt } = 单;
    const 改好 = await 改单(tx, {
      动作: "撤备好", id: 单.id, me, 见: 单, 条件: { content, method, address, receiverName, receiverPhone, expectedAt, requestedAt, readyById, readyAt },
      data: { readyById: null, readyAt: null, adminDoneById: 代 ? me.id : null },
    });
    if (!改好.ok) return 改好;
    const 前 = await 找点前(tx, p.id, 单.id);
    await 写项目货(tx, p.id, { stockStatus: 前?.备货 ?? null });
    await 记备着的货(tx, me, p.id, 前?.备着 ?? null);
    const 客户 = await 退回推进(tx, me, p.id, 单.id);
    await 记日志(tx, me, p, `撤销了货已备好${代 ? "（系统管理员代办）" : ""}`);
    return { ok: true as const, 客户 };
  });
  if (!r.ok) {
    // 别人比这次先到：财务放行了 / 处理过了；同一次撤销重发的，已经撤回就算成
    const 现 = await 岗位开头("生产", me, shipmentId);
    if (!现.ok) return r;
    if (已放行了.includes(现.单.status)) return 拒(撤备话.放行了);
    if (现.单.status === "不同意") return 拒(撤备话.财务处理过);
    return 现.单.status === "待备货" && !现.单.readyAt && 内容版本(现.单) === version ? { ok: true } : r;
  }
  await 放行办结(单.id);
  await 退完重算(r.客户);
  await 给负责人(await 收件(["负责人"], org, p), p, "备货撤回了，货还没好", `ship-unready:${单.id}:${现在.getTime()}`);
  return { ok: true };
}
