/**
 * 「填完一位，接着填下一位」（T-1073）：从客户页「我待跟的」点记沟通，记下这一趟的列表地址和当时的次序；
 * 存完接着开下一位。只认地址上带 next=1 进来的记录页，别处进来的不受影响。存法同 lib/drawer-return.ts
 */
import { 带人 } from "@/lib/list-return";

export type 接力 = { 从: string; 队: string[]; 记了: string[] };
const 键 = () => 带人("crm:list-return-next:v1");

/** 名单行上的「原定」：过期 0 = 今天到期；本人 = 这位的客户负责人就是看的人（不是才留着「负责人」那一列） */
export type 到期 = { 下一步: string; 过期: number; 另有: number; 本人: boolean };
/** 接力记沟通框顶上那一行（lib/enterprise/customer-due-list.ts 接力抬头） */
export type 抬头 = { 原定: string; 上次: string };

export const 接力链接 = (customerId: string) => `/customers/${customerId}?do=followup&next=1`;

export function 记接力(v: 接力) {
  try {
    window.sessionStorage.setItem(键(), JSON.stringify(v));
  } catch {
    /* 存储被禁：只记这一位，不接下一位 */
  }
}
export function 读接力(): 接力 | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(键()) ?? "null") as 接力 | null;
    return v && /^\/customers(\?|$)/.test(v.从) && Array.isArray(v.队) && Array.isArray(v.记了) ? v : null;
  } catch {
    return null;
  }
}

/** 次序里当前这位之后第一位还到期的；走到头了给 漏 = 前面跳过、还到期没记的位数 */
export function 挑下一位(队: readonly string[], 当: string, 还要: ReadonlySet<string>, 记了: readonly string[]): { 下: string | null; 漏: number } {
  const i = 队.indexOf(当);
  const 下 = 队.slice(i + 1).find((x) => x !== 当 && 还要.has(x)) ?? null;
  return { 下, 漏: 下 ? 0 : 队.filter((x) => x !== 当 && 还要.has(x) && !记了.includes(x)).length };
}
