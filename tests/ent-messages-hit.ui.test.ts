/**
 * 手机顶栏铃铛、「← 返回消息」的可点范围到 44：按 elementFromPoint 在 44×44 热区的四角（内收 2px）、四边中点落指，
 * 落到的必须是它自己；顶栏相邻的钮不抢。挂真的铃铛、公用页头、详情页返回链接和全站样式
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser;
let bundle: string;
const plugin: Plugin = { name: "messages-hit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},replace(){},refresh(){},prefetch(){}});export const usePathname=()=>'/customers/c1';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "import React from 'react';export default React.forwardRef(function L({prefetch,...p},r){return <a ref={r} {...p}/>});export const useLinkStatus=()=>({pending:false});");
  stub(/notice-actions$/, 补全动作桩("src/app/(app)/notice-actions.ts", "export const 读通知动静=async()=>({未读:3,最新:0});"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Badge,Button,Layout} from 'antd';
    import AntdConfig from '@/components/AntdConfig';
    import NoticeBell from '@/components/NoticeBell';
    import BackToList from '@/components/BackToList';
    import {PageHead} from '@/components/ui';
    createRoot(document.getElementById('root')).render(<AntdConfig><App><Layout>
      <Layout.Header className="m-top" style={{display:'flex',alignItems:'center',padding:'0 12px',position:'sticky',top:0,zIndex:10,height:48}}>
        <Button type="text" aria-label="菜单">=</Button><span style={{flex:1}}/>
        <Button type="text" aria-label="搜索">s</Button>
        <NoticeBell 初始未读={3} 手机/>
        <Badge count={2} size="small"><Button type="text" aria-label="跟进计划">d</Button></Badge>
      </Layout.Header>
      <Layout.Content className="app-content" style={{padding:12}}>
        <PageHead 返回={{href:'/messages',名:'消息'}} title="公海"/>
        <div style={{height:40}}/>
        <div className="back-to-list-row"><BackToList/></div>
        <h1>详情</h1>
      </Layout.Content>
    </Layout></App></AntdConfig>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it.each([360, 390])("%i 宽：铃铛、两种返回链接的 44 热区落在自己身上", async (width) => {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.route("http://hit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset=utf-8><meta name=viewport content='width=device-width'><div id=root></div>" }));
  await page.goto("http://hit.test/customers/c1");
  await page.evaluate(() => sessionStorage.setItem("crm:list-return-from", JSON.stringify({})));
  await page.addStyleTag({ content: 读全局样式() + "*,*::before,*::after{animation:none!important;transition:none!important}" });
  await page.addScriptTag({ content: bundle });
  await page.locator(".back-to-list").nth(1).waitFor();
  await page.getByRole("button", { name: "消息，3 条未读" }).waitFor();
  const 报 = await page.evaluate(() => {
    const 问: string[] = [];
    const 名 = (e: Element | null) => e?.closest("button,a")?.getAttribute("aria-label") ?? e?.closest("button,a")?.textContent ?? e?.className ?? "空";
    const 要 = [document.querySelector<HTMLElement>(".m-top button[aria-label^='消息']")!, ...document.querySelectorAll<HTMLElement>(".back-to-list")];
    for (const b of 要) {
      const r = b.getBoundingClientRect();
      const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, x = 20, y = 20;
      for (const [px, py] of [[cx - x, cy - y], [cx + x, cy - y], [cx - x, cy + y], [cx + x, cy + y], [cx, cy - y], [cx, cy + y], [cx - x, cy], [cx + x, cy]]) {
        const 落 = document.elementFromPoint(px, py)?.closest("button,a");
        if (落 !== b) 问.push(`${名(b)} ${Math.round(r.width)}×${Math.round(r.height)}：(${Math.round(px - cx)},${Math.round(py - cy)}) 落在 ${名(document.elementFromPoint(px, py))}`);
      }
    }
    // 相邻的顶栏钮中心仍归自己
    for (const b of document.querySelectorAll<HTMLElement>(".m-top button")) {
      const r = b.getBoundingClientRect();
      if (document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)?.closest("button") !== b) 问.push(`${名(b)} 中心被抢`);
    }
    return 问;
  });
  await context.close();
  expect(报).toEqual([]);
});
