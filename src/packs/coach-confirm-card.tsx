/** 装配层：录音点评的确认框（解耦，T-1707）。单放一个文件：上传那一块引它，不把主题区带进来 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import { CoachRecConfirm as 确认框 } from "@/packs/coach/ui/projects/id/CoachRecConfirm";

export function CoachRecConfirm(props: ComponentProps<typeof 确认框>) {
  return 装着("教练") ? <确认框 {...props} /> : null;
}
