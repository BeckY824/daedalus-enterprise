/** 外贸没有电话的行按哪一样认人：从 import-actions.ts 搬出来（大文件不超行数，行为不变） */

/** 外贸按邮箱认的那些行（进得来、没有电话）的邮箱 */
export function 邮箱那一批(行: { 进不了?: string; 值: { phone?: string; email?: string } }[]): string[] {
  return 行.filter((r) => !r.进不了 && !r.值.phone && r.值.email).map((r) => r.值.email!);
}

/** 外贸按微信认的那些行（电话、邮箱都没有，2026-10-19）的微信号 */
export function 微信那一批(行: { 进不了?: string; 值: { phone?: string; email?: string; wechat?: string } }[]): string[] {
  return 行.filter((r) => !r.进不了 && !r.值.phone && !r.值.email && r.值.wechat).map((r) => r.值.wechat!);
}

/** 外贸按阿里国际站 ID 认的那些行（电话、邮箱、微信都没有，2026-10-21）的阿里 ID */
export function 阿里那一批(行: { 进不了?: string; 值: { phone?: string; email?: string; wechat?: string; alibabaId?: string } }[]): string[] {
  return 行.filter((r) => !r.进不了 && !r.值.phone && !r.值.email && !r.值.wechat && r.值.alibabaId).map((r) => r.值.alibabaId!);
}
