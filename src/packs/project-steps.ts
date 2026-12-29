/** 装配层：项目保存、推进节点时要各包给的检查和动作（解耦，T-1707）。底座里只有 project/db.ts 能引。登记只许写死的 import；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 装着 } from "./installed";
import { 取消改回拦 } from "@/lib/project/finance-board/cancel-revert";
import { 推进低价话, 结局带往前话 } from "@/lib/project/finance-board/price-advance";
import { 改项目低价话 } from "@/lib/project/finance-board/price-db";
import { 发货堵改, 发货堵走, 手清备货 } from "@/lib/project/finance-board/shipment-gate";
import { 项目钱要走改合同, 是补零, 是新填, 取消不补零, 记补零 } from "@/lib/project/finance-board/change-guard";
import { 读财务必填 } from "@/lib/project/finance-board/gate-db";
import { 财务步还差, 财务拦下 } from "@/lib/project/finance-required-db";
import { 待判定结清提醒 } from "@/lib/project/commission-offline";
import { 记签约事件, 调平付款阶段 } from "@/lib/project/finance-board/stage-db";
import { 验收勾选事件在 } from "@/lib/project/finance-board/accept-day";
import { 其他费用已迁出 } from "@/lib/project/fee-algo";
import { 公式补齐补固定 } from "@/lib/project/commission-formula-autofix";
import { 分到人补底价提醒 } from "@/lib/project/commission-db";
import { 读底价格, 缺必填话 } from "@/lib/project/base-price-required";
import { 拼缺必填话 } from "@/lib/project/required";
import type { 包名 } from "@/lib/pack-slots";

export function 项目口of(装: (包: 包名) => boolean = 装着) {
  return {
    结局带往前话: (...参: Parameters<typeof 结局带往前话>) => (装("财务") ? 结局带往前话(...参) : null),
    取消改回拦: async (...参: Parameters<typeof 取消改回拦>) => (装("财务") ? 取消改回拦(...参) : null),
    发货堵走: async (...参: Parameters<typeof 发货堵走>) => (装("财务") ? 发货堵走(...参) : null),
    发货堵改: async (...参: Parameters<typeof 发货堵改>) => (装("财务") ? 发货堵改(...参) : null),
    推进低价话: async (...参: Parameters<typeof 推进低价话>) => (装("财务") ? 推进低价话(...参) : null),
    改项目低价话: async (...参: Parameters<typeof 改项目低价话>) => (装("财务") ? 改项目低价话(...参) : null),
    /** 没装财务时只回底座那句通用的缺必填话 */
    缺必填话: async (...参: Parameters<typeof 缺必填话>) => (装("财务") ? 缺必填话(...参) : 拼缺必填话(参[4], 参[5], 参[6])),
    财务拦下: async (...参: Parameters<typeof 财务拦下>) => (装("财务") ? 财务拦下(...参) : null),
    财务步还差: async (...参: Parameters<typeof 财务步还差>) => (装("财务") ? 财务步还差(...参) : null),
    读财务必填: async (...参: Parameters<typeof 读财务必填>) => (装("财务") ? 读财务必填(...参) : {}),
    读底价格: async (...参: Parameters<typeof 读底价格>) => (装("财务") ? 读底价格(...参) : { 填了: false, 不要: false }),
    项目钱要走改合同: (...参: Parameters<typeof 项目钱要走改合同>) => (装("财务") ? 项目钱要走改合同(...参) : null),
    是补零: (...参: Parameters<typeof 是补零>) => (装("财务") ? 是补零(...参) : false),
    是新填: (...参: Parameters<typeof 是新填>) => (装("财务") ? 是新填(...参) : false),
    取消不补零: async (...参: Parameters<typeof 取消不补零>) => (装("财务") ? 取消不补零(...参) : false),
    记补零: (...参: Parameters<typeof 记补零>) => (装("财务") ? 记补零(...参) : null),
    其他费用已迁出: async (...参: Parameters<typeof 其他费用已迁出>) => (装("财务") ? 其他费用已迁出(...参) : false),
    // 下面几个是动作：没装财务时不做
    待判定结清提醒: async (...参: Parameters<typeof 待判定结清提醒>) => void (装("财务") && (await 待判定结清提醒(...参))),
    记签约事件: async (...参: Parameters<typeof 记签约事件>) => void (装("财务") && (await 记签约事件(...参))),
    调平付款阶段: async (...参: Parameters<typeof 调平付款阶段>) => void (装("财务") && (await 调平付款阶段(...参))),
    验收勾选事件在: async (...参: Parameters<typeof 验收勾选事件在>) => void (装("财务") && (await 验收勾选事件在(...参))),
    公式补齐补固定: async (...参: Parameters<typeof 公式补齐补固定>) => (装("财务") ? 公式补齐补固定(...参) : null),
    分到人补底价提醒: async (...参: Parameters<typeof 分到人补底价提醒>) => void (装("财务") && (await 分到人补底价提醒(...参))),
    手清备货: async (...参: Parameters<typeof 手清备货>) => void (装("财务") && (await 手清备货(...参))),
  };
}
export const 项目口 = 项目口of();
