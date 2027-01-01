/**
 * T-1853 乙五甲：待确认录音页。驳回框空着按钮不能点；确认框里点「附一句」才出格；390 宽不横滚。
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
  读待确认录音: "async()=>[{id:'s1',attachmentId:'a1',录音名:'编造录音',提名人:'编造甲',理由:null,提名于:'1970-01-01T00:00:00Z',客户:'客户甲',默认业务线:'通用',进度:{我能确认:true},能撤销:false,本人提名:false}]",
  驳回录音提名: "async(...a)=>{window.__驳=a;return {ok:true}}",
  确认录音提名: "async(...a)=>{window.__确=a;return {ok:true,已入库:true}}",
};
const 桩: Plugin = { name: "t1853-star", setup(b) {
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
    import Star from '@/packs/coach/ui/script-library/StarPending';
    const 屏={录音:()=><Star 场景们={[]} 视图中={false}/>};
    window.__画=(名)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><BusinessProvider value={DEFAULT_BUSINESS}>{屏[名]()}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], loader: { ".css": "empty" }, logLevel: "error" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开() {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://t1853s.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://t1853s.test"); await page.addScriptTag({ content: 包 });
  await page.evaluate(() => (window as unknown as { __画: (n: string) => void }).__画("录音"));
  return page;
}
const 交了 = (page: Awaited<ReturnType<typeof 开>>, 键: string) => page.evaluate((k) => (window as unknown as Record<string, unknown[]>)[k], 键);
const 不横滚 = (page: Awaited<ReturnType<typeof 开>>) => page.evaluate(() => [...document.querySelectorAll("html, .ant-modal-body")].every((e) => e.scrollWidth <= e.clientWidth));

it("驳回：空着、只敲空格按钮不能点；写了才交", async () => {
  const page = await 开();
  try {
    await page.getByTestId("star-reject").click();
    const 框 = page.getByRole("dialog");
    const 键 = 框.getByRole("button", { name: "驳回", exact: true });
    expect(await 键.isDisabled()).toBe(true);
    const 格 = 框.getByRole("textbox");
    await 格.fill("   ");
    expect(await 键.isDisabled()).toBe(true);
    await 格.fill(" 听不清 ");
    await 键.click();
    await page.waitForFunction(() => "__驳" in window);
    expect(await 交了(page, "__驳")).toEqual(["s1", "听不清"]);
  } finally { await page.close(); }
});

it("确认：点「附一句」才出格，写的随确认一起交；390 宽不横滚", async () => {
  const page = await 开();
  try {
    await page.getByTestId("star-confirm").click();
    const 框 = page.getByRole("dialog");
    expect(await 框.getByLabel("通过时附一句").count()).toBe(0);
    await 框.getByRole("button", { name: "附一句" }).click();
    await 框.getByLabel("通过时附一句").fill("讲得好");
    expect(await 不横滚(page)).toBe(true);
    await 框.getByRole("button", { name: "确认入库" }).click();
    await page.waitForFunction(() => "__确" in window);
    expect((await 交了(page, "__确"))[5]).toBe("讲得好");
  } finally { await page.close(); }
});
