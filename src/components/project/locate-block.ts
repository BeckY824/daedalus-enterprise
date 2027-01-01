"use client";
import { flushSync } from "react-dom";
import { 滚法 } from "@/lib/reduced-motion";

/** 框外的落点：滚到那块模块（或模块里的一块），收起着的先展开 */
export function 定位到模块(id: string) {
  // 等框关掉（解除滚动锁）再滚
  window.setTimeout(() => {
    const 块 = document.getElementById(id);
    if (!块) return;
    // 落点可能是模块壳自己，也可能是壳里的一块（结算块在「项目金额总览」卡里）：都把收着的那层壳展开
    const 壳 = 块.closest<HTMLElement>(".proj-fold.is-closed");
    flushSync(() => 壳?.querySelector<HTMLButtonElement>(":scope > .proj-fold-btn")?.click());
    const 滚 = () => 块.scrollIntoView({ block: "start", behavior: 滚法() });
    滚();
    // 落在壳里面的：展开动画放完再滚一次才落得准（同 开右栏格）
    const 动画 = 壳 && 壳 !== 块 ? 壳.querySelector(":scope > .ant-card > .ant-card-body")?.getAnimations() ?? [] : [];
    if (动画.length) void Promise.allSettled(动画.map((x) => x.finished)).then(滚);
  }, 60);
}
