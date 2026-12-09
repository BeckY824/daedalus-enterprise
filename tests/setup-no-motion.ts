/**
 * vitest 全局 setup：给浏览器类用例提供「关 CSS 动画 / 过渡」的开关，默认不关，要关的用例开页时传 { noMotion: true }。
 * 12-09 改成按需开启：原先对所有界面用例默认关，antd 弹层 / 下拉靠 transitionend / animationend 摘节点，
 * 关成 none 后事件不再触发，弹层离场卡在 ant-zoom-leave、下拉选项一直不稳定，32 个界面用例大片超时；
 * 压成 1ms 也不行（antd 下拉选项仍点不到），所以默认保持真实动效。
 * 原背景：
 * 背景：12-08 有 .ui 用例在抽屉滑入动画中途量位置，CI 偶红。动画时序不是被测对象，统一在测试环境关掉。
 *
 * 做法：包一层 playwright 的 chromium.launch，让返回的 browser 开出的每个 context 都带一段 init script，
 * 文档一创建就塞 `*{transition:none!important;animation:none!important}`。antd 的弹层 / 抽屉动效全靠 CSS，
 * 同样被这条盖掉（rc-motion 等不到 transitionend 时走自带的兜底超时，不会卡死）。
 * 只管 CSS；motion/react 的 JS 动效不在此列（tests/motion-reduced.ui.test.ts 自己要测它）。
 * 约定由 tests/no-motion-setup-guard.test.ts 守：vitest.config.ts 必须挂本文件、本文件必须含这条样式。
 */
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions } from "playwright";

export const 关动画样式 = "*,*::before,*::after{transition:none!important;animation:none!important}";

const 注入脚本 = `(() => {
  const css = ${JSON.stringify(关动画样式)};
  const add = () => { const s = document.createElement("style"); s.setAttribute("data-test-no-motion", ""); s.textContent = css; (document.head || document.documentElement).appendChild(s); };
  if (document.documentElement) add(); else document.addEventListener("DOMContentLoaded", add, { once: true });
})();`;

/** 要关动画的用例（只量位置、不依赖弹层离场的那种）开页时传 { noMotion: true }（本包装会先去掉这个键再交给 playwright）；keepMotion 是旧写法，现在默认就是保留，传了也只是被忽略 */
export type 留动效选项 = BrowserContextOptions & { noMotion?: boolean; keepMotion?: boolean };

type 已包 = { __noMotion?: true };
const g = chromium as typeof chromium & 已包;

if (!g.__noMotion) {
  g.__noMotion = true;
  const 原launch = chromium.launch.bind(chromium);
  chromium.launch = (async (...args: Parameters<typeof chromium.launch>) => {
    const browser: Browser = await 原launch(...args);
    const 原newContext = browser.newContext.bind(browser);
    browser.newContext = (async (opt?: 留动效选项) => {
      const { noMotion, keepMotion: _旧, ...rest } = opt ?? {};
      const ctx: BrowserContext = await 原newContext(rest);
      if (noMotion) await ctx.addInitScript(注入脚本);
      return ctx;
    }) as typeof browser.newContext;
    // newPage 在 Playwright 内部不走公开的 newContext，要自己拆成 context + page，样式才赶在首个文档之前
    browser.newPage = (async (opt?: 留动效选项) => {
      const ctx = await browser.newContext(opt);
      const page = await ctx.newPage();
      // 本包装自己开的 context 没人持有引用，page 关时一起关，免得每个用例漏一个 context
      page.once("close", () => { void ctx.close().catch(() => {}); });
      return page;
    }) as typeof browser.newPage;
    return browser;
  }) as typeof chromium.launch;
}
