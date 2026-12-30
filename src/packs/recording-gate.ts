/** 装配层：录音点评谁能开始（解耦，T-1706）。底座里只有 lib/enterprise/recording/rec.ts 能引；沟通录音不问这里。顶层不许调用口 */
import { 装着 } from "./installed";
import { 能发主题 } from "@/packs/coach/lib/coach-topic";
import type { 包名 } from "@/lib/pack-slots";

export function 录音口of(装: (包: 包名) => boolean = 装着) {
  return {
    能开始点评: (...参: Parameters<typeof 能发主题>): boolean => 装("教练") && 能发主题(...参),
  };
}
export const 录音口 = 录音口of();
