import { 按市管仅 } from "@/lib/search-pool-sql";
import { 公海联系人整号命中, 子表号码联系人ids, 子表微信联系人ids } from "@/lib/biz-core/search-keyword";

/**
 * AI 按条件查「联系人」表时，电话 / 微信 / 邮箱「包含」那一格要并进来的联系人 id（F-058 余项 1213A）：
 * 公海客户名下的整号 / 整串命中（公海联系人整号命中），再加号码子表命中：电话 = 子表手机 / WhatsApp / 座机，微信 = 子表微信
 * （只在子表里的微信号，和搜索框、全局搜索联系人组同一句；公海只认整串，其余包含，联系人没删的才算）。
 * 只给联系人 id，行照旧经限定层取，可见范围不放宽；邮箱不进子表（子表邮箱不在联系人表这一格的口径里，不动）
 */
export const 联系人包含并入ids = (列: "phone" | "wechat" | "email", 值: string): Promise<string[]> => 按市管仅(async () => {
  const ids = await 公海联系人整号命中(值, [列]);
  if (列 === "phone") return [...new Set([...ids, ...(await 子表号码联系人ids(值))])];
  if (列 === "wechat") return [...new Set([...ids, ...(await 子表微信联系人ids(值))])];
  return ids;
});
