/** 查询规格用没用到电话列，从 tools.ts 搬出 */
import { type BusinessConfig } from "@/lib/business-config";
import { 查询表, 关联们, type 查询规格, type 表名 } from "./query";

/** 规格里有没有用到电话、微信列（筛选、关联上的筛选、排序、分组）。微信照电话拦（T-1421） */
export function 用到电话(规格: 查询规格, b: BusinessConfig): boolean {
  const 是号 = (表: 表名, 名: string) => {
    const 定义 = 查询表(表, b).字段;
    const 列 = (Object.hasOwn(定义, 名) ? 定义[名] : Object.values(定义).find((f) => f.名 === 名))?.列;
    return 列 === "phone" || 列 === "wechat";
  };
  const 到 = 规格.关联 && 关联们[规格.关联.路径]?.到;
  return 规格.条件.some((c) => 是号(规格.表, c.字段))
    || (!!到 && 规格.关联!.条件.some((c) => 是号(到, c.字段)))
    || (!!规格.排序 && 是号(规格.表, 规格.排序.字段))
    || (!!规格.分组 && 是号(规格.表, 规格.分组));
}
