/** 装配层：项目保存、推进节点时要各包给的检查和动作（解耦，T-1707）。底座里能引的见 tests/block-boundary.test.ts。登记只许写死的 import；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 在用, 装着 } from "./installed";
import { 取消改回拦 } from "@/packs/finance/lib/board/cancel-revert";
import { 推进低价话, 结局带往前话 } from "@/packs/finance/lib/board/price-advance";
import { 改项目低价话 } from "@/packs/finance/lib/board/price-db";
import { 发货堵改, 发货堵走, 手清备货 } from "@/packs/finance/lib/board/shipment-gate";
import { 项目钱要走改合同, 是补零, 是新填, 取消不补零, 记补零 } from "@/packs/finance/lib/board/change-guard";
import { 读财务必填 } from "@/packs/finance/lib/board/gate-db";
import { 财务步还差, 财务拦下 } from "@/packs/finance/lib/finance-required-db";
import { 待判定结清提醒 } from "@/packs/finance/lib/commission-offline";
import { 记签约事件, 调平付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 验收勾选事件在, 对齐验收在 } from "@/packs/finance/lib/board/accept-day";
import { 其他费用已迁出 } from "@/packs/finance/lib/fee-algo";
import { 公式补齐补固定 } from "@/packs/finance/lib/commission-formula-autofix";
import { 分到人补底价提醒, 提醒补底价, 一律看得到底价 } from "@/packs/finance/lib/commission-db";
import { 是导入单不计 } from "@/packs/finance/lib/commission-import-skip";
import { 记历史补录放行 } from "@/packs/finance/lib/board/has-records";
import { 读可见费用日志页带扫到, 看得到金额, 看得到金额的 } from "@/packs/finance/lib/fee-values";
import { 遮日志底价 } from "@/packs/finance/lib/base-price-log-mask";
import { 补底价提醒标已读 } from "@/packs/finance/lib/commission-offline";
import { 合同附件后推进 } from "@/packs/finance/lib/payment-db";
import { 进订单补取 } from "@/packs/finance/lib/order-fx-db";
import { 读底价格, 缺必填话 } from "@/packs/finance/lib/base-price-required";
import { 拼缺必填话 } from "@/lib/biz-core/required";
import type { 包名 } from "@/lib/pack-slots";

export function 项目口of(装: (包: 包名) => boolean = 装着, 用: (包: 包名) => boolean = 装 === 装着 ? 在用 : 装) {
  return {
    结局带往前话: (...参: Parameters<typeof 结局带往前话>) => (装("财务") ? 结局带往前话(...参) : null),
    取消改回拦: async (...参: Parameters<typeof 取消改回拦>) => (用("财务") ? 取消改回拦(...参) : null),
    发货堵走: async (...参: Parameters<typeof 发货堵走>) => (用("财务") ? 发货堵走(...参) : null),
    发货堵改: async (...参: Parameters<typeof 发货堵改>) => (用("财务") ? 发货堵改(...参) : null),
    推进低价话: async (...参: Parameters<typeof 推进低价话>) => (用("财务") ? 推进低价话(...参) : null),
    改项目低价话: async (...参: Parameters<typeof 改项目低价话>) => (用("财务") ? 改项目低价话(...参) : null),
    /** 没装财务时只回底座那句通用的缺必填话 */
    缺必填话: async (...参: Parameters<typeof 缺必填话>) => (用("财务") ? 缺必填话(...参) : 拼缺必填话(参[4], 参[5], 参[6])),
    财务拦下: async (...参: Parameters<typeof 财务拦下>) => (用("财务") ? 财务拦下(...参) : null),
    财务步还差: async (...参: Parameters<typeof 财务步还差>) => (用("财务") ? 财务步还差(...参) : null),
    读财务必填: async (...参: Parameters<typeof 读财务必填>) => (用("财务") ? 读财务必填(...参) : {}),
    读底价格: async (...参: Parameters<typeof 读底价格>) => (用("财务") ? 读底价格(...参) : { 填了: false, 不要: true }),
    项目钱要走改合同: (...参: Parameters<typeof 项目钱要走改合同>) => (用("财务") ? 项目钱要走改合同(...参) : null),
    是补零: (...参: Parameters<typeof 是补零>) => (用("财务") ? 是补零(...参) : false),
    是新填: (...参: Parameters<typeof 是新填>) => (用("财务") ? 是新填(...参) : false),
    取消不补零: async (...参: Parameters<typeof 取消不补零>) => (用("财务") ? 取消不补零(...参) : false),
    记补零: (...参: Parameters<typeof 记补零>) => (用("财务") ? 记补零(...参) : null),
    其他费用已迁出: async (...参: Parameters<typeof 其他费用已迁出>) => (装("财务") ? 其他费用已迁出(...参) : false),
    // 下面几个是动作：没装财务时不做
    待判定结清提醒: async (...参: Parameters<typeof 待判定结清提醒>) => void (用("财务") && (await 待判定结清提醒(...参))),
    记签约事件: async (...参: Parameters<typeof 记签约事件>) => void (用("财务") && (await 记签约事件(...参))),
    调平付款阶段: async (...参: Parameters<typeof 调平付款阶段>) => void (用("财务") && (await 调平付款阶段(...参))),
    验收勾选事件在: async (...参: Parameters<typeof 验收勾选事件在>) => void (用("财务") && (await 验收勾选事件在(...参))),
    公式补齐补固定: async (...参: Parameters<typeof 公式补齐补固定>) => (用("财务") ? 公式补齐补固定(...参) : null),
    分到人补底价提醒: async (...参: Parameters<typeof 分到人补底价提醒>) => void (用("财务") && (await 分到人补底价提醒(...参))),
    是导入单不计: async (...参: Parameters<typeof 是导入单不计>) => (装("财务") ? 是导入单不计(...参) : false),
    提醒补底价: async (...参: Parameters<typeof 提醒补底价>) => (用("财务") ? 提醒补底价(...参) : 0),
    记历史补录放行: async (...参: Parameters<typeof 记历史补录放行>) => void (用("财务") && (await 记历史补录放行(...参))),
    一律看得到底价: (...参: Parameters<typeof 一律看得到底价>) => (装("财务") ? 一律看得到底价(...参) : false),
    /** 装没装都遮：没装财务时不看是谁、不看开关，财务和系统管理员也看不到旧底价 */
    遮日志底价: <T extends Parameters<typeof 遮日志底价>[2][number]>(看的人: Parameters<typeof 遮日志底价>[0], org: Parameters<typeof 遮日志底价>[1], 行们: T[]) => 遮日志底价(看的人, org, 行们, !装("财务")),
    读可见费用日志页带扫到: async (...参: Parameters<typeof 读可见费用日志页带扫到>) => (装("财务") ? 读可见费用日志页带扫到(...参) : null),
    看得到金额: async (...参: Parameters<typeof 看得到金额>) => (装("财务") ? 看得到金额(...参) : null),
    看得到金额的: async (...参: Parameters<typeof 看得到金额的>) => (装("财务") ? 看得到金额的(...参) : new Set<string>()),
    补底价提醒标已读: async (...参: Parameters<typeof 补底价提醒标已读>) => void (用("财务") && (await 补底价提醒标已读(...参))),
    合同附件后推进: async (...参: Parameters<typeof 合同附件后推进>) => (用("财务") ? 合同附件后推进(...参) : []),
    对齐验收在: async (...参: Parameters<typeof 对齐验收在>) => void (用("财务") && (await 对齐验收在(...参))),
    进订单补取: async (...参: Parameters<typeof 进订单补取>) => void (用("财务") && (await 进订单补取(...参))),
    手清备货: async (...参: Parameters<typeof 手清备货>) => void (用("财务") && (await 手清备货(...参))),
  };
}
export const 项目口 = 项目口of();
