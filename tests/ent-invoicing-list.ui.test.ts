/**
 * 财务开票列表页（E-593 一，E-599 三）：列头「项目 / 订单」、一行 + 省略号（长项目名 / 客户名不撑高行）、
 * 1280 和 390 宽页面都不横滚；30 天内能取消的键可点，超 30 天的键灰着并写「超过 30 天，请找系统管理员」。
 * 数据都是编的。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "invoicing-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/actions$/, "export const 勾开票列表=async(id,勾)=>{window.__点=[...(window.__点||[]),[id,勾]];return {ok:true,变了:true}};export const 改开票金额=async(id,值,因)=>{window.__改=[...(window.__改||[]),[id,值,因]];return {ok:true,变了:true}};");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import InvoicingView from '@/app/(app)/invoicing/InvoicingView';
    const 行=[
      {id:'a',客户:'编造客户有限公司'.repeat(8),订单号:'编造项目订单名称很长很长'.repeat(6),可开票金额:123456.5,已手改:false,合同金额:130000,居间费:6000,其他费用:543.5,币种:'CNY',已开票:false,取消不给:null},
      {id:'b',客户:'编造客户乙',订单号:'编造项目乙',可开票金额:1800,已手改:true,合同金额:2000,居间费:100,其他费用:null,币种:'USD',已开票:true,取消不给:null},
      {id:'c',客户:'编造客户丙',订单号:'编造项目丙',可开票金额:null,已手改:false,合同金额:null,居间费:50,其他费用:null,币种:'CNY',已开票:true,取消不给:'超过 30 天，请找系统管理员'},
    ];
    createRoot(document.getElementById('root')).render(<App><InvoicingView 行={行} 总数={3} 页={1} 每页={20} 能勾={true} 条件={{status:'',createdFrom:'',createdTo:''}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://inv.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='padding:0 16px'></div>" }));
  await page.goto("http://inv.test/"); await page.addScriptTag({ content: bundle });
  // 一行 + 省略号的规则在 globals.css（整份要过 tailwind，这里只取 .dl-one-line 那几条）
  const 规则 = fs.readFileSync("src/app/globals.css", "utf8").match(/^\.dl-one-line[^{]*\{[^}]*\}/gm);
  if (!规则?.length) throw new Error("globals.css 里没有 .dl-one-line");
  await page.addStyleTag({ content: 规则.join("\n") });
  await page.locator(".ant-table-row").first().waitFor();
  return { page, errors };
}

for (const 宽 of [1280, 390]) {
  it(`${宽} 宽：列头「项目 / 订单」，页面不横滚，行不被长名字撑高`, async () => {
    const { page, errors } = await 打开(宽);
    expect(await page.locator("thead th").allInnerTexts()).toEqual(expect.arrayContaining(["客户", "项目 / 订单", "可开票金额", "开票状态"]));
    expect(await page.locator("thead").innerText()).not.toContain("订单号");
    expect(await page.locator("thead").innerText()).not.toContain("合同金额");
    const 量 = await page.evaluate(() => ({
      页横滚: document.documentElement.scrollWidth > window.innerWidth,
      行高: [...document.querySelectorAll<HTMLElement>(".ant-table-tbody tr.ant-table-row")].map((e) => Math.round(e.getBoundingClientRect().height)),
    }));
    expect(量.页横滚, JSON.stringify(量)).toBe(false);
    expect(Math.max(...量.行高), JSON.stringify(量)).toBeLessThan(80);
    expect(Math.max(...量.行高) - Math.min(...量.行高), JSON.stringify(量)).toBeLessThan(8);
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("30 天内的取消键可点、超 30 天的灰着并写原因；点标为已开票调一次动作", async () => {
  const { page, errors } = await 打开(1280);
  const 取消 = page.getByRole("button", { name: "取消已开票标记" });
  expect(await 取消.count()).toBe(2);
  expect(await 取消.nth(0).isEnabled()).toBe(true);
  expect(await 取消.nth(1).isDisabled()).toBe(true);
  expect(await 取消.nth(1).getAttribute("title")).toBe("超过 30 天，请找系统管理员");
  await page.getByRole("button", { name: "标为已开票" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __点?: unknown }).__点)).toEqual([["a", true]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("可开票金额列（E-628）：合同金额空整格「—」；手改过标已手改；悬停带合同金额、居间费、其他费用（空为「—」）", async () => {
  const { page, errors } = await 打开(1280);
  const 格 = page.locator(".ant-table-tbody tr.ant-table-row").nth(0).locator("td").nth(2);
  expect(await 格.innerText()).toContain("123,456.5");
  expect(await 格.locator("span[title]").count()).toBe(0);
  await 格.locator(".inv-tip").first().focus();
  await page.keyboard.press("Enter");
  const 气泡 = page.locator("[role=note]").last();
  await 气泡.waitFor();
  expect(await 气泡.innerText()).toContain("合同金额 ¥ 130,000");
  expect(await 气泡.innerText()).toContain("居间费 ¥ 6,000");
  expect(await 气泡.innerText()).toContain("其他费用 ¥ 543.50");
  await page.keyboard.press("Escape");
  const 乙 = page.locator(".ant-table-tbody tr.ant-table-row").nth(1).locator("td").nth(2);
  expect(await 乙.innerText()).toContain("已手改");
  await 乙.locator(".inv-tip").first().click();
  const 气泡乙 = page.locator("[role=note]").last();
  await 气泡乙.waitFor();
  expect(await 气泡乙.innerText()).toContain("其他费用 —");
  expect(await 气泡乙.innerText()).toContain("手改过");
  await page.keyboard.press("Escape");
  expect((await page.locator(".ant-table-tbody tr.ant-table-row").nth(2).locator("td").nth(2).innerText()).trim()).toBe("—");
  expect(errors).toEqual([]);
  await page.close();
});

it("手改可开票金额：只有未开票的行有「改可开票金额」键；原因必填，空着不交；填了交 (订单, 新值, 原因)；新值空 = 恢复公式", async () => {
  const { page, errors } = await 打开(1280);
  expect(await page.getByRole("button", { name: "改可开票金额" }).count()).toBe(1);
  await page.getByRole("button", { name: "改可开票金额" }).click();
  const 框 = page.getByRole("dialog");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  expect(await 框.getByRole("alert").innerText()).toContain("原因");
  expect(await page.evaluate(() => (window as unknown as { __改?: unknown }).__改)).toBeUndefined();
  await 框.getByLabel("新的可开票金额").fill("120000");
  await 框.getByLabel("手改原因").fill("客户口头减免");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __改?: unknown }).__改)).toEqual([["a", 120000, "客户口头减免"]]);
  await page.getByRole("dialog").waitFor({ state: "detached" });
  expect(errors).toEqual([]);
  await page.close();
});
