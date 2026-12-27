import type { Page } from "playwright";
/** 详情页各列：白模块离正文白壳的左右、列与列之间、滚动条（槽里左右各留 2～4px）落在哪。页面里跑 */
export const 量列 = (page: Page, 列: string[]) => page.evaluate((列) => {
  const 整 = (n: number) => Math.round(n * 10) / 10;
  const 壳 = document.querySelector<HTMLElement>(".shell > .main")!;
  const s = getComputedStyle(壳), r = 壳.getBoundingClientRect();
  const 列们 = 列.map((q) => {
    const el = document.querySelector<HTMLElement>(q);
    if (!el) return null;
    const 卡 = [...el.querySelectorAll<HTMLElement>(".ant-card, .wmod")].find((c) => c.getBoundingClientRect().width > 0) ?? (el.firstElementChild as HTMLElement);
    const b = 卡.getBoundingClientRect();
    return { q, 左: 整(b.left - r.left), 右: 整(r.right - b.right), x: 整(b.left), 宽: 整(b.width) };
  });
  const 条 = [...壳.querySelectorAll<HTMLElement>("*"), 壳].flatMap((e) => {
    const c = getComputedStyle(e);
    const 槽 = e.offsetWidth - e.clientWidth - parseFloat(c.borderLeftWidth) - parseFloat(c.borderRightWidth);
    if (槽 < 2 || !/auto|scroll/.test(c.overflowY) || !e.getBoundingClientRect().width) return [];
    const q = e.getBoundingClientRect();
    let 裁右 = innerWidth;
    for (let p = e.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") 裁右 = Math.min(裁右, p.getBoundingClientRect().left + p.clientLeft + p.clientWidth);
    return [{ 裁掉: 整(Math.max(0, q.right - 裁右)), 框: e.className.slice(0, 40), 槽, 出条: e.scrollHeight > e.clientHeight + 1, 槽右离壳: 整(r.right - q.right), 槽左: 整(q.right - 槽), 右沿: 整(q.right) }];
  });
  return { 壳内边: [s.paddingLeft, s.paddingRight], 壳外右: 整(innerWidth - r.right), 横滚: document.documentElement.scrollWidth - innerWidth, 列: 列们, 条 };
}, 列);
