/**
 * 装配层第三份登记表（解耦，T-1703 乙二）：AI 查询工具（agent/tools.ts）要各包给的工具和数。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表同样只许写死的 import 常量。
 * 各包没装时回什么，写在各个口上。
 */
import { 装着 } from "./installed";
import { 开票条件, 项目字段按开票开关 } from "@/lib/project/invoiced-state";
import { AI改合同提示 } from "@/lib/project/finance-board/change-guard";
import { 回款直答 } from "@/lib/agent/payment-direct";
import { 结清会清取消金额 } from "@/lib/project/finance-board/cancel-revert";
import { 取消前没发批数, 取消要财务确认 } from "@/lib/project/finance-board/cancel-pending";
import { 记回款, 删回款 } from "@/app/(app)/projects/payment-actions";
import type { 同款回款 } from "@/lib/project/payment-dup";
import { 录音点评开着 } from "@/lib/enterprise/recording/rec-db";
import { 删客户录音数, 将收起的录音数 } from "@/lib/enterprise/recording/rec-count";
import { 复盘沟通of } from "@/lib/project/review-tabs-db";
import { 沟通有效数 } from "@/lib/project/review-tabs";
import { 飞书直写开着 } from "@/lib/enterprise/feishu-events";
import { list_coach_topics } from "@/lib/agent/coach-topic-tool";
import { 项目渠道签约表 } from "@/lib/agent/channel-signed";
import { 刷新其他费用迁出镜像 } from "@/lib/project/fee-algo";
import { 换开票字, 平台单账 } from "@/lib/project/finance-board/platform-show";
import { 红冲清零号们 } from "@/lib/project/red-zero";
import { 回款合计 } from "@/lib/agent/payment-totals";
import { 钱表收到项目, 没算出来的提成, 旧零底价当没填 } from "@/lib/agent/commission-unfixed";
import { 打不开的本人提成, 配提成币种 } from "@/lib/agent/commission-own-fixed";
import { 看得到的项目号 } from "@/lib/agent/records-reply";
import type { Tool } from "@/lib/agent/tools";
import type { 包名 } from "@/lib/pack-slots";

/** 财务没装时顶替回款合计：不给数，也不能让模型说成没有回款 */
const 看不到回款合计 = "这家没装财务，看不到回款合计（不是没有回款，不要说成没有回款或 0）";

export type { 同款回款 };

/** 开票开关关着时的同一把尺：财务没装顶替开票条件 */
const 没装开票条件: typeof 开票条件 = { 没开: () => ({ invoiced: false }), 已开: () => ({ invoiced: true }) };

export function agent口(装: (包: 包名) => boolean = 装着) {
  return {
    /** 查询里的开票条件、项目字段；财务没装 = 开票开关关着的样子 */
    开票条件: () => (装("财务") ? 开票条件 : 没装开票条件),
    项目字段按开票开关: (原: Parameters<typeof 项目字段按开票开关>[0]) => (装("财务") ? 项目字段按开票开关(原) : 原),
    AI改合同提示: () => (装("财务") ? AI改合同提示() : ""),
    /** 财务没装不出手，走普通回答 */
    回款直答: async (...参: Parameters<typeof 回款直答>) => (装("财务") ? 回款直答(...参) : null),
    结清会清取消金额: async (...参: Parameters<typeof 结清会清取消金额>) => (装("财务") ? 结清会清取消金额(...参) : false),
    取消要财务确认: async (id: string) => (装("财务") ? 取消要财务确认(id) : false),
    取消前没发批数: async (id: string) => (装("财务") ? 取消前没发批数(id) : 0),
    /** 记回款、删回款：财务没装只回一句，不写库 */
    记回款: async (...参: Parameters<typeof 记回款>): Promise<Awaited<ReturnType<typeof 记回款>> | { ok: false; error: string }> =>
      装("财务") ? 记回款(...参) : { ok: false, error: "这家没装财务，不能记回款" },
    删回款: async (...参: Parameters<typeof 删回款>): Promise<Awaited<ReturnType<typeof 删回款>> | { ok: false; error: string }> =>
      装("财务") ? 删回款(...参) : { ok: false, error: "这家没装财务，不能撤回款" },
    /** 提成表附的说明；财务装着回 null */
    提成看不到: () => (装("财务") ? null : "这家没装财务，看不到提成（不是没有提成，不要说成没有提成或 0）"),
    录音点评开着: () => 装("教练") && 录音点评开着(),
    删客户录音数: async (ids: string[]) => (装("教练") ? 删客户录音数(ids) : 0),
    将收起的录音数: async (ids: string[]) => (装("教练") ? 将收起的录音数(ids) : 0),
    /** 复盘页「沟通」的有效 / 无效数；看板没装回 null */
    复盘沟通数: async (...参: Parameters<typeof 复盘沟通of>) => (装("看板") ? 沟通有效数(await 复盘沟通of(...参)) : null),
    飞书直写开着: () => 装("飞书") && 飞书直写开着(),
    /** 整件工具归某个包的，没装就不出现。用到时才读：和 tools.ts 有环，模块一加载就读会读到还没初始化的 */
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
    /** 回款、线索验证、提成表收到哪些项目上。财务没装：提成两张表回空名单；别的表照样按看得到的项目收窄 */
    钱表收到项目: async (userId: string, 提成表: boolean): ReturnType<typeof 钱表收到项目> =>
      装("财务") ? 钱表收到项目(userId, 提成表) : { ids: 提成表 ? [] : await 看得到的项目号(userId), 看得到提成: [] },
    /** 还没算出来的提成、打不开的本人提成；财务没装回 null */
    没算出来的提成: async (...参: Parameters<typeof 没算出来的提成>) => (装("财务") ? 没算出来的提成(...参) : null),
    打不开的本人提成: async (...参: Parameters<typeof 打不开的本人提成>) => (装("财务") ? 打不开的本人提成(...参) : null),
    /** 提成表的行：旧的零底价当没填，配提成币种；财务没装不做事 */
    提成行补齐: async (rows: Record<string, unknown>[]) => { if (装("财务")) { 旧零底价当没填(rows); await 配提成币种(rows); } },
  };
}

export const 包口 = agent口();
