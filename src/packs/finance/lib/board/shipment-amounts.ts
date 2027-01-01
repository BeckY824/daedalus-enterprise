/** 放行时摆给财务看的数（单个、批量一个判法）。从 shipment-db 拆出 */
import { 阶段话 } from "@/lib/project/finance-board/stage-words";
import { 币种名 } from "@/lib/currency";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 预读款项 } from "@/packs/finance/lib/board/stage-batch";
import { 付款情况 } from "@/packs/finance/lib/board/stage-view-db";

const prisma = 包库("财务");

export type 放行数 = {
  平台单: boolean;
  /** 付款情况 的整单「款齐」：false = 有币种发货前的款没收齐；null = 不自动判 */
  款齐: boolean | null;
  /** 款齐 = null 时为什么判不了 */
  不自动判: string | null;
  提示: string | null;
  /** 改合同在新币种上加的款还欠多少，不影响款齐，照 话 写给财务看 */
  追加款欠: { 币种: string; 金额: number; 话: string }[];
  按币: { 币种: string; 合同总额: number | null; 已收: number; 发货前应收: number | null; 还差: number | null; /** 财务记的银行手续费，补掉了多少还差；有才带 */ 手续费?: number }[];
};

/** 放行时摆的数，只从 stage-view-db 的 付款情况 取。看不了 = null */
export async function 放行摆数(me: 谁, projectId: string): Promise<放行数 | null> {
  if (!财务板块开着() || !能办("财务", me, await 读组织())) return null;
  const r = await 看全部(() => 付款情况(me, projectId));
  if (!r) return null;
  const 平 = await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true } }));
  return 摆(r, !!平?.platformOrder);
}

/** 放行列表一批一次读（查询条数不随行数涨）；判法和单个的完全一样，只是数先读好 */
export async function 放行摆数们(me: 谁, projectIds: readonly string[]): Promise<Map<string, 放行数 | null>> {
  const 出 = new Map<string, 放行数 | null>(projectIds.map((id) => [id, null]));
  if (!出.size || !财务板块开着() || !能办("财务", me, await 读组织())) return 出;
  await 看全部(async () => {
    const 预 = await 预读款项([...出.keys()]);
    for (const id of 出.keys()) {
      const r = await 付款情况(me, id, 预);
      if (r) 出.set(id, 摆(r, 预.平台单(id)));
    }
  });
  return 出;
}

function 摆(r: NonNullable<Awaited<ReturnType<typeof 付款情况>>>, 平台单: boolean): 放行数 {
  // 整单款齐只认结算那边的结论；这里只负责说判不了的原因。平台单钱走平台结算批次：收齐了也人工看，没收齐照样拒
  const 齐 = 平台单 && r.款齐 ? null : r.款齐;
  const 没段 = r.按币.filter((x) => !x.发货前).map((x) => x.币种);
  const 原因 = 平台单 ? "平台单要人工看" : r.提示 === 阶段话.合同已作废 ? 阶段话.合同已作废 : r.不自动判?.话 ?? (没段.length ? `${没段.map(币种名).join("、")}还没有付款阶段` : !r.按币.length ? "没有合同金额、也没有付款阶段"
    : r.按币.every((x) => !x.发货前?.应收) ? "发货前没有要收的款，整单还没收够" : "有应收没录进付款阶段");
  return {
    平台单, 款齐: 齐,
    不自动判: 齐 === null ? 原因 : null,
    提示: r.提示,
    追加款欠: r.追加款欠,
    按币: r.按币.map((x) => ({ 币种: x.币种, 合同总额: x.合同总额, 已收: x.已收, 发货前应收: x.发货前?.应收 ?? null, 还差: x.发货前?.还差 ?? null, ...(x.手续费 ? { 手续费: x.手续费 } : {}) })),
  };
}
