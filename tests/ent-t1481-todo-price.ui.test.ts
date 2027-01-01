/**
 * T-1481 待办面板里填参考底价，真浏览器、固定数据：开面板、存、从待办消失、焦点回列表、失败留字、旧值对不上要再点一次、
 * 外币默认币种、填到一半切另一条不丢不串、390 宽行尾两个钮在一行。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "todo-price", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const rec = "const rec=(n)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);await new Promise(r=>setTimeout(r,80));return (window.__回&&window.__回[n])||{ok:true}};";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/ViewAsContext$/, "export const 看别人时收=(C)=>C;export const useViewAs=()=>null;");
  stub(/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/(^|\/)ShipRelease$|InvoiceAskList$/, "export default ()=>null;");
  stub(/(^|\/)price-actions$/, `${rec}export const 存建议价Action=rec('存价'),存比价汇率Action=rec('汇率'),读建议价Action=rec('读价'),请财务填Action=rec('请'),读请财务填Action=rec('读请');`);
  stub(/(^|\/)proof-actions$/, `${rec}export const 记手续费Action=async()=>({ok:true}),确认回款Action=rec('到账'),退回凭证Action=rec('退回'),建发票Action=rec('建票'),改发票Action=rec('改票'),作废发票Action=rec('作废票'),列凭证Action=rec('列证'),删凭证Action=rec('删证');`);
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", `${rec}export const 填项目结算=rec('填结算');export const 确认项目结算=rec('确认结算');export const 撤销项目结算确认=rec('撤结算');export const 改项目已开票金额=rec('改开票');`));
  stub(/board-fill-action$|\/project-actions$|project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `${rec}export const 编辑项目=rec('编辑'),改项目画像Action=rec('画像'),勾项目交付=rec('交付'),补填项目底价=rec('补底价');`);
  stub(/(^|\/)commission-actions$/, `${rec}export const 存项目底价=rec('存底价');`);
  stub(/(^|\/)payment-actions$/, `${rec}export const 录赢单日汇率=rec('录汇率'),重取赢单日汇率=rec('取汇率');`);
  stub(/(^|\/)refund-actions$/, `${rec}export const 确认退款=rec('退款'),退回退款Action=rec('退回'),确认取消Action=rec('取消');`);
  stub(/(^|\/)platform-actions$/, `${rec}export const 确认退货Action=rec('退货'),确认平台单取消Action=rec('平台取消');`);
  stub(/(^|\/)contract-change-actions$/, `${rec}export const 审变更Action=rec('合同');`);
  stub(/(^|\/)shipment-actions$/, "export const 批量放行动作=async()=>[];");
  stub(/todo-detail-actions$/, "export const 读待办详情Action=async(类,id)=>{await new Promise(r=>setTimeout(r,80));return {ok:true,原件叫:'',原件:[],段:[],现:{金额:5000,币种:'CNY'},...((window.__详||{})[id]||{})}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Todo from '@/packs/finance/ui/invoicing/board/Todo';
    const root=createRoot(document.getElementById('root'));
    window.__render=(d)=>root.render(<ConfigProvider locale={zhCN}><App><Todo 数据={d}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 照财务页实际引的样式注入：页面漏引面板里要用的那份，下面的排版断言就红 */
const 页 = path.resolve("src/app/(app)/invoicing/page.tsx");
const 样式 = () => 读全局样式() + [...fs.readFileSync(页, "utf8").matchAll(/import "(\.[^"]+\.css)"/g)].map((m) => fs.readFileSync(path.resolve(path.dirname(页), m[1]), "utf8")).join("");
const 行 = (id: string) => ({ id, projectId: id, 客户: "编造客户", 项目: `编造项目${id}`, 金额: 5000, 币种: "CNY", 提人: "测试销售甲", 天: 1, 链: "/x", 能办: true });
const 数据 = (底价: object[]) => ({ 放行: [], 底价, 到账: [], 退款: [], 合同: [], 开票: [], 取消: [], 退货: [], 结算: [], 追款人们: [] });
const 底价详 = (币: string) => ({ 现: { 金额: 5000, 币种: 币 }, 底价: { 方案: [{ id: "f", name: "编造方案.pdf" }], 页: {
  能看: true, 能填: true, 缺财务: false, 价: null, 成交: { amount: 5000, currency: 币 }, 汇率: {}, 赢单汇率: {}, 提示: null, 办法: "附同意可继续", 记录: [] } } });
type W = typeof globalThis & { __calls?: unknown[][]; __回?: Record<string, unknown>; __详?: object; __刷?: number; __render: (d: object) => void };
async function open(width: number, ids = ["甲", "乙"], 币 = "CNY") {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://todo.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://todo.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([d, v]) => { const w = window as unknown as W; w.__详 = v as object; w.__render(d as object); }, [数据(ids.map(行)), Object.fromEntries(ids.map((i) => [i, 底价详(币)]))]);
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);
const 面板 = (page: Page) => page.locator(".ftd-drawer");
const 价格 = (page: Page) => 面板(page).getByRole("spinbutton", { name: "参考底价", exact: true });
const 谁报 = (page: Page) => 面板(page).getByRole("textbox", { name: "谁报的" });
const 存钮 = (page: Page) => 面板(page).getByRole("button", { name: /^保\s*存$/ });
const 点行 = (page: Page, id: string) => page.getByRole("button", { name: `编造客户 · 编造项目${id}` }).click();
const 关面板 = async (page: Page) => { await 面板(page).locator(".ant-drawer-close").click(); await 面板(page).waitFor({ state: "detached" }); };
const 填 = async (page: Page, 价: string) => { await 价格(page).fill(价); await 谁报(page).fill("测试采购"); };

for (const 宽 of [1280, 390]) {
  it(`${宽} 宽：行尾两个钮一行不出屏；去填开面板，存后关面板、这条消失、焦点回列表`, async () => {
    const { page, errors } = await open(宽);
    const 行尾 = page.locator('[data-testid="ftd-row"][data-id="甲"] .ftd-acts');
    const 去填 = 行尾.getByRole("button", { name: /^去\s*填$/ });
    await 去填.waitFor();
    const a = (await 去填.boundingBox())!, b = (await 行尾.getByRole("link", { name: "打开" }).boundingBox())!;
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(8);
    expect(Math.max(a.x + a.width, b.x + b.width)).toBeLessThanOrEqual(宽);
    await 去填.click();
    await 价格(page).waitFor();
    await 面板(page).getByText("编造客户 · 编造项目甲").waitFor();
    await 面板(page).getByText("5,000 人民币").waitFor();
    expect(await 面板(page).getByRole("link", { name: "打开方案：编造方案.pdf" }).getAttribute("href")).toBe("/api/attachments/f");
    await 填(page, "3000");
    if (宽 > 600) { // 宽屏价和币种并排
      const 价框 = (await 价格(page).boundingBox())!, 币框 = (await 面板(page).locator(".pc-form-row .ant-select").boundingBox())!;
      expect(Math.abs(价框.y + 价框.height / 2 - (币框.y + 币框.height / 2))).toBeLessThan(8);
    }
    // 面板是滑进来的，等它停稳再量；停下来还出屏照样红
    await expect.poll(async () => { const 钮 = (await 存钮(page).boundingBox())!; return 钮.x + 钮.width; }, { timeout: 5000 }).toBeLessThanOrEqual(宽);
    await 存钮(page).click();
    await 面板(page).waitFor({ state: "detached" });
    expect(await 调用(page)).toEqual([["存价", "甲", { price: 3000, currency: "CNY", quotedBy: "测试采购", 看到的: null }]]);
    expect(await page.evaluate(() => (window as unknown as W).__刷)).toBe(1);
    await page.evaluate((d) => (window as unknown as W).__render(d), 数据([行("乙")]));
    await page.locator('[data-testid="ftd-row"][data-id="甲"]').waitFor({ state: "detached" });
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("finance-todo");
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("没存上：面板不关、原因摆出来、填的还在", async () => {
  const { page, errors } = await open(390);
  await page.evaluate(() => { (window as unknown as W).__回 = { 存价: { ok: false, error: "编造的失败原因" } }; });
  await 点行(page, "甲");
  await 填(page, "3000");
  await 存钮(page).click();
  await page.getByText("编造的失败原因").first().waitFor();
  expect(await 价格(page).inputValue()).toMatch(/^3,?000/);
  expect(await 谁报(page).inputValue()).toBe("测试采购");
  expect(await page.evaluate(() => (window as unknown as W).__刷 ?? 0)).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("别人刚填过：提示旧值对不上，钮变「换成我的」，再点带着他的价去盖", async () => {
  const { page, errors } = await open(1280);
  await page.evaluate(() => { (window as unknown as W).__回 = { 存价: { ok: false, error: "刚有人填了 800 人民币，要不要换成你的", 刚填: { price: 800, currency: "CNY", quotedBy: "另一位" } } }; });
  await 点行(page, "甲");
  await 填(page, "3000");
  await 存钮(page).click();
  await page.getByText("刚有人填了 800 人民币，要不要换成你的").first().waitFor();
  const 换 = 面板(page).getByRole("button", { name: "换成我的" });
  await 换.waitFor();
  await page.evaluate(() => { (window as unknown as W).__回 = {}; });
  await 换.click();
  await 面板(page).waitFor({ state: "detached" });
  expect((await 调用(page))[1]).toEqual(["存价", "甲", { price: 3000, currency: "CNY", quotedBy: "测试采购", 看到的: { price: 800, currency: "CNY", quotedBy: "另一位" } }]);
  expect(errors).toEqual([]);
  await page.close();
});

it("外币报价：填价币种默认跟报价", async () => {
  const { page } = await open(1280, ["甲"], "USD");
  await 点行(page, "甲");
  await 填(page, "300");
  await 存钮(page).click();
  await 面板(page).waitFor({ state: "detached" });
  expect((await 调用(page))[0][2]).toMatchObject({ price: 300, currency: "USD" });
  await page.close();
});

it("填到一半切另一条：另一条是空的，切回来还在", async () => {
  const { page, errors } = await open(1280);
  await 点行(page, "甲");
  await 填(page, "3000");
  await 关面板(page);
  await 点行(page, "乙");
  await 面板(page).getByText("编造客户 · 编造项目乙").waitFor();
  await 价格(page).waitFor();
  expect(await 价格(page).inputValue()).toBe("");
  expect(await 谁报(page).inputValue()).toBe("");
  await 关面板(page);
  await 点行(page, "甲");
  await 面板(page).getByText("已带回上次没提交的内容").waitFor();
  expect(await 价格(page).inputValue()).toMatch(/^3,?000/);
  expect(await 谁报(page).inputValue()).toBe("测试采购");
  expect(await 调用(page)).toEqual([]);
  expect(errors).toEqual([]);
  await page.close();
});
