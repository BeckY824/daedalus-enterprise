"use client";
/**
 * 手写原因开没开、门槛多少（T-1086，E-1602）：应用壳服务端算好给一次（开关在客户端恒为假），各个框在这里取。
 * null = 关着，每个框照旧选字典。各动作的来源名和框里那句提示也只写在这一处。
 */
import { createContext, useContext } from "react";
import type { 原因来源, 原因门槛 } from "@/lib/enterprise/reason-text";
import type { 填写设定 } from "@/components/ReasonWrite";

const Ctx = createContext<原因门槛 | null>(null);
export function 原因手写Provider({ 门槛, children }: { 门槛: 原因门槛 | null; children: React.ReactNode }) {
  return <Ctx.Provider value={门槛}>{children}</Ctx.Provider>;
}
export const useReasonGate = () => useContext(Ctx);

const 退回提示 = "为什么不跟了，下一位接手的人要知道什么";
const 提示们: Partial<Record<原因来源, string>> = {
  客户退公海: 退回提示,
  项目退公海: 退回提示,
  判无效: "为什么无效：和谁确认过、对方怎么说",
  终止或丢单: "输在哪：对方选了谁、为什么，下次能改什么",
};
export const 手写设定 = (门槛: 原因门槛, 来源: 原因来源, 叫: string, 草稿键: string | null, 更多?: Partial<填写设定>): 填写设定 => ({ 门槛, 来源, 叫, 草稿键, 提示: 提示们[来源], ...更多 });
