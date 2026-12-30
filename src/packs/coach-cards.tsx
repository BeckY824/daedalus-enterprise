/** 装配层：项目页、客户页上教练包的主题和发起点评（解耦，T-1707）。没装什么都不出；薄壳定义在模块顶层，切页签不重挂 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import 主题, { StartReviewButton as 发起钮 } from "@/packs/coach/ui/projects/id/CoachTopics";

export type { 项目主题们 } from "@/packs/coach/lib/coach-topic-db";

export function CoachTopics(props: ComponentProps<typeof 主题>) {
  return 装着("教练") ? <主题 {...props} /> : null;
}

export function StartReviewButton(props: ComponentProps<typeof 发起钮>) {
  return 装着("教练") ? <发起钮 {...props} /> : null;
}
