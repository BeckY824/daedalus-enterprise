import { 新功能开着, 能力有效 } from "@/lib/capability";
import { 能力键前缀, 解析能力值 } from "@/lib/capability-store";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 包没装 } from "@/lib/packs-off";

export const 财务板块键 = "finance-board";

/**
 * 财务板块总开关（T-1056）：随「财务管理」——财务管理开着、且这一项自己显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 关着：12 张新表、Attachment / EntProjectInvoice / EntProjectPayment 新加的列整套不读不写，指定人名单也不认，行为和改前一样。
 * 不带着「财务确认」「发票识别」：那两个开关各管各的，要用到它们的地方自己再判。不看日期。
 */
export const 财务板块开着 = (): boolean => !包没装("财务") && 结算开着() && 新功能开着(财务板块键);

type 设置库 = { setting: { findMany(a: { where: { OR: { key: string }[] }; select: { key: true; value: true } }): PromiseLike<{ key: string; value: string }[]> } };
/**
 * 同 财务板块开着，直接读库、不走进程缓存（缓存最多旧 3 秒，进程刚起时是空的）。只给「认岗位账号」用：那一刻认不出就等于放他看公海。
 * db 由调用方给：数据范围层里要用不带限定的那个，不然算范围又等自己
 */
export async function 财务板块库里开着(db: 设置库): Promise<boolean> {
  const 行 = await db.setting.findMany({ where: { OR: [{ key: 能力键前缀 + "finance-mgmt" }, { key: 能力键前缀 + 财务板块键 }] }, select: { key: true, value: true } });
  const 值 = (k: string) => { const r = 行.find((x) => x.key === 能力键前缀 + k); return r && 解析能力值(r.value); };
  return 能力有效("finance-mgmt", 值("finance-mgmt"), true) && 能力有效(财务板块键, 值(财务板块键), true);
}
