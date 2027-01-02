import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { 可担任负责人 } from "@/lib/constants";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能当负责人 } from "@/lib/biz-core/permissions";

/**
 * 「谁能被指派为负责人」的候选名单。
 *
 * 默认口径是排除系统管理员（见 constants.ts 里 可担任负责人 的说明）——
 * 管理员只做系统维护，业绩排行榜也不算他们的。
 *
 * 但这条规则在「整个工作区只有一个人，而那个人是管理员」时会把产品卡死：
 * 负责人是必填项，下拉却是空的，新注册的人连第一条客户都建不出来。
 * 托管版每个新工作区一开始都正好是这个状态。
 *
 * 所以这里留一个回退：没有任何非管理员可选时，列出全部在职成员。
 * 「管理员不当负责人」是一种偏好，不是不变量；没有别人时它必须让路。
 *
 * 回退是「**整个工作区一个非管理员都没有**」时才发生的，不是「这次没查到」。
 * 多人工作区里管理员照样不进候选、也不进排行榜——他自己给自己派客户就上榜的话，
 * 排行榜和「管理员不做销售」这个口径又对不上了。
 * 单人工作区不存在这个矛盾：那个人就是销售本人，指派、AI 匹配、排行榜都得认他，
 * 否则他在自己的系统里既选不到自己、也从来看不见自己的业绩（见 负责人口径）。
 *
 * 一次渲染里只查一遍（公海分配候选会再要一次）；渲染外（动作、测试）照旧每次现查。
 */
export const 负责人候选 = cache(async () => {
  const 选项 = { select: { id: true, name: true, email: true }, orderBy: { name: "asc" as const } };
  return prisma.user.findMany({ where: await 负责人口径(), ...选项 });
});

/**
 * 同一条规则的 where 形态，给需要自己挑字段的查询用（比如排行榜要连商机一起取）。
 *
 * 判断的是「这个工作区里**有没有**非管理员」，不是「这一条查询有没有命中非管理员」——
 * 后者会让一个多人工作区里的管理员因为重名之类的巧合被悄悄放进来。
 */
export async function 负责人口径() {
  // 企业版按业务角色（11-03 完成度 D3-9）：有角色、不是只读管理员；不看账号角色，也没有「没别人就列全部」的回退
  const org = await 权限组织();
  if (org) return { active: true, id: { in: [...org.成员.keys()].filter((id) => 能当负责人(org, id)) } };
  const 有别人 = await prisma.user.count({ where: 可担任负责人 });
  return 有别人 > 0 ? 可担任负责人 : { active: true };
}
