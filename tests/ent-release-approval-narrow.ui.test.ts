/**
 * T-0444 ①：放回公海审批页 390 宽不横滚（审批表 + 退回记录表），1280 / 1440 不变；长名称、长理由一行省略号。
 * 真浏览器实量（同 ent-70ui-handover-line 的打包写法），数据编造。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const plugin: Plugin = { name: "rel-apv", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/customers\/pool-actions$/, "export const 批准放回=async()=>({ok:true,批了:1,没成:[]}),驳回放回=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import View from '@/app/(app)/pool/approvals/ReleaseApprovalView';
      const 长=(s,n)=>s.repeat(n);
      const 行们=[1,2,3].map((i)=>({id:'r'+i,userId:'u'+i,申请人:长('申请人甲',i===1?6:1),kind:i===2?'project':'customer',targetId:'t'+i,名称:长('某某超长项目名称',i===1?10:1)+i,代退:i===3,reason:i===1?长('理由很长很长',12):'客户要求',createdAt:'2000-01-02T03:04:05.000Z',day:'2000-01-02'}));
      const 记录=[1,2].map((i)=>({day:'2000-01-0'+i,userId:'u'+i,姓名:长('负责人乙',i===1?8:1),条数:3,客户:2,项目:1}));
      window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><View 行们={行们} 上限={20} 记录={记录}/></App></ConfigProvider>);
      window.__空=(有划转)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><View 划转={有划转?<div>一条划转</div>:null} 行们={[]} 上限={20} 记录={[]}/></App></ConfigProvider>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
  await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
  return { page, errors };
}

for (const w of [1440, 1280, 390]) {
  it(`${w} 宽：页面不横向滚动、表格不出卡片、批准 / 驳回按钮在屏内`, async () => {
    const { page, errors } = await 开(w);
    try {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const 出界 = await page.evaluate(() => [...document.querySelectorAll(".ls-release-approval .ant-card")].map((c) => { const t = c.querySelector("table")!.getBoundingClientRect(); const k = c.getBoundingClientRect(); return t.right > k.right + 1 || t.left < k.left - 1; }));
      expect(出界).toEqual([false, false]);
      const 按钮 = await page.getByRole("button", { name: "批准" }).first().boundingBox();
      expect(按钮!.x + 按钮!.width).toBeLessThanOrEqual(w);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("1280 / 1440 版面不变：审批表列宽比例仍是 110 : 70 : 220 : 140 : 150 : 150（容器宽时按比例撑满，同改前），原因行不出现", async () => {
  for (const w of [1280, 1440]) {
    const { page } = await 开(w);
    try {
      const 宽 = await page.evaluate(() => [...document.querySelectorAll(".ls-release-main thead th")].slice(1).map((e) => Math.round(e.getBoundingClientRect().width)));
      const 比 = [110, 70, 220, 140, 150, 150];
      宽.forEach((x, i) => expect(Math.abs(x / 宽[0] - 比[i] / 比[0])).toBeLessThan(0.03));
      expect(await page.locator(".ls-release-main .ls-release-sub").first().isVisible()).toBe(false);
    } finally { await page.close(); }
  }
});

it("长名称、长理由一行省略号（名称格 / 理由行不换行、超出用省略号）", async () => {
  for (const w of [1280, 390]) {
    const { page } = await 开(w);
    try {
      const 样 = await page.evaluate(() => [...document.querySelectorAll(".ls-release-approval tbody tr.ant-table-row:first-child td, .ls-release-approval tbody tr.ant-table-row:first-child .ls-release-sub")]
        .filter((e) => (e as HTMLElement).offsetParent !== null && e.textContent && e.textContent.length > 20)
        .map((e) => { const s = getComputedStyle(e); const 内 = (e.querySelector(".ant-table-cell-ellipsis") ?? e) as HTMLElement; const i = getComputedStyle(内); return [i.whiteSpace, i.textOverflow, i.overflow]; }));
      expect(样.length).toBeGreaterThan(0);
      for (const [ws, to] of 样) { expect(ws).toBe("nowrap"); expect(to).toBe("ellipsis"); }
    } finally { await page.close(); }
  }
});

it("名称格悬停看得到全名；窄屏第二行先写类型和时间，原因放最后", async () => {
  const { page } = await 开(390);
  try {
    const 格 = page.locator(".ls-release-main tbody tr.ant-table-row").first().locator("td").nth(3);
    const 名 = await 格.locator("span").first().textContent();
    expect(名!.length).toBeGreaterThan(0);
    expect(await 格.getAttribute("title")).toBe(名);
    expect(await 格.locator(".ls-release-sub").innerText()).toMatch(/^(客户|项目) · \d{2}-\d{2} \d{2}:\d{2} · /);
  } finally { await page.close(); }
});

it("T-0965 驳回：本人申请的说仍在申请人名下，上级代退的说仍在原负责人名下", async () => {
  const { page } = await 开(1280);
  try {
    for (const [第几, 框话, 完话] of [
      [0, "线索会留在申请人名下", "已驳回，线索仍在申请人名下，已通知他"],
      [2, "线索会留在原负责人名下", "已驳回，线索仍在原负责人名下，已通知申请人和原负责人"],
    ] as const) {
      await page.locator(".ls-release-main tr.ant-table-row").nth(第几).getByRole("button", { name: /驳\s*回/ }).click();
      const 框 = page.getByRole("dialog");
      await expect.poll(() => 框.innerText()).toContain(框话);
      await 框.getByLabel("驳回理由").fill("再跟跟");
      await 框.getByRole("button", { name: /驳\s*回/ }).click();
      await expect.poll(() => page.locator(".ls-release-approval").innerText()).toContain(完话);
      await 框.waitFor({ state: "hidden" });
    }
  } finally { await page.close(); }
});

it("一条要批的都没有：说清申请可能转给了现在的上级；上面还有划转要批时不说（T-1503）", async () => {
  for (const 有划转 of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
      await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
      await page.evaluate((有) => (window as unknown as Record<string, (x: boolean) => void>).__空(有), 有划转);
      await page.getByText("没有等你审批的退回").waitFor();
      expect(await page.getByText("申请可能已转给 TA 现在的上级，或已经处理过").count()).toBe(有划转 ? 0 : 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    } finally { await page.close(); }
  }
});
