import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 认合同 } from "@/lib/contract-ocr/fields";
/* 合同识别的界面（T-1131，真浏览器，数据全是编的，不依赖今天的日期） */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "cocr", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const rec = "const rec=(n)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);return (window.__回&&window.__回[n])||{ok:true}};";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/contract-actions$/, `${rec}export const 建合同Action=rec('建'),改合同Action=rec('改'),作废合同Action=rec('废');`);
  stub(/(^|\/)stage-actions$/, `${rec}export const 存付款阶段Action=rec('阶段'),改冲抵Action=rec('冲');`);
  stub(/surplus-actions$/, "export const 转抵多收=async()=>({ok:true});");
  stub(/RefundForm$/, "export default function R(){return null}");
  stub(/lib\/attachment-upload$/, `${rec}export const 预备附件=async(f)=>({名:f.name,体:f});export const 传附件=async(o,f)=>rec('传')(o,f.name);`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectContractsCard} from '@/app/(app)/projects/[id]/ProjectContractsCard';
    import StageCard from '@/packs/finance/ui/projects/id/finance/StageCard';
    import {useNarrow} from '@/lib/roster';
    import ShellFrame from '@/components/ShellFrame';
    // 正文摆在外壳真用的骨架里（components/ShellFrame.tsx）；data-shell 记现在是哪种宽度
    function 壳({children}){const 窄=useNarrow('(max-width: 767px)');return <ShellFrame 窄={窄} 前={<i data-shell={窄?'narrow':'wide'}/>}>{children}</ShellFrame>}
    const root=createRoot(document.getElementById('root'));
    window.__render=(卡,阶段)=>root.render(<ConfigProvider locale={zhCN}><App><壳><ProjectContractsCard key={卡.projectId} 数据={卡}/></壳>{阶段&&<StageCard projectId="p1" 数据={阶段}/>}</App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡 = (识别?: object) => ({ projectId: "p1", 合同们: [{ id: "c1", contractNo: "旧-1", kind: "主合同", amount: 500, currency: "CNY", status: "生效", createdAt: "1" }], 合计: [{ 币种: "CNY", 数: 500 }], 能写: true, 结算已确认: false, 项目格: { 数: null, 币: null }, ...(识别 ? { 识别 } : {}) });
const 阶段数据 = { 版: "v7", 段们: [], 能改: true, 能选多收: false, 能冲: false, 要原因: false, 币们: [{ 币种: "CNY" }], 回款: [], 追加款欠: [], 老单: false };
const 候 = (值: number) => ({ 值, 币: "CNY", 原文: `合同总价：${值} 元`, 页: 1 });
const 果 = (x: object = {}) => ({ ok: true, 页数: 1, 认了页数: 1,
  总金额: { 值: 1000, 把握: "要核对", 原文: "合同总价：1000 元", 页: 1, 候选: [候(1000)] },
  币种: { 值: "CNY", 把握: "高", 原文: "人民币", 页: 1 }, 合同号: { 值: "编号-甲", 把握: "高", 原文: "合同号：编号-甲", 页: 1 },
  阶段: [{ 名称: "定金", 比例: 30, 金额: null, 起算: "签约", 天数: 5, 日种: "自然日", 把握: "高", 原文: "签约后 5 天付 30%", 页: 1 }], ...x });
type W = { __calls?: unknown[][]; __回?: Record<string, unknown>; __render: (a: object, b: object | null) => void };

async function 开(识别: object | null = { 已有阶段: false }, 队: object[] = [果()], 宽 = 1280) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://cocr.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("**/api/contract/ocr**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(队.shift() ?? { ok: false, error: "没有了" }) }));
  await page.route("**/api/attachments**", (r) => r.fulfill({ contentType: "application/json", body: "[]" }));
  await page.goto("http://cocr.test/"); await page.addStyleTag({ content: 读全局样式() + ["contract-card.css", "../../../../packs/finance/ui/projects/id/finance/contract-ocr.css", "../../../../packs/finance/ui/projects/id/finance/StageCard.css"].map((f) => fs.readFileSync(path.resolve("src/app/(app)/projects/[id]", f), "utf8")).join("") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([a, b]) => (window as unknown as W).__render(a as object, b as object), [卡(识别 ?? undefined), 阶段数据]);
  return page;
}
const 选 = (page: Page, name = "编造.pdf") => page.getByTestId("cocr-input").setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-编造") });
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);
const 数格 = (page: Page) => page.getByTestId("contract-form").getByLabel("合同金额", { exact: true });
const 号格 = (page: Page) => page.getByTestId("contract-form").getByLabel("合同号");
const 存钮 = (page: Page) => page.getByTestId("contract-form").getByRole("button", { name: /保\s*存/ });
const 确认额 = (page: Page) => page.getByRole("button", { name: "确认合同金额", exact: true }).click();
const 填 = (page: Page) => page.getByRole("button", { name: "填进去" }).click();

it("开关关着（服务端没给识别）没有入口；旧合同改金额照旧走改合同，不带识别", async () => {
  const page = await 开(null);
  await page.getByTestId("contract-row").waitFor();
  expect(await page.getByRole("button", { name: "上传合同自动认" }).count()).toBe(0);
  await page.getByTestId("contract-row").getByRole("button", { name: /^改$/ }).click();
  await 数格(page).fill("600");
  await 存钮(page).click();
  await expect.poll(async () => (await 调用(page)).length).toBe(1);
  expect((await 调用(page))[0].slice(0, 3)).toMatchObject(["改", "c1", { amount: 600 }]);
  await page.close();
}, 30_000);

it("没点填进去草稿不变；没确认的金额点了填进去也不进；换文件旧值不留", async () => {
  const page = await 开({ 已有阶段: false }, [果(), 果(), { ok: false, error: "识别的人多" }]);
  await 选(page);
  await page.getByTestId("cocr-sheet").waitFor();
  expect([await 号格(page).inputValue(), await 数格(page).inputValue()]).toEqual(["", ""]);
  await 填(page);
  await expect.poll(() => 号格(page).inputValue()).toBe("编号-甲");
  expect(await 数格(page).inputValue()).toBe("");
  await 选(page);
  await 确认额(page); await 填(page);
  await expect.poll(async () => (await 数格(page).inputValue()).replace(/,/g, "")).toMatch(/^1000/);
  await 选(page, "另一份.pdf");
  await page.getByText("识别的人多").waitFor();
  expect([await 号格(page).inputValue(), await 数格(page).inputValue()]).toEqual(["", ""]);
  await page.close();
}, 30_000);

it("手填的不盖、旁边写认出的值；几个候选不预选；没认出币种不许按默认币存", async () => {
  const page = await 开({ 已有阶段: false }, [果({ 币种: { 值: null, 把握: "没认出", 原文: null, 页: null }, 总金额: { 值: null, 把握: "要核对", 原文: null, 页: null, 候选: [候(1000), 候(2000)] } })]);
  await 选(page);
  await page.getByTestId("cocr-sheet").waitFor();
  expect(await page.getByRole("button", { name: "确认合同金额", exact: true }).isDisabled()).toBe(true);
  expect(await page.getByRole("radio", { checked: true }).count()).toBe(0);
  await page.getByRole("button", { name: "先不填" }).click();
  await 号格(page).fill("手填号"); await 数格(page).fill("77");
  await page.getByRole("button", { name: "看核对单" }).click();
  // 手填过：这一对归员工，核对单只给看、不给挑
  await page.getByTestId("cocr-own").waitFor();
  expect(await page.getByRole("radio").count()).toBe(0);
  await 填(page);
  await page.getByTestId("cocr-diff").first().waitFor();
  expect(await 号格(page).inputValue()).toBe("手填号");
  expect(await 数格(page).inputValue()).toMatch(/^77/);
  expect(await 存钮(page).isDisabled()).toBe(true);
  await 选币(page, "CNY");
  await expect.poll(() => 存钮(page).isDisabled()).toBe(false);
  await page.close();
}, 30_000);

it("保存失败不传附件、草稿还在；成功后传一次；付款阶段带好、带版本号、别人改过要提示", async () => {
  const page = await 开();
  await 选(page); await 确认额(page); await 填(page);
  await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: false, error: "编造的失败" } }; });
  await 存钮(page).click();
  await page.getByText("编造的失败").first().waitFor();
  expect((await 调用(page)).some((c) => c[0] === "传")).toBe(false);
  expect(await 号格(page).inputValue()).toBe("编号-甲");
  await page.evaluate(() => { (window as unknown as W).__回 = { 阶段: { ok: false, error: "刚有人改过付款阶段" } }; });
  await 存钮(page).click();
  await page.getByText("合同附件已传上").waitFor();
  const 们 = await 调用(page);
  expect(们.filter((c) => c[0] === "传").length).toBe(1);
  expect(们.filter((c) => c[0] === "建").at(-1)!.slice(0, 4)).toMatchObject(["建", "p1", { amount: { 值: 1000, 已确认: true } }, { 总金额: [1000], 币种: "CNY" }]);
  await page.getByRole("button", { name: "填付款阶段" }).click();
  expect(await page.getByLabel("第 1 段名称").inputValue()).toBe("定金");
  await page.getByTestId("stage-form").getByRole("button", { name: /保\s*存/ }).click();
  await page.getByText("刚有人改过付款阶段").waitFor();
  const 阶 = (await 调用(page)).find((c) => c[0] === "阶段")!;
  expect(阶[2]).toMatchObject([{ name: "定金", percent: 30, days: 5 }]);
  expect(阶[4]).toBe("v7");
  expect(await page.getByRole("button", { name: "填付款阶段" }).count()).toBe(1);
  await page.close();
}, 30_000);

it("已有付款阶段不带，只提示；390 宽不横滚", async () => {
  const page = await 开({ 已有阶段: true }, [果()], 390);
  await 选(page);
  await page.getByTestId("cocr-sheet").waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await 确认额(page); await 填(page);
  await 存钮(page).click();
  await page.getByText("已有付款阶段，请自己核对").waitFor();
  expect(await page.getByRole("button", { name: "填付款阶段" }).count()).toBe(0);
  await page.close();
}, 30_000);

const 没币 = { 值: null, 把握: "没认出", 原文: null, 页: null };
const 认 = (...行们: string[]) => ({ ok: true, ...认合同([{ 页: 1, 行们 }]) });

const 就用 = (page: Page) => page.getByTestId("cocr-sheet").getByRole("button", { name: /就用/ }).click();

it("没认出币种：「就用人民币」只填这一对、仍要确认；只算这一份，换文件重来", async () => {
  const page = await 开({ 已有阶段: false }, [果({ 币种: 没币, 总金额: { 值: 1000, 把握: "要核对", 原文: "总价 1000", 页: 1, 候选: [{ ...候(1000), 币: null }] } }), 果({ 币种: 没币, 总金额: { 值: 1000, 把握: "要核对", 原文: "总价 1000", 页: 1, 候选: [{ ...候(1000), 币: null }] } })]);
  await 选(page);
  const 认钮 = page.getByRole("button", { name: "确认合同金额", exact: true });
  expect(await 认钮.isDisabled()).toBe(true);
  await 就用(page);
  expect(await 认钮.innerText()).not.toContain("已");
  await 填(page);
  expect(await 数格(page).inputValue()).toBe("");
  await page.getByRole("button", { name: "看核对单" }).click();
  await 确认额(page); await 填(page);
  await expect.poll(() => 存钮(page).isDisabled()).toBe(false);
  expect(await 币行(page)).toContain("人民币");
  await 选(page, "另一份.pdf");
  await page.getByTestId("cocr-sheet").waitFor();
  expect(await 认钮.isDisabled()).toBe(true);
  expect(await 数格(page).inputValue()).toBe("");
  expect(await 币行(page)).not.toContain("人民币");
  await page.close();
}, 30_000);

it("币种跟着选中的金额走：确认一次认的是金额和币种两样；换候选旧确认作废", async () => {
  const page = await 开({ 已有阶段: false }, [认("合同总价：人民币 72,000.00 元。", "合同总价：USD 10,000.00。")]);
  await 选(page);
  await page.getByRole("radio", { name: "合同金额用 10000" }).check();
  expect(await page.getByTestId("cocr-币种").innerText()).toContain("美元");
  expect(await page.getByTestId("cocr-pair-cur").innerText()).toContain("美元");
  expect(await page.getByRole("button", { name: "确认币种" }).count()).toBe(0);
  await 确认额(page);
  await page.getByRole("radio", { name: "合同金额用 72000" }).check();
  await expect.poll(() => page.getByRole("button", { name: "确认合同金额", exact: true }).innerText()).not.toContain("已");
  await page.getByRole("radio", { name: "合同金额用 10000" }).check();
  await 确认额(page); await 填(page);
  await expect.poll(() => 存钮(page).isDisabled()).toBe(false);
  await 存钮(page).click();
  await expect.poll(async () => (await 调用(page)).length).toBeGreaterThan(0);
  expect((await 调用(page))[0][2]).toMatchObject({ amount: { 值: 10000, 已确认: true }, currency: { 值: "USD", 已确认: true } });
  await page.close();
}, 30_000);

it("工作日、自然日写在一起：按紧挨天数的写法带，但要员工点确认才带过去", async () => {
  const page = await 开({ 已有阶段: false }, [认("合同总价：人民币 1,000.00 元。", "合同签订后5个工作日内开票并于30个自然日内支付定金30%。", "验收合格后支付尾款70%。")]);
  await 选(page);
  await page.getByTestId("cocr-sheet").getByText("后 5 个工作日").waitFor();
  await page.getByTestId("cocr-stage").first().getByText("把握低，请核对").waitFor();
  await page.getByRole("button", { name: "确认第 1 段" }).click();
  await 确认额(page); await 填(page); await 存钮(page).click();
  await page.getByRole("button", { name: "填付款阶段" }).click();
  await page.getByTestId("stage-form").getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(async () => (await 调用(page)).some((c) => c[0] === "阶段")).toBe(true);
  const 段 = (await 调用(page)).find((c) => c[0] === "阶段")![2] as object[];
  expect(段[0]).toMatchObject({ days: 5, dayKind: "工作日" });
  await page.close();
}, 30_000);

it("合同写工作日：核对单写明，付款阶段带工作日；只写天的照默认并写明是自然日", async () => {
  const r = 认("合同总价：人民币 1,000.00 元。", "合同签订后10个工作日内支付定金30%。", "验收合格后15天内支付尾款70%。");
  const page = await 开({ 已有阶段: false }, [r]);
  await 选(page);
  const 单 = page.getByTestId("cocr-sheet");
  await 单.waitFor();
  expect(await 单.innerText()).toContain("后 10 个工作日");
  expect(await 单.innerText()).toContain("后 15 个自然日");
  await 确认额(page); await 填(page); await 存钮(page).click();
  await page.getByRole("button", { name: "填付款阶段" }).click();
  await page.getByTestId("stage-form").getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(async () => (await 调用(page)).some((c) => c[0] === "阶段")).toBe(true);
  const 段 = (await 调用(page)).find((c) => c[0] === "阶段")![2] as { days: number; dayKind: string }[];
  expect(段.map((x) => [x.days, x.dayKind])).toEqual([[10, "工作日"], [15, "自然日"]]);
  await page.close();
}, 30_000);

it("只写金额的段、天数两可：带过去后要点工作日还是自然日才能存", async () => {
  const page = await 开({ 已有阶段: false }, [认("合同总价：人民币 1,000.00 元。", "合同签订后5日内（按工作日计算）支付定金1,000元。")]);
  await 选(page);
  await page.getByTestId("cocr-stage").getByText("工作日还是自然日没分清").waitFor();
  await page.getByRole("button", { name: "确认第 1 段金额" }).click();
  await 确认额(page); await 填(page); await 存钮(page).click();
  await page.getByRole("button", { name: "填付款阶段" }).click();
  const 存段 = page.getByTestId("stage-form").getByRole("button", { name: /保\s*存/ });
  await 存段.waitFor();
  expect(await 存段.isDisabled()).toBe(true);
  await page.getByLabel("第 1 段天数算法").click();
  await page.locator(".ant-select-item-option:visible", { hasText: "工作日" }).click();
  await expect.poll(() => 存段.isDisabled()).toBe(false);
  await 存段.click();
  await expect.poll(async () => (await 调用(page)).some((c) => c[0] === "阶段")).toBe(true);
  expect(((await 调用(page)).find((c) => c[0] === "阶段")![2] as object[])[0]).toMatchObject({ days: 5, dayKind: "工作日" });
  await page.close();
}, 30_000);

it("填好后改了数没确认就点填进去：核对单不关，点名哪一项", async () => {
  const page = await 开();
  await 选(page); await 确认额(page); await 填(page);
  await page.getByRole("button", { name: "看核对单" }).click();
  await page.getByLabel("合同金额确认数").fill("2000"); await 填(page);
  await page.getByText("合同金额改过还没确认").waitFor();
  expect(await page.getByTestId("cocr-sheet").isVisible()).toBe(true);
  await 确认额(page); await 填(page);
  await expect.poll(async () => (await 数格(page).inputValue()).replace(/,/g, "")).toMatch(/^2000/);
  await page.close();
}, 30_000);

const 币行 = (page: Page) => page.getByTestId("contract-form").locator(".pc-form-row").nth(1).innerText();
/** 等要选的那一项出来、高亮了再回车：点开就回车有时没选中（下拉框在动，鼠标点不稳） */
const 选币 = async (page: Page, 码: string) => { const f = page.getByTestId("contract-form").getByLabel("合同币种"); await f.click(); await f.fill(码); await page.locator(".ant-select-item-option-active:visible", { hasText: 码 }).waitFor(); await f.press("Enter"); };
const 美元单 = () => 认("合同总价：USD 10,000.00。");

it("复审一：手填了金额、币种自己定了，点「填进去」不许改币种，旁边写认出的值", async () => {
  const page = await 开({ 已有阶段: false }, [美元单()]);
  await 选(page);
  await page.getByTestId("cocr-sheet").waitFor();
  await page.getByRole("button", { name: "先不填" }).click();
  await 数格(page).fill("72000");
  // 认出了币种就没有「就用」；人在表单里自己选
  const 就用 = page.getByRole("button", { name: /就用/ });
  if (await 就用.count()) await 就用.click(); else await 选币(page, "CNY");
  await page.getByRole("button", { name: "看核对单" }).click();
  await 填(page);
  await page.getByTestId("cocr-diff").first().waitFor();
  expect(await 币行(page)).toContain("人民币");
  expect(await 币行(page)).not.toContain("美元");
  expect((await page.getByTestId("cocr-diff").allInnerTexts()).join()).toContain("USD");
  await page.close();
}, 30_000);

it("复审二：改过数的美元金额，去掉文件后还是美元", async () => {
  const page = await 开({ 已有阶段: false }, [美元单()]);
  await 选(page); await 确认额(page);
  const 认币 = page.getByRole("button", { name: "确认币种" });
  if (await 认币.count()) await 认币.click();
  await 填(page);
  await 数格(page).fill("10500");
  await page.getByRole("button", { name: "去掉文件" }).click();
  expect((await 数格(page).inputValue()).replace(/,/g, "")).toMatch(/^10500/);
  expect(await 币行(page)).toContain("美元");
  await 存钮(page).click();
  await expect.poll(async () => (await 调用(page)).length).toBe(1);
  expect((await 调用(page))[0][2]).toMatchObject({ amount: 10500, currency: "USD" });
  await page.close();
}, 30_000);

it("识别带进来的整对：换文件就清空、币种要重选，不退回默认币", async () => {
  const page = await 开({ 已有阶段: false }, [美元单(), { ok: false, error: "识别的人多" }]);
  await 选(page); await 确认额(page);
  await 填(page);
  await 选(page, "另一份.pdf");
  await page.getByText("识别的人多").waitFor();
  expect(await 数格(page).inputValue()).toBe("");
  expect(await 币行(page)).not.toMatch(/人民币|美元/);
  await 数格(page).fill("5");
  expect(await 存钮(page).isDisabled()).toBe(true);
  await 选币(page, "EUR");
  await expect.poll(() => 存钮(page).isDisabled()).toBe(false);
  await page.close();
}, 30_000);

it("附件没传上点「再传一次」：查过没有这一份就真的再传", async () => {
  const page = await 开();
  await 选(page); await 确认额(page); await 填(page);
  await page.evaluate(() => { (window as unknown as W).__回 = { 传: { ok: false, error: "编造的断网" } }; });
  await 存钮(page).click();
  await page.getByText("附件没传上：编造的断网").waitFor();
  await page.evaluate(() => { (window as unknown as W).__回 = {}; });
  await page.getByRole("button", { name: "再传一次" }).click();
  await page.getByText("合同附件已传上").waitFor();
  expect((await 调用(page)).filter((c) => c[0] === "传").length).toBe(2);
  await page.close();
}, 30_000);

const 先填后传 = async (结果: object) => {
  const page = await 开({ 已有阶段: false }, [结果]);
  await page.getByRole("button", { name: "新增合同" }).click();
  await 数格(page).fill("72000");
  await 选(page);
  await page.getByTestId("cocr-sheet").waitFor();
  await page.getByRole("button", { name: "先不填" }).click();
  return page;
};

it.each([
  ["认出美元", () => 美元单(), "请点一下确认币种"],
  ["没认出币种", () => 果({ 币种: 没币, 总金额: { 值: 1000, 把握: "要核对", 原文: "总价 1000", 页: 1, 候选: [{ ...候(1000), 币: null }] } }), "没看出合同币种，请点一下确认"],
] as [string, () => object, string][])("币种还是默认值、%s：保存拦住，再点一次人民币就放行", async (_名, 造, 话) => {
  const page = await 先填后传(造());
  expect(await 存钮(page).isDisabled()).toBe(true);
  expect(await page.getByTestId("contract-cur-why").innerText()).toBe(话);
  await 选币(page, "CNY");
  await expect.poll(() => 存钮(page).isDisabled()).toBe(false);
  expect(await page.getByTestId("contract-cur-why").count()).toBe(0);
  await page.close();
}, 30_000);

it("认出的就是人民币、或没传文件：默认币种不拦", async () => {
  const page = await 先填后传(果());
  expect(await 存钮(page).isDisabled()).toBe(false);
  await page.getByRole("button", { name: "去掉文件" }).click();
  expect(await 存钮(page).isDisabled()).toBe(false);
  await page.close();
}, 30_000);

const 中话 = "还在看合同上的币种，请点一下选对币种，或等认完";
const 没话 = "没看出合同币种，请点一下确认";
const 拦着 = async (page: Page, 话: string) => {
  await expect.poll(async () => (await page.getByTestId("contract-cur-why").allInnerTexts()).join()).toBe(话);
  expect(await 存钮(page).isDisabled()).toBe(true);
};
const 放着 = async (page: Page) => {
  await expect.poll(() => 存钮(page).isDisabled()).toBe(false);
  expect(await page.getByTestId("contract-cur-why").count()).toBe(0);
};
/** 接口先不回；返回的函数调了才回 */
const 压着 = async (page: Page) => {
  let 放!: (v: object) => void;
  const 等 = new Promise<object>((r) => { 放 = r; });
  await page.route("**/api/contract/ocr**", async (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(await 等) }));
  return 放;
};
const 开填 = async (识别: object | null = { 已有阶段: false }, 队: object[] = []) => {
  const page = await 开(识别, 队);
  await page.getByRole("button", { name: "新增合同" }).click();
  await 数格(page).fill("72000");
  return page;
};

it("正在认时手填金额：保存拦住并写明；认完是人民币不用点就放行", async () => {
  const page = await 开填();
  const 回 = await 压着(page);
  await 选(page);
  await 拦着(page, 中话);
  回(果());
  await page.getByTestId("cocr-sheet").waitFor();
  await 放着(page);
  await page.close();
}, 30_000);

it("正在认时点过币种就放行", async () => {
  const page = await 开填();
  const 回 = await 压着(page);
  await 选(page);
  await 拦着(page, 中话);
  await 选币(page, "CNY");
  await 放着(page);
  回(果());
  await page.close();
}, 30_000);

it.each([
  ["识别忙", { ok: true, 忙: true, 提示: "编造的忙", 总金额: { 值: null, 候选: [] } }],
  ["认不成（加密、损坏、超时回的错）", { ok: false, error: "编造的打不开" }],
] as [string, object][])("%s：手填的默认币要点一下才能存", async (_名, 回话) => {
  const page = await 开填({ 已有阶段: false }, [回话]);
  await 选(page);
  await 拦着(page, 没话);
  await 选币(page, "CNY");
  await 放着(page);
  await page.close();
}, 30_000);

it("断网、超过大小：同样要点一下；去掉文件就不拦", async () => {
  const page = await 开填();
  await page.route("**/api/contract/ocr**", (r) => r.abort());
  await 选(page);
  await 拦着(page, 没话);
  await page.getByRole("button", { name: "去掉文件" }).click();
  await 放着(page);
  await page.getByTestId("cocr-input").setInputFiles({ name: "大.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  await 拦着(page, 没话);
  await page.close();
}, 30_000);

it("识别功能没开、外贸项目（服务端都不给识别入口）：默认币种照旧能存", async () => {
  const page = await 开填(null);
  expect(await page.getByTestId("cocr-input").count()).toBe(0);
  await 放着(page);
  await page.close();
}, 30_000);


const 缩放 = async (page: Page, 宽: number) => { await page.setViewportSize({ width: 宽, height: 900 }); await page.locator(`[data-shell="${宽 < 768 ? "narrow" : "wide"}"]`).waitFor({ state: "attached" }); };
const 换项目 = (page: Page, id: string) => page.evaluate(([a]) => (window as unknown as W).__render(a as object, null), [{ ...卡({ 已有阶段: false }), projectId: id }]);

for (const [名, 起, 到] of [["电脑缩到手机宽再拉回", 1440, 390], ["手机横过来再转回", 390, 844]] as const) {
  it(`${名}：核对单、认出的数、手填的合同号、已选文件都在`, async () => {
    const page = await 开({ 已有阶段: false }, [果()], 起);
    await page.getByRole("button", { name: "新增合同" }).click();
    await 号格(page).fill("手填-9");
    await 选(page);
    await page.getByTestId("cocr-sheet").waitFor();
    await 确认额(page);
    for (const 宽 of [到, 起]) {
      await 缩放(page, 宽);
      await page.getByTestId("cocr-sheet").waitFor();
      expect(await 号格(page).inputValue()).toBe("手填-9");
      expect(await page.getByTestId("cocr-file").innerText()).toContain("编造.pdf");
    }
    await 填(page);
    await expect.poll(() => 数格(page).inputValue()).toBe("1,000");
    await page.close();
  }, 30_000);
}

it("正在认的时候缩窗：不中止，结果照样出来", async () => {
  const page = await 开({ 已有阶段: false }, [], 1440);
  let 放!: () => void;
  const 等 = new Promise<void>((r) => { 放 = r; });
  await page.route("**/api/contract/ocr**", async (r) => { await 等; await r.fulfill({ contentType: "application/json", body: JSON.stringify(果()) }); });
  await 选(page);
  await page.getByText("正在认").waitFor();
  await 缩放(page, 390);
  await page.getByText("正在认").waitFor();
  放();
  await page.getByTestId("cocr-sheet").waitFor();
  await page.close();
}, 30_000);

it("没在识别、只手填时缩窗内容还在；换项目不带过去，换回来也是空的", async () => {
  const page = await 开(null, [], 1440);
  await page.getByRole("button", { name: "新增合同" }).click();
  await 号格(page).fill("手填-9");
  await 数格(page).fill("700");
  await 缩放(page, 390);
  expect([await 号格(page).inputValue(), await 数格(page).inputValue()]).toEqual(["手填-9", "700"]);
  await 换项目(page, "p2");
  await page.getByRole("button", { name: "新增合同" }).waitFor();
  expect(await page.getByTestId("contract-form").count()).toBe(0);
  await 换项目(page, "p1");
  await page.getByRole("button", { name: "新增合同" }).waitFor();
  expect(await page.getByTestId("contract-form").count()).toBe(0);
  await page.close();
}, 30_000);
