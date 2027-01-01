import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { expect as pw } from "@playwright/test";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 识别超时毫秒 } from "@/packs/finance/ui/projects/id/InvoiceOcr";
/*
  金额第二刀 B2：发票卡、回款每笔的凭证 / 财务确认（真浏览器，固定数据，不依赖今天的日期）。
    发票卡：列每张发票、合计分币种、手填对不上的一句话、作废灰显在最后并能看原因；新增带对参数；只能看的人不摆按钮；
            口径 ①（不录金额）不摆金额格；口径 ③ B（确认后不放财务）只摆一句话、不摆按钮；作废必须选原因
    回款卡：已确认的写确认人和时刻、不能删回款、不能传 / 删凭证、不摆汇率改；确认 / 撤销（必填原因）；
            口径 ② A（负责人能传）有「传凭证」、B（仅财务）没有；只能看的人不摆按钮
    上传：只收图片和 PDF（txt 当场拒、不发请求）；失败说原因并能重试；上传中再选文件不重复发请求
    手机宽 390：不横滚、按钮点击区 ≥ 44
*/
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "proof-b2", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)proof-actions$/, `const rec=(n,d)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);return (window.__回&&window.__回[n])||d};
    export const 退回凭证Action=rec('退回',{ok:true}),建发票Action=rec('建',{ok:true,id:'n1'}),改发票Action=rec('改',{ok:true}),作废发票Action=rec('作废',{ok:true}),记手续费Action=async()=>({ok:true}),确认回款Action=rec('确认',{ok:true,变了:true}),撤销回款确认Action=rec('撤销',{ok:true}),删凭证Action=rec('删凭证',{ok:true}),列凭证Action=rec('列',{ok:true,能传:true,附件们:[{id:'f1',name:'回单.pdf',mime:'application/pdf',size:10,删得了:true},{id:'f2',name:'别人传的.png',mime:'image/png',size:10,删得了:false}]});`);
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f,手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectInvoiceCard} from '@/packs/finance/ui/projects/id/ProjectInvoiceCard';
    import {ProjectPaymentsCard} from '@/packs/finance/ui/projects/id/finance/PaymentsCard';
    import {排进发票录入} from '@/packs/finance/ui/projects/id/invoice-handoff';
    window.__排=排进发票录入;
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
  projectId: "p1", 默认币: "CNY", 录金额: true, 识别开: true, 能写: true, 锁话: null, 有有效发票: true, 结算已确认: false, 我,
  发票们: [票("i2", { invoiceDate: 日(9), amount: 50, currency: "USD", 附件数: 2 }), 票("i1"), 票("i3", { 已作废: true, 作废原因: "开错了", 作废人: "测试财务乙", 作废时刻: 刻(10), amount: 999 })],
  合计: [{ 币种: "CNY", 数: 400 }, { 币种: "USD", 数: 50 }], 核对话: "手填 500，请财务核对", ...extra,
});

const 好图 = (n: string) => ({ name: n, mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
const 号甲 = "24000000000000000001", 号乙 = "24000000000000000002";
const 字段 = (x: object = {}) => ({ 发票号码: null, 发票代码: null, 金额: null, 币种: null, 开票日期: null, 购方名: null, ...x });
const 认 = (f: object, 提示?: string) => ({ ok: true, 来源: "图片识别", 字段: 字段(f), ...(提示 ? { 提示 } : {}) });
const 没认 = { ok: true, 来源: "没认出", 字段: 字段(), 提示: "没能自动识别，请手动填写" };
type R = import("playwright").Route;
/** 把识别接口换成一队可控的回应：每个回应是 (route)=>Promise */
async function 接口(page: Page, 队: ((r: R) => Promise<void>)[]) { await page.route("**/api/invoice/ocr*", (r) => { const f = 队.shift(); return f ? f(r) : r.fulfill({ status: 500, body: "{}" }); }); }
const 回 = (body: object, status = 200) => (r: R) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const 挂起 = () => { let 放: (f: (r: R) => Promise<void>) => void = () => {}; const p = new Promise<(r: R) => Promise<void>>((res) => { 放 = res; }); return { 回应: (r: R) => p.then((f) => f(r)), 放行: (b: object, s = 200) => 放(回(b, s)) }; };
const 开表 = async (page: Page) => { await page.getByTestId("invoice-add").click(); await page.getByTestId("invoice-ocr-input").waitFor({ state: "attached" }); };
const 选 = (page: Page, n = "发票甲.png") => page.getByTestId("invoice-ocr-input").setInputFiles(好图(n));
const 值 = (page: Page, 标: string) => page.getByLabel(标).inputValue();
const 无横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const 数据 = (extra: object = {}) => ({ 数据: 发票卡({ 核对话: null, ...extra }) });
const 渲染 = (page: Page, p: object) => page.evaluate((x) => (window as unknown as W).__render("inv", x), p);

it("1 选文件 → 识别中（可取消、别的格子照样能填）→ 只填空格：财务填的、识别返回前又改的都不覆盖", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 停 = 挂起();
  await 接口(page, [停.回应]);
  await 开表(page);
  await page.getByLabel("发票号码").fill("手填号");
  await 选(page);
  await pw(page.getByTestId("invoice-ocr-pick")).toHaveText(/识别中/);
  await pw(page.getByTestId("invoice-ocr-cancel")).toBeVisible();
  await page.getByLabel("发票金额").fill("99");
  停.放行(认({ 发票号码: 号甲, 金额: 123.45, 币种: "USD", 开票日期: 日(3) }));
  await pw(page.getByTestId("invoice-ocr-msg")).toContainText("认出了 4 样");
  expect(await 值(page, "发票号码")).toBe("手填号");
  expect(await 值(page, "发票金额")).toBe("99");
  expect(await 值(page, "开票日期")).toBe(日(3));
  await pw(page.getByTestId("invoice-ocr-tag")).toHaveCount(2);
  await pw(page.getByTestId("invoice-ocr-field-币")).toContainText("系统认的，请核对");
  // 没有自己保存
  expect((await 调用(page)).filter((c) => c[0] === "建")).toHaveLength(0);
  await page.close();
});

it("1 取消识别：只停识别、不填、文件还在（可点「不用这张」去掉）；点取消后旧结果回来也不填", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 停 = 挂起();
  await 接口(page, [停.回应]);
  await 开表(page); await 选(page);
  await page.getByTestId("invoice-ocr-cancel").click();
  await pw(page.getByTestId("invoice-ocr-file")).toBeVisible();
  停.放行(认({ 发票号码: 号甲 }));
  await page.waitForTimeout(200);
  expect(await 值(page, "发票号码")).toBe("");
  await pw(page.getByTestId("invoice-ocr-msg")).toHaveCount(0);
  await page.getByTestId("invoice-ocr-drop").click();
  await pw(page.getByTestId("invoice-ocr-file")).toHaveCount(0);
  await page.close();
});

it("T-0789 大写小写对不上：金额格空着、提示写清两个数；和「两张票」提示并排；不录金额时不说金额的事", async () => {
  const 话 = "大写是 950.00、小写是 95000.00，请核对后手填";
  const 回话 = () => 回({ ...认({ 发票号码: 号甲, 币种: "CNY" }, "文件里像有两张票，只认了第一张"), 金额提示: 话 });
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回话()]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-amount-note")).toHaveText(话);
  await pw(page.getByTestId("invoice-ocr-note")).toHaveText("文件里像有两张票，只认了第一张");
  expect(await 值(page, "发票金额")).toBe("");
  expect(await 值(page, "发票号码")).toBe(号甲);
  await page.close();
  const { page: 二 } = await open(1280, "inv", 数据({ 录金额: false }));
  await 接口(二, [回话()]);
  await 开表(二); await 选(二);
  await pw(二.getByTestId("invoice-ocr-msg")).toContainText("认出了");
  await pw(二.getByTestId("invoice-ocr-amount-note")).toHaveCount(0);
  await 二.close();
});

it("2 认出几样 / 没认出哪几样 / 完全没认出 / 两张票提示 / 购方名只显示", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 币种: "CNY", 购方名: "编造购方甲" }, "文件里像有两张票，只认了第一张")), 回(没认)]);
  await 开表(page); await 选(page);
  const 话 = page.getByTestId("invoice-ocr-msg");
  await pw(话).toContainText("认出了 2 样：发票号码、币种；没认出：发票金额（价税合计）、开票日期，请手填");
  await pw(page.getByTestId("invoice-ocr-note")).toHaveText("文件里像有两张票，只认了第一张");
  await pw(page.getByTestId("invoice-ocr-buyer")).toContainText("编造购方甲");
  expect(await page.getByTestId("invoice-form").innerText()).not.toContain("buyer");
  await 选(page, "发票乙.png");
  await pw(话).toHaveText("没认出来，请手动填写");
  await pw(page.getByTestId("invoice-ocr-tag")).toHaveCount(0);
  expect(await 值(page, "发票号码")).toBe("");
  await page.close();
});

it("2 财务改过的格子去掉「系统认的」", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10 }))]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-tag")).toHaveCount(2);
  await page.getByLabel("发票号码").fill(号乙);
  await pw(page.getByTestId("invoice-ocr-tag")).toHaveCount(1);
  await pw(page.getByTestId("invoice-ocr-field-号")).toHaveCount(0);
  await page.close();
});

it("3 保存成功后选的文件自动当附件传（只传一次）；取消新增就不传", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 传们: string[] = [];
  await page.route("**/api/proof-attachments**", (r) => { 传们.push(r.request().url()); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "a1", name: "x", mime: "image/png", size: 4 } }) }); });
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) })), 回(认({ 发票号码: 号乙, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page, "发票丙.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "建").length).toBe(1);
  // 服务端刷新回来：多了这张票
  await 渲染(page, 数据({ 发票们: [票("n1", { 发票号码: 号甲 })] }));
  await expect.poll(() => 传们.length).toBe(1);
  expect(传们[0]).toContain("invoiceId=n1");
  expect(decodeURIComponent(传们[0])).toContain("name=发票丙.png");
  await page.waitForTimeout(300);
  expect(传们).toHaveLength(1);
  // 取消新增：不传
  await 渲染(page, 数据());
  await 开表(page); await 选(page, "发票丁.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /^取\s*消$/ }).click();
  await 渲染(page, 数据({ 发票们: [票("n1")] }));
  await page.waitForTimeout(300);
  expect(传们).toHaveLength(1);
  await page.close();
});

it("3 附件没传上：按现有「有 1 张没传上」提示、可重试，不用传两次", async () => {
  const { page } = await open(1280, "inv", 数据());
  let 次 = 0;
  await page.route("**/api/proof-attachments**", (r) => { 次++; return 次 === 1 ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }) : r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "a1", name: "x", mime: "image/png", size: 4 } }) }); });
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(async () => (await 调用(page)).length).toBe(1);
  await pw(page.getByTestId("invoice-attach-pending")).toContainText("附件还没传上");
  await page.getByTestId("invoice-attach-retry").click();
  await expect.poll(() => 次).toBe(2);
  await pw(page.getByTestId("invoice-attach-pending")).toHaveCount(0);
  await page.close();
});

it("4 换一张文件：系统填的、财务没动过的清掉重填，动过的不动；慢的旧结果不盖新的", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) })), 回(认({ 发票号码: 号乙 }))]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-tag")).toHaveCount(3);
  await page.getByLabel("发票金额").fill("77");
  await 选(page, "发票乙.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toContainText("认出了 1 样");
  expect(await 值(page, "发票号码")).toBe(号乙);
  expect(await 值(page, "发票金额")).toBe("77");
  expect(await 值(page, "开票日期")).toBe("");
  await page.close();
  // 慢的旧结果
  const 二 = await open(1280, "inv", 数据());
  const 慢 = 挂起();
  await 接口(二.page, [慢.回应, 回(认({ 发票号码: 号乙 }))]);
  await 开表(二.page); await 选(二.page); await 选(二.page, "发票乙.png");
  await pw(二.page.getByTestId("invoice-ocr-msg")).toContainText("认出了 1 样");
  慢.放行(认({ 发票号码: 号甲, 金额: 5 }));
  await 二.page.waitForTimeout(300);
  expect(await 值(二.page, "发票号码")).toBe(号乙);
  expect(await 值(二.page, "发票金额")).toBe("");
  await 二.page.close();
});

it.each([[403, "没有识别发票的权限"], [413, "太大，没法自动识别"], [415, "只能识别图片"], [429, "识别得太快"]])("5 失败 %i 只提示、不挡手填", async (状态, 话) => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回({ ok: false, error: 状态 === 429 ? "识别得太快了，请稍后再试" : "x" }, 状态)]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-fail")).toContainText(话);
  await page.getByLabel("发票号码").fill(号甲);
  await page.getByLabel("发票金额").fill("5");
  expect(await 值(page, "发票号码")).toBe(号甲);
  await pw(page.getByTestId("invoice-ocr-pick")).toBeEnabled();
  await page.close();
});

it("5 断网只提示；接口 404 入口安静收起、手填照常", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [(r) => r.abort("failed"), (r) => r.fulfill({ status: 404, body: "Not Found" })]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-fail")).toContainText("网络断了");
  await 选(page, "发票乙.png");
  await pw(page.getByTestId("invoice-ocr")).toHaveCount(0);
  await pw(page.getByTestId("invoice-ocr-fail")).toHaveCount(0);
  await page.getByLabel("发票号码").fill(号甲);
  expect(await 值(page, "发票号码")).toBe(号甲);
  await page.close();
});

it("5 没有权限录发票的人看不到入口；改已有发票也不摆", async () => {
  const { page } = await open(1280, "inv", 数据({ 能写: false }));
  await pw(page.getByTestId("invoice-add")).toHaveCount(0);
  await pw(page.getByTestId("invoice-ocr")).toHaveCount(0);
  await page.close();
  const 改 = await open(1280, "inv", 数据({ 发票们: [票("i1", { 发票号码: 号甲 })] }));
  await 改.page.getByTestId("invoice-edit").click();
  await 改.page.getByTestId("invoice-form").waitFor();
  await pw(改.page.getByTestId("invoice-ocr")).toHaveCount(0);
  await 改.page.close();
});

it("6 手机宽 390：识别后不横滚、不挡字（长文件名、长购方名）", async () => {
  const { page } = await open(390, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 1234567.89, 币种: "USD", 开票日期: 日(3), 购方名: "编造购方甲科技发展有限责任公司华东第二分公司" }, "文件里像有两张票，只认了第一张"))]);
  await 开表(page); await 选(page, "这是一个特别特别长的发票文件名称用来量一下会不会撑出横向滚动条2026.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  expect(await 无横滚(page)).toBe(true);
  const 框 = await page.getByTestId("invoice-ocr-pick").boundingBox();
  expect(框!.height).toBeGreaterThanOrEqual(44);
  await page.close();
});

it("1 取消识别后保存：文件仍当附件传", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 传们: string[] = [];
  await page.route("**/api/proof-attachments**", (r) => { 传们.push(r.request().url()); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "a1", name: "x", mime: "image/png", size: 4 } }) }); });
  await 接口(page, [挂起().回应]);
  await 开表(page); await 选(page, "发票戊.png");
  await page.getByTestId("invoice-ocr-cancel").click();
  await page.getByLabel("发票号码").fill(号甲);
  await page.getByLabel("发票金额").fill("5");
  await page.getByLabel("开票日期").fill(日(3)); await page.keyboard.press("Enter");
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "建").length).toBe(1);
  await 渲染(page, 数据({ 发票们: [票("n1", { 发票号码: 号甲 })] }));
  await expect.poll(() => 传们.length).toBe(1);
  expect(decodeURIComponent(传们[0])).toContain("name=发票戊.png");
  await page.close();
});

it("2 接口回 413：说太大没法识别、文件留着照传；415 照旧去掉文件", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回({ ok: false }, 413), 回({ ok: false }, 415)]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-fail")).toHaveText("太大，没法自动识别，请手填；保存后仍会作为附件上传");
  await pw(page.getByTestId("invoice-ocr-file")).toBeVisible();
  await 选(page, "发票乙.png");
  await pw(page.getByTestId("invoice-ocr-file")).toHaveCount(0);
  await page.close();
});

it("197-1 从「上传附件」带来的 GIF：识别回 415 也留着文件、说「文件会照常存」；还有待录的有「都不录了」", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回({ ok: false }, 415)]);
  await page.evaluate(() => { const g = (n: string) => new File([new Uint8Array([71, 73, 70, 56, 57, 97])], n, { type: "image/gif" }); (window as unknown as { __排: (id: string, f: File[]) => void }).__排("p1", [g("甲.gif"), g("乙.gif")]); });
  await pw(page.getByTestId("invoice-ocr-fail")).toHaveText("这张读不出来，请手动填；文件会照常存");
  await pw(page.getByTestId("invoice-ocr-file")).toContainText("甲.gif");
  await pw(page.getByTestId("invoice-queue-left")).toContainText("还有 1 张待录");
  await page.getByTestId("invoice-queue-clear").click();
  await pw(page.getByTestId("invoice-queue-left")).toHaveCount(0);
  await page.close();
});

it("2 币种没认出：说「先按人民币，请核对」、币种格给提示，不叫手填；财务改了币种提示就去掉", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) })), 回(认({ 发票号码: 号乙, 币种: "USD" }))]);
  await 开表(page); await 选(page);
  const 话 = page.getByTestId("invoice-ocr-msg");
  await pw(话).toHaveText("认出了 3 样：发票号码、发票金额（价税合计）、开票日期，请逐格核对。币种没认出，先按人民币，请核对");
  expect(await 话.innerText()).not.toContain("请手填");
  await pw(page.getByTestId("invoice-ocr-cur-tip")).toHaveText("没认出，请核对");
  await page.getByLabel("发票币种").click();
  await page.keyboard.type("USD"); await page.keyboard.press("Enter");
  await pw(page.getByTestId("invoice-ocr-cur-tip")).toHaveCount(0);
  await 选(page, "发票乙.png");
  await pw(话).toContainText("认出了 2 样：发票号码、币种；没认出：发票金额（价税合计）、开票日期，请手填");
  await pw(page.getByTestId("invoice-ocr-cur-tip")).toHaveCount(0);
  await page.close();
});

it("3 一排输入框顶端对齐；相邻两格「系统认的，请核对」之间留间隔", async () => {
  for (const w of [1280, 390]) {
    const { page } = await open(w, "inv", 数据());
    await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) }))]);
    await 开表(page); await 选(page);
    await pw(page.getByTestId("invoice-ocr-cur-tip")).toBeVisible();
    const 顶 = await page.evaluate(() => [...document.querySelectorAll(".pi-form > .pi-fld")].map((e) => { const i = e.querySelector("input")!.closest(".ant-select, .ant-picker, .ant-input-number-group-wrapper, .ant-input-group-wrapper, .ant-input-number-affix-wrapper, .ant-input-number")!; return Math.round(i.getBoundingClientRect().top); }));
    if (w === 1280) {
      expect(new Set(顶).size).toBe(1);
      const 签 = await page.evaluate(() => [...document.querySelectorAll(".pi-ocr-tag")].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top]; }));
      const 同行 = 签.filter((x) => x[2] === 签[0][2]).sort((a, b) => a[0] - b[0]);
      for (let k = 1; k < 同行.length; k++) expect(同行[k][0] - 同行[k - 1][1]).toBeGreaterThanOrEqual(12);
    }
    await page.close();
  }
});

it("4 没传上的清单：原因里已带文件名就不再拼前缀", async () => {
  const { page } = await open(1280, "inv", 数据({ 发票们: [票("i1", { 发票号码: 号甲 })] }));
  await page.route("**/api/proof-attachments**", (r) => {
    const 名 = new URL(r.request().url()).searchParams.get("name") ?? "";
    if (名 === "回单二.pdf") return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "「回单二.pdf」是空文件" }) });
    if (名 === "回单三.pdf") return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "服务端说这张不收" }) });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "n", name: 名, mime: "application/pdf", size: 3 } }) });
  });
  const pdf = (n: string) => ({ name: n, mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await page.getByTestId("invoice-row").getByTestId("proof-file-input").setInputFiles([pdf("回单一.pdf"), pdf("回单二.pdf"), pdf("回单三.pdf")]);
  const 项 = page.getByTestId("proof-fail-item");
  await pw(项).toHaveCount(2);
  await pw(项.nth(0)).toHaveText("「回单二.pdf」是空文件");
  await pw(项.nth(1)).toHaveText("回单三.pdf：服务端说这张不收");
  await page.close();
});

it.each([1280, 390])("5 含多个订单：两个框带前缀「含几单」「整张金额」，金额格带「金额」，%i 不横滚", async (w) => {
  const { page } = await open(w, "inv", 数据());
  await 开表(page);
  await page.getByLabel("这张票含多个订单").check();
  await page.getByLabel("含几个订单").fill("3");
  await page.getByLabel("整张票金额").fill("900");
  const 表 = await page.getByTestId("invoice-form").innerText();
  expect(表).toContain("含几单"); expect(表).toContain("整张金额"); expect(表).toMatch(/金额\s*\n?/);
  await pw(page.getByTestId("invoice-form").getByText("金额", { exact: true })).toHaveCount(1);
  expect(await 无横滚(page)).toBe(true);
  await page.close();
});

it("6 作废弹框里有发票号码（同额两张分得清）", async () => {
  const { page } = await open(1280, "inv", 数据({ 发票们: [票("i1", { 发票号码: 号甲 }), 票("i2", { 发票号码: 号乙 })] }));
  await page.getByTestId("invoice-void").nth(1).click();
  const 框 = page.locator(".ant-modal").last();
  await pw(框).toContainText(`发票号码 ${号乙}`);
  expect(await 框.innerText()).not.toContain(号甲);
  await page.close();
});

it("7 说明句 390 不折出孤字：不超过两行、末行至少 3 个字", async () => {
  const { page } = await open(390, "inv", 数据());
  await 开表(page);
  const 行 = await page.evaluate(() => {
    const el = document.querySelector(".pi-ocr-hint")!; const t = el.firstChild!;
    const r = document.createRange(); r.selectNodeContents(t);
    const 条 = [...r.getClientRects()].filter((x) => x.width > 0);
    const tops = [...new Set(条.map((x) => Math.round(x.top)))];
    const 末 = 条.filter((x) => Math.round(x.top) === tops[tops.length - 1]);
    return { 行数: tops.length, 末宽: 末.reduce((a, x) => a + x.width, 0), 字号: parseFloat(getComputedStyle(el).fontSize) };
  });
  expect(行.行数).toBeLessThanOrEqual(2);
  if (行.行数 === 2) expect(行.末宽).toBeGreaterThanOrEqual(行.字号 * 3);
  await page.close();
});

it("8 超时：60 秒没回就停、提示手填（用假时钟快进，不真等）", async () => {
  const { page } = await open(1280, "inv", 数据());
  await page.clock.install();
  await 接口(page, [挂起().回应]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-pick")).toContainText("识别中");
  await page.clock.fastForward(识别超时毫秒 + 1000);
  await pw(page.getByTestId("invoice-ocr-fail")).toContainText("识别太久没回");
  await pw(page.getByTestId("invoice-ocr-pick")).toBeEnabled();
  await page.getByLabel("发票号码").fill(号甲);
  expect(await 值(page, "发票号码")).toBe(号甲);
  await page.close();
});

/* ===== 31 识别审后改 ===== */
const 传成 = JSON.stringify({ 附件: { id: "a1", name: "x", mime: "image/png", size: 4 } });
const 收传 = async (page: Page, 们: string[]) => { await page.route("**/api/proof-attachments**", (r) => { 们.push(r.request().url()); return r.fulfill({ contentType: "application/json", body: 传成 }); }); };
const 填存 = async (page: Page, 号 = 号甲) => {
  await page.getByLabel("发票号码").fill(号);
  await page.getByLabel("发票金额").fill("5");
  await page.getByLabel("开票日期").fill(日(3)); await page.keyboard.press("Enter");
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
};
const 大文件 = (n: string, mb: number, mime = "image/png") => ({ name: n, mimeType: mime, buffer: Buffer.alloc(mb * 1024 * 1024, 1) });

it("31-1 新增选了文件不保存、去改别的票再取消、再新增手填保存：不会把票一的文件挂上来（传 0 次）", async () => {
  const { page } = await open(1280, "inv", 数据({ 发票们: [票("i1", { 发票号码: 号乙 })] }));
  const 传们: string[] = []; await 收传(page, 传们);
  await 接口(page, [回(认({ 发票号码: 号甲 }))]);
  await 开表(page); await 选(page, "票一.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-edit").click();
  await page.getByTestId("invoice-form").getByRole("button", { name: /^取\s*消$/ }).click();
  await 开表(page);
  await 填存(page, 号乙 + "9");
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "建").length).toBe(1);
  await 渲染(page, 数据({ 发票们: [票("n1", { 发票号码: 号乙 + "9" }), 票("i1", { 发票号码: 号乙 })] }));
  await page.waitForTimeout(300);
  expect(传们).toHaveLength(0);
  await page.close();
});

it("31-2 5–20 MB 的 PDF：不识别（不发请求）、说太大没法自动识别、文件留着，保存后照传；超 20 MB 才去掉文件", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 传们: string[] = []; await 收传(page, 传们);
  let 识别请求 = 0; await page.route("**/api/invoice/ocr*", (r) => { 识别请求++; return r.fulfill({ status: 500, body: "{}" }); });
  await 开表(page);
  await page.getByTestId("invoice-ocr-input").setInputFiles(大文件("大票.pdf", 6, "application/pdf"));
  await pw(page.getByTestId("invoice-ocr-fail")).toHaveText("太大，没法自动识别，请手填；保存后仍会作为附件上传");
  await pw(page.getByTestId("invoice-ocr-file")).toBeVisible();
  expect(识别请求).toBe(0);
  await 填存(page);
  await expect.poll(() => 传们.length).toBe(1);
  expect(decodeURIComponent(传们[0])).toContain("name=大票.pdf");
  await 开表(page);
  await page.getByTestId("invoice-ocr-input").setInputFiles(大文件("巨票.pdf", 21, "application/pdf"));
  await pw(page.getByTestId("invoice-ocr-fail")).toContainText("超过 20 MB");
  await pw(page.getByTestId("invoice-ocr-file")).toHaveCount(0);
  expect(识别请求).toBe(0);
  await page.close();
});

it("31-2 5–20 MB 的图片：先缩到长边 1600 再送识别，附件传原图；缩不了的（解不开）按太大处理、文件留着", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 传们: number[] = []; const 识别们: { 型: string; 长: number }[] = [];
  await page.route("**/api/proof-attachments**", (r) => { 传们.push(r.request().postDataBuffer()?.length ?? 0); return r.fulfill({ contentType: "application/json", body: 传成 }); });
  await page.route("**/api/invoice/ocr*", (r) => { 识别们.push({ 型: r.request().headers()["content-type"] ?? "", 长: r.request().postDataBuffer()?.length ?? 0 }); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(认({ 发票号码: 号甲 })) }); });
  await 开表(page);
  // 页面里画一张 2400×2400 的噪点 PNG（> 5 MB），当用户选的文件
  const 原长 = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 2400; c.height = 2400;
    const g = c.getContext("2d")!; const d = g.createImageData(2400, 2400);
    for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, Math.min(i + 65536, d.data.length)));
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
    g.putImageData(d, 0, 0);
    const b: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), "image/png"));
    const f = new File([b], "大图.png", { type: "image/png" });
    const dt = new DataTransfer(); dt.items.add(f);
    const inp = document.querySelector<HTMLInputElement>("[data-testid=invoice-ocr-input]")!;
    inp.files = dt.files; inp.dispatchEvent(new Event("change", { bubbles: true }));
    return f.size;
  });
  expect(原长).toBeGreaterThan(5 * 1024 * 1024);
  await expect.poll(() => 识别们.length).toBe(1);
  expect(识别们[0].长).toBeLessThan(5 * 1024 * 1024);
  expect(识别们[0].型).toContain("image/");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await 填存(page);
  await expect.poll(() => 传们.length).toBe(1);
  expect(传们[0]).toBe(原长);
  // 缩不了：6 MB 的「假图」解不开
  await 开表(page);
  await page.getByTestId("invoice-ocr-input").setInputFiles(大文件("坏图.png", 6));
  await pw(page.getByTestId("invoice-ocr-fail")).toContainText("太大，没法自动识别");
  await pw(page.getByTestId("invoice-ocr-file")).toBeVisible();
  expect(识别们).toHaveLength(1);
  await page.close();
});

it("31-3 识别开关关着：入口不出现、手填照常（已有功能不受影响）", async () => {
  const { page } = await open(1280, "inv", 数据({ 识别开: false }));
  await page.getByTestId("invoice-add").click();
  await pw(page.getByTestId("invoice-form")).toBeVisible();
  await pw(page.getByTestId("invoice-ocr")).toHaveCount(0);
  await 填存(page);
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "建").length).toBe(1);
  await page.close();
});

it("31-4 保存后列表里没出现这张票：拿到 id 就直接传；传不上留一句附件还没传上 + 重试；连录两张各传各的", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 传们: string[] = []; let 败 = true;
  await page.route("**/api/proof-attachments**", (r) => { const u = r.request().url(); if (败 && u.includes("invoiceId=n2")) { return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }); } 传们.push(u); return r.fulfill({ contentType: "application/json", body: 传成 }); });
  await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: true, id: "n1" } }; });
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) })), 回(认({ 发票号码: 号乙, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page, "票甲.png"); await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(() => 传们.length).toBe(1);
  expect(传们[0]).toContain("invoiceId=n1");
  await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: true, id: "n2" } }; });
  await 开表(page); await 选(page, "票乙.png"); await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await pw(page.getByTestId("invoice-attach-pending")).toContainText("票乙.png");
  await pw(page.getByTestId("invoice-attach-pending")).toContainText("附件还没传上");
  expect(传们).toHaveLength(1);
  败 = false;
  await page.getByTestId("invoice-attach-retry").click();
  await expect.poll(() => 传们.length).toBe(2);
  expect(传们[1]).toContain("invoiceId=n2");
  expect(decodeURIComponent(传们[1])).toContain("name=票乙.png");
  await pw(page.getByTestId("invoice-attach-pending")).toHaveCount(0);
  await page.close();
});

it("31-5 原话让财务看到：429 的话、PDF 页数太多；失败后「再识别一次」不用重选文件；换文件时旧请求真中断", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回({ ok: false, error: "识别的人多，请稍后再试" }, 429), 回({ ok: true, 来源: "没认出", 字段: 字段(), 提示: "PDF 页数太多，请手动填写" }), 回(认({ 发票号码: 号甲 }))]);
  await 开表(page); await 选(page, "票甲.png");
  await pw(page.getByTestId("invoice-ocr-fail")).toContainText("识别的人多，请稍后再试");
  await page.getByTestId("invoice-ocr-retry").click();
  await pw(page.getByTestId("invoice-ocr-msg")).toHaveText("PDF 页数太多，请手动填写");
  await pw(page.getByTestId("invoice-ocr-retry")).toHaveCount(0);
  await 选(page, "票乙.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toContainText("认出了 1 样");
  await page.close();
  // 失败 → 再识别一次，同一个文件、不重选
  const 二 = await open(1280, "inv", 数据());
  const 体们: number[] = [];
  await 二.page.route("**/api/invoice/ocr*", (r) => { 体们.push(r.request().postDataBuffer()?.length ?? 0); return 体们.length === 1 ? r.abort("failed") : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(认({ 发票号码: 号乙 })) }); });
  await 开表(二.page); await 选(二.page, "票丙.png");
  await pw(二.page.getByTestId("invoice-ocr-fail")).toContainText("网络断了");
  await 二.page.getByTestId("invoice-ocr-retry").click();
  await expect.poll(async () => 值(二.page, "发票号码")).toBe(号乙);
  expect(体们).toHaveLength(2);
  await 二.page.close();
  // 换文件：旧请求被中断
  const 三 = await open(1280, "inv", 数据());
  let 断 = 0; 三.page.on("requestfailed", (q) => { if (q.url().includes("/api/invoice/ocr")) 断++; });
  const 停 = 挂起();
  await 接口(三.page, [停.回应, 回(认({ 发票号码: 号乙 }))]);
  await 开表(三.page); await 选(三.page, "旧.png");
  await pw(三.page.getByTestId("invoice-ocr-pick")).toHaveText(/识别中/);
  await 三.page.getByTestId("invoice-ocr-input").setInputFiles(好图("新.png"));
  await expect.poll(() => 断).toBe(1);
  await 三.page.close();
});

it("31-6 手填和识别不一致：提示「票上认出的金额是 X，和您填的不一样」，格子不动；号码、日期、币种同理；一致不提示", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 123.45, 币种: "USD", 开票日期: 日(3) }))]);
  await 开表(page);
  await page.getByLabel("发票号码").fill("手填号");
  await page.getByLabel("发票金额").fill("99");
  await page.getByLabel("开票日期").fill(日(5)); await page.keyboard.press("Enter");
  await 选(page);
  const 差 = page.getByTestId("invoice-ocr-diff");
  await pw(差.filter({ hasText: "金额" })).toHaveText(/票上认出的金额是 123\.45，和您填的不一样/);
  await pw(差.filter({ hasText: "发票号码" })).toContainText(号甲);
  await pw(差.filter({ hasText: "开票日期" })).toContainText(日(3));
  expect(await 值(page, "发票号码")).toBe("手填号");
  expect(await 值(page, "发票金额")).toBe("99");
  expect(await 值(page, "开票日期")).toBe(日(5));
  await page.close();
  const 一 = await open(1280, "inv", 数据());
  await 接口(一.page, [回(认({ 发票号码: 号甲, 金额: 99 }))]);
  await 开表(一.page);
  await 一.page.getByLabel("发票号码").fill(号甲);
  await 一.page.getByLabel("发票金额").fill("99");
  await 选(一.page);
  await pw(一.page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await pw(一.page.getByTestId("invoice-ocr-diff")).toHaveCount(0);
  await 一.page.close();
});

it("31-7 「不用这张」：清掉系统填的、财务没动过的格子；财务动过的留着", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByLabel("发票金额").fill("77");
  await page.getByTestId("invoice-ocr-drop").click();
  await pw(page.getByTestId("invoice-ocr-file")).toHaveCount(0);
  expect(await 值(page, "发票号码")).toBe("");
  await expect.poll(() => 值(page, "开票日期")).toBe("");
  expect(await 值(page, "发票金额")).toBe("77");
  await pw(page.getByTestId("invoice-ocr-tag")).toHaveCount(0);
  await page.close();
});

it("31-9 勾「含多个订单」：系统认的总额放整张金额、本单金额留空；已放进本单金额且没动过的挪过去，取消勾再挪回来；财务动过的不挪", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 900, 开票日期: 日(3) })), 回(认({ 发票号码: 号乙, 金额: 800, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  expect(await 值(page, "发票金额")).toBe("900");
  await page.getByLabel("这张票含多个订单").check();
  await page.getByLabel("含几个订单").fill("3");
  expect(await 值(page, "发票金额")).toBe("");
  expect(await 值(page, "整张票金额")).toBe("900");
  await pw(page.getByTestId("invoice-ocr-field-整")).toContainText("系统认的，请核对");
  await page.getByLabel("这张票含多个订单").uncheck();
  expect(await 值(page, "发票金额")).toBe("900");
  await page.getByLabel("发票金额").fill("123");
  await page.getByLabel("这张票含多个订单").check();
  expect(await 值(page, "发票金额")).toBe("123");
  expect(await 值(page, "整张票金额")).toBe("");
  // 已勾着再识别：总额直接进整张金额
  await 选(page, "票乙.png");
  await expect.poll(async () => 值(page, "整张票金额")).toBe("800");
  expect(await 值(page, "发票金额")).toBe("123");
  await page.close();
});

it("1215复核-1 不一致提示按格子当前的值现算：改成一致就消失，再改回不一致又出现", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 123.45, 开票日期: 日(3) }))]);
  await 开表(page);
  await page.getByLabel("发票金额").fill("99");
  await 选(page);
  const 差 = page.getByTestId("invoice-ocr-diff").filter({ hasText: "金额" });
  await pw(差).toHaveText(/票上认出的金额是 123\.45，和您填的不一样/);
  await page.getByLabel("发票金额").fill("123.45");
  await pw(差).toHaveCount(0);
  await page.getByLabel("发票金额").fill("100");
  await pw(差).toHaveCount(1);
  await page.close();
});

it("1215复核-1 系统自己填的格子没被改过：不算不一致；改成别的值就提示", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 50, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page);
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await pw(page.getByTestId("invoice-ocr-diff")).toHaveCount(0);
  await page.getByLabel("发票金额").fill("51");
  await pw(page.getByTestId("invoice-ocr-diff").filter({ hasText: "金额" })).toHaveCount(1);
  await page.close();
});

it("1215复核-3 重试前先查这张票有没有同名同大小的附件：有就算传成，不再传第二份", async () => {
  const { page } = await open(1280, "inv", 数据());
  let 次 = 0;
  await page.route("**/api/proof-attachments**", (r) => { 次++; return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }); });
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page, "票甲.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await pw(page.getByTestId("invoice-attach-pending")).toContainText("票甲.png");
  expect(次).toBe(1);
  // 其实上次已经传上了（好图 4 字节）：列表里有同名同大小
  await page.evaluate(() => { (window as unknown as W).__回 = { 列: { ok: true, 能传: true, 附件们: [{ id: "z", name: "票甲.png", mime: "image/png", size: 4, 删得了: false }] } }; });
  await page.getByTestId("invoice-attach-retry").click();
  await pw(page.getByTestId("invoice-attach-pending")).toHaveCount(0);
  expect(次).toBe(1);
  expect((await 调用(page)).filter((c) => c[0] === "列")).toEqual([["列", { invoiceId: "n1" }]]);
  await page.close();
});

it("1215复核-3 同名但大小不同：照常重传", async () => {
  const { page } = await open(1280, "inv", 数据());
  let 次 = 0;
  await page.route("**/api/proof-attachments**", (r) => { 次++; return 次 === 1 ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }) : r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "a1", name: "x", mime: "image/png", size: 4 } }) }); });
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page, "票甲.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await pw(page.getByTestId("invoice-attach-pending")).toContainText("票甲.png");
  await page.evaluate(() => { (window as unknown as W).__回 = { 列: { ok: true, 能传: true, 附件们: [{ id: "z", name: "票甲.png", mime: "image/png", size: 999, 删得了: false }] } }; });
  await page.getByTestId("invoice-attach-retry").click();
  await expect.poll(() => 次).toBe(2);
  await pw(page.getByTestId("invoice-attach-pending")).toHaveCount(0);
  await page.close();
});

it("1215复核-4 附件上传中显示「附件上传中」；没传上的有「不用传了」，点了这条就收掉", async () => {
  const { page } = await open(1280, "inv", 数据());
  let 放行: () => void = () => {};
  const 等 = new Promise<void>((res) => { 放行 = res; });
  let 次 = 0;
  await page.route("**/api/proof-attachments**", async (r) => { 次++; if (次 === 1) { await 等; return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }); } return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "a1", name: "x", mime: "image/png", size: 4 } }) }); });
  await 接口(page, [回(认({ 发票号码: 号甲, 金额: 10, 开票日期: 日(3) }))]);
  await 开表(page); await 选(page, "票甲.png");
  await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
  await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
  await pw(page.getByTestId("invoice-attach-uploading")).toContainText("附件上传中");
  await pw(page.getByTestId("invoice-attach-uploading")).toContainText("票甲.png");
  放行();
  await pw(page.getByTestId("invoice-attach-pending")).toContainText("附件还没传上");
  await pw(page.getByTestId("invoice-attach-uploading")).toHaveCount(0);
  await page.getByTestId("invoice-attach-drop").click();
  await pw(page.getByTestId("invoice-attach-pending")).toHaveCount(0);
  expect(次).toBe(1);
  await page.close();
});

it("T-0458 发票号码格下面有一句提示（老式票代码 + 号码连着填）：只有一格、不另设「发票代码」格；390 / 1280 都在视口内、单行不横滚", async () => {
  for (const w of [1280, 390]) {
    const { page } = await open(w, "inv", 数据());
    await 开表(page);
    const 提示 = page.getByTestId("invoice-no-hint");
    await pw(提示).toHaveText("老式票：发票代码 + 号码连着填");
    expect(await page.getByLabel("发票代码").count()).toBe(0);
    const b = (await 提示.boundingBox())!;
    expect(b.x >= 0 && b.x + b.width <= w, `宽 ${w}：提示框 x=${b.x} 宽=${b.width} 应在 0..${w} 内`).toBe(true);
    expect(await 提示.evaluate((e) => getComputedStyle(e).whiteSpace), `宽 ${w}`).toBe("nowrap");
    expect(await 无横滚(page), `宽 ${w} 不应横滚`).toBe(true);
    if (process.env.INVNO_SHOT) await page.screenshot({ path: `${process.env.INVNO_SHOT}/invno-${w}.png` });
    await page.context().close();
  }
});

it("T-0458 审后：人民币票只填了纯 8 位号码 → 多一行软提示「老式票请连发票代码一起填」（不拦保存、单行省略）；20 位 / 连代码填的 / 非人民币不显示；与「系统认的，请核对」叠着 390 / 1280 不溢出", async () => {
  for (const w of [1280, 390]) {
    const { page } = await open(w, "inv", 数据());
    await 接口(page, [回(认({ 发票号码: "12345678", 币种: "CNY", 金额: 10, 开票日期: 日(3) }))]);
    await 开表(page);
    const 软 = page.getByTestId("invoice-no-soft");
    await pw(软).toHaveCount(0);
    await 选(page, "票甲.png");
    await pw(page.getByTestId("invoice-ocr-msg")).toBeVisible();
    await pw(软).toHaveText("老式票请连发票代码一起填");
    expect(await 软.evaluate((e) => getComputedStyle(e).whiteSpace), `宽 ${w}`).toBe("nowrap");
    await pw(page.getByTestId("invoice-no-hint")).toHaveCount(0);
    const 软高 = await 软.evaluate((e) => { const r = e.getBoundingClientRect(); return { h: r.height, lh: parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.5 }; });
    expect(软高.h, `宽 ${w}：软提示只一行`).toBeLessThanOrEqual(软高.lh + 2);
    const 框们 = await page.locator(".pi-fld-no").first().evaluate((el) => {
      const f = el.getBoundingClientRect();
      return [...el.querySelectorAll(".pi-ocr-tag")].map((t) => { const r = t.getBoundingClientRect(); return { 左: r.left, 右: r.right, 容左: f.left, 容右: f.right }; });
    });
    expect(框们.length, `宽 ${w}：系统认的 + 软提示（软提示替换静态提示）`).toBeGreaterThanOrEqual(2);
    for (const k of 框们) expect(k.左 >= k.容左 - 0.5 && k.右 <= k.容右 + 0.5 && k.右 <= w, `宽 ${w}：提示不溢出 ${JSON.stringify(k)}`).toBe(true);
    expect(await 无横滚(page), `宽 ${w} 不应横滚`).toBe(true);
    const 输入 = page.getByLabel("发票号码");
    await 输入.fill("04400190011100123456");
    await pw(软).toHaveCount(0);
    await 输入.fill("12345678");
    await pw(软).toHaveCount(1);
    await page.close();
  }
});
