/**
 * 1220A amtfix ①：设置 › 费用字段卡，保存「可开票金额算法」后「现在的算式」立刻显示新算式（T-0479 实操观察）。
 * 以前保存成功就清掉本地草稿、回头读页面传下来的旧设置，等 router.refresh() 把新数据取回来（约 2.5 秒）才对。
 * 这里把服务端动作换成假的、router.refresh 换成什么都不做（= 新数据还没回来），只看卡自己的显示。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "fee-algo-save", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, a => ({ path: a.path, namespace: "stub", pluginData: "export const useRouter=()=>({push(){},replace(){},prefetch(){},refresh(){window.__刷新=(window.__刷新||0)+1}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams()" }));
  b.onResolve({ filter: /settings\/fee-actions$/ }, a => ({ path: a.path, namespace: "stub", pluginData: "const ok=async()=>({ok:true});export const 算法影响Action=async()=>({ok:true,影响:0,币种不同:0});export const 存算法设置Action=async(x)=>{(window.__存||(window.__存=[])).push(x);return window.__失败?{ok:false,error:'没存成'}:{ok:true}};export const 加费用字段Action=ok;export const 改费用字段Action=ok;export const 停启费用字段Action=ok;export const 排序费用字段Action=ok;export const 停用影响Action=async()=>({ok:true,影响:0,币种不同:0});" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import { App, ConfigProvider } from 'antd'; import zhCN from 'antd/locale/zh_CN';
    import FeeAlgoCard from '@/packs/finance/lib/packs/finance/lib/components/FeeAlgoCard';
    const 造数据 = () => ({ 设置: { 模式: '算法', 居间费: true, 其他费用: true, 勾的字段: [] }, 扣: { 居间费: true, 其他费用: true }, 字段们: [], 角色选项: [], 填角色选项: [] });
    let root; const 画 = (d) => { root = root || createRoot(document.getElementById('root')); root.render(<ConfigProvider locale={zhCN}><App><FeeAlgoCard 数据={d} 能改={true}/></App></ConfigProvider>); };
    window.__画=()=>画(造数据());
    window.__重画=()=>画(造数据()); // 模拟 router.refresh 回来：设置字符串和打开时一样，但是新对象
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/settings");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __画: () => void }).__画());
  await page.getByTestId("fee-set-formula").waitFor();
  return { page, errors };
}

it("保存成功后算式马上是新的（页面传下来的旧设置还没刷新回来），保存钮回灰、「放弃修改」不再退回旧值", async () => {
  const { page, errors } = await 打开();
  const 算式 = page.getByTestId("fee-set-formula");
  expect(await 算式.innerText()).toContain("合同金额 − 居间费 − 其他费用");
  await page.getByRole("checkbox", { name: "居间费" }).uncheck();
  expect(await 算式.innerText()).toContain("可开票金额 = 合同金额 − 其他费用");
  await page.getByTestId("org-fee-algo-save").click();
  await page.getByRole("dialog").getByRole("button", { name: /^保\s?存$/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新 ?? 0)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存?.length)).toBe(1);
  expect(await 算式.innerText()).toContain("可开票金额 = 合同金额 − 其他费用");
  expect(await 算式.innerText()).not.toContain("居间费");
  expect(await page.getByRole("checkbox", { name: "居间费" }).isChecked()).toBe(false);
  expect(await page.getByTestId("org-fee-algo-save").isDisabled()).toBe(true);
  // 保存后再改一项、点「放弃修改」：回到刚存的值，不退回旧值
  await page.getByRole("checkbox", { name: "其他费用" }).uncheck();
  await page.getByRole("button", { name: /放弃修改/ }).click();
  expect(await page.getByRole("checkbox", { name: "其他费用" }).isChecked()).toBe(true);
  expect(await page.getByRole("checkbox", { name: "居间费" }).isChecked()).toBe(false);
  expect(await 算式.innerText()).toContain("可开票金额 = 合同金额 − 其他费用");
  expect(errors).toEqual([]);
  await page.close();
});

async function 点保存(page: Page) {
  await page.getByTestId("org-fee-algo-save").click();
  await page.getByRole("dialog").getByRole("button", { name: /^保\s?存$/ }).click();
}

it("保存失败（返回没成）：不设「刚存」，放弃修改后仍是原值", async () => {
  const { page, errors } = await 打开();
  await page.evaluate(() => { (window as unknown as { __失败?: boolean }).__失败 = true; });
  await page.getByRole("checkbox", { name: "居间费" }).uncheck();
  await 点保存(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存?.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新 ?? 0)).toBe(0);
  await page.keyboard.press("Escape"); // 失败后弹窗还开着，先关掉
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /放弃修改/ }).click();
  expect(await page.getByRole("checkbox", { name: "居间费" }).isChecked()).toBe(true);
  expect(await page.getByTestId("fee-set-formula").innerText()).toContain("合同金额 − 居间费 − 其他费用");
  expect(errors).toEqual([]);
  await page.close();
});

it("A 存后 refresh 回来的设置字符串和打开时相同（B 改回原样）但是新对象：显示服务端值，不再一直显示 A 自己存的", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("checkbox", { name: "居间费" }).uncheck();
  await 点保存(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新 ?? 0)).toBe(1);
  expect(await page.getByRole("checkbox", { name: "居间费" }).isChecked()).toBe(false);
  await page.evaluate(() => (window as unknown as { __重画: () => void }).__重画());
  await expect.poll(() => page.getByRole("checkbox", { name: "居间费" }).isChecked()).toBe(true);
  expect(await page.getByTestId("fee-set-formula").innerText()).toContain("合同金额 − 居间费 − 其他费用");
  expect(errors).toEqual([]);
  await page.close();
});
