/**
 * 财务板块往「节点必填」里加的项和免的项（T-1056）。纯规则，界面也引，不碰库；required.ts 只在三处调这里，后面各单不用再改它。
 * 加一项：在自己那行注释下面登记目录，判法写进 判们；要的数据加进 财务必填数据，由 gate-db.ts 的 读财务必填 读。
 * 总开关关着时不读库、数据里没有「财务」：加的项一律算齐（配过也不拦），免的项照旧要。
 * 目录里加了项，设置页「节点必填」就会列出来：要在 settings/seg/Advance.tsx 按总开关藏。
 */
import { 新功能开着 } from "@/lib/new-feature-gate";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 是首款节点 } from "@/lib/project-core/first-pay-node";
import { 首款不要回款, type 免查数据 } from "./gate-rules";

export type 财务必填数据 = 免查数据 & { 有建议价?: boolean; 建议价只提醒?: boolean; 建议价免?: boolean; 自提?: boolean; 订单确认?: boolean };

export const 财务必填项们 = [
  // —— 建议成交价 ——
  { key: "建议成交价", 叫法: "参考底价", 说明: "财务填了参考底价和是谁报的价" },
  // —— 平台单 ——
  // —— 发货 ——
] as const satisfies readonly { key: string; 叫法?: string; 说明: string }[];
export type 财务必填项 = (typeof 财务必填项们)[number]["key"];

const 判们: Record<财务必填项, (d: 财务必填数据) => boolean> = {
  // —— 建议成交价 ——
  建议成交价: (d) => !!d.有建议价 || !!d.建议价只提醒 || !!d.建议价免,
  // —— 平台单 ——
  // —— 发货 ——
};
const 判法: Readonly<Record<string, ((d: 财务必填数据) => boolean) | undefined>> = 判们;

// 总开关现判（同 switch.ts 财务板块开着；这里界面也引，走不带库的入口，浏览器里一律算关）
export const 有固定必填 = (): boolean => 新功能开着("finance-mgmt") && 新功能开着("finance-board");
/** 不用在设置里配就必填的项：总开关开着时，「方案敲定」一定要有参考底价 */
export const 加固定必填 = (node: string, 配的: readonly string[]): readonly string[] =>
  !有固定必填() || 配的.includes("建议成交价") || !同名们(node).includes("方案敲定") ? 配的 : [...配的, "建议成交价"];

/** 是财务板块加的项 → 齐没齐；不是 → null，照 required.ts 原来的判 */
export const 财务加的齐了 = (项: string, d: 财务必填数据 | undefined): boolean | null => {
  const 判 = 判法[项];
  return 判 ? !d || 判(d) : null;
};

const 平台单免的: readonly string[] = ["合同附件", "合同金额", "合同已生效", "定金金额"];
const 订单确认免的: readonly string[] = ["合同附件", "合同金额", "合同已生效", "定金金额"];
/** 平台单还没填订单金额、差的正是能顶替的那几项时，跟在缺必填话后面 */
export const 平台单提示 = (差: readonly string[], d: 财务必填数据 | undefined): string | null =>
  d?.财务?.platformOrder && d.财务.orderAmount == null && 差.some((项) => 平台单免的.includes(项)) ? "平台单请先填平台订单金额" : null;

/** 这种单在这个节点上不要这一项 */
export function 财务免了(项: string, node: string, d: 财务必填数据 | undefined): boolean {
  if (!d) return false;
  // 有了参考底价这套，底价改成可填可不填（配过「底价」也不拦）
  if (项 === "底价") return true;
  // 平台单没有自己的合同和定金，用平台订单记录顶替：填了订单金额才免
  if (d.财务?.platformOrder && d.财务.orderAmount != null && 平台单免的.includes(项)) return true;
  // 没合同的小单传订单确认件、点了「以订单确认为准」：「签订合同」「合同已生效」算过（财务能退回）
  if (d.订单确认 && !d.财务?.platformOrder && 订单确认免的.includes(项)) return true;
  if (d.财务?.noDeposit && 项 === "定金金额") return true;
  // 平台单、无定金、合同写发货后付款：「首款到账」不要求回款（别的节点配了「回款」照旧要）
  if (项 === "回款" && 是首款节点(node)) return 首款不要回款(d);
  // 自提的单没有物流单号（定稿二-9）
  if (项 === "物流单号") return !!d.自提;
  return false;
}
