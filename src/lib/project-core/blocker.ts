/** 从 lib/project/blocker 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */

export type 谁 = { id: string; role: string };

/* ───────────── 给界面的视图 ───────────── */

export type 卡点流转 = { id: string; action: string; at: Date; 谁: string; 从: string | null; 到: string | null; note: string | null };

export type 认领行 = { userId: string; 名字: string; done: boolean; note: string | null; doneAt: Date | null; 是我: boolean };

export export type 卡点视图 = {
  /** 显示名（blocker-rules.ts 卡点显示名）：老卡点的标题；新卡点「类型 · 原因」。通知、AI 候选、搜索都用它 */
  id: string; code: string; title: string; projectId: string; 项目: string; followUpId: string | null; phase: string;
  /** 库里存着标题（11-19 前的老卡点）：卡片头才加粗写 title；新卡点标签已经有类型和原因，不重复 */
  有标题: boolean;
  type: string; impact: string; 原因们: { id: string; name: string; status: string }[]; description: string;
  status: string; creatorId: string; 发布人: string;
  resourceRequest: string | null; solution: string | null; result: string | null; resolvedAt: Date | null;
  createdAt: Date; 认领: 认领行[]; 进度: { 完成: number; 共: number }; 流转: 卡点流转[];
  /** 老卡点（没挂阻碍原因）原来的阻碍主体，详情里显示「原阻碍主体：X」；新卡点 null */
  原阻碍主体: string | null;
  /** 我在这条上能点什么（管理员只读：认领、完成都是 false；删只有总管理） */
  能: { 认领: boolean; 完成: boolean; 最后一个: boolean; 删: boolean };
};
