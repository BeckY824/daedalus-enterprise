/**
 * 权限矩阵的「合法入参表」（B2-8b）：空参数在参数校验就被挡（400），到不了权限判断，矩阵分不出角色。
 * 表里登记的动作，调用时改用这里的位置参数，并先种一组固定夹具（客户 / 联系人 / 待办 / 项目，负责人 = 销售），调完清掉；
 * 没登记的入口照旧给空表单，格值不变。夹具只在登记过的入口调用前后存在，不影响其他入口。
 * 键 = 动作键（和 matrix.generated.json 一致）。参数里不写日历日期。
 */
export const 夹具 = { 客户: "c_perm", 联系人: "ct_perm", 待办: "tk_perm", 项目: "pj_perm" } as const;
const 项 = 夹具.项目;
const 客 = 夹具.客户;
const P = "动作 app/(app)/projects/actions.ts#";
const C = "动作 app/(app)/customers/actions.ts#";
const D = "动作 app/(app)/customers/[id]/actions.ts#";

export const 入参表: Record<string, unknown[]> = {
  [`${P}放回项目公海`]: [项, "测试"],
  [`${P}终止项目进程`]: [项, { 无效原因: "测试" }],
  [`${P}编辑项目`]: [项, { name: "测试改名" }],
  [`${P}加项目组员`]: [项, "p_mkt"],
  [`${P}判MQLAction`]: [项, true],
  [`${P}市场复核Action`]: [项, true],
  [`${P}销售终验Action`]: [项, true],
  [`${P}总管理终判Action`]: [项, true],
  [`${P}销售认领Action`]: [项, true],
  [`${P}撤回验证Action`]: [项],
  [`${P}存项目底价`]: [项, 100],
  [`${P}加关联客户Action`]: [项, 客, []],
  [`${P}解除关联客户Action`]: [项, 客],
  [`${C}deleteCustomers`]: [[客]],
  [`${C}patchCustomer`]: [客, "name", "测试改名"],
  [`${C}patchCustomerRegion`]: [客, { province: "测试省" }],
  [`${D}deleteContact`]: [夹具.联系人],
  [`${D}deleteTask`]: [夹具.待办],
  [`${D}toggleTask`]: [夹具.待办, true],
  [`${D}saveContact`]: [{ name: "测试联系人", customerId: 客, isPrimary: false }],
};
