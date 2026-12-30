/** 渠道页列表摆哪些行、行上删除为什么灰着（从 ChannelsView 拆出来） */
import { 筛渠道 } from "@/packs/channels/lib/channel-dash";
import { 按主渠道汇总 } from "@/packs/channels/lib/channel-main-sum";
import type { 主渠道行 } from "@/lib/enterprise/channel-main-core";
import type { 主渠道筛选 } from "@/packs/channels/lib/channel-main-sum";
import type { 渠道行 } from "@/packs/channels/ui/channel-row";

type 行 = Parameters<typeof 筛渠道>[0][number] & { mainId?: string | null };

/** 筛过的子渠道行 */
export function 列表行<T extends 行>(全部: T[], 主渠道们: readonly 主渠道行[], f: 主渠道筛选, 按主渠道: boolean): T[] {
  // 按主渠道看：负责人、状态看表里那一格（主渠道自己的），子渠道这一步不按这两项筛
  const 子筛 = 按主渠道 ? { ...f, ownerId: "", active: "" } : f;
  const 筛过 = 筛渠道(全部, 子筛).filter((r) => !f.主 || r.mainId === f.主);
  if (!按主渠道 || (!f.ownerId && !f.active)) return 筛过;
  const 组们 = new Map(按主渠道汇总(筛过, 主渠道们).map((g) => [g.id, g]));
  return 筛过.filter((r) => {
    // 这一行并进哪个主渠道行：单行过一遍同一个合并函数拿行键
    const g = 组们.get(按主渠道汇总([r], 主渠道们)[0].id)!;
    return (!f.ownerId || g.负责人id === f.ownerId) && (!f.active || (f.active === "on") === g.active);
  });
}

/** 行上「⋯ → 删除」变灰的原因（交互规则 A）：有关联数据的删不了，口径同 deleteChannel */
export function 删不了(r: Pick<渠道行, "客户数" | "投入数" | "项目数" | "回收客户数" | "回收项目数">, 客户叫法: string): string | null {
  const 回收 = [r.回收客户数 ? `${r.回收客户数} 名${客户叫法}` : "", r.回收项目数 ? `${r.回收项目数} 个项目` : ""].filter(Boolean).join("、");
  const 因 = [回收 && `回收站里还有 ${回收}用着`, r.客户数 ? `名下有 ${r.客户数} 位${客户叫法}` : "", r.投入数 ? `录过 ${r.投入数} 笔投入` : "", r.项目数 ? `是 ${r.项目数} 个项目的项目来源` : ""].filter(Boolean);
  return 因.length ? `${因.join("、")}，不能删；不用了就停用` : null;
}
