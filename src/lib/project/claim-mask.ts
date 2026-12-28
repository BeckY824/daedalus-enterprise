/** 领到手之前名字打码，从 customers/[id]/project-actions.ts 搬出 */
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { type 缺联系人 } from "@/lib/enterprise/follow-contact-gate-words";

/** 还没领到手就回「点一位联系人」：名单里的名字按公海名打码（老客户那条路看全名，闸本身不动） */
export function 领前打码<T extends { 缺联系人?: 缺联系人 }>(r: T): T {
  return r.缺联系人 ? { ...r, 缺联系人: { ...r.缺联系人, 联系人们: r.缺联系人.联系人们.map((c) => ({ ...c, name: 公海名打码(c.name, true) })) } } : r;
}
