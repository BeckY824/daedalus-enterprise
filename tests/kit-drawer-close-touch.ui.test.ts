/** 右侧面板左上「关闭」：手机上盒子至少 44×44，图标和标题位置不因此挪动；电脑上照旧 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import SideDrawer from '@/components/kit/SideDrawer';import {themeConfig} from '@/lib/theme';
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider theme={themeConfig}><App><SideDrawer open title="示例面板" onClose={()=>{}}>内容</SideDrawer></App></ConfigProvider>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 量(宽: number) {
  const { page } = await 开页(browser, 包, {}, 宽);
  try {
    await page.locator(".kit-drawer .ant-drawer-close").waitFor();
    await page.waitForTimeout(500);
    const 取 = () => page.evaluate(() => {
      const r = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { 钮: r(".kit-drawer .ant-drawer-close"), 图: r(".kit-drawer .ant-drawer-close .anticon"), 题: r(".kit-drawer .ant-drawer-title"), 头: r(".kit-drawer .ant-drawer-header") };
    });
    const 现 = await 取();
    if (process.env.NV_SHOT) await page.screenshot({ path: `${process.env.NV_SHOT}/五-关闭-${宽}.png`, clip: { x: 现.头.x, y: 现.头.y, width: 260, height: 现.头.h + 20 } });
    // 同一页把盒子压回原来的 24，比图标和标题的位置
    await page.addStyleTag({ content: ":root:root:root .kit-drawer .ant-drawer-close{width:24px;height:24px;margin:0;margin-inline-end:8px}" });
    return { 现, 原: await 取() };
  } finally { await page.close(); }
}

it("390：关闭盒子 ≥44×44，图标、标题、页头高和原来一样", async () => {
  const { 现, 原 } = await 量(390);
  expect(现.钮.w).toBeGreaterThanOrEqual(44);
  expect(现.钮.h).toBeGreaterThanOrEqual(44);
  expect(现.图).toEqual(原.图);
  expect(现.题.x).toBe(原.题.x);
  expect(现.头.h).toBe(原.头.h);
});

it("1440：关闭盒子还是 24", async () => {
  const { 现 } = await 量(1440);
  expect(现.钮.w).toBe(24);
  expect(现.钮.h).toBe(24);
});
