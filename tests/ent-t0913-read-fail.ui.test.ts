/**
 * T-0913：读不出来要说出来并给重试（待确认录音、导入冲突）；冲突在第 2 页定完后回到有内容的那页。
 * 真组件 + 真 antd，只桩服务端动作
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 导出名 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 桩值: Record<string, string> = {
  读待确认录音: "async()=>{if(window.__坏)throw new Error('x');return []}",
  冲突列表: "async({跳过,取})=>{if(window.__坏)throw new Error('x');const 全=window.__冲突||[];return {总数:全.length,条目:全.slice(跳过,跳过+取)}}",
  定这些冲突: "async(ids)=>{window.__冲突=window.__冲突.filter((c)=>!ids.includes(c.id));return {定了:ids.length,过时:0,没定:[]}}",
  企业版导入概况: "async()=>({写挡话:null,批次们:[],待定冲突:0,成员们:[],全部成员名:{},合法值们:{},同步:[],快照们:[]})",
};
const 桩: Plugin = { name: "t0913-fail", setup(b) {
  b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "stub-link" }));
  b.onLoad({ filter: /.*/, namespace: "stub-link" }, () => ({ contents: "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}", loader: "jsx", resolveDir: process.cwd() }));
  b.onResolve({ filter: /^next\/navigation$/ }, (a) => ({ path: a.path, namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams();", loader: "js" }));
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return undefined;
    return { contents: 导出名(源).filter((n) => n !== "default").map((n) => `export const ${n}=${桩值[n] ?? "async()=>null"};`).join("\n"), loader: "js" };
  });
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Star from '@/packs/coach/ui/script-library/StarPending';import EntImport from '@/app/(app)/settings/EnterpriseImportTab';
    const 屏={录音:()=><Star 场景们={[]} 视图中={false}/>,冲突:()=><EntImport/>};
    window.__画=(名)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><BusinessProvider value={DEFAULT_BUSINESS}>{屏[名]()}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], loader: { ".css": "empty" }, logLevel: "error" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(名: "录音" | "冲突", 态: { 坏?: boolean; 条?: number }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://t0913f.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://t0913f.test"); await page.addScriptTag({ content: 包 });
  await page.evaluate(([n, 坏, 条]) => {
    const w = window as unknown as { __坏: boolean; __冲突: unknown[]; __画: (n: string) => void };
    w.__坏 = 坏 as boolean;
    w.__冲突 = Array.from({ length: 条 as number }, (_, i) => ({ id: `c${i}`, 实体名: "客户", 名称: `编造${i}`, 外部ID: `x${i}`, 来源: "excel", 记下时间: new Date(1_700_013_600_000).toISOString(), 字段: {} }));
    w.__画(n as string);
  }, [名, !!态.坏, 态.条 ?? 0] as const);
  if (名 === "冲突") await page.getByRole("tab", { name: /冲突/ }).click();
  return page;
}

for (const [名, 空话] of [["录音", "没有待确认的录音"], ["冲突", "没有待定的冲突"]] as const) it(`${名}读不出来：说没读出来、给重试，重试读到了照常`, async () => {
  const page = await 开(名, { 坏: true });
  try {
    await page.getByRole("alert").filter({ hasText: "没读出来，请重试" }).waitFor();
    expect(await page.getByText(空话).count()).toBe(0);
    await page.evaluate(() => { (window as unknown as { __坏: boolean }).__坏 = false; });
    await page.getByRole("button", { name: "重试" }).click();
    await page.getByText(空话).waitFor();
    expect(await page.getByRole("alert").filter({ hasText: "没读出来" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("冲突超过 50 条、第 2 页全部定完：回到第 1 页，不说没有", async () => {
  const page = await 开("冲突", { 条: 52 });
  try {
    await page.getByRole("listitem", { name: "2" }).click();
    await page.getByText("编造51").waitFor();
    await page.locator("thead input[type=checkbox]").check();
    await page.getByRole("button", { name: /保留我们/ }).click();
    await page.getByText("编造0", { exact: false }).first().waitFor();
    expect(await page.getByText("没有待定的冲突").count()).toBe(0);
  } finally { await page.close(); }
});
