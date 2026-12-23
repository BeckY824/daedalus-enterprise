/**
 * 回车保存和点按钮走同一条路、同一个在存标记（T-0998）：主渠道名弹窗、阻碍原因「添加」。
 * 存着时回车不再发；存成了关框 / 清框并提示；没存成框和字都留着；输入法选字时的回车不算。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
/** 保存桩：记下每次交的字，等测试放行（window.__放(ok)）才回 */
const 桩 = "const 等=x=>new Promise(r=>{(window.__存=window.__存||[]).push(x);window.__放=ok=>r(ok?{ok:true}:{ok:false,error:'已存在'})});";
const plugin: Plugin = { name: "enter-save-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});");
  stub(/^\.\/actions$/, `${桩}export const saveMainChannel=等,toggleMainChannel=等,deleteMainChannel=等;`);
  stub(/projects\/blocker-actions$/, `${桩}export const 新增原因Action=等,改原因名Action=等,改原因状态Action=等,删原因Action=等,合并原因Action=等;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {MainChannelEdit} from '@/app/(app)/channels/MainChannels';
    import BlockerReasons from '@/app/(app)/settings/seg/BlockerReasons';
    function 主(){const [开,set]=useState(true);return 开?<MainChannelEdit 编辑={{name:'',allowSub:true,selfDev:false,category:null}} onClose={()=>set(false)}/>:<div id="关了"/>}
    const 跑=async(f,成了)=>{const r=await f();if(r.ok)window.__提示=成了;return r.ok};
    const root=createRoot(document.getElementById('root'));
    window.__render=(谁)=>root.render(<App>{谁==='主'?<主/>:<BlockerReasons 们={[]} 挡={null} 忙={false} 跑={跑}/>}</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(谁: "主" | "阻") {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __render: (x: string) => void }).__render(x), 谁);
  return page;
}
const 次数 = (page: Page) => page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存?.length ?? 0);
const 放 = (page: Page, ok: boolean) => page.evaluate((x) => (window as unknown as { __放: (x: boolean) => void }).__放(x), ok);
/** 输入法上屏那下：keyCode 229、isComposing 可能已是 false；松键要补上，antd 按住不放的回车只认一次 */
async function 选字回车(框: ReturnType<Page["locator"]>) {
  await 框.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false, bubbles: true });
  await 框.dispatchEvent("keyup", { key: "Enter", bubbles: true });
}

it("主渠道名：存着时再回车、再点按钮都不重发；没存上框和字留着；存成了提示后关框", async () => {
  const page = await open("主");
  try {
    const 框 = page.getByPlaceholder("如：阿里国际站");
    await 框.fill("某渠道");
    await 选字回车(框);
    await 框.press("Enter");
    await page.locator('.save-btn[data-state="存着"]').waitFor();
    await 框.press("Enter");
    await page.locator(".save-btn").click();
    expect(await 次数(page)).toBe(1);
    await 放(page, false);
    await page.getByRole("tooltip").filter({ hasText: "已存在" }).waitFor();
    expect(await 框.inputValue()).toBe("某渠道");
    await 框.press("Enter");
    await page.waitForFunction(() => (window as unknown as { __存: unknown[] }).__存.length === 2);
    await 放(page, true);
    await page.locator('.save-btn[data-state="成了"]').waitFor();
    await 框.press("Enter");
    await page.locator("#关了").waitFor({ state: "attached" });
    expect(await 次数(page)).toBe(2);
  } finally { await page.close(); }
});

it("阻碍原因添加：存着时再回车不重发；没存上字留着；存成了清框并提示", async () => {
  const page = await open("阻");
  try {
    const 框 = page.getByLabel("新阻碍原因");
    await 框.fill("交期冲突");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 框.press("Enter");
    await 框.press("Enter");
    expect(await 次数(page)).toBe(1);
    await 放(page, false);
    await page.waitForTimeout(50);
    expect(await 框.inputValue()).toBe("交期冲突");
    await 框.press("Enter");
    expect(await 次数(page)).toBe(2);
    await 放(page, true);
    await page.waitForFunction(() => (window as unknown as { __提示?: string }).__提示 === "已添加");
    await expect.poll(() => 框.inputValue()).toBe("");
  } finally { await page.close(); }
});
