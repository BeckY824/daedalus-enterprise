/** 财务页「开票申请」清单（T-1560）：手机一条一块、都在屏内；平板和桌面还是表格；只读的人不出钮。真浏览器画，数据都是编的 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const 假件: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},replace(){},refresh(){}});export const usePathname=()=>'/invoicing';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "import React from 'react';export default ({href,children,prefetch,...p})=><a href={href} {...p}>{children}</a>;export const useLinkStatus=()=>({pending:false});");
  stub(/actions$/, "module.exports=new Proxy({},{get:()=>async()=>({ok:true})});");
  stub(/ViewAsContext$/, "export const useViewAs=()=>window.__看;export const 看别人时收=(C)=>C;");
  b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };
const 长 = "编造的很长很长的名字".repeat(8);
const 底 = { projectId: "p1", 客户: "编造客户", 提示: null, taxNo: null, billingInfo: null, invoiceKind: "普票", taxRate: 1, payerName: null, note: null, createdAt: "2020-01-02T03:04:05.000Z" };
const 行们 = [
  { ...底, id: "a", 项目: 长, title: 长, amount: 60000, currency: "CNY", 申请人: "编造甲" },
  { ...底, id: "b", 项目: "编造项目乙", title: null, amount: 1234.5, currency: "USD", 申请人: "编造乙" },
];

beforeAll(async () => {
  const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import L from '@/packs/finance/ui/invoicing/InvoiceAskList';
  createRoot(document.getElementById('root')).render(<App><L 行={window.__行}/></App>);`;
  bundle = (await build({ stdin: { contents: 入口, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [假件] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (宽: number, 看: object | null = null) => {
  const p = await browser.newPage({ viewport: { width: 宽, height: 844 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://t.test/invoicing");
  await p.addStyleTag({ content: 读全局样式() + readFileSync("src/packs/finance/ui/invoicing/invoicing-page.css", "utf8") });
  await p.evaluate(([行, 看]) => { Object.assign(window, { __行: 行, __看: 看 }); }, [行们, 看] as const);
  await p.addScriptTag({ content: bundle });
  await p.getByTestId("invoice-ask-list").waitFor();
  return p;
};

describe("开票申请清单", () => {
  it("390：一条一块，字和钮都在屏内，不横拖", async () => {
    const p = await 开(390);
    const 卡 = p.locator(".dl-card");
    await 卡.first().waitFor();
    expect(await 卡.count()).toBe(2);
    const 字 = await 卡.first().innerText();
    for (const x of [长, "60,000", "编造甲", "录发票", "退回"]) expect(字).toContain(x);
    const 出界 = await p.locator(".dl-card *").evaluateAll((们) => 们.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5); }).length);
    expect(出界).toBe(0);
    expect(await 卡.nth(1).innerText()).not.toContain("抬头"); // 没有抬头：这行不画
    await p.close();
  });
  it.each([768, 1440])("%i：照旧是表格", async (宽) => {
    const p = await 开(宽);
    await p.locator(".ant-table-tbody [data-row-key='a']").waitFor();
    expect(await p.locator(".dl-card").count()).toBe(0);
    await p.close();
  });
  it("只读的人：没有录发票和退回", async () => {
    const p = await 开(390, { id: "u2", name: "编造丙" });
    await p.locator(".dl-card").first().waitFor();
    expect(await p.getByText("录发票").count()).toBe(0);
    expect(await p.getByText("退回", { exact: true }).count()).toBe(0);
    await p.close();
  });
});
