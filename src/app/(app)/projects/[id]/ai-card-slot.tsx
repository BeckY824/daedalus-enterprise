import type { ReactNode } from "react";
import AiCardEntry from "./AiCardEntry";
import type { AI卡入口 } from "@/lib/ai-card-entry";
import { 号码型名打码 } from "@/lib/pool-phone-mask";

/**
 * 项目详情「AI 复盘」/「战前速览」入口按钮（1213A）：由两个 page.tsx（服务端）按 load.ts 算好的 AI卡入口 建好，作为 ReactNode 递给 ProjectDetail，
 * 和 已并入口 / 合并口 同一个做法——ProjectDetail 不直接引服务端动作，40 多份 UI 测试的打包桩不用跟着改。
 * 两个都不该摆时回 null。key 跟着项目走：切页签换项目时整个重挂，状态和上次结果不串。
 */
export function AI卡钮of(入口: AI卡入口 | null | undefined, p: { id: string; name: string; 客户在公海?: boolean }): ReactNode {
  if (!入口 || (!入口.复盘 && !入口.速览)) return null;
  return <AiCardEntry key={`${入口.复盘 ? "复盘" : "速览"}:${p.id}`} 种={入口.复盘 ? "复盘" : "速览"} projectId={p.id} 项目名={p.客户在公海 ? 号码型名打码(p.name) : p.name} />;
}
