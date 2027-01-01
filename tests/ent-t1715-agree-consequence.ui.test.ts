/**
 * T-1715 待办列表同意合同变更：确认框写明后果；没后果照旧；取不到、太慢也出框；连点只出一个；390 宽字不出框。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "todo-agree", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const rec = "const rec=(n)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);await new Promise(r=>setTimeout(r,80));return (window.__回&&window.__回[n])||{ok:true}};";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/ViewAsContext$/, "export const 看别人时收=(C)=>C;export const useViewAs=()=>null;");
  stub(/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/(^|\/)ShipRelease$|InvoiceAskList$/, "export default ()=>null;");
  stub(/(^|\/)proof-actions$/, `${rec}export const 记手续费Action=async()=>({ok:true}),确认回款Action=rec('到账'),退回凭证Action=rec('退回'),建发票Action=rec('建票'),改发票Action=rec('改票'),作废发票Action=rec('作废票'),列凭证Action=rec('列证'),删凭证Action=rec('删证');`);
  // 结算块（T-1283 面板里办结算）带进来的项目页动作
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", `${rec}const 存=rec('填结算');export const 填项目结算=async(...a)=>{if(window.__断)throw new Error('net');return 存(...a)};export const 确认项目结算=rec('确认结算');export const 撤销项目结算确认=rec('撤结算');export const 改项目已开票金额=rec('改开票');`));
  stub(/board-fill-action$|\/project-actions$|project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `${rec}export const 编辑项目=rec('编辑'),改项目画像Action=rec('画像'),勾项目交付=rec('交付'),补填项目底价=rec('补底价');`);
  stub(/(^|\/)commission-actions$/, `${rec}export const 存项目底价=rec('存底价');`);
  stub(/(^|\/)payment-actions$/, `${rec}export const 录赢单日汇率=rec('录汇率'),重取赢单日汇率=rec('取汇率');`);
  stub(/(^|\/)refund-actions$/, `${rec}export const 确认退款=rec('退款'),退回退款Action=rec('退回'),确认取消Action=rec('取消');`);
  stub(/(^|\/)platform-actions$/, `${rec}export const 确认退货Action=rec('退货'),确认平台单取消Action=rec('平台取消');`);
  stub(/(^|\/)contract-change-actions$/, `${rec}export const 审变更Action=rec('合同');`);
  stub(/(^|\/)shipment-actions$/, "export const 批量放行动作=async()=>[];");
  stub(/todo-detail-actions$/, "export const 读待办详情Action=async(类,id)=>{(window.__calls||=[]).push(['详情',类,id]);await new Promise(r=>setTimeout(r,80));const v=window.__详;if(v==='抛')throw new Error('net');if(v==='慢')await new Promise(()=>{});return v||{ok:true}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Todo from '@/packs/finance/ui/invoicing/board/Todo';
    import TodoFocus from '@/packs/finance/ui/invoicing/board/TodoFocus';
    import {原因手写Provider} from '@/components/ReasonWriteGate';
    const root=createRoot(document.getElementById('root'));
    window.__render=(d)=>{const [类,id]=(new URLSearchParams(location.search).get('todo')||'').split(':');
      root.render(<ConfigProvider locale={zhCN}><App><原因手写Provider 门槛={window.__门槛??null}>{id&&<TodoFocus 类={类} id={id} 在/>}<Todo 数据={d}/></原因手写Provider></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + ["todo.css", "drawer.css"].map((f) => fs.readFileSync(path.resolve("src/packs/finance/ui/invoicing/board", f), "utf8")).join("");
const 合同行 = { id: "甲", projectId: "p-甲", 客户: "编造客户", 项目: "编造项目甲", 金额: 2000, 原金额: 10000, 币种: "CNY", 原币种: "CNY", 种类: "改金额", 看到的: "待审", 提人: "测试销售甲", 天: 1, 链: "/x", 能办: true };
const 数据 = { 放行: [], 底价: [], 到账: [], 退款: [], 合同: [合同行], 开票: [], 取消: [], 退货: [], 结算: [], 追款人们: [] };
type W = typeof globalThis & { __calls?: unknown[][]; __详?: unknown; __render: (d: object) => void };
async function open(详: unknown, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://todo.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://todo.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([v, d]) => { (window as unknown as W).__详 = v; (window as unknown as W).__render(d as object); }, [详, 数据] as const);
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);
const 同意钮 = (page: Page) => page.getByTestId("ftd-row").getByRole("button", { name: /^同\s*意$/ });
const 框 = (page: Page) => page.locator(".csq");
const 弹 = async (page: Page) => { await 同意钮(page).click(); await 框(page).locator(".ant-modal-title").waitFor(); return 框(page).locator(".csq-t").allTextContents(); };

it.each([
  ["改后比已开的票少", ["改完以后合同金额比已开的票少 ¥1,000，要把发票作废重开"]],
  ["已收更少、提成已固定各一句", ["改完以后合同金额比已收的少，多收了 ¥1,000，要走退款", "提成已经固定，这次不跟着改"]],
  ["看不到金额的人", ["改完以后有要跟着办的事，请看得到这个项目的人核对"]],
  ["没有后果", []],
])("%s", async (_名, 提示) => {
  const { page, errors } = await open({ ok: true, ...(提示.length ? { 提示 } : {}) });
  expect(await 弹(page)).toEqual(提示);
  await 框(page).getByRole("button", { name: /^同\s*意$/ }).click();
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "合同").length).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
});

it.each([["回错", { ok: false, error: "x" }], ["抛错", "抛"], ["一直不回", "慢"]])("取提示%s：框照样出来", async (_名, 详) => {
  const { page } = await open(详);
  expect(await 弹(page)).toEqual(["没算出来，点开详情看"]);
  await page.close();
});

it("连点只取一次、只出一个框", async () => {
  const { page } = await open({ ok: true });
  await 同意钮(page).evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await 框(page).locator(".ant-modal-title").waitFor();
  expect((await 调用(page)).filter((c) => c[0] === "详情")).toEqual([["详情", "合同", "甲"]]);
  expect(await 框(page).count()).toBe(1);
  await page.close();
});

it("390 宽：字不出框", async () => {
  const { page } = await open({ ok: true, 提示: ["改完以后合同金额比已开的票少 ¥1,234,567,890.00，要把发票作废重开"] }, 390);
  await 弹(page);
  await page.waitForTimeout(400);
  const 出 = await page.evaluate(() => {
    const 盒 = document.querySelector(".csq .ant-modal-container, .csq .ant-modal-content")!.getBoundingClientRect();
    const 字 = document.querySelector(".csq .csq-t")!.getBoundingClientRect();
    return { 左: 盒.left, 右: 盒.right, 字右: 字.right };
  });
  expect(出.左).toBeGreaterThanOrEqual(0);
  expect(出.右).toBeLessThanOrEqual(390);
  expect(出.字右).toBeLessThanOrEqual(出.右);
  await page.close();
});
