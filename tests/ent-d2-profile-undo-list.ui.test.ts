/**
 * 补画像「逐项退回 / 整次撤销」共用块（操作记录、项目画像那块共用）：
 *   - 已退的项置灰、其余项能退；没有撤销入口（别人 / 带推进）时只看
 *   - 逐项退：只发那一项；退回「改过」标不能退
 *   - 整次撤销：发空项们，全部标已退后整次撤销按钮消失
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "d2-undo", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){}});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "js", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import List from '@/components/ProfileUndoList';
    const 项=[{键:'budgetLevel',名:'预算能力',旧文:'—',新文:'预算充足'},{键:'priceSense',名:'价格感知',旧文:'—',新文:'价格认可'}];
    window.__渲=(能撤,项态)=>createRoot(document.getElementById('root')).render(<List 撤回={async(p,号,项们)=>{(window.__撤们=window.__撤们||[]).push([p,号,项们??null]);return window.__回(项们)}} 号="n1" projectId="p1" 画像项={项} 项态={项态} 能撤={能撤}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(能撤: boolean, 项态: object, 回 = "return {ok:true,退了:项们??['budgetLevel','priceSense'],没退:[],全退:!项们}") {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://u.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://u.test");
  await page.evaluate(([c, 回]) => { Reflect.set(window, "__回", new Function("项们", 回 as string)); void c; }, [能撤, 回] as const);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([c, t]) => (window as unknown as { __渲: (a: boolean, b: object) => void }).__渲(c as boolean, t as object), [能撤, 项态] as const);
  return page;
}

it("已退的项置灰、其余项能退；逐项退只发那一项", async () => {
  const page = await 开(true, { priceSense: "已退" });
  try {
    await page.locator("[data-testid=prop-done-item-priceSense] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    await page.locator("[data-testid=prop-done-item-budgetLevel] button", { hasText: "退回" }).click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__撤们"))).toEqual([["p1", "n1", ["budgetLevel"]]]);
    expect(await page.locator(".prof-undo-all").count()).toBe(0);
  } finally { await page.close(); }
});

it("没有撤销入口（别人 / 带推进）时只看：不出退回、不出整次撤销", async () => {
  const page = await 开(false, {});
  try {
    await page.locator("[data-testid=prop-done-items]").waitFor();
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("整次撤销：发空项们，退完各项标已退、按钮收起", async () => {
  const page = await 开(true, {});
  try {
    await page.locator(".prof-undo-all").click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__撤们"))).toEqual([["p1", "n1", null]]);
    expect(await page.locator(".prof-undo-all").count()).toBe(0);
  } finally { await page.close(); }
});

it("逐项退遇改过：这一项标不能退并提示，别的项照常能退；别人撤被拒时显示服务端的话", async () => {
  const page = await 开(true, {}, "return 项们&&项们[0]==='budgetLevel'?{ok:false,error:'x',原因:'改过'}:{ok:false,error:'只有确认写入的那位本人能撤销'}");
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[role=alert]", { hasText: "预算能力：这一项写入后又改过，不能退" }).waitFor();
    await page.locator("[data-testid=prop-done-item-priceSense] button").click();
    await page.locator("[role=alert]", { hasText: "只有确认写入的那位本人能撤销" }).waitFor();
  } finally { await page.close(); }
});

it("没经撤回、被改回旧值的项标「已改回原值」，不出退回按钮", async () => {
  const page = await 开(true, { priceSense: "回原值" });
  try {
    await page.locator("[data-testid=prop-done-item-priceSense] .prop-done-item-s", { hasText: "已改回原值" }).waitFor();
    expect(await page.locator("[data-testid=prop-done-item-priceSense] button").count()).toBe(0);
  } finally { await page.close(); }
});

it("390 宽：「写入后又改过，不能退」换到下一行，项名不被挤成省略号", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://u.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='width:300px'></div>" }));
  await page.goto("http://u.test");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __渲: (a: boolean, b: object) => void }).__渲(true, { budgetLevel: "改过" }));
  try {
    const 项 = page.locator("[data-testid=prop-done-item-budgetLevel]");
    await 项.locator(".prop-done-item-s").waitFor();
    const t = await 项.locator(".prop-done-item-t").boundingBox();
    const s = await 项.locator(".prop-done-item-s").boundingBox();
    expect(s!.y).toBeGreaterThanOrEqual(t!.y + t!.height - 1);
    expect(await 项.locator(".prop-done-item-t").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  } finally { await page.close(); }
});
