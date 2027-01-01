/** 读组织时把三份名单和岗位账号填进组织（T-1056，org.ts 两处读组织、visibility.ts 共用）。不看总开关：组织表是缓存的，开没开由用的地方现判 */
import { 指定人原文of, 解指定人 } from "@/lib/biz-core/finance-people-core";
import { 没设业务角色 } from "@/lib/biz-core/permissions";
import { 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";
import { 开票列表财务 } from "@/lib/project-core/finance-board/people";

export function 填指定人(org: 组织, 原文: string | null | undefined): void {
  org.指定人 = 解指定人(原文, org);
  // 岗位账号：在财务 / 生产 / 发运名单里（财务没设过 = 写死的两位；或从名单里拿掉过）、又没有业务角色的在职的人。拿掉过的也算：不算的话就变回普通无角色账号，反而看得到公海
  const 原 = 指定人原文of(原文);
  org.岗位账号 = new Set([...(原.财务 ?? 开票列表财务), ...(原.生产 ?? []), ...(原.发运 ?? []), ...(原.拿掉的 ?? [])].filter((id) => org.成员.has(id) && 没设业务角色(org, id) && !是系统管理员of(org, id)));
}
