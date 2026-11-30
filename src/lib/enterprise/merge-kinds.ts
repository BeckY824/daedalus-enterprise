/**
 * 合并单（EntCustomerMerge）的类型和状态字符串：客户合并、项目合并、合成联系人共用一张表，kind / status 的取值收在这里，
 * 各处（customer-merge / project-merge / project-merge-guard / visibility）不再各写一份。纯常量，不引任何依赖（谁都能引、不成环）
 */
/** 合并单 kind：客户合并 / 合成联系人（单独合成的 parentId 空；合并客户时勾的挂在客户合并单下）/ 项目合并（fromId / intoId 是项目 id） */
export const 客户单 = "客户";
export const 联系人单 = "联系人";
export const 项目单 = "项目";
/** 合并单状态（第二批合并申请另有 待同意 / 已拒绝 / 已作废，不在这张单上） */
export const 单已合并 = "已合并";
export const 单已撤回 = "已撤回";
