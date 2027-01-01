import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/*
  E-1340 作废发票 / 退回凭证各加「其他原因」（真浏览器，固定数据）：
    选「其他原因」出一格、必填 1–50 字（空格不算）；选别的不出这一格；提交的值是「其他原因：xx」
    退回的凭证行上能看到这句话，长句在 390 宽折行、不把「删」键挤出屏；两个弹框 1280 / 390 截图
*/
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "other-reason", setup(b) {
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
const T0 = 1_900_000_000_000;
const 刻 = (n: number) => new Date(T0 + n * 86_400_000).toISOString();
const 我 = { id: "me", 系统管理员: false };
const 票 = (id: string, extra: object = {}) => ({ id, amount: 400, currency: "CNY", invoiceDate: 刻(2).slice(0, 10), 登记人: "测试财务甲", 附件数: 0, 已作废: false, 作废人: null, 作废原因: null, 作废时刻: null, 发票号码: `No${id}`, 含订单数: null, 整张票金额: null, ...extra });
const 发票卡 = (extra: object = {}) => ({ projectId: "p1", 默认币: "CNY", 录金额: true, 能写: true, 锁话: null, 有有效发票: true, 结算已确认: false, 我, 发票们: [票("i1"), ...(extra as { 加?: object[] }).加 ?? []], 合计: [{ 币种: "CNY", 数: 400 }], 核对话: null });
const 回款们 = [{ id: "r1", paidAt: 刻(1), currency: "CNY", amount: 500, userId: "u", createdAt: 刻(1) }];
const 回款卡 = { projectId: "p1", 回款们, 能改: true, 凭证: { 各笔: { r1: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 2 } }, 能确认: true, 能撤销: false, 能传: true, 我 } };
const 长话 = "其他原因：" + "包装破损需要重新出具并加盖公章".repeat(3).slice(0, 50);
const 图目录 = process.env.OTHER_REASON_SHOTS ?? "";
const 截 = async (page: Page, 名: string) => { if (图目录) { await page.waitForTimeout(500); fs.mkdirSync(图目录, { recursive: true }); await page.screenshot({ path: path.join(图目录, 名) }); } };

it.each([1280, 390])("作废发票弹框 %ipx：选其他原因出一格、必填、空格不算；选别的不出；提交「其他原因：xx」；不横滚", async (w) => {
  const { page } = await open(w, "inv", { 数据: 发票卡() });
  try {
    await page.getByTestId("invoice-void").first().click();
    const 框 = page.locator(".ant-modal").last();
    await 框.waitFor();
    const 确认键 = 框.getByRole("button", { name: /作废发票/ });
    expect(await 框.locator(".csq-other").count()).toBe(0);
    await 框.getByRole("radio", { name: "其他原因" }).click();
    const 格 = 框.getByLabel("作废原因：其他的具体内容");
    await 格.waitFor();
    expect(await 确认键.isDisabled()).toBe(true);
    await 格.fill("   ");
    expect(await 确认键.isDisabled()).toBe(true);
    await 格.fill("字".repeat(60));
    expect((await 格.inputValue()).length).toBe(50);
    await 格.fill("客户要求改抬头");
    expect(await 确认键.isDisabled()).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 截(page, `void-${w}.png`);
    await 框.getByRole("radio", { name: "开错了" }).click();
    expect(await 框.locator(".csq-other").count()).toBe(0);
    await 框.getByRole("radio", { name: "其他原因" }).click();
    await 框.getByLabel("作废原因：其他的具体内容").fill("  客户要求改抬头 ");
    await 确认键.click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "作废"));
    expect((await 调用(page)).find((c) => c[0] === "作废")).toEqual(["作废", "i1", "其他原因：客户要求改抬头", false]); // 末位＝没点过「仍要作废」
  } finally { await page.close(); }
});

it.each([1280, 390])("退回凭证弹框 %ipx：同样必填；提交「其他原因：xx」；行上看到这句话、长句折行不挤按钮", async (w) => {
  const { page } = await open(w, "pay", 回款卡);
  try {
    await page.evaluate((长) => { (window as unknown as W).__回 = { 列: { ok: true, 能传: true, 能退回: true, 附件们: [
      { id: "a", name: "回单-很长的文件名-用来测试折行-2000000000.pdf", mime: "application/pdf", size: 1, 删得了: true, 已退回: true, 退回原因: 长 },
      { id: "b", name: "乙.pdf", mime: "application/pdf", size: 1, 删得了: false },
    ] } }; }, 长话);
    const 一 = page.locator("[data-testid=pay-proof]").nth(0);
    await 一.getByTestId("proof-view").click();
    await 一.getByTestId("proof-list").waitFor();
    // 行上看得到整句；不横滚；删 / 退回键都在屏内
    expect(await 一.getByTestId("proof-returned").innerText()).toContain(长话);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 在屏内 = async (标: string) => (await 一.getByTestId(标).first().boundingBox())!.x + (await 一.getByTestId(标).first().boundingBox())!.width <= w;
    expect(await 在屏内("proof-del")).toBe(true);
    expect(await 在屏内("proof-return")).toBe(true);
    await 截(page, `return-row-${w}.png`);
    await 一.getByTestId("proof-return").click();
    const 框 = page.locator(".ant-modal").last();
    await 框.waitFor();
    const 确认键 = 框.getByRole("button", { name: /^退\s*回$/ });
    await 框.getByRole("radio", { name: "其他原因" }).click();
    await 框.locator(".csq-other").waitFor();
    expect(await 确认键.isDisabled()).toBe(true);
    await 框.getByLabel("退回原因：其他的具体内容").fill(" ");
    expect(await 确认键.isDisabled()).toBe(true);
    await 框.getByLabel("退回原因：其他的具体内容").fill("公章不清楚");
    expect(await 确认键.isDisabled()).toBe(false);
    await 截(page, `return-${w}.png`);
    await 确认键.click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "退回"));
    expect((await 调用(page)).find((c) => c[0] === "退回")).toEqual(["退回", "b", "其他原因：公章不清楚"]);
  } finally { await page.close(); }
});

it("退回的原因选别的：不出输入格，原样提交", async () => {
  const { page } = await open(1280, "pay", 回款卡);
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 列: { ok: true, 能传: true, 能退回: true, 附件们: [{ id: "b", name: "乙.pdf", mime: "application/pdf", size: 1, 删得了: false }] } }; });
    const 一 = page.locator("[data-testid=pay-proof]").nth(0);
    await 一.getByTestId("proof-view").click();
    await 一.getByTestId("proof-return").click();
    const 框 = page.locator(".ant-modal").last();
    await 框.getByRole("radio", { name: "凭证看不清" }).click();
    expect(await 框.locator(".csq-other").count()).toBe(0);
    await 框.getByRole("button", { name: /^退\s*回$/ }).click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "退回"));
    expect((await 调用(page)).find((c) => c[0] === "退回")).toEqual(["退回", "b", "凭证看不清"]);
  } finally { await page.close(); }
});

it.each([1280, 390])("改发票金额 %ipx：金额变了同一个表单里出原因、没选不能存、改回去就收起；提交带原因和看到的旧金额；不弹框、不横滚（T-0751）", async (w) => {
  const { page, errors } = await open(w, "inv", { 数据: 发票卡() });
  try {
    await page.getByTestId("invoice-edit").first().click();
    const 表 = page.getByTestId("invoice-form");
    const 存键 = 表.getByRole("button", { name: /^保\s*存$/ });
    const 原因块 = 表.getByRole("radiogroup", { name: "改金额的原因" });
    expect(await 原因块.count()).toBe(0);
    await 表.getByLabel("发票号码").fill("NEW-1");
    expect(await 原因块.count()).toBe(0);
    expect(await 存键.isDisabled()).toBe(false);
    await 表.getByLabel("发票金额").fill("500");
    await 原因块.waitFor();
    expect(await 存键.isDisabled()).toBe(true);
    expect(await page.getByTestId("invoice-missing").innerText()).toBe("还差：改金额的原因要选");
    expect(await page.locator(".ant-modal").count()).toBe(0);
    await 表.getByLabel("发票金额").fill("400");
    await 原因块.waitFor({ state: "detached" });
    expect(await 存键.isDisabled()).toBe(false);
    await 表.getByLabel("发票金额").fill("500");
    await 原因块.getByRole("radio", { name: "其他原因" }).click();
    const 格 = 表.getByLabel("改金额的原因：其他的具体内容");
    // T-0755：已经选了「其他原因」只是没写字，说「要写明原因」，不再说「要选」
    expect(await page.getByTestId("invoice-missing").innerText()).toBe("还差：改金额选了「其他原因」，要写明原因");
    await 格.fill("   ");
    expect(await 存键.isDisabled()).toBe(true);
    expect(await page.getByTestId("invoice-missing").innerText()).toBe("还差：改金额选了「其他原因」，要写明原因");
    await 格.fill("字".repeat(60));
    expect((await 格.inputValue()).length).toBe(50);
    await 格.fill(" 客户少付 ");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (w === 390) expect((await 原因块.getByRole("radio").first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await 截(page, `edit-${w}.png`);
    await 存键.click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "改"));
    const 调 = await page.evaluate(() => ((window as unknown as W).__calls ?? []).find((c) => c[0] === "改"));
    expect(调![2]).toMatchObject({ amount: 500, currency: "CNY", invoiceNo: "NEW-1", amountReason: "其他原因：客户少付", prevAmount: 400, prevCurrency: "CNY" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 390])("发票卡 %ipx：露最近一次改金额的原因、谁、从多少到多少；没改过的不出；长原因不横滚（T-0751）", async (w) => {
  const 数据 = 发票卡({ 加: [票("i2", { 改金额: { 人: "测试财务乙", 原因: 长话, 前: { amount: 400, currency: "CNY" }, 后: { amount: 123456789.12, currency: "USD" } } })] });
  const { page } = await open(w, "inv", { 数据 });
  try {
    const 行 = page.getByTestId("invoice-change-why");
    await 行.first().waitFor();
    expect(await 行.count()).toBe(1);
    const 字 = await 行.innerText();
    for (const x of ["改金额原因", 长话, "测试财务乙", "400", "123,456,789.12"]) expect(字).toContain(x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 截(page, `why-${w}.png`);
  } finally { await page.close(); }
});

it("改发票金额存成功就关表单；接着再改，带的是刚存的金额、不带上次的原因（T-0751 审后）", async () => {
  const { page, errors } = await open(1280, "inv", { 数据: 发票卡() });
  try {
    await page.getByTestId("invoice-edit").first().click();
    const 表 = page.getByTestId("invoice-form");
    await 表.getByLabel("发票金额").fill("500");
    await 表.getByRole("radio", { name: "金额录错了" }).click();
    await 表.getByRole("button", { name: /^保\s*存$/ }).click();
    await 表.waitFor({ state: "detached" });
    // 真页面这时由 router.refresh 带来新数据
    expect(await page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新)).toBe(1);
    await page.evaluate((p) => (window as unknown as W).__render("inv", p), { 数据: { ...发票卡(), 发票们: [票("i1", { amount: 500 })] } });
    await page.getByTestId("invoice-edit").first().click();
    expect(await 表.getByRole("radiogroup").count()).toBe(0);
    await 表.getByLabel("发票号码").fill("NEW-2");
    await 表.getByRole("button", { name: /^保\s*存$/ }).click();
    await 表.waitFor({ state: "detached" });
    const 改们 = (await 调用(page)).filter((c) => c[0] === "改");
    expect(改们).toHaveLength(2);
    expect(改们[1][2]).toMatchObject({ amount: 500, prevAmount: 500, invoiceNo: "NEW-2" });
    expect(改们[1][2]).not.toHaveProperty("amountReason");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("改发票没存成：表单留着、填的还在；整张票金额被别人改过也会刷新（T-0751 审后）", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡() });
  try {
    const 话 = "这张发票的整张票金额刚被别人改过，没有保存；请点「取消」看最新金额，再重新改";
    await page.evaluate((e) => { (window as unknown as W).__回 = { 改: { ok: false, error: e } }; }, 话);
    await page.getByTestId("invoice-edit").first().click();
    const 表 = page.getByTestId("invoice-form");
    await 表.getByLabel("发票号码").fill("NEW-3");
    await 表.getByRole("button", { name: /^保\s*存$/ }).click();
    await 表.getByText(话).first().waitFor();
    expect(await 表.getByLabel("发票号码").inputValue()).toBe("NEW-3");
    expect(await page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新)).toBe(1);
  } finally { await page.close(); }
});

it.each([1280, 390])("只改整张票金额 %ipx：同样出原因、写明是整张票金额；和本订单金额分得清；改回去收起；提交带旧的整张金额（T-0751 审后）", async (w) => {
  const { page, errors } = await open(w, "inv", { 数据: { ...发票卡(), 发票们: [票("i1", { 含订单数: 3, 整张票金额: 3000 })] } });
  try {
    await page.getByTestId("invoice-edit").first().click();
    const 表 = page.getByTestId("invoice-form");
    const 存键 = 表.getByRole("button", { name: /^保\s*存$/ });
    const 块 = (名: string) => 表.getByRole("radiogroup", { name: 名, exact: true });
    expect(await 表.getByRole("radiogroup").count()).toBe(0);
    await 表.getByLabel("整张票金额", { exact: true }).fill("3500");
    await 块("改整张票金额的原因").waitFor();
    expect(await 存键.isDisabled()).toBe(true);
    expect(await page.getByTestId("invoice-missing").innerText()).toContain("改整张票金额的原因要选");
    await 表.getByLabel("发票金额").fill("500");
    await 块("改本订单金额和整张票金额的原因").waitFor();
    await 表.getByLabel("整张票金额", { exact: true }).fill("3000");
    await 块("改本订单金额的原因").waitFor();
    await 表.getByLabel("发票金额").fill("400");
    await 表.getByRole("radiogroup").waitFor({ state: "detached" });
    expect(await 存键.isDisabled()).toBe(false);
    await 表.getByLabel("整张票金额", { exact: true }).fill("3500");
    await 块("改整张票金额的原因").getByRole("radio", { name: "和发票票面对不上" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 截(page, `edit-total-${w}.png`);
    await 存键.click();
    await 表.waitFor({ state: "detached" });
    expect((await 调用(page)).find((c) => c[0] === "改")![2]).toMatchObject({ amount: 400, prevAmount: 400, invoiceTotal: 3500, prevInvoiceTotal: 3000, amountReason: "和发票票面对不上" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 390])("发票卡 %ipx：改的是整张票金额就写整张票金额，两样都改分开写，不横滚（T-0751 审后）", async (w) => {
  const 记 = (前: number, 后: number, 整前: number, 整后: number) => ({ 人: "测试财务乙", 原因: 长话, 前: { amount: 前, currency: "CNY" }, 后: { amount: 后, currency: "CNY" }, 整张: { 前: 整前, 后: 整后 } });
  const 多 = { 含订单数: 3, 整张票金额: 123456789.12 };
  const { page } = await open(w, "inv", { 数据: { ...发票卡(), 发票们: [票("i1", { ...多, 改金额: 记(400, 400, 3000, 123456789.12) }), 票("i2", { ...多, 改金额: 记(300, 400, 3000, 123456789.12) })] } });
  try {
    const 行 = page.getByTestId("invoice-change-why");
    await 行.first().waitFor();
    const 字 = await 行.allInnerTexts();
    const 只整 = 字.find((x) => !x.includes("本订单金额"))!, 都改 = 字.find((x) => x.includes("本订单金额"))!;
    expect(只整).toMatch(/整张票金额.*3,000.*→.*123,456,789\.12/);
    expect(只整).not.toContain("400");
    expect(都改).toMatch(/本订单金额.*300.*→.*400.*整张票金额.*3,000.*→.*123,456,789\.12/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 截(page, `why-total-${w}.png`);
  } finally { await page.close(); }
});
