import { AsyncLocalStorage } from "node:async_hooks";

/*
  T-0527 第四轮 S1：只因市场下级（隔级）建过项目才看得到的客户，号码按公海整号规则——也只认整号。这批 id 取当前请求身份（现在的限定.市管建仅），
  由三个入口（客户号码SQL、客户关键词SQL、联系人号码微信条件）包进 按市管仅 存起来，池内 / 池外 SQL 在拼句时读它：算「池内」。
  新的号码搜索入口必须经这三个之一，或自己包 按市管仅（find_person 的 号码命中的id、AI 联系人号码「包含」也包了）；包内不得切 以谁的身份；id 是库里的 cuid，只放行字母数字下划线横杠。
*/
const 市管仅存 = new AsyncLocalStorage<string>();
export async function 按市管仅<T>(fn: () => Promise<T>): Promise<T> {
  if (市管仅存.getStore() !== undefined) return fn(); // 非企业版 现在的限定 直接给不限定，市管建仅 为空
  const 仅 = (await (await import("./team-scope")).现在的限定((await import("./prisma")).defaultClient)).市管建仅;
  if (仅 && 仅.size > 5000) console.warn(`[search-pool] 市管建仅集合 ${仅.size} 个，超过 5000`); // 只记个数
  const 串 = 仅?.size ? [...仅].filter((i) => /^[\w-]+$/.test(i)).map((i) => `'${i}'`).join(",") : "";
  return 串 ? 市管仅存.run(串, fn) : fn();
}
const 池表 = (id: string) => `EXISTS (SELECT 1 FROM "CustomerPool" pp WHERE pp."customerId" = ${id})`;
export const 池内SQL = (id: string) => (市管仅存.getStore() ? `(${池表(id)} OR ${id} IN (${市管仅存.getStore()}))` : 池表(id));
export const 池外SQL = (id: string) => (市管仅存.getStore() ? `(NOT ${池表(id)} AND ${id} NOT IN (${市管仅存.getStore()}))` : `NOT ${池表(id)}`);
