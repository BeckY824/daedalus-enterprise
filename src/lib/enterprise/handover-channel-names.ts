/** 确认接手离职交接的操作日志：把跟着走的渠道写成名字（只写编号认不出是哪条，T-1613）；名字里夹的号码打码 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 渠道显示名 } from "@/lib/biz-core/channel-main-core";
import { 名字号打码 } from "@/lib/name-phone";

export async function 交接渠道名(分: { 渠道: string[]; 主渠道: string[] } | null | undefined): Promise<{ 渠道名?: string[]; 主渠道名?: string[] }> {
  if (!分) return {};
  const 子 = await 分段查(分.渠道, (段) => prisma.channel.findMany({ where: { id: { in: 段 } }, select: { name: true } }));
  const 主 = await 分段查(分.主渠道, (段) => prisma.entChannelMain.findMany({ where: { id: { in: 段 } }, select: { name: true } }));
  return {
    ...(子.length ? { 渠道名: 子.map((c) => 名字号打码(渠道显示名(c.name))) } : {}),
    ...(主.length ? { 主渠道名: 主.map((m) => 名字号打码(m.name)) } : {}),
  };
}
