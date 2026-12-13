import type { ReactNode } from "react";
import AiCardEntry from "./AiCardEntry";
import type { AI卡入口 } from "@/lib/ai-card-entry";
import { 号码型名打码 } from "@/lib/pool-phone-mask";
import { 新功能开着 } from "@/lib/capability";
import { requireUser } from "@/lib/auth";
import { 正在切换视图 } from "@/lib/enterprise/view-as";

/**
 * 项目详情「AI 复盘」/「战前速览」入口按钮（1213A）：由两个 page.tsx（服务端）按 load.ts 算好的 AI卡入口（只看数据：企业版、创建人只读、露客户 / 露沟通、项目结没结束）
 * 再叠上功能开关和「切换视图」判断后建好，作为 ReactNode 递给 ProjectDetail，和 已并入口 / 合并口 同一个做法——
 * ProjectDetail 不直接引服务端动作，40 多份 UI 测试的打包桩不用跟着改；开关判断放在这里而不放 load.ts，客户详情一次打开的查询条数不受影响。
 * 两个都不该摆时回 null。key 跟着项目走：切页签换项目时整个重挂，状态和上次结果不串。
 */
export async function AI卡钮of(入口: AI卡入口 | null | undefined, p: { id: string; name: string; 客户在公海?: boolean }): Promise<ReactNode> {
  if (!入口) return null;
  const 复盘 = 入口.复盘 && 新功能开着("review-card");
  const 速览 = 入口.速览 && 新功能开着("prebrief");
  if (!复盘 && !速览) return null;
  if (await 正在切换视图()) return null;
  const 种 = 复盘 ? "复盘" : "速览";
  const me = await requireUser(); // 「上次结果」的键带用户 id：同一标签页换人登录不串（1213A 审后修）
  return <AiCardEntry key={`${me.id}:${种}:${p.id}`} 种={种} 用户id={me.id} projectId={p.id} 项目名={p.客户在公海 ? 号码型名打码(p.name) : p.name} />;
}
