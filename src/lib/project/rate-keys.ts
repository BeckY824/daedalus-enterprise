/** 按人提成比例、提成公式的两个 Setting 键名，和「补底价」提醒的去重键（底座也要认，T-1707）；commission.ts 照旧导出 */
/**
 * 按人单设（10-28 用户「以销售个人为单位」）：管理员给某个人单独定 A / B，存 Setting（entCommissionRatesByUser），
 * userId → 单设的那几项。取比例的顺序：负责人单设的 → 负责人业务线那一套 → 默认 2% / 30%；
 * 只设了一项的，另一项跟业务线那一套。离职（不在组织里）的人的条目留在库里，读的时候不算
 */
export const 按人提成比例键 = "entCommissionRatesByUser";
/** 每人的提成公式（T-0699）：userId → { 版本, 行, 下限, 上限 }；结构和校验在 commission-formula.ts，读写在 commission-formula-db.ts */
export const 提成公式键 = "entCommissionFormulaByUser";
/** 「补底价」提醒的去重键：每个项目一条 */
export const 补底价键 = (projectId: string) => `commission-base-price:${projectId}`;
