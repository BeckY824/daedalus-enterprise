/** T-1056 合同补充卡：拨「无定金」时断网，开关要收回、要说没保存上。数据都是编的 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const 替身: Record<string, string> = {
  "next/navigation": "export const useRouter=()=>({push(){},refresh(){}});export const usePathname=()=>'/projects';",
  "./contract-extra-actions": "export const 设无定金Action=async()=>{throw new Error('Failed to fetch')};export const 确认订单Action=设无定金Action,退回订单确认Action=设无定金Action,请重传合同Action=设无定金Action;",
};
替身["./price-actions"] = "export const 读请财务填Action=async()=>null,请财务填Action=async()=>null;";
替身["../../actions"] = "export const 编辑项目=async(id,改)=>{(window.交过||=[]).push([id,改]);return {ok:true}};";
替身["@/packs/finance/ui/projects/id/finance/contract-extra-actions"] = 替身["./contract-extra-actions"]!;
替身["@/packs/finance/ui/projects/id/finance/price-actions"] = 替身["./price-actions"]!;
替身["@/app/(app)/projects/actions"] = 替身["../../actions"]!;
替身["@/actions/project-edit-actions"] = 替身["../../actions"]!;
const plugin: Plugin = { name: "stub", setup(b) {
  b.onResolve({ filter: /^(next\/navigation|\.\/contract-extra-actions|\.\/price-actions|\.\.\/\.\.\/actions)$|^(?:@\/actions\/project-edit-actions|@\/app\/\(app\)\/projects\/actions|@\/packs\/finance\/ui\/projects\/id\/finance\/contract-extra-actions|@\/packs\/finance\/ui\/projects\/id\/finance\/price-actions)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: 替身[a.path] }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
    import C from '@/packs/finance/ui/projects/id/finance/ContractExtraCard';
    createRoot(document.getElementById('root')).render(<C projectId="p1" 数据={window.数??{版:'',零合同:{币:'CNY'},无定金:false,能设无定金:true,件们:[],能确认:false,展开:false,能退回:false,能请重传:false,重传版:''}}/>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("断网：开关恢复原样，卡里说没保存上", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://card.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://card.test"); await page.addScriptTag({ content: bundle });
  const 开关 = page.getByRole("switch", { name: "无定金" });
  await 开关.click();
  await expect.poll(() => page.getByRole("alert").innerText(), { timeout: 5000 }).toContain("没保存上");
  expect(await 开关.getAttribute("aria-checked")).toBe("false");
  expect(await 开关.getAttribute("class")).not.toContain("ant-switch-loading");
  await page.close();
});

it("合同金额是 0：话下面就能改，交的是合同金额和币种", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://card.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://card.test"); await page.addScriptTag({ content: bundle });
  await expect.poll(() => page.locator("body").innerText()).toContain("合同金额是 0，先改合同金额");
  await page.getByRole("textbox", { name: "改合同金额" }).or(page.getByRole("spinbutton", { name: "改合同金额" })).fill("500");
  await page.getByRole("button", { name: "保存合同金额" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { 交过?: unknown }).交过)).toEqual([["p1", { contractAmount: 500, contractCurrency: "CNY" }]]);
  await page.close();
});

it("财务退回后只留「已退回」一行：没有钮，390 宽长原因换行不出屏", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://card.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://card.test");
  await page.addStyleTag({ path: "src/app/(app)/projects/[id]/contract-card.css" });
  await page.evaluate(() => { Object.assign(window, { 数: { 版: "", 无定金: false, 能设无定金: false, 件们: [], 能确认: false, 展开: false, 能退回: false, 能请重传: false, 重传版: "", 退回原因: "x".repeat(300), 财务看: true } }); });
  await page.addScriptTag({ content: bundle });
  await page.getByText(/^已退回：/).waitFor();
  expect(await page.getByText("财务退回订单确认").count()).toBe(0);
  expect(await page.getByRole("button").count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.close();
});
