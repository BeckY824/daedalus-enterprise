/**
 * 客户在别线公海、项目是我负责且没进公海（T-0759 乙，P-公海-21 / E-881）：我还要在这个项目上干活——给自己记的沟通传附件、传项目方案、填画像推节点。
 * 只在项目这一层放，不改 pool-line-view.ts 的 别线公海客户们（那是全站共用的「客户只给名字」）。
 * 只认负责人本人；上级、组员、教练不走这里。放得开的只有：自己传的附件、项目画像；客户资料、别人写的沟通和附件照旧不给。
 */
import type { 谁 } from "@/lib/biz-core/permissions";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 项目给看档 } from "@/lib/biz-core/pool-line-scope";

export async function 别线自己的项目(me: 谁, p: { id: string; customerId: string; ownerId: string; pooledAt: Date | null }): Promise<boolean> {
  if (p.ownerId !== me.id || p.pooledAt || !(await 别线公海只读(me, p.customerId))) return false;
  // 客户是我放走、还在回避期的：项目页都打不开，这里也不放
  return (await 项目给看档(me, [p.id])).get(p.id) === "照现状";
}

type 地址 = { addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null; location: string | null };
/** 「项目所在地」是必填、又一格都没填过：给一份空的，让负责人在补填框里填。填过任何一格就不给（看不到旧值，照空的存会盖掉） */
export function 空所在地(p: 地址, 还差: readonly string[] | null): 地址 | null {
  if (!还差?.includes("项目所在地") || [p.addrCountry, p.addrProvince, p.addrCity, p.addrDistrict, p.location].some(Boolean)) return null;
  return { addrCountry: null, addrProvince: null, addrCity: null, addrDistrict: null, location: null };
}
