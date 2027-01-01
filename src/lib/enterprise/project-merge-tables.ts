/** 项目合并要挪的表（project-merge.ts 用） */
export const 已解决 = "已解决";

/** 挪的表：Prisma 模型名 → 主键、指项目的列、额外条件 */
export const 挪表 = [
  ["followUpProject", "followUpId", "projectId", {}],
  ["entProjectNote", "id", "projectId", {}],
  ["entFollowUpMark", "followUpId", "projectId", {}],
  ["entFollowUpMeta", "followUpId", "projectId", {}],
  ["attachment", "id", "projectId", {}],
  ["entInvalidProof", "id", "projectId", {}],
  ["entChannelVisit", "id", "projectId", {}],
  ["entCoachRecording", "id", "projectId", {}],
  ["entCoachTopic", "id", "projectId", {}],
  ["entBlocker", "id", "projectId", { status: { not: 已解决 } }],
  // E-850 重复咨询二选一待办（entRepeatTodo）不在这张表里，单独处理（挪重复咨询待办）：同负责人没选的跟着走，跨负责人 / A 已有待选的置「合并结束」
  ["entExternalRef", "id", "targetId", { entity: "opportunity" }],
  // 待办、跟进计划上选填的项目（T-1360，只用来显示）：做没做完都跟着走（T-1366）
  ["task", "id", "tagProjectId", {}],
  ["followPlan", "id", "tagProjectId", {}],
] as const;
