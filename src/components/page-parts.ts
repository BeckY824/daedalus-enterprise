"use client";
/**
 * 外壳和助手浮窗要用的页面件登记表（解耦，T-1798）：组件不引页面文件，由页面那边（app/(app)/PageParts.tsx）在模块加载时登记。
 * 这里只声明组件自己会传、会调的那几样；首页对话接不接得住这些属性，在登记处由类型检查把关。
 */
import type { ComponentType } from "react";
import type { 快捷项 } from "./AiQuickAsks";
import type { useDockNewLead } from "./use-dock-new-lead";
import type { 页面范围 } from "@/lib/enterprise/ai-context-page";
import type { ModelOption } from "@/lib/llm";
import type { Suggestion } from "@/lib/agent/suggestion";

/** 浮窗挂首页对话本体时传的属性（窄模式、新对话） */
export type 面板对话属性 = ReturnType<typeof useDockNewLead> & {
  模式: "窄";
  上下文提示?: string;
  上下文范围?: 页面范围;
  scope: string;
  标题前缀?: string;
  会话: null;
  userName: string;
  suggestions: Suggestion[];
  context: string;
  models: ModelOption[];
  空库: boolean;
  企业版: boolean;
  空屏快捷?: readonly 快捷项[];
};

export type 页面件 = {
  对话: () => Promise<{ default: ComponentType<面板对话属性> }>;
  /** 左栏空闲时先下详情页的界面脚本；要项目 = 左栏有项目那一页 */
  预取详情: (要项目: boolean) => void;
};

let 件: 页面件 | null = null;
export function 登记页面件(新件: 页面件) {
  件 = 新件;
}
/** 没登记 = null */
export const 取页面件 = () => 件;
