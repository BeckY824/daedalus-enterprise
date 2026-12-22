import type { Prisma } from "@/generated/prisma";
import { 能力, 能力有效 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";
import { 能力键前缀, 解析能力值 } from "@/lib/capability-store";

/** 自动分配（付费键 auto-assign，二阶段前已有：没设 = 开）能不能用。豁免（T-0737）没有它时改成退回待分配 */
export const 自动分配能用 = (): boolean => 能力(能力表.自动分配);

/**
 * 真写那一刻能不能用（T-0577）：在写入的同一个事务里读库，不看进程缓存（别的进程刚关掉，本进程最多 3 秒才知道）。
 * 判法同 能力()：授权层 + 开关层，没设 = 开
 */
export async function 自动分配写时能用(tx: Pick<Prisma.TransactionClient, "setting">): Promise<boolean> {
  const 行 = await tx.setting.findUnique({ where: { key: 能力键前缀 + 能力表.自动分配 }, select: { value: true } });
  return 能力有效(能力表.自动分配, 行 ? 解析能力值(行.value) : undefined);
}

/** 关着时各写入口拦的那句（T-0577）；超时自动转是标准版，不走这里 */
export const 自动分配没开通话 = "公司没有开通自动分配（付费功能），请用指定分配";
/** 查重领取只能自动分配，没有指定可选：说清找谁 */
export const 查重领取没开通话 = "公司没有开通自动分配（付费功能），查重领取只能自动分配：请找销售管理或总管理员从公海分配";
