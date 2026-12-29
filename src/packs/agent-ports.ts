/**
 * 装配层：查询工具之外各处（run.ts、query.ts、动作文件、撤销下一步……）要各包给的口（解耦，T-1703 乙七，从 agent-slots.ts 分出来）。
 * agent/tools.ts 不许引这份。底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。各包没装时回什么，写在各个口上。
 */
import { 装着 } from "./installed";
import { 开票条件, 项目字段按开票开关 } from "@/lib/project/invoiced-state";
import { AI改合同提示 } from "@/lib/project/finance-board/change-guard";
import type { 回款直答 } from "@/lib/agent/payment-direct";
import { 结清会清取消金额 } from "@/lib/project/finance-board/cancel-revert";
import { 取消前没发批数, 取消要财务确认 } from "@/lib/project/finance-board/cancel-pending";
import { 记回款, 删回款 } from "@/app/(app)/projects/payment-actions";
import type { 同款回款 } from "@/lib/project/payment-dup";
import { 录音点评开着 } from "@/lib/enterprise/coach-rec-db";
import { 删客户录音数, 将收起的录音数 } from "@/lib/enterprise/coach-rec-count";
import { 复盘沟通of } from "@/lib/project/review-tabs-db";
import { 沟通有效数 } from "@/lib/project/review-tabs";
import { 飞书直写开着 } from "@/lib/enterprise/feishu-events";
import type { 包名 } from "@/lib/pack-slots";

export type { 同款回款 };

/** 开票开关关着时的同一把尺：财务没装顶替开票条件 */
const 没装开票条件: typeof 开票条件 = { 没开: () => ({ invoiced: false }), 已开: () => ({ invoiced: true }) };

export function agent端口(装: (包: 包名) => boolean = 装着) {
  return {
    /** 查询里的开票条件、项目字段；财务没装 = 开票开关关着的样子 */
    开票条件: () => (装("财务") ? 开票条件 : 没装开票条件),
    项目字段按开票开关: (原: Parameters<typeof 项目字段按开票开关>[0]) => (装("财务") ? 项目字段按开票开关(原) : 原),
    AI改合同提示: () => (装("财务") ? AI改合同提示() : ""),
    /** 财务没装不出手，走普通回答 */
    回款直答: async (...参: Parameters<typeof 回款直答>) => (装("财务") ? (await import("@/lib/agent/payment-direct")).回款直答(...参) : null),
    结清会清取消金额: async (...参: Parameters<typeof 结清会清取消金额>) => (装("财务") ? 结清会清取消金额(...参) : false),
    取消要财务确认: async (id: string) => (装("财务") ? 取消要财务确认(id) : false),
    取消前没发批数: async (id: string) => (装("财务") ? 取消前没发批数(id) : 0),
    /** 记回款、删回款：财务没装只回一句，不写库 */
    记回款: async (...参: Parameters<typeof 记回款>): Promise<Awaited<ReturnType<typeof 记回款>> | { ok: false; error: string }> =>
      装("财务") ? 记回款(...参) : { ok: false, error: "这家没装财务，不能记回款" },
    删回款: async (...参: Parameters<typeof 删回款>): Promise<Awaited<ReturnType<typeof 删回款>> | { ok: false; error: string }> =>
      装("财务") ? 删回款(...参) : { ok: false, error: "这家没装财务，不能撤回款" },
    录音点评开着: () => 装("教练") && 录音点评开着(),
    删客户录音数: async (ids: string[]) => (装("教练") ? 删客户录音数(ids) : 0),
    将收起的录音数: async (ids: string[]) => (装("教练") ? 将收起的录音数(ids) : 0),
    /** 复盘页「沟通」的有效 / 无效数；看板没装回 null */
    复盘沟通数: async (...参: Parameters<typeof 复盘沟通of>) => (装("看板") ? 沟通有效数(await 复盘沟通of(...参)) : null),
    飞书直写开着: () => 装("飞书") && 飞书直写开着(),
  };
}

export const 端口 = agent端口();
