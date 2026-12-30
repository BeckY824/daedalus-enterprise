/** 装配层：建客户、建项目、首页 AI 要渠道包给的东西（解耦，T-1707），只在服务端用。没装：渠道原样、没有最近用过、改不了渠道 */
import { 装着 } from "./installed";
import { 带常用, 我的最近用过, type 最近用过 } from "@/packs/channels/lib/channel-recent";
import { saveChannel } from "@/packs/channels/ui/actions";
import type { 包名 } from "@/lib/pack-slots";

export function 渠道口of(装: (包: 包名) => boolean = 装着) {
  return {
    带常用: async <T extends { id: string }>(渠道们: readonly T[], userId: string): Promise<(T & { 常用序?: number })[]> => (装("渠道") ? 带常用(渠道们, userId) : [...渠道们]),
    我的最近用过: async (userId: string): Promise<最近用过> => (装("渠道") ? 我的最近用过(userId) : { 渠道: [], 国家: [], 业务线: [] }),
    saveChannel: async (...参: Parameters<typeof saveChannel>): ReturnType<typeof saveChannel> => (装("渠道") ? saveChannel(...参) : { ok: false, error: "渠道管理暂未开通" }),
  };
}
export const 渠道口 = 渠道口of();
