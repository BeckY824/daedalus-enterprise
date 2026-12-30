/**
 * T-1752：离职交接发起时已经逐处选过业务线的那一笔。选的是给当时那位接手人的，换个人就不作数：
 * 改接手人一律拒，撤回后重新交。纯函数和话，页面和服务端同一份
 */
export const 选过线了 = (h: { lineConfirm?: string | null }): boolean => !!h.lineConfirm;
export const 选过线不能换话 = "这笔已选过业务线，换人请撤回后重新交";
