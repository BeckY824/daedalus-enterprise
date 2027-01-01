/**
 * T-1777 审核界面甲：单独转项目的单在上级审核条、接手人待确认条里认得出项目；看别人没有写入钮，390 宽和深色不横滚。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "t1777", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default function d(f){const C=React.lazy(f);return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>}");
  stub(/handover-(review-)?actions$/, `
    const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return (window.__回&&window.__回[名])||{ok:true,客户:0}};
    export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人'),审核通过交接=记('通过'),审核驳回交接=记('驳回');`);
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 时刻 = new Date(1_700_000_000_000).toISOString();
const 项审 = (名们: string[] = ["编的项目一", "编的项目二"]) => ({
  id: "a", 客户名: "", 从谁: "甲", 给谁: "乙", 接手人id: "u9", 理由: "区域调整", 留组: false, 审核人名: null, 驳回理由: null, at: 时刻,
  项目们: 名们.map((名, i) => ({ id: `p${i + 1}`, 名, 业务线: "内贸" })),
  线们: 名们.map((名, i) => ({ 种: "项目", id: `p${i + 1}`, 名, 原线: "内贸", 新线: "外贸" })),
});
const 项单 = (id: string, 加: object = {}) => ({
  id, kind: "转让", 从: "甲", 给: "乙", 发起人: "甲", 自己的: true, way: null, reason: "区域调整",
  个数: { 项目: 12 }, 确认说明: "", 客户: [], 客户总数: 0, 项目们: ["编的项目一", "编的项目二"], createdAt: 时刻,
  我能确认: true, 我能撤回: false, 我能改接手人: false, 接手人id: "u1", 状态: "待确认", ...加,
});
type 料 = { 确认?: unknown[]; 发起?: unknown[]; 审核?: { 等我审核?: unknown[] }; 看别人?: boolean; 回?: object; 宽?: number; 深?: boolean };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import {切换视图Provider} from '@/components/ViewAsContext';
    window.__画=(m)=>createRoot(document.getElementById('root')).render(<App><切换视图Provider value={!!m.看别人}><HandoverPending 等我确认={m.确认||[]} 我发起的={m.发起||[]} 审核={{等我审核:[],我发起的审核中:[],我被驳回的:[],...m.审核}} 候选={[]} 我="u1"/></切换视图Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(料: 料): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 料.宽 ?? 1280, height: 800 }, colorScheme: 料.深 ? "dark" : "light" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/customers");
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => { const w = window as unknown as { __回?: object; __画: (x: unknown) => void }; w.__回 = (x as 料).回; w.__画(x); }, 料 as unknown);
  return { page, errors };
}
const 展开 = (p: Page) => p.getByTestId("cu-handover-toggle").click();
const 调 = (p: Page) => p.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 钮 = (p: Page, 名: string) => p.getByRole("button", { name: new RegExp(`^${[...名].join("\\s?")}$`) });
const 行 = (p: Page, id: string) => p.getByTestId(`cu-ho-row-${id}`);

it("上级审核条：写项目名、能改线、能通过", async () => {
  const { page, errors } = await 开({ 审核: { 等我审核: [项审()] } });
  await 展开(page);
  const 文 = await 行(page, "a").innerText();
  expect(文).toContain("项目：编的项目一、编的项目二");
  expect(文).not.toContain("客户：");
  await page.getByRole("radiogroup", { name: "项目 编的项目一 转后业务线" }).getByRole("radio", { name: "内贸" }).click();
  await 钮(page, "通过").click();
  await expect.poll(() => 行(page, "a").count()).toBe(0);
  expect(await 调(page)).toEqual([["通过", "a", "u9", [{ 种: "项目", id: "p1", 新线: "内贸" }, { 种: "项目", id: "p2", 新线: "外贸" }], ""]]);
  expect(errors).toEqual([]); await page.close();
});

it("接手人待确认条：看得到项目名和总数，能接受、能拒绝，没有改接手人", async () => {
  const { page, errors } = await 开({ 确认: [项单("a"), 项单("b")] });
  expect(await page.getByTestId("cu-handover").innerText()).toContain("2 笔项目交接等你确认");
  expect(await page.getByTestId("cu-handover").innerText()).toContain("共涉及 24 个项目");
  await 展开(page);
  const 文 = await 行(page, "a").innerText();
  expect(文).toContain("项目：编的项目一、编的项目二 等 12 个");
  expect(文).toContain("项目还在原负责人名下");
  expect(文).not.toContain("客户");
  expect(await page.getByRole("button", { name: "改接手人" }).count()).toBe(0);
  await 钮(行(page, "a") as unknown as Page, "接受").click();
  await expect.poll(() => 行(page, "a").innerText()).toContain("已接受");
  await 钮(行(page, "b") as unknown as Page, "拒绝").click();
  expect(await page.locator(".ant-modal").innerText()).toContain("项目仍归原负责人");
  await page.getByLabel("拒绝原因").fill("先不接");
  await page.locator(".ant-modal-footer .ant-btn-primary").click();
  await expect.poll(() => 调(page)).toEqual([["确认交接", "a", undefined], ["拒收交接", "b", "先不接"]]);
  expect(errors).toEqual([]); await page.close();
});

it("看别人视角没有写入钮；390 宽、深色都不横滚", async () => {
  const 长 = "超长的编造项目名称".repeat(6);
  const 料 = {
    确认: [项单("c", { 项目们: [长, 长] })],
    发起: [项单("f", { 项目们: [长], 个数: { 项目: 1 }, 我能确认: false, 我能撤回: true })],
    审核: { 等我审核: [项审([长, "编的项目二"])] },
  };
  for (const 看 of [{ 看别人: true, 宽: 390 }, { 看别人: true, 深: true }, { 宽: 390, 深: true }]) {
    const { page, errors } = await 开({ ...料, ...看 });
    await 展开(page);
    for (const id of ["a", "c", "f"]) expect(await 行(page, id).count()).toBe(1);
    const 面板 = page.getByTestId("cu-handover-panel");
    if (看.看别人) {
      expect(await 面板.getByRole("button").count()).toBe(0);
      expect(await 面板.getByRole("radio").count()).toBe(0);
    } else {
      for (const 名 of ["接受", "拒绝", "撤回申请", "通过", "驳回"]) {
        const b = (await 钮(page, 名).boundingBox())!;
        expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(390);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  }
});
