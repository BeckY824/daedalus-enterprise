/** 装配层：复盘「沟通」页签里的「主题」一档要教练包给的数（解耦，T-1706），只在服务端用。没装教练 = 一条也没有 */
import { 装着 } from "./installed";
import { 复盘主题of } from "@/packs/coach/lib/coach-topic-db";
import type { 包名 } from "@/lib/pack-slots";

export function 教练主题口of(装: (包: 包名) => boolean = 装着) {
  return {
    复盘主题of: async (...参: Parameters<typeof 复盘主题of>): ReturnType<typeof 复盘主题of> => (装("教练") ? 复盘主题of(...参) : { 总数: 0, 页: 1, 行: [] }),
  };
}
export const 教练主题口 = 教练主题口of();
