/** 装配层：合同保存、合同改动、接手通知时要财务给的检查和动作（解耦，T-1707）。登记只许写死的 import；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 在用, 装着 } from "./installed";
import { 查低价 } from "@/packs/finance/lib/board/price-db";
import { 调平付款阶段, 后来签过加款 } from "@/packs/finance/lib/board/stage-db";
import { 要走改合同, 拒补话, 是补零, 取消不补零, 记补零 } from "@/packs/finance/lib/board/change-guard";
import { 能发起 } from "@/packs/finance/lib/board/contract-change-db";
import { 公式补齐补固定 } from "@/packs/finance/lib/commission-formula-autofix";
import { 告诉接手人退回的开票, 收回接手退回开票 } from "@/packs/finance/lib/board/invoice-ask-taken";
import type { 包名 } from "@/lib/pack-slots";

export function 合同口of(装: (包: 包名) => boolean = 装着, 用: (包: 包名) => boolean = 装 === 装着 ? 在用 : 装) {
  return {
    /** 合同卡上出不出「改合同」那一块 */
    有改合同: () => 用("财务"),
    能发起: (...参: Parameters<typeof 能发起>) => (用("财务") ? 能发起(...参) : false),
    查低价: async (...参: Parameters<typeof 查低价>) => (用("财务") ? 查低价(...参) : null),
    后来签过加款: async (...参: Parameters<typeof 后来签过加款>) => (用("财务") ? 后来签过加款(...参) : false),
    要走改合同: (...参: Parameters<typeof 要走改合同>) => (用("财务") ? 要走改合同(...参) : false),
    /** 只在 要走改合同 回真之后用；没装财务走不到 */
    拒补话: (...参: Parameters<typeof 拒补话>) => (用("财务") ? 拒补话(...参) : ""),
    是补零: (...参: Parameters<typeof 是补零>) => (用("财务") ? 是补零(...参) : false),
    取消不补零: async (...参: Parameters<typeof 取消不补零>) => (用("财务") ? 取消不补零(...参) : false),
    记补零: (...参: Parameters<typeof 记补零>) => (用("财务") ? 记补零(...参) : null),
    公式补齐补固定: async (...参: Parameters<typeof 公式补齐补固定>) => (用("财务") ? 公式补齐补固定(...参) : null),
    // 下面几个是动作：没装财务时不做
    调平付款阶段: async (...参: Parameters<typeof 调平付款阶段>) => void (用("财务") && (await 调平付款阶段(...参))),
    告诉接手人退回的开票: async (...参: Parameters<typeof 告诉接手人退回的开票>) => void (用("财务") && (await 告诉接手人退回的开票(...参))),
    收回接手退回开票: async (...参: Parameters<typeof 收回接手退回开票>) => void (用("财务") && (await 收回接手退回开票(...参))),
  };
}
export const 合同口 = 合同口of();
