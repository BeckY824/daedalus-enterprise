/**
 * 首页小标记「名下 N 人超持有上限」的数据（客户 11-29：做成首页一个小标记、点进去看名单，不弹窗、不每天推送）。
 * 给谁看：能管公海 / 分配的管理角色（能管公海，和公海「分配给同事」选人框同一批人）；
 * 数谁：公海分配候选（同选人框，但暂停的人也数：他们名下照样持有）再按项目可见同一套范围滤（系统管理员 / 能看全部：全组织；条线总管理：条线范围of 只数本线；
 * 销管：自己 + 看得到下属的（实线 + 虚线下属）；有业务线的管理者不会自动带上没设线的人）；
 * 持有上限没开、他是不限（999）、没人超 = 空，不画。超 = 现在持有 - 上限，只列超了的，超得多的在前。
 * 只读查询，不写任何东西。
 */
import { 权限组织 } from "@/lib/biz-core/org";
import { 看得到下属的, 能看全部, 能管公海 } from "@/lib/biz-core/permissions";
import { 条线范围of } from "@/lib/biz-core/line-viewer";
import { 有规矩 } from "@/lib/house-rules";
import { prisma } from "@/lib/prisma";
import { 公海分配候选 } from "@/lib/enterprise/owners";
import { 各人持有数 } from "@/lib/biz-core/holding-cap";
import { 持有上限of } from "@/lib/project-core/org-rules";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import type { 谁 } from "@/lib/biz-core/permissions";

export type 超上限的人 = { id: string; name: string; 有: number; 上限: number; 超: number };

export async function 名下超上限的人(me: 谁): Promise<超上限的人[]> {
  if (!有规矩("公海")) return [];
  const org = await 权限组织();
  if (!能管公海(me, org)) return [];
  const 规则 = await 生效组织规则();
  if (!规则.公海.持有上限开) return [];
  // 范围照项目可见：能看全部 = 全组织；条线总管理 = 本线；销管 = 自己 + 下属
  const 全 = 能看全部(me, org);
  const 线 = 条线范围of(org!, me.id);
  const 们 = (await 公海分配候选(me, { 含暂停: true })).filter((u) => 全 || u.id === me.id || (线 ? 线.人们.includes(u.id) : 看得到下属的(org!, me.id, u.id)));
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
