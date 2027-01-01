import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 回款框和发票卡的新格子（T-1056 界面-11），真浏览器、固定数据：抬头和金额唯一对上自动选申请、作废框写清几单、流水号和付款方；总开关关着不摆 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "fin-ui-11", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)proof-actions$/, `const rec=(n,d)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);return (window.__回&&window.__回[n])||d};
    export const 退回凭证Action=rec('退回',{ok:true}),建发票Action=rec('建',{ok:true,id:'n1'}),改发票Action=rec('改',{ok:true}),作废发票Action=rec('作废',{ok:true}),记手续费Action=async()=>({ok:true}),确认回款Action=rec('确认',{ok:true,变了:true}),撤销回款确认Action=rec('撤销',{ok:true}),删凭证Action=rec('删凭证',{ok:true}),列凭证Action=rec('列',{ok:true,能传:true,附件们:[{id:'f1',name:'回单.pdf',mime:'application/pdf',size:10,删得了:true},{id:'f2',name:'别人传的.png',mime:'image/png',size:10,删得了:false}]});`);
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=async(...a)=>{(window.__calls||=[]).push(['记',...a]);return {ok:true}},删回款=f,手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/me-client$/, `export const useMe=()=>({id:'u1',name:'x'});export const MeProvider=({children})=>children;`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectInvoiceCard} from '@/packs/finance/ui/projects/id/ProjectInvoiceCard';
    import {ProjectPaymentsCard} from '@/packs/finance/ui/projects/id/finance/PaymentsCard';
    const root=createRoot(document.getElementById('root'));
    window.__render=(kind,props)=>root.render(<ConfigProvider locale={zhCN}><App>{kind==='inv'?<ProjectInvoiceCard {...props}/>:<ProjectPaymentsCard {...props}/>}</App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/projects/[id]/proof-card.css"), "utf8");
type W = typeof globalThis & { __calls?: unknown[][]; __回?: Record<string, unknown>; __render: (k: string, p: object) => void };
async function open(width: number, kind: "inv" | "pay", props: object, 路由?: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://proof.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  if (路由) await 路由(page);
  await page.goto("http://proof.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, p]) => (window as unknown as W).__render(k as string, p as object), [kind, props]);
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);

/** 固定时刻 + n 天（不写日历日期字面量，不依赖今天） */
const T0 = 1_900_000_000_000;
const 刻 = (n: number) => new Date(T0 + n * 86_400_000).toISOString();
const 日 = (n: number) => 刻(n).slice(0, 10);
const 我 = { id: "me", 系统管理员: false };
const 票 = (id: string, extra: object = {}) => ({ id, amount: 400, currency: "CNY", invoiceDate: 日(2), 登记人: "测试财务甲", 附件数: 0, 已作废: false, 作废人: null, 作废原因: null, 作废时刻: null, 发票号码: `No${id}`, 含订单数: null, 整张票金额: null, ...extra });
const 发票卡 = (extra: object = {}) => ({
  projectId: "p1", 默认币: "CNY", 录金额: true, 能写: true, 锁话: null, 有有效发票: true, 结算已确认: false, 我,
  发票们: [票("i2", { invoiceDate: 日(9), amount: 50, currency: "USD", 附件数: 2 }), 票("i1"), 票("i3", { 已作废: true, 作废原因: "开错了", 作废人: "测试财务乙", 作废时刻: 刻(10), amount: 999 })],
  合计: [{ 币种: "CNY", 数: 400 }, { 币种: "USD", 数: 50 }], 核对话: "手填 500，请财务核对", ...extra,
});
const 回款们 = [
  { id: "r1", paidAt: 刻(1), currency: "CNY", amount: 500, userId: "u", createdAt: 刻(1) },
  { id: "r2", paidAt: 刻(5), currency: "CNY", amount: 800, userId: "u", createdAt: 刻(5) },
];
const 凭证 = (extra: object = {}) => ({
  各笔: { r1: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 1 }, r2: { 已确认: true, 确认人: "测试财务甲", 确认时刻: 刻(6), 凭证数: 2 } },
  能确认: true, 能撤销: false, 能传: true, 我, ...extra,
});
const 回款卡 = (凭证数据: object | undefined, 能改 = true) => ({ projectId: "p1", 回款们, 能改, 凭证: 凭证数据 });

const 申请 = (id: string, title: string) => ({ id, title, status: "待开", amount: 300, currency: "CNY", invoiceKind: "专票", taxRate: 13 });
const 开票 = { 能退: true, 申请们: [申请("a1", "编造抬头甲"), 申请("a2", "编造抬头乙"), 申请("a3", "编造抬头乙")] };

it("抬头和金额唯一对上自动选申请并带出票种税点；多张让财务选；改了对不上就撤回", async () => {
  const { page, errors } = await open(1280, "inv", { 数据: 发票卡({ 红字: true, 发票们: [], 合计: [], 核对话: null }), 开票 });
  await page.getByTestId("invoice-add").click();
  await page.getByLabel("发票号码").fill("BZ001");
  await page.getByLabel("发票抬头").fill("编造抬头乙");
  await page.getByLabel("发票金额").fill("300");
  await page.getByTestId("invoice-ask-many").waitFor();
  await page.getByLabel("发票抬头").fill("编造抬头甲");
  await page.getByText("编造抬头甲 · ", { exact: false }).waitFor();
  expect(await page.getByLabel("税点").inputValue()).toBe("13");
  await page.getByLabel("发票抬头").fill("对不上");
  await page.getByText("编造抬头甲 · ", { exact: false }).waitFor({ state: "detached" });
  await page.getByLabel("发票抬头").fill("编造抬头甲");
  await page.getByLabel("开票日期").fill(日(0));
  await page.getByLabel("开票日期").press("Enter");
  await page.getByRole("button", { name: /^保\s*存$/ }).click();
  await expect.poll(async () => (await 调用(page)).length).toBe(1);
  expect((await 调用(page))[0][2]).toMatchObject({ askId: "a1", invoiceKind: "专票", taxRate: 13 });
  expect(errors).toEqual([]);
  await page.close();
});

it.each([390, 1280])("%ipx 分给几单的发票：行上写还差多少没分，作废框写清几单；不横滚", async (w) => {
  const { page, errors } = await open(w, "inv", { 数据: 发票卡({ 红字: true, 发票们: [票("i1", { 含订单数: 2, 整张票金额: 1000, 整张单数: 2, 还差: 500, 票种: "专票", 税点: 13 })] }) });
  expect(await page.getByTestId("invoice-unsplit").textContent()).toContain("没分");
  expect(await page.getByTestId("invoice-kind").textContent()).toBe("专票 13%");
  await page.getByTestId("invoice-void").click();
  await page.getByText("这 2 单里的这张一起作废", { exact: false }).waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  await page.close();
});

it.each([390, 1280])("%ipx 回款框：总开关开着才有流水号和付款方，行上一行写出来，重号黄字；不横滚", async (w) => {
  const 带 = [{ ...回款们[0], receiptNo: "LS-1", payerName: "编造付款方名字很长很长很长很长很长很长很长很长很长很长" }];
  const 开 = 凭证({ 能管回款: true, 板块: true, 各笔: { r1: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 0, 重号话: "流水号在「编造订单甲」用过" } } });
  const { page, errors } = await open(w, "pay", { ...回款卡(开), 回款们: 带 });
  await page.getByLabel("回单流水号").waitFor();
  await page.getByLabel("付款方", { exact: true }).waitFor();
  expect(await page.getByTestId("pay-receipt").textContent()).toContain("流水号 LS-1 · 付款方");
  await page.getByText("流水号在「编造订单甲」用过").waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("关着照旧：没有抬头、票种税点、流水号、付款方这几格", async () => {
  const inv = await open(1280, "inv", { 数据: 发票卡({ 发票们: [] }) });
  await inv.page.getByTestId("invoice-add").click();
  for (const x of ["发票抬头", "票种", "税点"]) expect(await inv.page.getByLabel(x).count()).toBe(0);
  const pay = await open(1280, "pay", 回款卡(凭证({ 能管回款: true })));
  await pay.page.getByLabel("回款金额").waitFor();
  for (const x of ["回单流水号", "付款方"]) expect(await pay.page.getByLabel(x, { exact: true }).count()).toBe(0);
  await inv.page.close(); await pay.page.close();
});

it("从财务「录发票」过来（?askId=）：打开表单选好那张申请，地址里的 askId 用掉；刷新不再自动打开", async () => {
  const props = { 数据: 发票卡({ 发票们: [], 合计: [], 核对话: null }), 开票 };
  const 路由 = async (page: Page) => { await page.addInitScript(() => { if (!sessionStorage.getItem("进过")) { sessionStorage.setItem("进过", "1"); history.replaceState(null, "", "/?project=p1&askId=a2#project-x"); } }); };
  const { page, errors } = await open(1280, "inv", props, 路由);
  await page.getByText("编造抬头乙 · ", { exact: false }).first().waitFor();
  await expect.poll(() => page.evaluate(() => location.search + location.hash)).toBe("?project=p1#project-x");
  await page.reload(); await page.addScriptTag({ content: bundle });
  await page.evaluate((p) => (window as unknown as W).__render("inv", p as object), props);
  await page.getByTestId("invoice-add").waitFor();
  await page.waitForTimeout(200);
  expect(await page.getByLabel("发票金额").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

/** 离开这一单再回来：整页重开，同一浏览器的草稿还在 */
const 重开回款 = async (page: Page, 摆: object) => {
  await page.goto("http://proof.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((p) => (window as unknown as W).__render("pay", p as object), 摆);
  await page.getByText("已带回", { exact: false }).waitFor();
};
const 填回款 = async (page: Page) => {
  await page.getByLabel("回款币种").click(); await page.getByLabel("回款币种").fill("USD");
  await page.locator(".ant-select-item-option-active").filter({ hasText: "USD" }).waitFor(); await page.keyboard.press("Enter"); // 等筛完再选，慢机器上会按到默认的人民币
  await page.getByLabel("回款时间").fill(日(3)); await page.getByLabel("回款时间").press("Enter");
  await page.getByText("收原来的", { exact: true }).click();
  await page.getByLabel("回款金额").fill("100"); await page.getByLabel("付款方", { exact: true }).fill("编造付款方");
  await page.waitForTimeout(300);
};
const 带归份 = () => ({ ...回款卡(凭证({ 能管回款: true, 板块: true })), 归份: { 欠原: true, 欠新: true, 默认: null, 归: {}, 可改: [] } });

it("回款草稿整框带回：币种、日期、归哪份和离开前一样", async () => {
  const 摆 = 带归份();
  const { page } = await open(1280, "pay", 摆);
  await 填回款(page);
  await 重开回款(page, 摆);
  await page.getByRole("button", { name: "记一笔" }).click();
  await expect.poll(async () => (await 调用(page)).length).toBe(1);
  expect((await 调用(page))[0][2]).toMatchObject({ amount: 100, currency: "USD", paidAt: 日(3), part: "原来的", payerName: "编造付款方" });
  await page.close();
});

it("回款草稿里的币种已经选不了：留空让人重选，不换成人民币", async () => {
  const 摆 = 回款卡(凭证({ 能管回款: true, 板块: true }));
  const { page } = await open(1280, "pay", 摆);
  await page.getByLabel("回款金额").fill("100"); await page.getByLabel("付款方", { exact: true }).fill("编造付款方");
  await page.waitForTimeout(300);
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) localStorage.setItem(k, localStorage.getItem(k)!.replace('"CNY"', '"XXZ"')); });
  await 重开回款(page, 摆);
  await page.getByText("请选币种").waitFor();
  expect(await page.getByRole("button", { name: "记一笔" }).isDisabled()).toBe(true);
  await page.close();
});

const 识别路由 = (金额们: number[]) => async (p: Page) => {
  let n = 0;
  await p.route("**/api/invoice/ocr*", (r) => { const 数 = 金额们[n++]; return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, 字段: { 发票号码: `N${n}`, 发票代码: null, 金额: 数, 币种: "CNY", 开票日期: 日(0), 购方名: null } }) }); });
};
const 选票 = (page: Page, name: string) => page.getByTestId("invoice-ocr-input").setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1") });
const 识别卡 = () => ({ 数据: 发票卡({ 红字: true, 识别开: true, 发票们: [], 合计: [], 核对话: null }), 开票 });
const 存发票 = async (page: Page) => {
  await page.getByRole("button", { name: /^保\s*存$/ }).click();
  await expect.poll(async () => (await 调用(page)).length).toBe(1);
  return (await 调用(page))[0][2] as Record<string, unknown>;
};

it("识别填格也重新对申请：先填抬头后识别能选上，换一张金额不同的票撤回", async () => {
  const { page } = await open(1280, "inv", 识别卡(), 识别路由([300, 500]));
  await page.getByTestId("invoice-add").click();
  await page.getByLabel("发票抬头").fill("编造抬头甲");
  await 选票(page, "a.pdf");
  await page.getByText("编造抬头甲 · ", { exact: false }).waitFor();
  await 选票(page, "b.pdf");
  await expect.poll(() => page.getByLabel("发票金额").inputValue()).toContain("500");
  const x = await 存发票(page);
  expect(x).toMatchObject({ amount: 500 }); expect(x.askId).toBeUndefined();
  await page.close();
});

it("人手选的申请对不上时不动，旁边写一句", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 红字: true, 发票们: [], 合计: [], 核对话: null }), 开票 });
  await page.getByTestId("invoice-add").click();
  await page.getByLabel("发票号码").fill("BZ001");
  await page.getByLabel("对应开票申请").click();
  await page.getByTitle("编造抬头甲", { exact: false }).click();
  expect(await page.getByTestId("invoice-ask-mismatch").count()).toBe(0);
  await page.getByLabel("发票金额").fill("500");
  await page.getByTestId("invoice-ask-mismatch").waitFor();
  await page.getByLabel("开票日期").fill(日(0)); await page.getByLabel("开票日期").press("Enter");
  expect(await 存发票(page)).toMatchObject({ askId: "a1", amount: 500 });
  await page.close();
});

it.each([false, true])("回款卡：财务已确认那笔没有删除按钮，能撤销确认=%s", async (能撤销) => {
  const { page, errors } = await open(390, "pay", 回款卡(凭证({ 能管回款: true, 板块: true, 能撤销 })));
  await page.getByLabel("回款金额").waitFor();
  const 行 = page.locator(".pd-pay-row");
  expect(await 行.nth(0).getByRole("button", { name: /删\s*除/ }).count()).toBe(1);
  expect(await 行.nth(1).getByRole("button", { name: /删\s*除/ }).count()).toBe(0);
  expect(await page.getByTestId("pay-undo-hint").count()).toBe(能撤销 ? 0 : 1);
  if (!能撤销) expect(await 行.nth(1).getByTestId("pay-undo-hint").innerText()).toBe("记错了，请系统管理员撤销确认");
  expect(errors).toEqual([]);
  await page.close();
});
