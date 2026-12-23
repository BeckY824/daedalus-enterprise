"use client";
/**
 * 客户详情「保存并推进」（T-0917）：先存字段再推进，存成了推没成要说清「已保存，没推进：原因」；
 * 填不了的项去别处补完，回来框自己再打开（已填的在 必填草稿 里）。推进条件、权限、校验都不在这里，照旧在原来的 action 里判
 */
import { useEffect, useState } from "react";
import { 滚法 } from "@/lib/reduced-motion";

/** 有的原因自己带着「没推进：」（取消签约日期框），去掉，免得写两遍 */
export const 没推话 = (因: string) => `已保存，没推进：${因.replace(/^没推进：/, "")}`;
export const 到别处话 = (在: string) => `项目已经到「${在}」了`;
export const 取消推话 = 没推话("你点了取消，要推再点「完成节点」");

/** 存过字段再推的：没成的原因前面写明「已保存，没推进」；没存过的原样 */
export const 带已存 = (存过: boolean | undefined, 报: (话: string) => void) => (话: string) => 报(存过 ? 没推话(话) : 话);
/** 给 跑 的 报错 用（开跑前会先用 null 清一次）；没存过的不给，照旧写在就地小条 */
export const 没推报错 = (存过: boolean | undefined, 报: (话: string) => void) =>
  存过 ? { 报错: (话: string | null) => { if (话) 报(没推话(话)); } } : undefined;

/** 离开去补，超过这么久就不再自己弹框 */
const 等补最久 = 10 * 60_000;
/** 子组件自己开的框（删除确认、合同、发票、提成、教练抽屉…）页面这层不知道，从页面上看：关掉的 antd 框是 display:none，没有外形 */
const 有框挡着 = () => [...document.querySelectorAll(".ant-modal-wrap, .ant-drawer-open .ant-drawer-mask, .ant-image-preview, .ant-popconfirm")].some((x) => x.getClientRects().length > 0);

type 现况 = { 项目: string; 配了: readonly string[]; 在: string; 结局: string | null; 完成不了?: string; 还差: readonly string[]; 框开着: boolean; 别的框开着: boolean };

/**
 * 没推：框在「存完等刷新」时没了（别人先推走、项目有了结局、自己关了框），由页面来说，不然存了没推谁也不知道。
 * 去补：框里点「去项目附件」这类离开的，那一项补上就把框再打开。隔了 等补最久、换了项目或进程、那一项已经不用填了（必填配置里去掉），都不弹；
 * 别的框开着就等它关。钟 = 现在几点，测试可注入
 */
export function useFillAdvance(现: 现况, 做: { 开框: () => void; 关框: () => void; 报: (话: string) => void }, 钟: () => number = Date.now) {
  const [没推, set没推] = useState<{ 在: string; 整句?: string } | null>(null);
  const [等补, set等补] = useState<{ 项目: string; 在: string; 项: string; 起: number; 配着: boolean } | null>(null);
  const [, 再看] = useState(0);
  /* eslint-disable react-hooks/set-state-in-effect -- 要等带着新数据的那次渲染才知道原因；都是一次性的，处理完就清 */
  useEffect(() => {
    if (!没推) return;
    set没推(null);
    做.关框();
    做.报(没推.整句 ?? 没推话(现.结局 ? `项目已经是「${现.结局}」了` : 没推.在 !== 现.在 ? 到别处话(现.在) : 现.完成不了 ?? "框关掉了，要推再点「完成节点」"));
  }, [没推, 现, 做]);
  useEffect(() => {
    if (!等补) return;
    if (现.框开着 || 现.结局 || 等补.项目 !== 现.项目 || 等补.在 !== 现.在 || 钟() - 等补.起 > 等补最久 || (等补.配着 && !现.配了.includes(等补.项))) return set等补(null);
    if (现.还差.includes(等补.项) || 现.别的框开着) return;
    if (有框挡着()) {
      const 看 = new MutationObserver(() => { if (!有框挡着()) { 看.disconnect(); 再看((n) => n + 1); } });
      看.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
      return () => 看.disconnect();
    }
    set等补(null);
    document.querySelector(".proj-done-btn")?.scrollIntoView({ block: "center", behavior: 滚法() });
    做.开框();
  }, [等补, 现, 做, 钟]);
  /* eslint-enable react-hooks/set-state-in-effect */
  return { on没推: (在: string, 整句?: string) => set没推({ 在, 整句 }), 去补: (项?: string) => set等补(项 ? { 项目: 现.项目, 在: 现.在, 项, 起: 钟(), 配着: 现.配了.includes(项) } : null) };
}
