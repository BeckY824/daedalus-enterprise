/** 跟进录音、录音点评共用的叫法和天数（底座也要用，T-1707）；rec.ts 照旧导出 */
import type { 权限项目 } from "./permissions";

/** 没发出的草稿（上传中 / 待提交 / 待确认 / 整理失败）放满几天自动删；前一天提醒 */
export const 草稿保留天 = 7;
/** 系统自动删的（到期、项目进公海 / 回收站、成员停用）：error 带这个头，清理一轮删完文件按它给录的人发通知 */
export const 自动删头 = "【自动删除】";
/** 「没发出、还在的」录音：进公海 / 回收站 / 停用时收起的、确认框里数的，是同一批 */
export const 没发出条件 = { status: { notIn: ["已发出", "已放弃"] as string[] }, deletedAt: null };
export const 自动删话 = {
  到期: `没发出的草稿放满 ${草稿保留天} 天，已自动删除`,
  项目没了: "项目进了公海或被删除，没发出的录音已自动删除",
  停用: "成员停用，没发出的录音已自动删除",
} as const;
/** 录音编号（cuid）：只有这样的才拿去拼路径 */
export const 是录音编号 = (x: unknown): x is string => typeof x === "string" && /^[a-z0-9]{20,32}$/.test(x);
/** 通知里怎么叫 */
export const 录音叫法 = (r: { purpose?: string }) => (r.purpose === "沟通" ? "沟通录音" : "录音点评");
/** 点评发出时写成教练主题：标题、内容的上限 */
export const 主题标题上限 = 40;
export const 主题内容上限 = 2000;
/** 判录音、判主题用到的项目字段：deletedAt 有值 = 进了回收站；result 有值 = 已结束 */
export type 主题项目 = 权限项目 & { deletedAt?: Date | null; result?: string | null };
