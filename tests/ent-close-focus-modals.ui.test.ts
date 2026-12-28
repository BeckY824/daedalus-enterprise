/**
 * T-1250：录入弹窗（走 useFormGuard 的 <Modal>）关掉后约半秒里人已经点到别处，焦点不抢回开它的那个按钮。
 * 量最常用的 5 个：新建客户、新建沟通、跟进计划、联系人、待办。
 * 量的结果（1280 宽）：弹框收场约 170ms，这段里整层挡着点击，焦点在挡层撤掉的同时就还了，抢不到人后来点的地方，所以没接 close-focus。
 * 哪天 antd 改成收场时能点穿、或晚还焦点，前两组会红：那时在 useFormGuard 里接 lib/close-focus。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "close-focus", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/todo-project-actions$/, "export const 待办项目选项=async()=>({当前:null,可选:[]});");
  b.onResolve({ filter: /actions$/ }, (a) => {
    const 绝对 = a.path.startsWith("@/") ? path.resolve("src", a.path.slice(2)) : path.resolve(a.resolveDir, a.path);
    return { path: 绝对, namespace: "stub", pluginData: 补全动作桩(path.relative(process.cwd(), `${绝对}.ts`), "", "async()=>null") };
  });
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Select} from 'antd';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import CustomerForm from '@/app/(app)/customers/CustomerForm';import FollowUpForm from '@/app/(app)/customers/[id]/FollowUpForm';
    import PlanForm from '@/app/(app)/customers/[id]/PlanForm';import ContactForm from '@/app/(app)/customers/[id]/ContactForm';
    import TaskForm from '@/app/(app)/customers/[id]/TaskForm';
    const 空=()=>{};
    const 框={
      客户:(p)=><CustomerForm {...p} editing={null} users={[]} channels={[]}/>,
      沟通:(p)=><FollowUpForm {...p} onSaved={空} customerId="c1" record={null} contacts={[]} opportunities={[]}/>,
      计划:(p)=><PlanForm {...p} onSaved={空} customerId="c1" record={null}/>,
      联系人:(p)=><ContactForm {...p} onSaved={空} customerId="c1" record={null}/>,
      待办:(p)=><TaskForm {...p} onSaved={空} customerId="c1"/>,
    };
    function 页({名}){const [开,设]=React.useState(false);const F=框[名];
      return <><button id="kai" onClick={()=>设(true)}>开</button><input id="other"/><Select id="sel" style={{width:160}} options={[{value:'甲'},{value:'乙'}]}/><F open={开} onClose={()=>设(false)}/></>}
    window.__画=(名)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}><页 名={名}/></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开后关(名: string, 怎么关: "Esc" | "X") {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }); page.setDefaultTimeout(5000);
  const 错: string[] = []; page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://cf.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://cf.test/x"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((n) => (window as unknown as { __画: (n: string) => void }).__画(n), 名);
  await page.locator("#kai").click();
  await page.locator(".ant-modal").waitFor(); await page.waitForTimeout(500);
  if (怎么关 === "Esc") await page.keyboard.press("Escape");
  else await page.locator(".ant-modal-close").click();
  return { page, 错, 焦点: () => page.evaluate(() => document.activeElement?.id ?? "") };
}

const 名单 = ["客户", "沟通", "计划", "联系人", "待办"];
it.each(名单)("%s：关掉后立刻点别的格打字，字落在新格里", async (名) => {
  const { page, 错, 焦点 } = await 开后关(名, "Esc");
  try {
    await page.locator("#other").click();
    await page.keyboard.type("ab");
    await page.waitForTimeout(800);
    await page.keyboard.type("cd");
    expect([await 焦点(), await page.locator("#other").inputValue()]).toEqual(["other", "abcd"]);
    expect(错).toEqual([]);
  } finally { await page.close(); }
});
it.each(名单)("%s：关掉后立刻点开下拉，下拉不收起", async (名) => {
  const { page, 错 } = await 开后关(名, "X");
  try {
    await page.locator(".ant-select").last().click();
    await page.waitForTimeout(800);
    expect(await page.locator("#sel").getAttribute("aria-expanded")).toBe("true");
    expect(错).toEqual([]);
  } finally { await page.close(); }
});
// 新建客户不在这组：它关的时候整个卸掉（open=false 返回 null），焦点落在页面上，不走 antd 的还焦点
it.each(名单.slice(1))("%s：关掉后什么都没点（Esc / X），焦点回开它的按钮", async (名) => {
  for (const 法 of ["Esc", "X"] as const) {
    const { page, 错, 焦点 } = await 开后关(名, 法);
    try { await expect.poll(焦点).toBe("kai"); expect(错).toEqual([]); } finally { await page.close(); }
  }
});
