/**
 * T-0884 三选一卡点「结束项目」后的提示：用服务端回的 成了话（送复核 / 已结束），不一律报「已处理」；没回话的照旧。
 * 列表：验证没走完的那行写「复核中」，不写「还差 0 天」。不涉及日期。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser;
let 包 = "";
const plugin: Plugin = { name: "cold-card", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/components\/NavProgress$/, "export const LinkPending=()=>null;export const useNavProgress=()=>({start(){},done(){}});");
  stub(/components\/DictSelect$/, "export default function D({onChange,options,'aria-label':l}){return <button aria-label={l} onClick={()=>onChange(options[0])}>选原因</button>}");
  stub(/^\.\/cold-choice-actions$/, 补全动作桩("src/app/(app)/projects/cold-choice-actions.ts", "export const 冷项目三选一=async()=>window.__回;"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
      import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
      import ColdChoiceCard from '@/app/(app)/projects/ColdChoiceCard';
      import ColdListView from '@/app/(app)/projects/cold/ColdListView';
      const 卡={天:43,已顺延:0,轮日:'',能继续跟:true,还剩:3,抄总管理:false,能选:true,不能点原因:null,结束后成交天:null};
      const 行={id:'p1',项目:'示例项目',客户id:'c1',客户:'示例客户',负责人id:'u1',负责人:'示例负责人',天:43,节点:'已送复核，等复核结果',已顺延:0,到三选一:false,还差:0,能继续跟:true,抄总管理:false,能选:true,验证中:true};
      const 画=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider><App><BusinessProvider value={DEFAULT_BUSINESS}>{x}</BusinessProvider></App></ConfigProvider>);
      window.__卡=()=>画(<ColdChoiceCard projectId="p1" 卡={卡} 原因选项={{回收:['甲'],无效:['乙']}}/>);
      window.__列=()=>画(<ColdListView 行们={[行]} 总数={1} 当前页={1} 每页={50}/>);` },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(画: "__卡" | "__列", width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test");
  await page.addScriptTag({ content: 包 });
  await page.evaluate((k) => (window as unknown as Record<string, () => void>)[k](), 画);
  return page;
}

describe("三选一卡的提示", () => {
  it.each([
    [{ ok: true, 成了话: "已送市场复核（复核也判无效才结束）" }, "已送市场复核（复核也判无效才结束）"],
    [{ ok: true }, "已处理"],
  ])("回 %j → 提示「%s」", async (回, 话) => {
    const page = await 开("__卡");
    await page.evaluate((x) => { (window as unknown as { __回: unknown }).__回 = x; }, 回);
    await page.getByRole("button", { name: "结束项目" }).click();
    await page.getByLabel("无效原因").click();
    await page.getByRole("button", { name: "确认结束项目" }).click();
    const 条 = page.locator(".ant-message-notice").first();
    await 条.waitFor();
    expect((await 条.textContent())?.trim()).toBe(话);
    await page.close();
  });

  it.each([1280, 390])("列表 %i 宽：验证没走完的行写「复核中」", async (宽) => {
    const page = await 开("__列", 宽);
    await page.getByText("复核中", { exact: true }).first().waitFor();
    expect(await page.locator("body").innerText()).not.toContain("还差 0 天");
    await page.close();
  });
});
