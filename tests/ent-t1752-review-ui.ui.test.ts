/**
 * T-1752 审核界面：交接条里的「等你审核」组、就地驳回、发起人看「等 XX 审核」和驳回理由。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "t1752", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default function d(f){const C=React.lazy(f);return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>}");
  stub(/handover-(review-)?actions$/, `
    const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return (window.__回&&window.__回[名])||{ok:true,客户:0}};
    export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人'),审核通过交接=记('通过'),审核驳回交接=记('驳回');`);
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 审 = (id: string, 加: object = {}) => ({ id, 客户名: `编的客户${id}`, 从谁: "甲", 给谁: "乙", 接手人id: "u9", 线们: [], 理由: "区域调整", 留组: false, 审核人名: null, 驳回理由: null, at: new Date(0).toISOString(), ...加 });
const 线 = (种: string, id: string, 名: string, 原线: string | null = "内贸", 新线 = "外贸") => ({ 种, id, 名, 原线, 新线 });
const 跨 = [线("客户", "c", "编的客户甲"), 线("项目", "p1", "编的项目一", null), 线("项目", "p2", "编的项目二", "内贸", "内贸")];
const 发 = (id: string) => ({
  id, kind: "转让", 从: "甲", 给: "乙", 发起人: "甲", 自己的: true, way: null, reason: "区域调整",
  个数: {}, 确认说明: "", 客户: ["编的客户"], 客户总数: 1, createdAt: new Date(0).toISOString(),
  我能确认: false, 我能撤回: true, 我能改接手人: false, 接手人id: "u1", 状态: "待审核",
});
type 料 = { 发起?: unknown[]; 审核?: { 等我审核?: unknown[]; 我发起的审核中?: unknown[]; 我被驳回的?: unknown[] }; 看别人?: boolean; 回?: object; 宽?: number };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import {切换视图Provider} from '@/components/ViewAsContext';
    window.__画=(m)=>createRoot(document.getElementById('root')).render(<App><切换视图Provider value={!!m.看别人}><HandoverPending 等我确认={[]} 我发起的={m.发起||[]} 审核={{等我审核:[],我发起的审核中:[],我被驳回的:[],...m.审核}} 候选={[]} 我="u1"/></切换视图Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(料: 料): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 料.宽 ?? 1280, height: 800 } }); page.setDefaultTimeout(5000);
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

it("审核人：一条里有客户、从谁到谁、跨线两条线、理由和两个按钮；同一单只出现一次", async () => {
  const { page, errors } = await 开({ 发起: [发("a")], 审核: { 等我审核: [审("a", { 线们: 跨 }), 审("c")] } });
  await 展开(page);
  expect(await 行(page, "a").count()).toBe(1);
  const 文 = await 行(page, "a").innerText();
  for (const s of ["等你审核", "编的客户a", "「甲」→「乙」", "跨线，业务线可以改", "客户：编的客户甲", "项目：编的项目一", "现在 没标 → 转后", "移交理由：区域调整", "通过", "驳回"]) expect(文.replace(/(通|驳)\s(过|回)/g, "$1$2")).toContain(s);
  expect(await 行(page, "a").getByTestId("cu-ho-line").count()).toBe(3);
  expect(await 行(page, "a").getByRole("radio", { checked: true }).allInnerTexts()).toEqual(["外贸", "外贸", "内贸"]);
  expect(await 行(page, "c").innerText()).not.toContain("跨线");
  expect(await page.getByTestId("cu-handover-toggle").innerText()).toContain("(2)");
  expect(errors).toEqual([]); await page.close();
});

it("驳回：就地填理由，空着不能提交，成功后只有这条消失", async () => {
  const { page, errors } = await 开({ 审核: { 等我审核: [审("a"), 审("b")] } });
  await 展开(page);
  await 钮(行(page, "a") as unknown as Page, "驳回").click();
  const 确定 = 钮(page, "确定驳回");
  expect(await 确定.isDisabled()).toBe(true);
  await page.getByLabel("驳回理由").fill("   ");
  expect(await 确定.isDisabled()).toBe(true);
  expect(await page.locator(".ant-modal").count()).toBe(0);
  await page.getByLabel("驳回理由").fill(" 先不转 ");
  await 确定.click();
  await expect.poll(() => 行(page, "a").count()).toBe(0);
  expect(await 行(page, "b").count()).toBe(1);
  expect(await 调(page)).toEqual([["驳回", "a", "先不转", "u9"]]);
  expect(errors).toEqual([]); await page.close();
});

it("通过：接手人接不了时原因写在这一条、单子留着；成了这条消失", async () => {
  const 不行 = await 开({ 审核: { 等我审核: [审("a")] }, 回: { 通过: { ok: false, error: "接手人现在接不了这笔移交" } } });
  await 展开(不行.page);
  await 钮(不行.page, "通过").click();
  await expect.poll(() => 行(不行.page, "a").getByRole("alert").innerText()).toBe("接手人现在接不了这笔移交");
  expect(await 行(不行.page, "a").count()).toBe(1);
  await 不行.page.close();
  const 成 = await 开({ 审核: { 等我审核: [审("a"), 审("b")] } });
  await 展开(成.page);
  await 钮(行(成.page, "a") as unknown as Page, "通过").click();
  await expect.poll(() => 行(成.page, "a").count()).toBe(0);
  expect(await 行(成.page, "b").count()).toBe(1);
  expect(await 调(成.page)).toEqual([["通过", "a", "u9", undefined, ""]]);
  await 成.page.close();
});

const 选 = (p: Page, 谁: string, 值: string) => p.getByRole("radiogroup", { name: `${谁} 转后业务线` }).getByRole("radio", { name: 值 }).click();

it("改过线：通过时接手人和全部的线一起传", async () => {
  const { page, errors } = await 开({ 审核: { 等我审核: [审("a", { 线们: 跨 })] } });
  await 展开(page);
  await 选(page, "项目 编的项目一", "内贸");
  await 钮(page, "通过").click();
  await expect.poll(() => 行(page, "a").count()).toBe(0);
  expect(await 调(page)).toEqual([["通过", "a", "u9", [{ 种: "客户", id: "c", 新线: "外贸" }, { 种: "项目", id: "p1", 新线: "内贸" }, { 种: "项目", id: "p2", 新线: "内贸" }], ""]]);
  expect(errors).toEqual([]); await page.close();
});

it("改了又改回发起人选的：不传改线", async () => {
  const { page } = await 开({ 审核: { 等我审核: [审("a", { 线们: 跨 })] } });
  await 展开(page);
  await 选(page, "客户 编的客户甲", "内贸");
  await 选(page, "客户 编的客户甲", "外贸");
  await 钮(page, "通过").click();
  await expect.poll(() => 行(page, "a").count()).toBe(0);
  expect(await 调(page)).toEqual([["通过", "a", "u9", undefined, ""]]);
  await page.close();
});

it("发起人：待审核写「等 XX 审核」、能撤回；被驳回写理由", async () => {
  const { page, errors } = await 开({ 发起: [发("a")], 审核: { 我发起的审核中: [审("a", { 审核人名: "丙、丁" })], 我被驳回的: [审("r", { 审核人名: "丙", 驳回理由: "这位先别转" })] } });
  await 展开(page);
  expect(await 行(page, "a").count()).toBe(1);
  expect(await 行(page, "a").innerText()).toContain("等 丙、丁 审核");
  expect(await 行(page, "a").innerText()).not.toContain("确认，");
  expect(await 行(page, "a").getByRole("button", { name: "撤回申请" }).count()).toBe(1);
  const 驳 = await 行(page, "r").innerText();
  for (const s of ["申请已驳回", "编的客户r", "驳回理由：这位先别转", "「丙」"]) expect(驳).toContain(s);
  expect(errors).toEqual([]); await page.close();
});

it("只有审核行、只有驳回行、只有审核中时交接条照样出现，总数算上；都没有就整条不显示", async () => {
  for (const 审核 of [{ 等我审核: [审("a")] }, { 我被驳回的: [审("a")] }, { 我发起的审核中: [审("a", { 审核人名: "丙" })] }]) {
    const { page } = await 开({ 审核 });
    expect(await page.getByTestId("cu-handover-toggle").innerText()).toContain("(1)");
    await 展开(page);
    expect(await 行(page, "a").count()).toBe(1);
    if (!("等我审核" in 审核)) expect(await page.getByText("等你审核").count()).toBe(0);
    await page.close();
  }
  const { page } = await 开({});
  await page.waitForTimeout(300);
  expect(await page.getByTestId("cu-handover").count()).toBe(0);
  await page.close();
});

it("看别人视角：通过、驳回不出现", async () => {
  const { page } = await 开({ 看别人: true, 审核: { 等我审核: [审("a", { 线们: 跨 })] } });
  await 展开(page);
  expect(await 行(page, "a").count()).toBe(1);
  expect(await 行(page, "a").getByRole("button").count()).toBe(0);
  expect(await 行(page, "a").getByRole("radio").count()).toBe(0);
  expect(await 行(page, "a").innerText()).toContain("现在 内贸 → 转后 外贸");
  await page.close();
});

it("390 宽：按钮不出屏、不横滚（含驳回输入框展开）", async () => {
  const 长 = "超长的编造客户名称".repeat(6);
  const { page } = await 开({ 宽: 390, 审核: { 等我审核: [审("a", { 客户名: 长, 线们: [线("客户", "c", 长), 线("项目", "p1", 长)], 理由: 长 })] } });
  await 展开(page);
  const 在屏内 = async (名: string) => { const b = await 钮(page, 名).boundingBox(); expect(b!.x).toBeGreaterThanOrEqual(0); expect(b!.x + b!.width).toBeLessThanOrEqual(390); };
  const 不横滚 = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  await 在屏内("通过"); await 在屏内("驳回"); expect(await 不横滚()).toBe(true);
  // 选择格：每个都在屏内
  const 格 = page.getByTestId("cu-ho-lines").getByRole("radio");
  expect(await 格.count()).toBe(4);
  for (const g of await 格.all()) { const b = (await g.boundingBox())!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(390); expect(b.height).toBeGreaterThanOrEqual(28); }
  await 钮(page, "驳回").click();
  await 在屏内("确定驳回"); await 在屏内("取消"); expect(await 不横滚()).toBe(true);
  await page.close();
});

it("留在项目组：审核行写一句；没勾的不写", async () => {
  const { page } = await 开({ 审核: { 等我审核: [审("a", { 留组: true }), 审("b")] } });
  await 展开(page);
  expect(await 行(page, "a").innerText()).toContain("原负责人会留在项目组");
  expect(await 行(page, "b").innerText()).not.toContain("留在项目组");
  await page.close();
});

it("客户页三处交接条都带上审核读数", () => {
  const 页 = readFileSync("src/app/(app)/customers/page.tsx", "utf8");
  expect(页.match(/<HandoverPending [^>]*审核=\{/g)?.length).toBe(3);
});
