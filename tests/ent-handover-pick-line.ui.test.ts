/**
 * T-0444 ②：「改接手人」下拉只列服务端算好的同线人；点「改接手人」才取（首屏不取）；没人可选时写服务端给的话；取失败不放人进来。
 * 数据编造。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ho-pick", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/handover-actions$/, `const 记=(n)=>async(...a)=>({ok:true,客户:0});export const 确认交接=记(),撤回交接=记(),拒收交接=记(),改接手人=记();`);
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 行 = { id: "h1", kind: "转让", 从: "甲", 给: "乙", 发起人: "甲", 自己的: true, way: null, reason: null, 个数: {}, 确认说明: "", 客户: ["某客户"], 客户总数: 1, 离职说: "", createdAt: "2000-01-01T00:00:00.000Z", 我能确认: false, 我能撤回: true, 我能改接手人: true, 接手人id: "u2", 状态: "待确认", 要理由: false };
const 候选 = [{ id: "u1", name: "甲" }, { id: "u2", name: "乙" }, { id: "u3", name: "丙内贸" }, { id: "u4", name: "丁外贸" }];

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    window.__画=(候选)=>createRoot(document.getElementById('root')).render(<App><HandoverPending 等我确认={[]} 我发起的={[${JSON.stringify(行)}]} 候选={候选} 我="u1"
      取候选={async(id)=>{(window.__取=window.__取||[]).push(id);return window.__回(id);}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(回: string) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/customers");
  await page.evaluate((x) => { (window as unknown as Record<string, unknown>).__回 = new Function("id", x); }, `return ${回};`);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((c) => (window as unknown as { __画: (x: unknown) => void }).__画(c), 候选);
  await page.getByTestId("cu-handover-toggle").click();
  return page;
}
const 取次数 = (page: import("playwright").Page) => page.evaluate(() => ((window as unknown as { __取?: string[] }).__取 ?? []).length);

it("没点「改接手人」前不取；点了才取，下拉只列同线的人（不含当前接手人、自己）", async () => {
  const page = await 开("({ok:true,可选:['u1','u2','u3'],话:null})");
  try {
    await page.getByTestId("cu-ho-row-h1").waitFor();
    expect(await 取次数(page)).toBe(0);
    await page.getByRole("button", { name: "改接手人" }).click();
    await page.locator(".ant-modal .ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().waitFor(); // 慢机器上选项晚画，先等再读
    const 项 = (await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts()).map((x) => x.trim());
    expect(项).toEqual(["丙内贸"]);
    expect(await 取次数(page)).toBe(1);
  } finally { await page.close(); }
});

it("没人可选：下拉空，写服务端给的话；取失败也不放人进来", async () => {
  const a = await 开("({ok:true,可选:[],话:'没有外贸线的可选同事'})");
  try {
    await a.getByRole("button", { name: "改接手人" }).click();
    await a.getByTestId("cu-ho-pick-none").waitFor();
    expect(await a.getByTestId("cu-ho-pick-none").innerText()).toBe("没有外贸线的可选同事");
    await a.locator(".ant-modal .ant-select").click();
    expect(await a.locator(".ant-select-dropdown:visible .ant-select-item-option").count()).toBe(0);
  } finally { await a.close(); }
  const b = await 开("({ok:false,error:'这笔交接已经处理过了，刷新看看'})");
  try {
    await b.getByRole("button", { name: "改接手人" }).click();
    await b.getByTestId("cu-ho-pick-none").waitFor();
    await b.locator(".ant-modal .ant-select").click();
    expect(await b.locator(".ant-select-dropdown:visible .ant-select-item-option").count()).toBe(0);
  } finally { await b.close(); }
});

it("关掉再点一次：前一次晚到的名单不盖掉这一次的", async () => {
  const page = await 开("new Promise((r)=>{(window.__放=window.__放||[]).push(r);})");
  const 放 = (第: number, 可选: string[]) => page.evaluate(([i, x]) => (window as unknown as { __放: ((v: unknown) => void)[] }).__放[i as number]({ ok: true, 可选: x, 话: null }), [第, 可选] as const);
  try {
    await page.getByRole("button", { name: "改接手人" }).click();
    await page.locator(".ant-modal-footer button").first().click(); // 取消
    await page.locator(".ant-modal").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "改接手人" }).click();
    await page.waitForFunction(() => (window as unknown as { __放: unknown[] }).__放.length === 2);
    await 放(1, ["u3"]);
    await 放(0, ["u4"]);
    await page.locator(".ant-modal .ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().waitFor(); // 下拉展开要时间，等选项出来再读
    expect((await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts()).map((x) => x.trim())).toEqual(["丙内贸"]);
  } finally { await page.close(); }
});
