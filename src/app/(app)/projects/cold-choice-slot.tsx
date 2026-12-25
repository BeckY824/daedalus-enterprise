import type { ReactNode } from "react";
import { 新功能开着 } from "@/lib/capability";
import { 冷项目三选一开关, 读三选一卡 } from "@/lib/enterprise/cold-choice";
import ColdChoiceCard from "./ColdChoiceCard";

/**
 * 项目页（电脑 / 手机同一份）顶上的「冷项目三选一」卡口（1213A-cold180）：和 ai-card-slot 一样在服务端建好、作为 ReactNode 递给详情组件。
 * 开关关着直接回 null、一条库查询都不发；到点才出卡；负责人本人能点，上级 / 别人只读看状态。现在可注入。
 */
export async function 冷三选一卡口(me: { id: string }, projectId: string, 原因选项: { 回收: string[]; 无效: string[] }, 现在: Date = new Date(), 阶段?: string): Promise<ReactNode> {
  if (!新功能开着(冷项目三选一开关)) return null;
  const 卡 = await 读三选一卡(projectId, me.id, 现在).catch(() => null);
  return 卡 ? <ColdChoiceCard projectId={projectId} 阶段={阶段} 卡={卡} 原因选项={原因选项} /> : null;
}
