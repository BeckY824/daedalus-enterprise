import type { UIEvent } from "react";

/** 藏了滚动条、自己滚的栏：离开顶上就挂 data-scrolled，顶边渐隐（14-cust-detail-d.css），不然第一张卡被齐齐切掉一截，看着像变形（T-1624） */
export const 记滚过 = (e: UIEvent<HTMLElement>) => { e.currentTarget.toggleAttribute("data-scrolled", e.currentTarget.scrollTop > 0); };
