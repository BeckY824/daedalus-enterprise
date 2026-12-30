/** 导入单不计提成（T-1143）：提成卡界面。人和金额都是编的。看不到提成的人不出卡在 ent-import-no-commission.test.ts */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "t1143card", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^@\/components\/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/commission-formula-actions$/, "export const 公式没固定名单=async id=>{(window.__查名单??=[]).push(id);return window.__名单??{ok:true,单:null}};export const 存提成公式=async x=>{(window.__公式??=[]).push(x);return window.__回??{ok:true,变了:true,补固定:1}};export const 读公式试算=async(id,f)=>{(window.__试过??=[]).push([id,f]);return window.__试回??window.__默认试()};");
  stub(/commission-actions$/, "const f=async()=>({ok:true});export const 改按人提成比例=async x=>{(window.__按人??=[]).push(x);return window.__回按人??{ok:true,变了:true}};export const 存项目底价=f,存提成分配=f,更正实际提成=f;");
  stub(/(^|\/)\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const f=async()=>({ok:true});export const 标项目提成已线下结清=f,判项目提成待判定=f;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectCommissionCard} from '@/packs/finance/ui/projects/id/ProjectCommission';
    const root=createRoot(document.getElementById('root'));
    window.__卡=(改)=>root.render(<ConfigProvider locale={zhCN}><App><ProjectCommissionCard projectId='p1' 忙={false} 跑={async()=>true} 订单阶段 t={{币种:'CNY',成交币种:'CNY',成交金额:100000,项目底价:70000,比例:{底价比例:2,溢价比例:30},范围:'不限',单设:null,预估:null,实际:null,
      每人:[],组员:[],分配:{},线下结清:null,待判定:null,结算金额比例:null,结算金额预估:null,结算金额实际:null,...改}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 卡面(改: object) {
  const page = await browser.newPage(); page.setDefaultTimeout(6000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.route("http://f.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://f.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
    await page.evaluate((x) => (window as unknown as { __卡: (v: unknown) => void }).__卡(x), 改);
    await page.locator(".ant-card").waitFor();
    const 字 = await page.locator(".ant-card").innerText();
    expect(errors).toEqual([]);
    return 字;
  } finally { await page.close(); }
}

it("导入单：卡上写明不计提成，不摆预估", async () => {
  const 字 = await 卡面({ 导入不计: true });
  expect(字).toContain("导入单不计");
  expect(字).toContain("导入的单，不计提成");
  expect(字).not.toContain("预估");
});

it("手动进的订单：照旧摆预估", async () => {
  const 字 = await 卡面({});
  expect(字).toContain("预估提成");
  expect(字).not.toContain("导入");
});

it("改出后手动再进、已固定：写已固定", async () => {
  const 字 = await 卡面({ 实际: { 成交金额: 100000, 项目底价: 70000, 项目溢价: 30000, 底价提成: 1400, 溢价提成: 9000, 合计: 10400, 固定于: "x", 比例: { 底价比例: 2, 溢价比例: 30 } } });
  expect(字).toContain("实际提成已固定");
  expect(字).not.toContain("导入");
});

it("导入单待判定：点系统算，框里先写明不计提成", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(6000);
  try {
    await page.route("http://f.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://f.test"); await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as { __卡: (v: unknown) => void }).__卡({ 导入不计: true, 待判定: true, 能判待判定: true }));
    await page.getByRole("button", { name: /系\s*统\s*算/ }).click();
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    const 字 = await 框.innerText();
    expect(字).toContain("导入单不计提成");
    expect(字).not.toContain("固定实际提成");
  } finally { await page.close(); }
});

it("底价记的是别的币种：只看的那一格按底价自己的币种写，不写成成交币种（T-1620）", async () => {
  const 美 = await 卡面({ 项目底价: 900, 底价币: "USD" });
  expect(美).toContain("900");
  expect(美).not.toMatch(/¥\s*900/);
  expect(await 卡面({ 项目底价: 900 })).toMatch(/¥\s*900/);
});
