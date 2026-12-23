"use client";
/**
 * 客户详情「保存并推进」（T-0917）：先存字段再推进，存成了推没成要说清「已保存，没推进：原因」；
 * 填不了的项去别处补完，回来框自己再打开（已填的在 必填草稿 里）。推进条件、权限、校验都不在这里，照旧在原来的 action 里判
 */
import { useEffect, useState } from "react";
import { 滚法 } from "@/lib/reduced-motion";

export const 没推话 = (因: string) => `已保存，没推进：${因}`;
export const 到别处话 = (在: string) => `项目已经到「${在}」了`;
export const 取消推话 = 没推话("你点了取消，要推再点「完成节点」");

/** 存过字段再推的：没成的原因前面写明「已保存，没推进」；没存过的原样 */
export const 带已存 = (存过: boolean | undefined, 报: (话: string) => void) => (话: string) => 报(存过 ? 没推话(话) : 话);
/** 给 跑 的 报错 用（开跑前会先用 null 清一次）；没存过的不给，照旧写在就地小条 */
export const 没推报错 = (存过: boolean | undefined, 报: (话: string) => void) =>
  存过 ? { 报错: (话: string | null) => { if (话) 报(没推话(话)); } } : undefined;

type 现况 = { 在: string; 结局: string | null; 完成不了?: string; 还差: readonly string[]; 框开着: boolean; 别的框开着: boolean };

/**
 * 没推：框在「存完等刷新」时没了（别人先推走、项目有了结局、自己关了框），由页面来说，不然存了没推谁也不知道。
 * 去补：框里点「去项目附件」这类离开的，那一项补上、还停在同一个进程，就把框再打开
 */
export function useFillAdvance(现: 现况, 做: { 开框: () => void; 关框: () => void; 报: (话: string) => void }) {
  const [没推, set没推] = useState<{ 在: string; 整句?: string } | null>(null);
  const [等补, set等补] = useState<{ 在: string; 项: string } | null>(null);
  /* eslint-disable react-hooks/set-state-in-effect -- 要等带着新数据的那次渲染才知道原因；都是一次性的，处理完就清 */
  useEffect(() => {
    if (!没推) return;
    set没推(null);
    做.关框();
    做.报(没推.整句 ?? 没推话(现.结局 ? `项目已经是「${现.结局}」了` : 没推.在 !== 现.在 ? 到别处话(现.在) : 现.完成不了 ?? "框关掉了，要推再点「完成节点」"));
  }, [没推, 现, 做]);
  useEffect(() => {
    if (!等补) return;
    if (现.框开着 || 现.结局 || 等补.在 !== 现.在) return set等补(null);
    if (现.还差.includes(等补.项) || 现.别的框开着) return;
    set等补(null);
    document.querySelector(".proj-done-btn")?.scrollIntoView({ block: "center", behavior: 滚法() });
    做.开框();
  }, [等补, 现, 做]);
  /* eslint-enable react-hooks/set-state-in-effect */
  return { on没推: (在: string, 整句?: string) => set没推({ 在, 整句 }), 去补: (项?: string) => set等补(项 ? { 在: 现.在, 项 } : null) };
}
