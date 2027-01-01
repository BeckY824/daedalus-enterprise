/** 打法几张表的写放行（T-0670）：只读角色（销售教练、当把关人的管理员）也要能写、能审。team-scope.ts 的 只读拦 认它 */
import { 全进程上下文 } from "@/lib/process-als";

const 打法写这段 = 全进程上下文<true>("打法写");
const 打法表 = new Set(["EntPlaybook", "EntPlaybookVersion", "EntPlaybookScore"]);

/** 这一段里写打法两张表：身份由 packs/coach/ui/playbook-actions.ts 判过（playbook-db.ts 才调）。写别的表、切换视图照样拦 */
export function 打法写<T>(fn: () => Promise<T>): Promise<T> {
  return 打法写这段.run(true, async () => await fn());
}

export const 打法写放行 = (model?: string): boolean => !!model && 打法表.has(model) && !!打法写这段.getStore();
