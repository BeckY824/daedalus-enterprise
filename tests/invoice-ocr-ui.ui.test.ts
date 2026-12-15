import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { expect as pw } from "@playwright/test";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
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
    export const 退回凭证Action=rec('退回',{ok:true}),建发票Action=rec('建',{ok:true,id:'n1'}),改发票Action=rec('改',{ok:true}),作废发票Action=rec('作废',{ok:true}),确认回款Action=rec('确认',{ok:true,变了:true}),撤销回款确认Action=rec('撤销',{ok:true}),删凭证Action=rec('删凭证',{ok:true}),列凭证Action=rec('列',{ok:true,能传:true,附件们:[{id:'f1',name:'回单.pdf',mime:'application/pdf',size:10,删得了:true},{id:'f2',name:'别人传的.png',mime:'image/png',size:10,删得了:false}]});`);
  stub(/^\.\.\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f,手填回款汇率=f,重取回款汇率=f;`);
  stub(/^\.\.\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectInvoiceCard} from '@/app/(app)/projects/[id]/ProjectInvoiceCard';
    import {ProjectPaymentsCard} from '@/app/(app)/projects/[id]/ProjectExtras';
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

const 好图 = (n: string) => ({ name: n, mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
const 号甲 = "24000000000000000001", 号乙 = "24000000000000000002";
const 字段 = (x: object = {}) => ({ 发票号码: null, 发票代码: null, 金额: null, 币种: null, 开票日期: null, 购方名: null, ...x });
const 认 = (f: object, 提示?: string) => ({ ok: true, 来源: "图片识别", 字段: 字段(f), ...(提示 ? { 提示 } : {}) });
const 没认 = { ok: true, 来源: "没认出", 字段: 字段(), 提示: "没能自动识别，请手动填写" };
type R = import("playwright").Route;
/** 把识别接口换成一队可控的回应：每个回应是 (route)=>Promise */
async function 接口(page: Page, 队: ((r: R) => Promise<void>)[]) { await page.route("**/api/invoice/ocr", (r) => { const f = 队.shift(); return f ? f(r) : r.fulfill({ status: 500, body: "{}" }); }); }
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

it("1 取消识别：不填、文件去掉；点取消后旧结果回来也不填", async () => {
  const { page } = await open(1280, "inv", 数据());
  const 停 = 挂起();
  await 接口(page, [停.回应]);
  await 开表(page); await 选(page);
  await page.getByTestId("invoice-ocr-cancel").click();
  await pw(page.getByTestId("invoice-ocr-file")).toHaveCount(0);
  停.放行(认({ 发票号码: 号甲 }));
  await page.waitForTimeout(200);
  expect(await 值(page, "发票号码")).toBe("");
  await page.close();
});

it("2 认出几样 / 没认出哪几样 / 完全没认出 / 两张票提示 / 购方名只显示", async () => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回(认({ 发票号码: 号甲, 币种: "CNY", 购方名: "编造购方甲" }, "文件里像有两张票，只认了第一张")), 回(没认)]);
  await 开表(page); await 选(page);
  const 话 = page.getByTestId("invoice-ocr-msg");
  await pw(话).toContainText("认出了 2 样：发票号码、币种；没认出：发票金额、开票日期，请手填");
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
  await 渲染(page, 数据({ 发票们: [票("n1", { 发票号码: 号甲 })] }));
  await pw(page.getByTestId("proof-error")).toContainText("有 1 张没传上");
  await page.getByTestId("proof-retry").click();
  await expect.poll(() => 次).toBe(2);
  await pw(page.getByTestId("proof-error")).toHaveCount(0);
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

it.each([[403, "没有识别发票的权限"], [413, "文件太大"], [415, "只能识别图片"], [429, "识别得太快"]])("5 失败 %i 只提示、不挡手填", async (状态, 话) => {
  const { page } = await open(1280, "inv", 数据());
  await 接口(page, [回({ ok: false, error: "x" }, 状态)]);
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
