/**
 * 设置页「可开票金额」卡的数据（1217A-196，服务端）：存着的算法设置（没存过 = 现在的算式）、自定义费用字段全部（含停用）、可选角色。
 * 「财务管理」关着 = undefined，设置页不出这张卡。口径和算数不在这里：算式文字在 fee-formula.ts，算在 invoice-amount.ts
 */
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 读已存算法设置, 默认算法设置, 读费用字段们, 可填角色键们, 财务名单键, 其他费用已迁出, type 算法设置 } from "@/packs/finance/lib/fee-algo";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import type { 费用扣口径 } from "@/lib/project-core/invoice-amount";
import { 业务角色, 角色名 } from "@/lib/role-policy";

export type 费用设置字段 = { id: string; name: string; enabled: boolean; fillRoles: string[]; viewRoles: string[] | null; /** 老设置里勾过、现在已按没勾处理的只读角色（管理员、销售教练）；没有 = 不出现 */ 只读已勾?: string[] };
export type 费用设置数据 = {
  设置: 算法设置;
  /** 现在居间费 / 其他费用到底扣不扣（「去勾选」开着时其他费用不扣）：设置页写算式要和真算的一致 */
  扣: 费用扣口径;
  /** 「其他费用」已迁成自定义字段（看迁移标记，不看设置里的勾）：设置页不再摆这个标准字段的勾 */
  其他费用已迁出: boolean;
  字段们: 费用设置字段[];
  角色选项: { value: string; label: string }[];
  /** 可填角色的选项：去掉只读角色，加「财务名单」 */
  填角色选项: { value: string; label: string }[];
};

export async function 读费用设置(): Promise<费用设置数据 | undefined> {
  if (!结算开着()) return undefined;
  return {
    设置: (await 读已存算法设置()) ?? 默认算法设置,
    扣: 费用口径of(),
    其他费用已迁出: await 其他费用已迁出(),
    字段们: (await 读费用字段们()).map((f) => ({ id: f.id, name: f.name, enabled: f.enabled, fillRoles: f.fillRoles, viewRoles: f.viewRoles, ...(f.只读已勾 ? { 只读已勾: f.只读已勾 } : {}) })),
    角色选项: 业务角色.map((k) => ({ value: k, label: 角色名[k] })),
    填角色选项: 可填角色键们.map((k) => ({ value: k, label: k === 财务名单键 ? "财务名单" : 角色名[k as keyof typeof 角色名] })),
  };
}
