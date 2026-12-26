/** 记沟通窗里「去加联系人」：这位客户的页面就开着时，直接开那里的「新增联系人」，不用跳 */
import { useEffect } from "react";

const 事件 = "crm:add-contact", 探 = "crm:add-contact-probe";

/** 有页面接了回 true（不用跳）；没人接回 false */
export function 就地加联系人(客户页: string): boolean {
  return !window.dispatchEvent(new CustomEvent(事件, { detail: 客户页, cancelable: true }));
}

/** 这位客户的页面就开着、但这个人在上面加不了联系人（跳过去是同一页，点了什么都不发生） */
export function 加不了联系人(客户页: string): boolean {
  return !window.dispatchEvent(new CustomEvent(探, { detail: 客户页, cancelable: true }));
}

/** 客户页挂上：开 = null（这个人加不了）时不接，只应 加不了联系人 那一问 */
export function useAddContactHere(customerId: string, 开: (() => void) | null) {
  useEffect(() => {
    const 名 = 开 ? 事件 : 探;
    const 接 = (e: Event) => {
      if ((e as CustomEvent).detail !== `/customers/${customerId}`) return;
      e.preventDefault();
      开?.();
    };
    window.addEventListener(名, 接);
    return () => window.removeEventListener(名, 接);
  });
}
