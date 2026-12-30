/**
 * T-0384 离职交接界面：人工指定行只在服务端给了「人工」料（系统管理员 + 找不到人）时出现，没填原因不能提交；
 * 没给料（直属上级、还找得到人）不出现；暂停的接手人在下拉里灰着、点不动、原因看得见，390 宽也看得见。数据全是编的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "leave-manual-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  stub(/customers\/handover-actions$/, "export const 撤回交接=async()=>({ok:true,客户:0}),改接手人=async()=>({ok:true,客户:0});");
  stub(/^\.\/actions$/, `const 记=(名)=>async(...x)=>{(window.__交=window.__交||[]).push([名,...x]);return{ok:true,message:'好了'}};
    export const 交接分线=async()=>({ok:true}),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定'),交接前留别线=async()=>null;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    const 人们=[{id:'a',name:'离职甲',上级:null,交接中:false,客户:[{id:'c1',name:'某某公司',项目数:0}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}];
    const 候选=[{id:'t',name:'接手乙',暂停话:'已设为「暂停」，暂不接收'},{id:'u',name:'接手丙'}];
    window.__go=(有人工)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <HandoverView 人们={人们} 候选={候选} 人工={有人工?{候选:[{id:'t',name:'接手乙',话:'已设为「暂停」，暂不接收'}]}:null} 项目模式={false} 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 有人工: boolean): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as Record<string, (v: boolean) => void>).__go(x), 有人工);
  await expect.poll(() => page.locator(".ant-card").count()).toBe(1);
  return page;
}

it("有人工料（系统管理员 + 找不到人）：出现人工指定行，没填原因 / 没选人不能提交，填齐才能点", async () => {
  const page = await 开(1280, true);
  try {
    const 行 = page.getByTestId("ho-manual-a");
    await expect.poll(() => 行.count()).toBe(1);
    const 钮 = 行.getByRole("button", { name: /人工指定并全部交给/ });
    expect(await 钮.isDisabled()).toBe(true);
    await 行.locator(".ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "接手乙" }).click();
    expect(await 钮.isDisabled()).toBe(true); // 选了人、没写原因
    await 行.locator("input.ant-input").fill("   ");
    expect(await 钮.isDisabled()).toBe(true); // 全是空格
    await 行.locator("input.ant-input").fill("全员暂停期间业务不能断");
    expect(await 钮.isDisabled()).toBe(false);
  } finally { await page.close(); }
});

it("没给人工料（直属上级 / 还找得到人）：页面里没有人工指定行", async () => {
  const page = await 开(1280, false);
  try {
    expect(await page.getByTestId("ho-manual-a").count()).toBe(0);
    expect(await page.getByText("人工指定").count()).toBe(0);
  } finally { await page.close(); }
});

it("页面只对系统管理员且找不到人才给人工料（源码守门：判断在 接手状况of 之前）", () => {
  const 源 = readFileSync(path.resolve("src/app/(app)/projects/handover/page.tsx"), "utf8");
  expect(源).toMatch(/const 人工状 = 系统管理员 && 人们\.length \? await 接手状况of\(/);
  expect(源).toMatch(/人工状 && !人工状\.找得到 && 人工状\.可人工选\.length \? \{ 候选: 人工状\.可人工选 \} : null/);
});

for (const width of [390, 1280]) {
  it(`${width} 宽：暂停的接手人灰着点不动，原因看得见（不被截断、没出屏）`, async () => {
    const page = await 开(width, false);
    try {
      const 卡 = page.locator(".ant-card").first();
      const 全给 = 卡.getByRole("button", { name: /^全部交给/ });
      const 选框 = 全给.locator("xpath=ancestor::*[.//*[contains(concat(' ', normalize-space(@class), ' '), ' ant-select ')]][1]").locator(".ant-select");
      await 选框.click();
      const 灰 = page.locator(".ant-select-dropdown:visible .ant-select-item-option-disabled");
      await expect.poll(() => 灰.count()).toBe(1);
      expect(await 灰.innerText()).toContain("接手乙（已设为「暂停」，暂不接收）");
      const 量 = await 灰.evaluate((el) => {
        const r = el.getBoundingClientRect(); const c = el.querySelector(".ant-select-item-option-content") as HTMLElement;
        return { 出屏: r.right > window.innerWidth + 0.5 || r.left < -0.5, 截断: c.scrollWidth > c.clientWidth + 1 };
      });
      expect(量).toEqual({ 出屏: false, 截断: false });
      await 灰.dispatchEvent("click");
      // 点灰项：选不上，「全部交给」仍灰着（没选到人）
      expect(await 全给.isDisabled()).toBe(true);
      // 没灰的那位照常能选（重新展开一次下拉）
      await page.keyboard.press("Escape");
      await 选框.click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手丙$/ }).click();
      expect(await 全给.isDisabled()).toBe(false);
    } finally { await page.close(); }
  });
}
