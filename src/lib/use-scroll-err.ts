"use client";
/**
 * 弹窗里「保存被服务端拦」的报错条（.csq-err）出现时滚到看得见（1213A 小改 3）：
 * 框身自己滚、底栏（粘底的按钮栏）会挡住贴底的红字，所以滚的时候给底边留 底栏让位 px。
 * 转让框、客户编辑弹窗共用；新建弹窗（ProjectWizard）的同类写法并回来时也用这一处。
 * 用法：const 条 = useScrollErr(有错); … {有错 && <div ref={条} role="alert" className="csq-err">…</div>}
 * 让位写在元素行内（scroll-margin-bottom），不依赖 .csq-err 的样式、不动全局 CSS。
 */
import { useEffect, useRef } from "react";
import { 滚法 } from "@/lib/reduced-motion";

export const 底栏让位 = 96;

export function 滚到报错条(el: HTMLElement | null) {
  if (!el) return;
  el.style.scrollMarginBottom = `${底栏让位}px`;
  el.scrollIntoView({ block: "nearest", behavior: 滚法() });
}

/** 有错（非空 / 真）时把绑了 ref 的那条滚进视野；同一句重复出现（再点一次又被拦）也滚，所以依赖里带「错」本身 */
export function useScrollErr<T extends HTMLElement = HTMLDivElement>(错: unknown) {
  const 条 = useRef<T>(null);
  useEffect(() => {
    if (错) 滚到报错条(条.current);
  }, [错]);
  return 条;
}
