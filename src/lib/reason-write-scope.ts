/** 「原因登记写」这一段的标记（放行判断在 team-scope.ts 只读拦） */
import { 全进程上下文 } from "@/lib/process-als";

export const 原因登记写这段 = 全进程上下文<true>("原因登记写");
/**
 * 这一段里登「待归类」（T-1086）：财务名单里的人（业务角色是只读管理员）退回凭证、作废发票、改发票金额时，原因那一行和业务同一笔登。
 * 能不能办由各业务入口先判，只给 biz-core/reason-enroll.ts 记原因待归 用；只放 EntReasonClass 一张表，别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 原因登记写<T>(fn: () => Promise<T>): Promise<T> {
  return 原因登记写这段.run(true, async () => await fn());
}
