/**
 * 「创建人读自己建的项目」认谁（E-846，Even E-855 / E-857 定）：只给市场成员，集中在这一个函数，Even 确认角色后改这一行。
 * 市场成员 = 是市场成员of（org-core）：业务角色含 marketing_mgr 市场管理 或 channel_ops 渠道运营、不兼 sales 销售 / sales_mgr 销售管理、没设「只看某人」。
 * 销售成员、销售管理、销售教练、项目组员、总管理（含系统管理员）、只读管理员、设了只看某人的、没设业务角色的都不算；兼销售的市场成员按销售算。
 * 进没进公海都一样：市场成员创建人转出后、在公海里（含本人放回）都只读可见，领回照旧被原负责人回避拦；非市场成员创建人转出后一律看不到。
 */
import { 是市场成员of, type 组织 } from "@/lib/project-core/org-core";

export function 创建人算市场成员(org: 组织 | null, id: string | null | undefined): boolean {
  return !!org && 是市场成员of(org, id);
}
