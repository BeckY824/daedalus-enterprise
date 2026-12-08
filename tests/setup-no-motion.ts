/**
 * vitest 全局 setup：关掉浏览器类用例里的 CSS 动画 / 过渡（抽屉滑入、antd 弹层等）。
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

type 已包 = { __noMotion?: true };
const g = chromium as typeof chromium & 已包;

if (!g.__noMotion) {
  g.__noMotion = true;
  const 原launch = chromium.launch.bind(chromium);
  chromium.launch = (async (...args: Parameters<typeof chromium.launch>) => {
    const browser: Browser = await 原launch(...args);
    const 原newContext = browser.newContext.bind(browser);
    browser.newContext = (async (opt?: BrowserContextOptions) => {
      const ctx: BrowserContext = await 原newContext(opt);
      await ctx.addInitScript(注入脚本);
      return ctx;
    }) as typeof browser.newContext;
    // newPage 在 Playwright 内部不走公开的 newContext，要自己拆成 context + page，样式才赶在首个文档之前
    browser.newPage = (async (opt?: BrowserContextOptions) => {
      const ctx = await browser.newContext(opt);
      return ctx.newPage();
    }) as typeof browser.newPage;
    return browser;
  }) as typeof chromium.launch;
}
