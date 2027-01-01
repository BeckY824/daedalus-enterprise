/** T-1352：输入法选字那下回车不提交（财务提醒天数会写数据、手机号筛选会刷列表）；选完再按、纯英文照常提交。 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ime-enter", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/s';export const useSearchParams=()=>new URLSearchParams();");
  stub(/finance-gate-actions$/, "const 记=async(...x)=>{(window.__存=window.__存||[]).push(x);return {ok:true}};export const 设首款结清拦法=记,设低价办法动作=记,设提醒天数Action=记;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "js" }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import FinanceGateMode from '@/packs/finance/ui/settings/seg/FinanceGateMode';
    import PhoneFilter from '@/components/PhoneFilter';
    const 根=createRoot(document.getElementById('root'));
    const ctx={能改:true,忙:()=>false,占:()=>{},刷新:()=>{},就地:{success(){},error(){}},
      value:{财务两道拦:{起作用:true,推进开:true,识别开:false,低价:'一律不能低于',拦法:{首款到账:'照旧拦',交付结清:'照旧拦'},天数:{到期:7,验收:7}}}};
    const 画=(c)=>根.render(<App><FinanceGateMode ctx={c} 开着/><PhoneFilter value='' 改={(v)=>{(window.__存=window.__存||[]).push(v)}}/></App>);
    window.__换到期=(n)=>{const 拦=ctx.value.财务两道拦;画({...ctx,value:{财务两道拦:{...拦,天数:{...拦.天数,到期:n}}}})}; // 同页面数据刷出新值
    画(ctx);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open() {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://ime.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ime.test"); await page.addScriptTag({ content: bundle });
  return page;
}
const 次数 = (page: Page) => page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存?.length ?? 0);
/** 输入法上屏那下：keyCode 229、isComposing 可能已是 false；松键要补上，antd 按住不放的回车只认一次 */
async function 选字回车(框: Locator) {
  await 框.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false, bubbles: true });
  await 框.dispatchEvent("keyup", { key: "Enter", bubbles: true });
}

for (const [名, 找, 字] of [
  ["财务提醒天数", (p: Page) => p.getByLabel("到期提前几天提醒"), "9"],
  ["手机号筛选", (p: Page) => p.getByPlaceholder("手机号"), "1390000"],
] as const) {
  it(`${名}：选字回车不提交，选完再按回车提交`, async () => {
    const page = await open();
    try {
      const 框 = 找(page);
      await 框.fill(字);
      await 选字回车(框);
      await page.waitForTimeout(200);
      expect(await 次数(page)).toBe(0);
      await 框.press("Enter");
      await page.waitForFunction(() => (window as unknown as { __存?: unknown[] }).__存?.length === 1);
    } finally { await page.close(); }
  });
}

it("财务提醒天数：存成、刷出新值后不凭空出草稿；再改一次留草稿（T-1897）", async () => {
  const page = await open();
  const 草稿数 = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("财务提醒天数:到期")).length);
  try {
    const 框 = page.getByLabel("到期提前几天提醒");
    await 框.fill("9");
    await 框.press("Enter");
    await expect.poll(次数.bind(null, page)).toBe(1);
    await expect.poll(() => 框.inputValue()).toBe("7"); // 新值还没刷出来
    expect(await 草稿数()).toBe(0);
    await page.evaluate(() => (window as unknown as { __换到期: (n: number) => void }).__换到期(9));
    await expect.poll(() => 框.inputValue()).toBe("9");
    await page.waitForTimeout(100);
    expect(await 草稿数()).toBe(0);
    await 框.fill("12");
    await expect.poll(草稿数).toBe(1);
  } finally { await page.close(); }
});
