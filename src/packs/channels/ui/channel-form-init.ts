import { dayjs } from "@/lib/utils";
import { 拆来源 } from "@/packs/channels/lib/channel-stats";
import { 子渠道名 } from "@/lib/enterprise/channel-main-core";
import type { 渠道行 } from "@/packs/channels/ui/channel-row";

/** 估一个渠道名一行要多宽，按 16px 的字宽估（宁宽勿窄，省得刚好差一点被省略）：中文、全角字 16，其余 9，两边留白 24 */
export function 名字宽(名: string): number {
  let w = 24;
  for (const ch of 名) w += /[\u2e80-\uffef]/.test(ch) ? 16 : 9;
  return Math.ceil(w);
}

/** 编辑老渠道时回填表单：没有渠道名称的老渠道，名称和来源都先填成全称 */
export function 编辑初值(r: 渠道行) {
  const platform = r.platform ?? r.name;
  return {
    attr: r.attr ?? undefined,
    platform,
    // 两层后子渠道可以空：全称就是主渠道名 → 子渠道留空（子渠道名 认「|」和全角「｜」）
    source: r.platform ? 子渠道名(r.name, platform) : 拆来源(r.name, platform),
    strategies: r.strategies ?? [],
    name: r.name,
    endDate: r.endDate ? dayjs(r.endDate) : undefined,
    channelOwnerId: r.channelOwnerId,
    active: r.active,
    remark: r.remark,
  };
}
