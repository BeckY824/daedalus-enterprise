/**
 * 装配层：「节点走动」插口（解耦，T-1707）。节点 / 结局写入（lib/project/node-write.ts 的 改项目节点）在固定几处喊一声，各包的步在同一个事务里跑。
 * 底座里能引它的只有 node-write.ts（tests/block-boundary.test.ts 名单）。登记表只许写死的 import 常量；各包的函数用到时才取。
 * 同一位置内按表里的先后跑（钱和货的账有次序讲究，别换）。任何一步抛错整笔退回，这里不许 catch。
 */
import { 在用 } from "./installed";
import { 节点变了的提成 } from "@/packs/finance/lib/commission-db";
import { 导入进订单记号 } from "@/packs/finance/lib/commission-import-skip";
import { 改回清取消 } from "@/packs/finance/lib/board/cancel-revert";
import { 改回接着发货 } from "@/packs/finance/lib/board/cancel-resume";
import { 登记赢单汇率 } from "@/packs/finance/lib/order-fx-db";
import { 进生产备货建发货单 } from "@/packs/finance/lib/board/shipment-enter";
import { 进方案敲定问财务 } from "@/packs/finance/lib/board/price-ask";
import { 节点财务待办 } from "@/packs/finance/lib/board/todo-notice";
import { 丢单撤变更, 丢单撤开票申请 } from "@/packs/finance/lib/board/change-lost";
import { 取消叫停发货, 取消前提成, 取消提醒提成 } from "@/packs/finance/lib/board/cancel-tell";
import type { 包名, 节点位置, 节点步, 节点走动料 } from "@/lib/pack-slots";

/** 取消前提成读到的数，带给后面的取消提醒提成；没结局时不读 = 两个空 */
const 提成前键 = "财务·提成前";
type 提成前 = Awaited<ReturnType<typeof 取消前提成>>;

const 财务 = "财务" satisfies 包名;

const 节点步表: { readonly [位 in 节点位置]: readonly 节点步[] } = {
  写节点后: [
    { 包: 财务, 名: "读提成", 当: ({ 到 }) => !!到.result, 做: async ({ tx, 项目id, 带 }) => void 带.set(提成前键, await 取消前提成(tx, 项目id)) },
    // 企业版提成：进订单（赢单）固定实际提成（packs/finance/lib/commission-db.ts）
    {
      包: 财务,
      名: "提成",
      做: ({ tx, 项目id, 从, 到, 操作人, 留痕, 入 }) =>
        节点变了的提成(tx, 项目id, 从, 到, 操作人, 留痕.at, { 不发本人: 入.补底价不发本人, 不固定: 入.导入不固定, 这次是导入: 从.phase !== 到.phase ? 留痕.reason === 导入进订单记号 : undefined }),
    },
    // 赢单日汇率（1217A-191）：进订单这一刻登记各外币一行（不连网），事务提交后由 改节点 补取
    { 包: 财务, 名: "登记赢单汇率", 当: ({ 入 }) => !入.不登记汇率, 做: ({ tx, 项目id, 从, 到, 留痕 }) => 登记赢单汇率(tx, 项目id, 从, 到, 留痕.at ?? new Date()) },
  ],
  改回: [
    // 离开「异常状态」：财务确认过的平台单取消当场清掉、通知财务；算进确认到账批次的在这里抛错兜底（T-1056）
    {
      包: 财务,
      名: "清平台取消",
      当: ({ 从, 到 }) => (从.result === "异常状态" || 从.result === "丢单") && 到.result !== 从.result,
      做: ({ tx, 项目id, 留痕 }) => 改回清取消(tx, 项目id, 留痕.at),
    },
    { 包: 财务, 名: "接着发货", 当: ({ 从, 到 }) => !!从.result && !到.result, 做: ({ tx, 项目id, 留痕 }) => 改回接着发货(tx, 项目id, 留痕.at) },
  ],
  记变更后: [
    { 包: 财务, 名: "财务待办", 做: ({ tx, 项目id, 从, 到, 留痕, 入 }) => 节点财务待办(tx, 项目id, 从, 到, 留痕.userId ?? "", 留痕.at, !!入.点出来的) },
    { 包: 财务, 名: "撤合同变更", 当: ({ 到 }) => !!到.result, 做: ({ tx, 项目id, 操作人, 留痕 }) => 丢单撤变更(tx, 项目id, 留痕.userId ?? 操作人.id, 留痕.at) },
    { 包: 财务, 名: "撤开票申请", 当: ({ 到 }) => !!到.result, 做: ({ tx, 项目id, 操作人, 留痕 }) => 丢单撤开票申请(tx, 项目id, 留痕.userId ?? 操作人.id, 留痕.at) },
    { 包: 财务, 名: "叫停发货", 当: ({ 到 }) => !!到.result, 做: ({ tx, 项目id, 原已取消, 留痕 }) => 取消叫停发货(tx, 项目id, 原已取消, 留痕.at) },
    {
      包: 财务,
      名: "提成取消提醒",
      当: ({ 从, 到 }) => !!(到.result || 从.result),
      做: ({ tx, 项目id, 从, 留痕, 带 }) => 取消提醒提成(tx, 项目id, 从.result, (带.get(提成前键) as 提成前 | undefined) ?? { 算定于: null, 线下结清于: null }, 留痕.at),
    },
    { 包: 财务, 名: "发货建单", 当: ({ 入 }) => !入.不建发货单, 做: ({ tx, 项目id, 从, 到 }) => 进生产备货建发货单(tx, 项目id, 从, 到) },
    { 包: 财务, 名: "问参考底价", 做: ({ tx, 项目id, 从, 到, 留痕 }) => 进方案敲定问财务(tx, 项目id, 从, 到, 留痕.userId) },
  ],
};

/** 这个位置上装着的步挨个跑；步 = 调用方的分段计时（名字、报错归属照它）。出错不接，整笔往外抛 */
export async function 跑节点步(
  位: 节点位置,
  料: 节点走动料,
  步: (名: string, 做: () => Promise<unknown>) => Promise<unknown>,
  装: (包: 包名) => boolean = 在用,
): Promise<void> {
  for (const 项 of 节点步表[位]) {
    if (!装(项.包) || (项.当 && !项.当(料))) continue;
    await 步(项.名, () => 项.做(料));
  }
}
