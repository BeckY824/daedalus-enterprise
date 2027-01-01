/**
 * 操作日志里 AI 补画像那条的展开（AuditProfileUndo，D2）：
 *   - 确认写入的本人、可撤、项目还管得了：有「退回 / 整次撤销」，下一步灰字照出
 *   - 系统管理员看（本人 = false）：没有任何按钮，只有每一项的去向和下一步
 *   - 带了自动推进（可撤 = false）：不再整块不显示，写状态 + 下一步，没有按钮
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "d2-audit-undo", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "import React from 'react';export default function Link({href,children,prefetch,...p}){return React.createElement('a',{href,...p},children)}");
  stub(/board-fill-action$|\/project-actions$|project-profile-actions$|projects\/actions$/, "export const 取补画像撤销态Action=async()=>window.__记录;export const 撤回补画像Action=async()=>({ok:true,退了:[],没退:[],全退:true});export const 补填项目底价=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "js", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import Undo from '@/app/(app)/settings/AuditProfileUndo';
    createRoot(document.getElementById('root')).render(<Undo id="a1"/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 项 = [{ 键: "budgetLevel", 名: "预算能力", 旧文: "—", 新文: "预算充足" }, { 键: "priceSense", 名: "价格感知", 旧文: "—", 新文: "价格认可" }];
const 基 = { 号: "n1", 项目: "p1", customerId: "c1", 画像项: 项, 项态: {}, 可撤: true, 只读: false, 本人: true, 指引: { 改过: {} } };
async function 开(记录: object) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://u.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://u.test");
  await page.evaluate((r) => { Reflect.set(window, "__记录", r); }, 记录);
  await page.addScriptTag({ content: bundle });
  return page;
}

it("本人、可撤：有退回和整次撤销", async () => {
  const page = await 开(基);
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button", { hasText: "退回" }).waitFor();
    expect(await page.locator(".prof-undo-all").count()).toBe(1);
  } finally { await page.close(); }
});

it("系统管理员看（本人 = false）：没有按钮，改过的下一步照出", async () => {
  const 句 = "张三 11-29 14:05 改过，现在是「预算不足」。要改请找改它的 张三 改回来，你也可以在项目画像里直接改这一项";
  const page = await 开({ ...基, 本人: false, 项态: { budgetLevel: "改过" }, 指引: { 改过: { budgetLevel: 句 } } });
  try {
    const 行 = page.locator("[data-testid=prof-undo-hint-budgetLevel]");
    await 行.waitFor();
    expect(await 行.innerText()).toBe(句);
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("系统管理员看且项目还管得了（只读 = false）也不出按钮：只有本人能撤", async () => {
  const page = await 开({ ...基, 本人: false, 只读: false });
  try {
    await page.locator("[data-testid=prop-done-items]").waitFor();
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("带了自动推进（可撤 = false）：日志里也显示状态 + 下一步，没有按钮", async () => {
  const 话 = "画像项可在项目画像里逐项直接改；这次推进的节点你有权限直接在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退），也可找项目负责人 李四 退";
  const page = await 开({ ...基, 可撤: false, 指引: { 改过: {}, 推进: 话 } });
  try {
    await page.locator("[data-testid=prof-undo-push]", { hasText: "这次写入已自动推进了节点，整次不能撤" }).waitFor();
    expect(await page.locator("[data-testid=prof-undo-hint-push]").innerText()).toBe(话);
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("本人但项目已转走（只读 = true）：无按钮，状态 + 下一步", async () => {
  const page = await 开({ ...基, 只读: true, 指引: { 改过: {}, 项目: { 状态: "项目已转给 李四，这里不能再退回", 下一步: "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」" } } });
  try {
    await page.locator("[data-testid=prof-undo-hint-project]", { hasText: "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」" }).waitFor();
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("系统管理员看（本人 = false）且写入人已管不了：第三人称原因 + 下一步，无按钮", async () => {
  const page = await 开({ ...基, 本人: false, 只读: true, 指引: { 改过: {}, 项目: { 状态: "项目已转给 李四，写入人不能再退回", 下一步: "要改请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」" } } });
  try {
    await page.locator("[data-testid=prof-undo-pool]", { hasText: "项目已转给 李四，写入人不能再退回" }).waitFor();
    expect(await page.locator("[data-testid=prof-undo-hint-project]").innerText()).toBe("要改请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」");
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});
