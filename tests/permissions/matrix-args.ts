/**
 * 权限矩阵的「合法入参表」（B2-8b）：空参数在参数校验就被挡（400），到不了权限判断，矩阵分不出角色。
 * 表里登记的动作，调用时改用这里的位置参数，并先种一组固定夹具（客户 / 联系人 / 待办 / 项目，负责人 = 销售），调完清掉；
 * 没登记的入口照旧给空表单，格值不变。夹具只在登记过的入口调用前后存在，不影响其他入口。
 * 键 = 动作键（和 matrix.generated.json 一致）。参数里不写日历日期。
 */
export const 夹具 = { 客户: "c_perm", 联系人: "ct_perm", 待办: "tk_perm", 项目: "pj_perm" } as const;
/** 关联客户用的另两家客户（不能关联项目自己的主客户）：客户2 = 没关联、给加关联用；客户3 = 已关联到 pj_perm、给解除关联用 */
export const 关联客户夹具 = { 加: "c_perm_rel_add", 解: "c_perm_rel_del" } as const;
/**
 * 线索验证类入口要「处于对应状态」的项目（B2-8c）：另造，不改共用夹具项目 pj_perm 的状态。
 * 都在 线索 / 线索验证 节点、没结果、没进公海；待 = EntLeadVerify.pending（null = 没在等哪步，也不建验证行）。
 * 验证人（verifiedById）= 销售，撤回验证才分得出「提交验证的人」。
 */
/** 放回公海要项目有联系方式：单独造一个挂了带号码联系人的项目（pj_perm 不动） */
export const 放回夹具 = { 项目: "pj_perm_pool", 联系人: "ct_perm_pool" } as const;
/** 创建人（缺省 = 销售 p_sales）：市场复核看「创建人是不是市场成员」，另造一个创建人是市场（p_mkt）的 */
export const 验证夹具: { id: string; 待: string | null; 创建人?: string }[] = [
  { id: "pj_perm_v0", 待: null },
  { id: "pj_perm_vrev", 待: "市场复核" },
  { id: "pj_perm_vrev_mkt", 待: "市场复核", 创建人: "p_mkt" },
  { id: "pj_perm_vack", 待: "销售终验" },
  { id: "pj_perm_vfin", 待: "总管理终判" },
  { id: "pj_perm_vclaim", 待: "销售认领" },
];
/** 字典项：放回公海要选「回收原因」、判无效 / 终止要选「无效原因」，入参里写的「测试」必须是字典里启用的一项 */
export const 字典夹具 = [{ kind: "recycle", name: "测试" }, { kind: "invalid", name: "测试" }] as const;
const 项 = 夹具.项目;
const 客 = 夹具.客户;
const P = "动作 app/(app)/projects/actions.ts#";
const C = "动作 app/(app)/customers/actions.ts#";
const D = "动作 app/(app)/customers/[id]/actions.ts#";
const CM = "动作 app/(app)/projects/commission-actions.ts#";
const R = "动作 app/(app)/projects/relate-actions.ts#";

export const 入参表: Record<string, unknown[]> = {
  [`${P}放回项目公海`]: ["pj_perm_pool", "测试"],
  [`${P}终止项目进程`]: [项, { 无效原因: "测试" }],
  [`${P}编辑项目`]: [项, { name: "测试改名" }],
  [`${P}加项目组员`]: [项, "p_mkt"],
  [`${P}判MQLAction`]: ["pj_perm_v0", true],
  // 市场复核只登记一组入参：选「创建人是市场」那组（P-线索-03 真实场景，市场该放行）；创建人是销售的 pj_perm_vrev 留给撤回验证
  [`${P}市场复核Action`]: ["pj_perm_vrev_mkt", true],
  [`${P}销售终验Action`]: ["pj_perm_vack", true],
  [`${P}总管理终判Action`]: ["pj_perm_vfin", true],
  [`${P}销售认领Action`]: ["pj_perm_vclaim", true],
  [`${P}撤回验证Action`]: ["pj_perm_vrev"],
  [`${CM}存项目底价`]: [项, 100],
  [`${R}加关联客户Action`]: [项, 关联客户夹具.加, []],
  [`${R}解除关联客户Action`]: [项, 关联客户夹具.解],
  [`${C}deleteCustomers`]: [[客]],
  [`${C}patchCustomer`]: [客, "name", "测试改名"],
  [`${C}patchCustomerRegion`]: [客, { province: "测试省" }],
  [`${D}deleteContact`]: [夹具.联系人],
  [`${D}deleteTask`]: [夹具.待办],
  [`${D}toggleTask`]: [夹具.待办, true],
  [`${D}saveContact`]: [{ name: "测试联系人", customerId: 客, isPrimary: false }],
};
