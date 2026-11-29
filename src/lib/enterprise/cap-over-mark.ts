/**
 * 首页小标记「名下 N 人超持有上限」的数据（客户 11-29：做成首页一个小标记、点进去看名单，不弹窗、不每天推送）。
 * 给谁看：能管公海 / 分配的管理角色（能管公海，和公海「分配给同事」选人框同一批人）；
 * 数谁：公海分配候选（同选人框）再按 业务线放行 过一遍（销管 / 总管理按自己的业务线、系统管理员和没设线的全组织，口径同项目可见范围，不在这里另写）；
 * 持有上限没开、他是不限（999）、没人超 = 空，不画。超 = 现在持有 - 上限，只列超了的，超得多的在前。
 * 只读查询，不写任何东西。
 */
import { 权限组织 } from "./org";
import { 业务线放行, 能管公海 } from "./permissions";
import { 企业版 } from "./switch";
import { prisma } from "@/lib/prisma";
import { 公海分配候选 } from "@/lib/owners";
import { 各人持有数 } from "@/lib/project/db";
import { 持有上限of } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import type { 谁 } from "./permissions";

export type 超上限的人 = { id: string; name: string; 有: number; 上限: number; 超: number };

export async function 名下超上限的人(me: 谁): Promise<超上限的人[]> {
  if (!企业版()) return [];
  const org = await 权限组织();
  if (!能管公海(me, org)) return [];
  const 规则 = await 生效组织规则();
  if (!规则.公海.持有上限开) return [];
  // 范围照项目可见的业务线放行：销管 / 总管理设了业务线的只数本线，没设线 / 系统管理员数全组织
  const 们 = (await 公海分配候选(me)).filter((u) => 业务线放行(org!, me.id, { ownerId: u.id }));
  if (!们.length) return [];
  const 有 = await 各人持有数(prisma, 们.map((u) => u.id));
  return 们
    .flatMap((u) => {
      const 限 = 持有上限of(规则, u.id);
      const n = 有[u.id] ?? 0;
      return 限 !== null && n > 限 ? [{ id: u.id, name: u.name, 有: n, 上限: 限, 超: n - 限 }] : [];
    })
    .sort((a, b) => b.超 - a.超 || a.name.localeCompare(b.name, "zh-Hans-CN"));
}
