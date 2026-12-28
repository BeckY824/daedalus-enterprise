/** T-1277：批量转让框「其中 N 位正在离职交接中」——有才写，一位没有不出 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferDialog from '@/app/(app)/customers/TransferDialog';
    const root=createRoot(document.getElementById('root'));
    window.__开=(n)=>{const 取=async()=>{window.__问过=true;return n;};
      root.render(<ConfigProvider locale={zhCN}><App><TransferDialog open onClose={()=>{}} 题='转给' 人们={[{value:'u2',label:'小张'}]} 批量 取离职数={取} 做={async()=>({ok:true})}/></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(n: number) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }); page.setDefaultTimeout(5000);
  await page.route("http://off.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://off.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (Reflect.get(window, "__开") as (x: number) => void)(x), n);
  await page.getByRole("dialog").waitFor();
  await page.waitForFunction(() => Reflect.get(window, "__问过") === true);
  return page;
}

it("2 位在离职交接 → 框里写 2 位", async () => {
  const p = await 开(2);
  try { expect(await p.getByTestId("transfer-offboard").innerText()).toBe("其中 2 位正在离职交接中"); } finally { await p.close(); }
});

it("一位没有 → 不出", async () => {
  const p = await 开(0);
  try { expect(await p.getByRole("dialog").innerText()).not.toContain("离职交接"); } finally { await p.close(); }
});

it("客户列表接上了：页面传动作、列表按选中的编号问", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve("src/app/(app)/customers", f), "utf8");
  expect(读("page.tsx")).toMatch(/取离职交接数=\{企 \? 取离职交接数 : undefined\}/);
  expect(读("CustomersView.tsx")).toMatch(/取离职交接数\(转让框\.ids\)/);
  expect(读("CustomersView.tsx")).toMatch(/取离职数=\{取离职数\}/);
});
