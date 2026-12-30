/** 装配层：首页「待回复主题」那一条（解耦，T-1707）。没装不画 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import 主题条 from "@/packs/coach/ui/dashboard/CoachTopicTodo";

export function CoachTopicTodo(props: ComponentProps<typeof 主题条>) {
  return 装着("教练") ? <主题条 {...props} /> : null;
}
