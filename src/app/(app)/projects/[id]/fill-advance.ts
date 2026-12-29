"use client";
/**
 * 客户详情「保存并推进」（T-0917）：先存字段再推进，存成了推没成要说清「已保存，没推进：原因」；
 * 填不了的项去别处补完，回来框自己再打开（已填的在 必填草稿 里）。推进条件、权限、校验都不在这里，照旧在原来的 action 里判
 */
import { useEffect, useState, type MouseEvent } from "react";
import { 滚法 } from "@/lib/reduced-motion";
import { 有弹层 } from "@/lib/swap-guard";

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
/** 从一格跳到另一格（按下时失焦、松手才开下一格）中间焦点是空的；等这么久还空着才算真离开 */
const 一拍 = 400;
/** 焦点在能填的格里，空着没打字也算（swap-guard 的 正在打字 只认有字的）；勾选、按钮、选文件不算 */
const 在填 = () => {
  const a = document.activeElement;
  return a instanceof HTMLElement && (a.isContentEditable || a.matches("textarea, select, [role=combobox], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=file])"));
};
/** 子组件自己开的框、下拉、日期、气泡（页面这层不知道，从页面上看），或人正在就地填：弹出来会把焦点抢走 */
const 挡着 = () => 有弹层() || 在填();

type 现况 = { 项目: string; 配了: readonly string[]; 在: string; 结局: string | null; 完成不了?: string; 还差: readonly string[]; 框开着: boolean; 别的框开着: boolean };

/**
 * 没推：框在「存完等刷新」时没了（别人先推走、项目有了结局、自己关了框），由页面来说，不然存了没推谁也不知道。
 * 去补：框里点「去项目附件」这类离开的，那一项补上就把框再打开。隔了 等补最久、换了项目或进程、那一项已经不用填了（必填配置里去掉），都不弹；
 * 别的框开着、人正在别的格里填，就等关了、离开了再开。钟 = 现在几点，测试可注入
 */
export function useFillAdvance(现: 现况, 做: { 开框: () => void; 关框: () => void; 报: (话: string) => void }, 钟: () => number = Date.now) {
  const [没推, set没推] = useState<{ 在: string; 整句?: string } | null>(null);
  const [等补, set等补] = useState<{ 项目: string; 在: string; 项: string; 起: number; 配着: boolean } | null>(null);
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
    let 表: number | undefined;
    const 看 = () => {
      表 = undefined;
      if (挡着()) return;
      set等补(null);
      if (钟() - 等补.起 > 等补最久) return;
      document.querySelector(".proj-done-btn")?.scrollIntoView({ block: "center", behavior: 滚法() });
      做.开框();
    };
    const 等一拍 = () => { window.clearTimeout(表); 表 = window.setTimeout(看, 一拍); };
    // 页面一直在动时不重新计时，不然永远等不到；失焦才重新计时
    const 盯 = new MutationObserver(() => { if (表 === undefined) 等一拍(); });
    盯.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class", "open", "disabled"] });
    document.addEventListener("focusout", 等一拍);
    等一拍();
    return () => { window.clearTimeout(表); 盯.disconnect(); document.removeEventListener("focusout", 等一拍); };
  }, [等补, 现, 做, 钟]);
  /* eslint-enable react-hooks/set-state-in-effect */
  return { on没推: (在: string, 整句?: string) => set没推({ 在, 整句 }), 去补: (项?: string) => set等补(项 ? { 项目: 现.项目, 在: 现.在, 项, 起: 钟(), 配着: 现.配了.includes(项) } : null) };
}

/**
 * 补填小框打开时焦点落到第一格。第一格是渠道下拉时框是分包载入的，取到前只有置灰占位：
 * 先停在那一格上，框出来了再落进去；中途人点到了别处就不抢
 */
export function 补填首焦点(el: HTMLElement | null) {
  if (!el || el.contains(document.activeElement)) return;
  window.requestAnimationFrame(() => {
    const 能落 = "input:not([disabled]), textarea:not([disabled])";
    const 头格 = el.querySelector<HTMLElement>("[data-required]");
    if (头格 && !头格.querySelector(能落) && 头格.querySelector("input[disabled]")) {
      头格.focus({ preventScroll: true });
      const 看 = new MutationObserver(() => {
        const 框 = 头格.querySelector<HTMLElement>(能落);
        if (!框) return;
        看.disconnect();
        if (document.activeElement === 头格) 框.focus({ preventScroll: true });
      });
      看.observe(头格, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
      return;
    }
    el.querySelector<HTMLElement>("[data-required] input:not([disabled]), [data-required] textarea:not([disabled]), button:not([disabled])")?.focus({ preventScroll: true });
  });
}

/**
 * 人已在客户页时，框里「去客户页补联系方式」链到的就是这一页：点了没反应，框还盖着联系人的保存钮（T-1635）。
 * 换成收框、滚到那位联系人的编辑钮，补完框自己再打开（去补）。带修饰键点（新标签页打开）照旧走链接。
 * 要挂在捕获阶段：Next 的 Link 在自己的 onClick 里就跳了，冒泡到外层再拦已经晚（会切到客户的默认项目，框里填的字也丢）
 */
export function 点的是补联系方式(e: MouseEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target as Element).closest("a[data-contact-fix]")) return false;
  e.preventDefault();
  return true;
}
/** 按编号找那一位。客户页只先露几位：收着就先展开再找；还找不到停在「展开其余」，不拿别人的编辑钮顶替（号码会补错人） */
export function 滚到联系人(id?: string | null) {
  const 那位 = () => [...document.querySelectorAll<HTMLElement>("[data-contact]")].find((x) => !!id && x.dataset.contact === id)?.querySelector<HTMLElement>(".rec-contact-edit") ?? null;
  const 其余 = document.querySelector<HTMLElement>(".rec-contact-rest-btn");
  if (!那位() && 其余?.getAttribute("aria-expanded") === "false") 其余.click();
  // 等框收掉、展开的那几位画出来
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    const 钮 = 那位() ?? 其余;
    钮?.scrollIntoView({ block: "center", behavior: 滚法() });
    钮?.focus({ preventScroll: true });
  }));
}
