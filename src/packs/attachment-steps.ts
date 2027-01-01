/** 装配层：附件接口（api/attachments）要财务、飞书两个包做的事（解耦，T-1707）。没装时找不到、不放行，或原样返回入参：财务的附件不许因此落到别的查看规矩上；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 在用, 装着 } from "./installed";
import { 带验收事件 } from "@/packs/finance/lib/board/stage-db";
import { 删到账凭证, 认批次附件, 已确认凭证不能删话 } from "@/packs/finance/lib/board/platform-attach";
import { 删验收报告行 } from "@/packs/finance/lib/board/accept-day";
import { 待办原件 } from "@/packs/finance/lib/board/todo-detail";
import { 认凭证挂件, 凭证所在 } from "@/packs/finance/lib/proof-db";
import { 能看改价全部 } from "@/packs/finance/lib/board/price-read";
import { 原文附件名 } from "@/packs/feishu/lib/feishu-attach";
import type { 包名 } from "@/lib/pack-slots";

export function 附件口of(装: (包: 包名) => boolean = 装着, 用: (包: 包名) => boolean = 装 === 装着 ? 在用 : 装) {
  const 找不到 = () => ({ 错: "找不到这个附件", 状态: 404 }) as const;
  return {
    /** 没装财务时照样存，只是不记验收事件 */
    带验收事件: async <T>(projectId: string, 时: Date, 存: () => Promise<T>): Promise<T> => (用("财务") ? (带验收事件(projectId, 时, 存) as Promise<T>) : 存()),
    删到账凭证: async (...参: Parameters<typeof 删到账凭证>) => (装("财务") ? 删到账凭证(...参) : false),
    已确认凭证不能删话: () => (装("财务") ? 已确认凭证不能删话 : "不能删"),
    删验收报告行: async (...参: Parameters<typeof 删验收报告行>) => void (用("财务") && (await 删验收报告行(...参))),
    待办原件: async (...参: Parameters<typeof 待办原件>) => (装("财务") ? 待办原件(...参) : null),
    /** 回 null = 不是凭证附件，往下走别的查看规矩；没装财务时挂在回款、发票上的直接当找不到 */
    认凭证挂件: async (...参: Parameters<typeof 认凭证挂件>) => (装("财务") ? 认凭证挂件(...参) : 参[0].paymentId || 参[0].invoiceId ? 找不到() : null),
    凭证所在: async <T extends Parameters<typeof 凭证所在>[0]>(a: T): Promise<T & { projectId?: string | null }> => (装("财务") ? 凭证所在(a) : a),
    能看改价全部: async (...参: Parameters<typeof 能看改价全部>) => (装("财务") ? 能看改价全部(...参) : false),
    认批次附件: async (...参: Parameters<typeof 认批次附件>) => (装("财务") ? 认批次附件(...参) : 找不到()),
    原文附件名: () => (装("飞书") ? 原文附件名 : ""),
  };
}
export const 附件口 = 附件口of();
