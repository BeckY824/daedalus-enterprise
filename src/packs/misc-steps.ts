/** 装配层：浏览器代码也要引的零散口（解耦，T-1706）。这里只许引服务器动作和 installed，不许带进查库代码。顶层不许调用口 */
import { 装着 } from "./installed";
import { draftInvite } from "@/app/(app)/channels/ai";
import type { 包名 } from "@/lib/pack-slots";

export function 零散口of(装: (包: 包名) => boolean = 装着) {
  return {
    起草邀请: async (...参: Parameters<typeof draftInvite>): ReturnType<typeof draftInvite> =>
      装("渠道") ? draftInvite(...参) : { ok: false, error: "这家没装渠道，不能起草邀请" },
  };
}
export const 零散口 = 零散口of();
