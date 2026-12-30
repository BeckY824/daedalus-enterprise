/**
 * 装配层第三份登记表（解耦，T-1703 乙二）：AI 查询工具（agent/tools.ts）要各包给的工具和数。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表同样只许写死的 import 常量。
 * 各包没装时回什么，写在各个口上。
 * 这份只放 tools.ts 要的口：tools.ts 顶层就调 包口.工具们()，这里走不到 tools.ts（tests/pack-agent-slots.test.ts 守着）。别处要的口放 agent-ports.ts。
 */
import { 装着 } from "./installed";
import { list_coach_topics } from "@/packs/coach/lib/agent/coach-topic-tool";
import { 项目渠道签约表 } from "@/packs/channels/lib/agent/channel-signed";
import { 刷新其他费用迁出镜像 } from "@/packs/finance/lib/fee-algo";
import { 换开票字, 平台单账 } from "@/packs/finance/lib/board/platform-show";
import { 红冲清零号们 } from "@/packs/finance/lib/red-zero";
import { 回款合计 } from "@/packs/finance/lib/agent/payment-totals";
import { 钱表收到项目, 没算出来的提成, 旧零底价当没填 } from "@/packs/finance/lib/agent/commission-unfixed";
import { 打不开的本人提成, 配提成币种 } from "@/packs/finance/lib/agent/commission-own-fixed";
import { 看得到的项目号 } from "@/lib/agent/records-reply";
import type { Tool } from "@/lib/agent/tools";
import type { 包名 } from "@/lib/pack-slots";

/** 财务没装时顶替回款合计：不给数，也不能让模型说成没有回款 */
const 看不到回款合计 = "这家没装财务，看不到回款合计（不是没有回款，不要说成没有回款或 0）";

export function agent口(装: (包: 包名) => boolean = 装着) {
  return {
    /** 整件工具归某个包的，没装就不出现。用到时才读，不在模块加载时取 */
    工具们: (): Tool[] => [{ 包: "教练" as const, 工具: list_coach_topics }].filter((x) => 装(x.包)).map((x) => x.工具),
    /** 项目渠道签约表；渠道没装回 null（调用处改走合同表） */
    渠道签约: async (...参: Parameters<typeof 项目渠道签约表>) => (装("渠道") ? 项目渠道签约表(...参) : null),
    /** 其他费用迁出后的镜像列；财务没装不做事 */
    刷新费用镜像: async () => { if (装("财务")) await 刷新其他费用迁出镜像(); },
    /** 项目行上的开票字；财务没装不动这些行 */
    换开票字: async (...参: Parameters<typeof 换开票字>) => { if (装("财务")) await 换开票字(...参); },
    /** 平台单的账；财务没装回 null */
    平台单账: (...参: Parameters<typeof 平台单账>) => (装("财务") ? 平台单账(...参) : null),
    /** 红冲后可开票数清零的项目号；财务没装回 [] */
    红冲清零号们: async (...参: Parameters<typeof 红冲清零号们>): Promise<string[]> => (装("财务") ? 红冲清零号们(...参) : []),
    /** 回款表附的合计；财务没装不给数，只给一句看不到 */
    回款合计: async (...参: Parameters<typeof 回款合计>): Promise<Record<string, unknown>> => (装("财务") ? 回款合计(...参) : { 回款合计: 看不到回款合计 }),
    /** 回款、线索验证、提成表收到哪些项目上。财务没装：提成、回款明细回 拒；线索验证照样按看得到的项目收窄 */
    钱表收到项目: async (userId: string, 提成表: boolean, 回款表 = false, 查分行 = true): ReturnType<typeof 钱表收到项目> => {
      if (装("财务")) return 钱表收到项目(userId, 提成表, 查分行);
      const 拒 = 提成表 ? "这家没装财务，看不到提成（不是没有提成，不要说成没有提成）" : 回款表 ? "这家没装财务，看不到回款（不是没有回款，不要说成没有回款或 0）" : undefined;
      return 拒 ? { ids: [], 看得到提成: [], 拒 } : { ids: await 看得到的项目号(userId), 看得到提成: [] };
    },
    /** 还没算出来的提成、打不开的本人提成；财务没装回 null */
    没算出来的提成: async (...参: Parameters<typeof 没算出来的提成>) => (装("财务") ? 没算出来的提成(...参) : null),
    打不开的本人提成: async (...参: Parameters<typeof 打不开的本人提成>) => (装("财务") ? 打不开的本人提成(...参) : null),
    /** 提成表的行：旧的零底价当没填，配提成币种；财务没装不做事 */
    提成行补齐: async (rows: Record<string, unknown>[]) => { if (装("财务")) { 旧零底价当没填(rows); await 配提成币种(rows); } },
  };
}

export const 包口 = agent口();
