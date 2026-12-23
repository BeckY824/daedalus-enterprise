/**
 * 横滑条「右边还有」（T-0908）：还能往右滑时给这条挂 data-more-right，滑到头、一屏放得下就摘掉；渐隐由样式按它画。
 * 直接当 ref 用：只改这一个属性，不进 React 状态，滑动时不带着整页重画。
 */
export function 右边还有(条: HTMLElement | null) {
  if (!条) return;
  const 量 = () => 条.toggleAttribute("data-more-right", 条.scrollLeft + 条.clientWidth < 条.scrollWidth - 1);
  量();
  条.addEventListener("scroll", 量, { passive: true });
  // 条自己宽窄变了；里面的项换了（切组、搜索）或当前项加粗变宽
  const 看尺寸 = new ResizeObserver(量);
  看尺寸.observe(条);
  const 看内容 = new MutationObserver(量);
  看内容.observe(条, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  let 还在 = true;
  document.fonts?.ready.then(() => { if (还在) 量(); });
  return () => { 还在 = false; 条.removeEventListener("scroll", 量); 看尺寸.disconnect(); 看内容.disconnect(); };
}
