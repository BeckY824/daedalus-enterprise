/**
 * 开票页「导入核对表」界面（T-0611）：没点确认不写；连点只提交一次；断了留「接着写」；撤回要原因；390 宽不横滚、不摆上传。数据都是编的。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "recon-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1}});");
  stub(/^\.\/recon-actions$|^@\/packs\/finance\/ui\/invoicing\/recon-actions$/, `
    const 段=(名)=>async(...a)=>{window.__调.push([名,...a]);await new Promise(r=>setTimeout(r,20));return window.__果[名].shift()};
    export const 写核对表一段=段('写'), 撤核对表一段=段('撤');`);
  stub(/^\.\/import-unfixed-actions$|^@\/packs\/finance\/ui\/settings\/import-unfixed-actions$/, "export const 导入没固定名单=async()=>({ok:true,单:null});");
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^@\/components\/NavProgress$/, "export const LinkPending=()=>null;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ReconImport from '@/packs/finance/ui/invoicing/ReconImport';
    createRoot(document.getElementById('root')).render(<App><ReconImport 批次们={window.__批||[]} 还有更早={!!window.__早}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 位 = { 页: "主表", 行号: 2, 客户: "编造客户有限公司".repeat(6), 订单: "编造订单甲" };
const 预览 = { ok: true, 摘要: "abc", 带确认: false, 含确认: false, 另没写: { 格: 2, 行: 1 }, 提示: [], 会固定: [{ 编号: "o1", 客户: "编造", 订单: "甲" }], 提成已固定: [], 外币缺汇率: [], 备注们: [],
  整行不写: [{ ...位, 行号: 9, 因: "白底的格被改过" }],
  计数: { 要写: 1, 已是: 2, 以系统为准: 1, 不写: 0, 暂缓: 1, 单: 1 },
  格们: [
    { ...位, 键: "键一", 字段: "结算金额", 原: "900.5", 现: "900.5", 新: "905", 结果: "要写", 因: null },
    { ...位, 键: "键二", 字段: "居间费", 原: "10", 现: "12", 新: "15", 结果: "以系统为准", 因: "导出后系统里改过" },
    { ...位, 键: "键三", 字段: "结算确认状态", 原: "待确认", 现: "待确认", 新: "已确认", 结果: "暂缓", 因: "确认结算这次先不写" },
  ] };
const 批 = { id: "b1", 谁: "测试财务", 时刻: "某天 09:00", 状态: "没写完", 走到: 1, 总步: 4, 写成步: 1, 没写步: 0, 在动: false, 不能撤: null };
const 写果 = (完了: boolean) => ({ ok: true, 批次Id: "b1", 完了, 写成步: 完了 ? 4 : 1, 总步: 4, 没写: [], 红字们: [], 固定了: 0, 预演会固定: 0, 另没写: { 格: 2, 行: 1, 格们: [{ 页: "主表", 行号: 2, 字段: "居间费", 因: "导出后系统里改过" }, { 页: "主表", 行号: 2, 字段: "结算确认状态", 因: "确认结算这次先不写" }], 行们: [{ 页: "主表", 行号: 9, 因: "白底的格被改过" }] } });
const 全写了 = { 另没写: { 格: 0, 行: 0, 格们: [], 行们: [] } };
async function 打开(宽: number, { 批次 = [] as unknown[], 果 = {} as Record<string, unknown[]>, 确认错 = "", 看 = 预览 as object, 早 = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const 提交: string[] = [], errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://inv.test/**", (r) => {
    if (!r.request().url().includes("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    const 体 = r.request().postDataBuffer()!.toString("utf8"), 确认 = 体.includes("看过固定");
    提交.push(确认 ? 体 : "预览");
    if (确认 && 确认错) return r.fulfill({ status: 400, json: { error: 确认错 } });
    return r.fulfill({ json: 确认 ? { ok: true, 批次Id: "b1" } : 看 });
  });
  await page.goto("http://inv.test/");
  await page.evaluate(([批次, 果, 早]) => Object.assign(window, { __批: 批次, __果: 果, __早: 早, __调: [] }), [批次, 果, 早] as const);
  await page.addStyleTag({ content: `${读全局样式().match(/:root\s*\{[^}]*\}/g)?.join("\n") ?? ""}\n${fs.readFileSync("src/packs/finance/ui/invoicing/invoicing-page.css", "utf8")}` });
  await page.addScriptTag({ content: bundle });
  return { page, 提交, errors, 调: () => page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调) };
}
const 选表 = async (page: Page) => {
  await page.getByRole("button", { name: "导入核对表" }).click();
  await page.locator("input[type=file]").setInputFiles({ name: "编造.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
  await page.getByText("这次会改").waitFor();
};

it("先看到从多少改成多少，没点确认不写；连点确认只提交一次，分段写到完", async () => {
  const { page, 提交, errors, 调 } = await 打开(1280, { 果: { 写: [写果(false), 写果(true)] } });
  await 选表(page);
  const 框 = page.locator(".ant-modal-body");
  for (const 字 of ["900.5", "905", "以系统为准，不改 1 格", "系统现在 12", "这次先不写 1 格", "整行没收 1 行"]) expect(await 框.innerText()).toContain(字);
  expect(await 框.innerText()).not.toContain("会当场固定提成"); // 没开放确认，不说会固定
  expect([提交, await 调()]).toEqual([["预览"], []]);
  await page.getByRole("button", { name: "确认写入 1 格" }).evaluate((b: HTMLElement) => { b.click(); b.click(); b.click(); });
  await page.getByText("写完了").waitFor();
  expect(提交).toHaveLength(2);
  expect(提交[1]).toContain('["键一"]');
  expect(await 调()).toEqual([["写", "b1"], ["写", "b1"]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("有没写的：预览顶上和写完都说几格几行，点得到是哪些、为什么；全写成就不说", async () => {
  const { page, errors } = await 打开(1280, { 果: { 写: [写果(true)] } });
  await 选表(page);
  const 条 = page.getByTestId("recon-left");
  expect(await 条.innerText()).toContain("另有 2 格、1 行没写");
  expect(await 条.evaluate((e) => !!(e.compareDocumentPosition(document.querySelector(".recon-list")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await page.setViewportSize({ width: 1280, height: 320 });
  await 条.getByRole("button", { name: "看是哪些" }).click();
  await expect.poll(() => page.getByText("以系统为准，不改 1 格").evaluate((e) => { const r = e.getBoundingClientRect(), b = document.querySelector(".ant-modal-body")!.getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; })).toBe(true);
  await page.getByRole("button", { name: "确认写入 1 格" }).click();
  await page.getByText("写完了").waitFor();
  expect(await 条.innerText()).toContain("另有 2 格、1 行没写");
  const 文 = await page.locator(".ant-modal-body").innerText();
  for (const 字 of ["主表 第 2 行：居间费", "导出后系统里改过", "确认结算这次先不写", "主表 第 9 行：整行", "白底的格被改过"]) expect(文).toContain(字);
  expect(errors).toEqual([]);
  await page.close();
  const 乙 = await 打开(1280, { 看: { ...预览, ...全写了, 整行不写: [], 格们: 预览.格们.slice(0, 1) }, 果: { 写: [{ ...写果(true), ...全写了 }] } });
  await 选表(乙.page);
  expect(await 乙.page.locator(".ant-modal-body").innerText()).not.toMatch(/行没写|格没写/);
  await 乙.page.getByRole("button", { name: "确认写入 1 格" }).click();
  await 乙.page.getByText("写完了").waitFor();
  expect(await 乙.page.locator(".ant-modal-body").innerText()).not.toMatch(/行没写|格没写/);
  await 乙.page.close();
});

it("含回款确认：确认写入之前就说只有系统管理员能撤；不含不说", async () => {
  const 甲 = await 打开(1280);
  await 选表(甲.page);
  expect(await 甲.page.getByTestId("recon-confirm-note").count()).toBe(0);
  await 甲.page.close();
  const { page, 提交 } = await 打开(1280, { 看: { ...预览, 含确认: true } });
  await 选表(page);
  expect(await page.getByTestId("recon-confirm-note").innerText()).toContain("写入后只有系统管理员能撤回这一批");
  expect(提交).toEqual(["预览"]);
  await page.close();
});

it("还有更早写完的：列表底下说找系统管理员；没有不说", async () => {
  for (const 早 of [true, false]) {
    const { page } = await 打开(1280, { 批次: [{ ...批, 状态: "写完了" }], 早 });
    await page.getByRole("button", { name: "导入核对表" }).click();
    await page.locator("[data-batch=b1]").waitFor();
    expect(await page.getByText("更早的在页面上撤不了，要由系统管理员在服务器上撤").count()).toBe(早 ? 1 : 0);
    await page.close();
  }
});

it("写完后断了再进来：没有没写成的步，也能点「看结果」看到还有格没写", async () => {
  const { page } = await 打开(1280, { 批次: [{ ...批, 状态: "写完了", 走到: 4, 写成步: 4 }], 果: { 写: [写果(true)] } });
  await page.getByRole("button", { name: "导入核对表" }).click();
  await page.locator("[data-batch=b1]").getByRole("button", { name: "看结果" }).click();
  await page.getByText("写完了：").waitFor();
  expect(await page.getByTestId("recon-left").innerText()).toMatch(/没写/);
  await page.close();
});

it("确认被拒：说原因、留在预览，不往下写", async () => {
  const { page, 调 } = await 打开(1280, { 确认错: "测试财务正在写入一批核对表" });
  await 选表(page);
  await page.getByRole("button", { name: "确认写入 1 格" }).click();
  await page.getByText("正在写入一批核对表").waitFor();
  expect(await 调()).toEqual([]);
  expect(await page.getByText("这次会改").isVisible()).toBe(true);
  await page.close();
});

it("写到一半停下：说明能接着写，不自己重试", async () => {
  const { page, 调 } = await 打开(1280, { 批次: [批], 果: { 写: [写果(false), { ok: false, error: "中途停下了" }] } });
  await page.getByRole("button", { name: "核对表没做完" }).click();
  await page.getByRole("button", { name: "接着写" }).click();
  await page.getByText("还没写完，已写的都记着").waitFor();
  await page.getByText("中途停下了").waitFor();
  expect(await 调()).toHaveLength(2);
  await page.close();
});

it("撤回要写原因才能点；有确认的批次灰着并说原因", async () => {
  const { page, 调 } = await 打开(1280, { 批次: [{ ...批, 状态: "写完了" }, { ...批, id: "b2", 状态: "写完了", 不能撤: "只有系统管理员能撤回" }], 果: { 撤: [{ ok: true, 批次Id: "b1", 完了: true, 撤了步: 4, 留下: [] }] } });
  await page.getByRole("button", { name: "导入核对表" }).click();
  expect(await page.locator("[data-batch=b2]").getByRole("button", { name: /^撤\s*回$/ }).isDisabled()).toBe(true);
  await page.locator("[data-batch=b1]").getByRole("button", { name: /^撤\s*回$/ }).click();
  const 键 = page.getByRole("button", { name: "确认撤回这一批" });
  expect(await 键.isDisabled()).toBe(true);
  await page.getByLabel("撤回原因").fill("导错了");
  await 键.click();
  await page.getByText("撤完了").waitFor();
  expect(await 调()).toEqual([["撤", "b1", "导错了"]]);
  await page.close();
});

it("390 宽：没有没做完的批次不出入口；有就能进、不横滚、不摆上传", async () => {
  const 甲 = await 打开(390);
  await 甲.page.locator("button").first().waitFor({ state: "attached" });
  expect(await 甲.page.getByRole("button", { name: "导入核对表" }).isVisible()).toBe(false);
  await 甲.page.close();
  const { page } = await 打开(390, { 批次: [批] });
  await page.getByRole("button", { name: "核对表没做完" }).click();
  await page.getByRole("button", { name: "接着写" }).waitFor();
  expect(await page.getByRole("button", { name: "选择核对表" }).isVisible()).toBe(false);
  expect(await page.evaluate(() => { const b = document.querySelector(".ant-modal-body")!; return [document.documentElement.scrollWidth <= innerWidth, b.scrollWidth <= b.clientWidth]; })).toEqual([true, true]);
  // 开着预览时窗口变窄，也不横滚
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("input[type=file]").setInputFiles({ name: "编造.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
  await page.getByText("这次会改").waitFor();
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => { const b = document.querySelector(".ant-modal-body")!; return [document.documentElement.scrollWidth <= innerWidth, b.scrollWidth <= b.clientWidth]; })).toEqual([true, true]);
  await page.close();
});

it("不能接着写的批次：「接着写」灰着、写明原因，撤回照样能点；点的时候才被拒的回到列表、不说「可以接着写」（T-0836）", async () => {
  const 话 = "开着某个开关，这一批不能接着写，先撤回再重新导入";
  const 甲 = await 打开(390, { 批次: [{ ...批, 不能写: 话 }] });
  await 甲.page.getByRole("button", { name: "核对表没做完" }).click();
  const 行 = 甲.page.locator("[data-batch=b1]");
  expect(await 行.getByRole("button", { name: "接着写" }).isDisabled()).toBe(true);
  expect(await 行.getByRole("button", { name: /^撤\s*回$/ }).isDisabled()).toBe(false);
  expect(await 行.innerText()).toContain(话);
  expect(await 甲.page.evaluate(() => { const b = document.querySelector(".ant-modal-body")!; return b.scrollWidth <= b.clientWidth; })).toBe(true);
  await 甲.page.close();
  const 乙 = await 打开(1280, { 批次: [批], 果: { 写: [{ ok: false, 不能写: true, error: 话 }] } });
  await 乙.page.getByRole("button", { name: "核对表没做完" }).click();
  await 乙.page.getByRole("button", { name: "接着写" }).click();
  await 乙.page.getByRole("alert").getByText(话).waitFor();
  expect(await 乙.page.locator("[data-batch=b1]").isVisible()).toBe(true);
  expect(await 乙.page.locator(".ant-modal-body").innerText()).not.toContain("可以接着写");
  await 乙.page.close();
});
