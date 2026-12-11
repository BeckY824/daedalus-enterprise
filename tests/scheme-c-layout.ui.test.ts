/**
 * 方案 C 版面（ui-1207，用户 12-07）：390 宽不横向溢出；交接横幅同类只占一行、不平铺客户名；详情页标题下只读说明是胶囊、没有 .ant-alert 默认彩底。
 * 带真的 globals.css；客户名用长串占位（不用真实名）。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "scheme-c-layout", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/handover-actions$/, `
    const 记=()=>async()=>({ok:true,客户:0});
    export const 确认交接=记(),撤回交接=记(),拒收交接=记(),改接手人=记();
  `);
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 长客户 = "Verylongcompanynamewithoutanyspaces-InternationalTradingAndManufacturingHoldingsCorporationLimited";
const 长人名 = "AlexandriaBartholomewConstantinopolous-Montgomery";
const 行 = (id: string) => ({
  id, kind: "转让", 从: 长人名, 给: 长人名, 发起人: 长人名, 自己的: true, way: null, reason: "区域调整",
  个数: {}, 确认说明: "", 客户: [长客户, 长客户, 长客户], 客户总数: 123, createdAt: new Date(0).toISOString(),
  我能确认: false, 我能撤回: true, 我能改接手人: true, 接手人id: "u2", 状态: "待确认",
});

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import { ReadonlyPill } from '@/components/SchemeC';
    window.__画=(发起的)=>createRoot(document.getElementById('root')).render(<App>
      <HandoverPending 等我确认={[]} 我发起的={发起的} 候选={[]} 我="u1"/>
      <div className="rec-head" data-testid="head"><h1>详情标题</h1><div className="rec-head-ro"><ReadonlyPill testid="rec-readonly" info="长说明收进浮层">仅查看 · ${长人名} 负责</ReadonlyPill></div></div>
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

for (const w of [390, 1280]) {
  it(`${w} 宽：交接横幅 4 笔只占一行、不平铺客户名；只读是胶囊、无 .ant-alert 彩底；整页不横向溢出`, async () => {
    const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://sc.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0'><div style='padding:0 12px'><div id='root'></div></div></body>" }));
    await page.goto("http://sc.test/customers");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate((x) => (window as unknown as { __画: (x: unknown) => void }).__画(x), [行("h1"), 行("h2"), 行("h3"), 行("h4")]);
    const 条 = page.getByTestId("cu-handover-bar");
    await 条.waitFor();
    // 同类提示只占 1 条、1 行；顶上没有平铺名单
    expect(await page.locator("[data-testid=cu-handover-bar]").count()).toBe(1);
    const 条高 = (await 条.boundingBox())!.height;
    expect(条高, "横幅高度（一行）").toBeLessThan(60);
    expect(await page.locator("[data-testid=cu-handover]").innerText()).not.toContain(长客户);
    expect(await page.locator("[data-testid=cu-handover]").innerText()).toContain("4");
    // 详情页：只读胶囊在标题之后的元信息行内；整页没有 .ant-alert
    const 胶囊 = page.getByTestId("rec-readonly");
    expect(await 胶囊.locator("xpath=ancestor::div[contains(@class,'rec-head-ro')]").count()).toBe(1);
    expect(await page.locator(".ant-alert").count()).toBe(0);
    const 底色 = await 条.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(["rgb(230, 244, 255)", "rgb(255, 251, 230)", "rgb(255, 242, 240)", "rgb(246, 255, 237)"]).not.toContain(底色);
    // 展开后逐条显示，名单仍折叠在「N 位客户」后面
    await page.getByTestId("cu-handover-toggle").click();
    expect(await page.locator("[data-testid=cu-handover-panel]").innerText()).not.toContain(长客户);
    const 量 = await page.evaluate(() => ({ 页: document.documentElement.scrollWidth <= window.innerWidth, 体: document.body.scrollWidth <= window.innerWidth }));
    expect(量, `${w} 宽整页横滚`).toEqual({ 页: true, 体: true });
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
}
