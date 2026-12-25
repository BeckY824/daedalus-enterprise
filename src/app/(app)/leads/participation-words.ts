/** 设自动分配参与的操作记录怎么写（从 assign-actions.ts 拆出） */
import type { 参与状态 } from "@/lib/enterprise/lead-assign";

export const 状态说法: Record<参与状态, (名: string) => string> = {
  允许: (名) => `恢复 ${名} 参与自动分配`,
  暂停: (名) => `暂停 ${名} 参与自动分配（可随时恢复）`,
  禁止: (名) => `禁止 ${名} 参与自动分配`,
};
