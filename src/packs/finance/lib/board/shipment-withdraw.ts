/** 撤回、取消，和放行后只改收货信息（T-1429）。对外照旧从 shipment-db.ts 拿 */
import { 单开头, 我的单, 记日志, 放行办结, 补记签收, 规整, type 发货操作人 } from "@/packs/finance/lib/board/shipment-db";
import type { Prisma } from "@/generated/prisma";
import { 包库带原始 } from "@/lib/pack-db";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 重算发货应收 } from "@/packs/finance/lib/board/stage-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 按单办, 公海话 } from "@/packs/finance/lib/board/write";
import { 当场推进, 退完重算, type 推进结果 } from "@/packs/finance/lib/board/shipment-push";
import { 改单, 发货话, type 项目 } from "@/packs/finance/lib/board/shipment-write";
import { 给岗位, 岗位键, 收件, 给负责人 } from "@/packs/finance/lib/board/shipment-notify";
import { 收件串 } from "@/packs/finance/lib/board/receiver-key";

const prisma = 包库带原始("财务");

type 错 = { ok: false; error: string };
type 结果 = ({ ok: true; 提示?: string } & 推进结果) | (错 & { 原单号?: string; 安排版本?: string });
const 拒 = (error: string): 错 => ({ ok: false, error });
const 没结论 = { verdict: null, verdictById: null, verdictAt: null, verdictReason: null };
const 字 = (v: unknown, 长: number): string => (typeof v === "string" ? v.trim().slice(0, 长) : "");

type 发货单行 = Prisma.EntShipmentGetPayload<object>;
/** 已放行、已安排时改「改发货申请」（T-1429）：货、方式、时间动不得；收货那三样改了告诉发运 */
export async function 放行后改收件(me: 发货操作人, 单: 发货单行, p: 项目, org: Awaited<ReturnType<typeof 读组织>>, 值: Extract<ReturnType<typeof 规整>, { ok: true }>["值"], 现在: Date): Promise<结果> {
  const { content, method, expectedAt, address, receiverName, receiverPhone } = 值;
  if (content !== 单.content || method !== 单.method || expectedAt?.getTime() !== 单.expectedAt?.getTime()) return 拒("已经放行了，只能改收货地址、收货人和电话；要改别的先撤回");
  if (收件串(值) === 收件串(单)) return { ok: true };
  const r = await prisma.$transaction(async (tx) => {
    const 改好 = await 改单(tx, { 动作: "改地址", id: 单.id, me, 见: 单, data: { address, receiverName, receiverPhone } });
    if (改好.ok) await 记日志(tx, me, p, "放行后改了收货信息", 现在);
    return 改好;
  });
  if (!r.ok) return r;
  await 给岗位(await 收件(r.分支.通知, org, p), p, "的收货信息改了，按新的安排", `ship-address:${单.id}:${现在.getTime()}`, r.分支.通知);
  return { ok: true };
}

/** 财务那条开头：能办财务、单子放过行还没发；负责人那条走 我的单 */
async function 财务撤头(me: 发货操作人, shipmentId: string) {
  const 头 = await 单开头(me, shipmentId);
  if (!头.ok) return 头;
  if (!能办("财务", me, 头.org)) return 拒("只有财务能撤回放行");
  if (头.p.pooledAt) return 拒(公海话);
  if (头.单.status === "待放行") return 拒("还没放行，不同意就行了");
  return 头.单.status === "已放行" || 头.单.status === "已安排" ? 头 : 拒(发货话.处理过);
}

async function 撤单(me: 发货操作人, shipmentId: string, 动作: "撤回放行" | "取消", data: Prisma.EntShipmentUncheckedUpdateManyInput, 记: string, 话: string, key: string, 财务原因?: string): Promise<结果> {
  const 财 = 财务原因 !== undefined;
  const 头 = await (财 ? 财务撤头 : 我的单)(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  const 办 = () => prisma.$transaction(async (tx) => {
    const 改好 = await 改单(tx, { 动作, id: 单.id, me, 见: 单, data });
    if (!改好.ok) return 改好;
    await 记日志(tx, me, p, 记);
    return { ...改好, 补签: 动作 === "取消" && !改好.物流改过 && (await 补记签收(tx, me, p.id)) };
  });
  const r = await (财 ? 按单办(me, org, p.id, () => 看全部(办)) : 办());
  if (!r.ok) return r;
  await 放行办结(单.id);
  await 退完重算(r.客户);
  if (动作 === "取消" && !(await 视图中跳过())) await 系统写(() => 看全部(() => 重算发货应收(me, p.id))); // 后面的批往前顶了号
  if (r.补签) await 当场推进(me, p.id, 单.id);
  if (r.分支.通知.length) await 给岗位(await 收件(r.分支.通知, org, p), p, 话, 岗位键(key), r.分支.通知);
  if (财) await 给负责人([p.ownerId].filter((id) => id !== me.id), p, "的发货放行财务撤回了", key, `原因：${财务原因}`);
  if (!r.物流改过) return { ok: true };
  await 给负责人([p.ownerId], p, 发货话.物流改过, `ship-logistics-check:${单.id}:${key}`);
  return { ok: true, 提示: 发货话.物流改过 };
}

const 撤回列 = (me: 发货操作人, 原因: string, 现在: Date) => ({
  withdrawnById: me.id, withdrawnAt: 现在, withdrawReason: 原因 || null, ...没结论,
  owedAmount: null, owedCurrency: null, promisedPayAt: null, chasedById: null,
  arrangedById: null, arrangedAt: null, pickupAt: null, arrangeNote: null, trackingNo: null,
});
const 撤回话 = "的发货撤回了，先别出车";

/** 出车前撤回，回到「已备好」 */
export async function 撤回发货(me: 发货操作人, shipmentId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  return 撤单(me, shipmentId, "撤回放行", 撤回列(me, 字(原因, 200), 现在), "撤回了发货申请", 撤回话, `ship-withdraw:${String(shipmentId)}:${现在.getTime()}`);
}

/** 财务撤回自己放的行（T-1429）：只管已放行、已安排，原因必填 */
export async function 财务撤回放行(me: 发货操作人, shipmentId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  const 说 = 字(原因, 200);
  if (!说) return 拒("写撤回原因");
  return 撤单(me, shipmentId, "撤回放行", 撤回列(me, 说, 现在), "财务撤回了发货放行", 撤回话, `ship-withdraw:${String(shipmentId)}:${现在.getTime()}`, 说);
}

export async function 取消发货(me: 发货操作人, shipmentId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  return 撤单(me, shipmentId, "取消", { cancelledById: me.id, cancelledAt: 现在, cancelReason: 字(原因, 200) || null }, "取消了发货申请", "的发货取消了", `ship-cancel:${String(shipmentId)}`);
}

/** 财务不在 / 生产、发运没人点：请系统管理员代办 */
