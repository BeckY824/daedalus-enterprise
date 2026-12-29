/**
 * T-0929：设了「只看某人」的系统管理员打开「企业版导入」「导入记录」：会写的灰着写原因，看报告、下载照旧能点；没设的不灰。
 * 真浏览器 + 真 antd + 全局样式，只桩掉服务端动作；电脑和 390 各跑一遍
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

const 话 = "你设了「只看某人」，只能看，不能改";
let browser: Browser, 包: string;
const 桩: Plugin = { name: "t0929-import", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/settings';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/import-unfixed-actions$/, "export const 导入没固定名单=async()=>null;");
  stub(/enterprise-import-actions$/, 补全动作桩("src/app/(app)/settings/enterprise-import-actions.ts", "export const 企业版导入概况=async()=>window.__概况;export const 冲突列表=async()=>({总数:0,条目:[]});"));
  stub(/customers\/import-actions$/, 补全动作桩("src/app/(app)/customers/import-actions.ts", "export const 最近批次=async()=>window.__批次;"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import 企业 from '@/app/(app)/settings/EnterpriseImportTab';import 记录 from '@/app/(app)/settings/ImportsTab';
    const 时=new Date(1_700_013_600_000).toISOString();
    window.__render=(哪,挡)=>{
      const 批=(id,状态)=>({id,来源:'excel',类型:'full',状态,总数:3,写到:3,新建:3,更新:0,跳过:0,冲突:0,失败:0,人名:'QA',时间:时,完成时间:时,撤回时间:null,撤回账:null,失败明细:[]});
      window.__概况={写挡话:挡,批次们:[批('b1','preview'),批('b2','done'),批('b3','reverted')],待定冲突:0,成员们:[],全部成员名:{},合法值们:{},
        同步:[{来源:'feishu',名:'飞书',能同步:true,接好了:true,做过首次导入:true,在同步:null,设置:{开:false,频率:'每小时',几点:2,上次:null,切换:null}}],
        快照们:[{id:'s1',来源:'feishu',名:'飞书',条数:3,人名:'QA',时间:时}]};
      window.__批次=[{id:'i1',at:时,userName:'QA',fileName:'QA.xlsx',created:1,updated:0,recordedRows:1,revertedAt:null,能撤:true,...(挡?{撤挡话:挡}:{})}];
      const T=哪==='记录'?记录:企业;
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><T/></BusinessProvider></App></ConfigProvider>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 哪: "企业" | "记录", 挡: string | null) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://t0929.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://t0929.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([a, b]) => (window as unknown as { __render: (a: unknown, b: unknown) => void }).__render(a, b), [哪, 挡] as const);
  return page;
}
/** 那颗按钮（表格在手机上可能只藏不卸，按 DOM 找）：灰没灰、外面写的原因 */
const 看钮 = async (page: Page, 字: string) => {
  const 钮 = page.locator("button").filter({ hasText: new RegExp(`^\\s*${[...字].join("\\s*")}\\s*$`) }).first();
  await 钮.waitFor({ state: "attached" });
  return 钮.evaluate((b: HTMLButtonElement) => [b.disabled, b.closest(".why-off[data-off]")?.getAttribute("aria-description") ?? null]);
};
const 去签 = (page: Page, 字: string) => page.getByRole("tab", { name: 字 }).click();

for (const 宽 of [1280, 390]) for (const 挡 of [话, null]) it(`${宽} 宽、${挡 ? "设了" : "没设"}只看某人：会写的${挡 ? "灰着写原因" : "能点"}，看报告和下载能点`, async () => {
  const page = await 开(宽, "企业", 挡), 期 = [!!挡, 挡];
  try {
    expect(await 看钮(page, "试跑")).toEqual(挡 ? 期 : [true, "先选文件"]);
    await 去签(page, "批次");
    for (const 字 of ["丢掉", "撤回", "恢复"]) expect(await 看钮(page, 字), 字).toEqual(期);
    for (const 字 of ["看报告", "报告"]) expect(await 看钮(page, 字), 字).toEqual([false, null]);
    await 去签(page, "同步与切换");
    for (const 字 of ["立即同步", "从飞书拉全量试跑", "切换（不再从飞书同步）"]) expect(await 看钮(page, 字), 字).toEqual(期);
    expect(await page.getByRole("switch").isDisabled()).toBe(!!挡);
    expect(await page.locator('[data-set-id="enterprise.act.enterpriseimporttab13"]').isDisabled()).toBe(false);
  } finally { await page.close(); }
  const 记 = await 开(宽, "记录", 挡);
  try { expect(await 看钮(记, "撤销")).toEqual(期); } finally { await 记.close(); }
});
