import { 认收款 } from "@/packs/finance/lib/local-ocr/receipt";
import { 北京日 } from "./helpers/beijing-date";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 手填汇率跟着「到账日 + 币种」走（T-1138）：换了就清掉、说一句；真浏览器、固定数据。文本都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "pay-fx-form", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)proof-actions$/, `const f=${空跑};export const 退回凭证Action=f,建发票Action=f,改发票Action=f,作废发票Action=f,记手续费Action=async()=>({ok:true}),确认回款Action=f,撤销回款确认Action=f,删凭证Action=f,列凭证Action=f;`);
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 删回款=f,手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;export const 记回款=async(...a)=>{(window.__calls||=[]).push(a);return a[1].fxRate?{ok:true,id:'p1'}:{ok:false,error:'取不到汇率',缺汇率:true}};`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectPaymentsCard} from '@/packs/finance/ui/projects/id/finance/PaymentsCard';
    const root=createRoot(document.getElementById('root'));
    window.__render=(props)=>root.render(<ConfigProvider locale={zhCN}><App><ProjectPaymentsCard {...props}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/projects/[id]/proof-card.css"), "utf8");
type W = typeof globalThis & { __calls?: unknown[][]; __render: (p: object) => void };
const T0 = 1_900_000_000_000;
const 日 = (n: number) => 北京日(T0 + n * 86_400_000);
const 凭证 = (板块: boolean) => ({ 各笔: {}, 能确认: false, 能撤销: false, 能传: true, 能管回款: true, 我: { id: "me", 系统管理员: false }, ...(板块 ? { 板块: true } : {}), 到账截图: true });
const 图 = { name: "shot.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8]) };

async function open(回: object | object[], 板块 = true, 开 = true) {
  let n = 0; const 回们 = Array.isArray(回) ? 回 : [回];
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const 传了: string[] = [];
  await page.route("http://proof.test/**", r => {
    const u = r.request().url();
    if (u.includes("/api/receipt-ocr")) {
      // 开没开的探测；识别请求按次序回，带「慢」的压着不回
      if (r.request().method() === "GET") return r.fulfill({ status: 开 ? 200 : 404, body: "" });
      const { 慢, ...j } = 回们[Math.min(n++, 回们.length - 1)] as { 慢?: number };
      return new Promise((s) => setTimeout(s, 慢 ?? 0)).then(() => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ...j }) }));
    }
    if (u.includes("/api/proof-attachments")) { 传了.push(u); return r.fulfill({ contentType: "application/json", body: "{}" }); }
    return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
  });
  await page.goto("http://proof.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((p) => (window as unknown as W).__render(p as object), { projectId: "p", 回款们: [], 能改: true, 默认: "USD", 汇率能改: true, 凭证: 凭证(板块) });
  return { page, errors, 传了 };
}
const 选图 = (page: Page) => page.locator('input[type="file"][data-testid="receipt-file"]').setInputFiles(图);
const 金额框 = (page: Page) => page.getByLabel("回款金额");

const 认 = (...行: string[]) => ({ 认到: 认收款(行) });
const 率框 = (p: Page) => p.getByLabel("汇率（1 单位外币折多少人民币）");
const 因框 = (p: Page) => p.getByLabel("手填汇率的原因");
const 记 = (p: Page) => p.getByRole("button", { name: "记一笔" }).click();
const 换币 = async (p: Page) => { await p.locator(".ant-select").first().click(); await p.keyboard.type("欧元"); await p.keyboard.press("Enter"); };
const 换日 = async (p: Page) => { const 框 = p.getByLabel("回款时间"); await 框.click(); await 框.fill(日(-9)); await 框.press("Enter"); };
const 图带币 = async (p: Page) => { await 选图(p); await p.getByTestId("receipt-amount").first().getByRole("button", { name: "用这个" }).click(); await 金额框(p).fill("100"); };

it.each([
  ["换币种", 换币, "币种换了，汇率要重填，再点一次「记一笔」"],
  ["换到账日", 换日, "到账日换了，汇率要重填"],
  ["截图带回别的币种", 图带币, "币种换了，汇率要重填，再点一次「记一笔」"],
] as const)("%s：手填的汇率和原因清掉、框边说一句，不带着旧数提交", async (_, 换, 话) => {
  const { page, errors } = await open(认("转账成功", "金额 € 100.00"));
  await 金额框(page).fill("100");
  await 记(page);
  await 率框(page).fill("7.2");
  await 因框(page).fill("美元水单");
  await 换(page);
  await page.getByText(话).waitFor();
  expect(await page.getByTestId("pay-fx-new").count()).toBe(0);
  await 记(page);
  await page.getByTestId("pay-fx-new").waitFor();
  expect([await 率框(page).inputValue(), await 因框(page).inputValue()]).toEqual(["", ""]);
  const 交 = (await page.evaluate(() => (window as unknown as W).__calls)) ?? [];
  expect(交.map((c) => (c[1] as { fxRate?: number }).fxRate)).toEqual([undefined, undefined]);
  await page.close();
  expect(errors).toEqual([]);
}, 60_000);

it("换成人民币：不说汇率要重填", async () => {
  const { page, errors } = await open({});
  await 金额框(page).fill("100");
  await 记(page);
  await 率框(page).fill("7.2");
  await 因框(page).fill("美元水单");
  await page.locator(".ant-select").first().click();
  await page.keyboard.type("人民币");
  await page.keyboard.press("Enter");
  await page.getByTestId("pay-fx-new").waitFor({ state: "detached" });
  expect(await page.getByText("汇率要重填").count()).toBe(0);
  await page.close();
  expect(errors).toEqual([]);
}, 60_000);
