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
  stub(/^next\/link$/, "import React from 'react';export default function Link({href,children,prefetch,...p}){return React.createElement('a',{href,...p},children)}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "js", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import List from '@/components/ProfileUndoList';
    const 项=[{键:'budgetLevel',名:'预算能力',旧文:'—',新文:'预算充足'},{键:'priceSense',名:'价格感知',旧文:'—',新文:'价格认可'}];
    window.__渲=(能撤,项态,指引)=>createRoot(document.getElementById('root')).render(<List 指引={指引} 客户="c1" 撤回={async(p,号,项们)=>{(window.__撤们=window.__撤们||[]).push([p,号,项们??null]);return window.__回(项们)}} 号="n1" projectId="p1" 画像项={项} 项态={项态} 能撤={能撤}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(能撤: boolean, 项态: object, 回 = "return {ok:true,退了:项们??['budgetLevel','priceSense'],没退:[],全退:!项们}", 指引: object = { 改过: {} }) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://u.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://u.test");
  await page.evaluate(([c, 回]) => { Reflect.set(window, "__回", new Function("项们", 回 as string)); void c; }, [能撤, 回] as const);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([c, t, g]) => (window as unknown as { __渲: (a: boolean, b: object, d: object) => void }).__渲(c as boolean, t as object, g as object), [能撤, 项态, 指引] as const);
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
  const page = await 开(true, {}, "return 项们&&项们[0]==='budgetLevel'?{ok:false,error:'预算能力：这一项写入后又改过，不能退。现在是「预算不足」。要改请在项目画像里直接改这一项',原因:'改过'}:{ok:false,error:'只有确认写入的那位本人能撤销'}");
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

it("撤不掉①：项目转走，状态 + 下一步（灰字，「项目画像」是链接，带 ?project=），不出退回按钮", async () => {
  const page = await 开(false, {}, undefined, { 改过: {}, 项目: { 状态: "项目已转给 李四，这里不能再退回", 下一步: "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」" } });
  try {
    await page.locator("[data-testid=prof-undo-pool]", { hasText: "项目已转给 李四，这里不能再退回" }).waitFor();
    const 行 = page.locator("[data-testid=prof-undo-hint-project]");
    expect(await 行.innerText()).toBe("请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」");
    expect(await 行.locator("a").getAttribute("href")).toBe("/customers/c1?project=p1");
    expect(await 行.locator("a").innerText()).toBe("项目画像");
    expect(await page.locator("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("待裁定：半句换成等裁定，页名链到异议页、不带 ?o=", async () => {
  const 下一步 = "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；你已提异议，等裁定：到「转让与合并异议」页看进度";
  const page = await 开(false, {}, undefined, { 改过: {}, 项目: { 状态: "项目已转给 李四，这里不能再退回", 下一步, 待裁定: true } });
  try {
    const 行 = page.locator("[data-testid=prof-undo-hint-project]");
    await 行.waitFor();
    expect(await 行.innerText()).toBe(下一步);
    const 链 = 行.locator("[data-testid=prof-undo-objection-link]");
    expect(await 链.innerText()).toBe("转让与合并异议");
    expect(await 链.getAttribute("href")).toBe("/objections");
    expect(await 链.getAttribute("href")).not.toContain("?o=");
  } finally { await page.close(); }
});

it("可提：页名链到 /objections?o= 那一行", async () => {
  const 下一步 = "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」";
  const page = await 开(false, {}, undefined, { 改过: {}, 项目: { 状态: "项目已转给 李四，这里不能再退回", 下一步, 异议id: "ob1" } });
  try {
    const 链 = page.locator("[data-testid=prof-undo-objection-link]");
    await 链.waitFor();
    expect(await 链.getAttribute("href")).toBe("/objections?o=ob1");
  } finally { await page.close(); }
});

it("撤不掉②：带了自动推进，写明为什么 + 画像项与节点各从哪改", async () => {
  const 话 = "画像项可在项目画像里逐项直接改；这次推进的节点你有权限直接在项目看板（先切到看板）把这张卡往前一列拖回（只能在同一大阶段内往前退，跨阶段不能退），也可找项目负责人 李四 拖";
  const page = await 开(false, {}, undefined, { 改过: {}, 推进: 话 });
  try {
    await page.locator("[data-testid=prof-undo-push]", { hasText: "这次写入已自动推进了节点，整次不能撤" }).waitFor();
    expect(await page.locator("[data-testid=prof-undo-hint-push]").innerText()).toBe(话);
  } finally { await page.close(); }
});

it("撤不掉③：某一项又被改过，第一行照旧「写入后又改过，不能退」，第二行写谁几点改成了什么；点退回被拒也出这句", async () => {
  const 句 = "张三 11-29 14:05 改过，现在是「预算不足」。要改请找改它的 张三 改回来，你也可以在项目画像里直接改这一项";
  const page = await 开(true, { budgetLevel: "改过" }, undefined, { 改过: { budgetLevel: 句 } });
  try {
    const 项 = page.locator("[data-testid=prop-done-item-budgetLevel]");
    await 项.locator(".prop-done-item-s", { hasText: "写入后又改过，不能退" }).waitFor();
    expect(await 项.locator("[data-testid=prof-undo-hint-budgetLevel]").innerText()).toBe(句);
  } finally { await page.close(); }
  const 二 = await 开(true, {}, "return {ok:false,error:'价格感知：这一项写入后又改过，不能退',原因:'改过',说明:{priceSense:'现在是「闻价止步」。要改请在项目画像里直接改这一项'}}");
  try {
    await 二.locator("[data-testid=prop-done-item-priceSense] button", { hasText: "退回" }).click();
    const 警 = 二.locator("[role=alert]", { hasText: "价格感知：这一项写入后又改过，不能退" });
    await 警.waitFor();
    // 下一步只在该项下面灰字显示一次，错误句里不重复
    expect(await 警.innerText()).toBe("价格感知：这一项写入后又改过，不能退");
    expect(await 二.getByText("现在是「闻价止步」", { exact: false }).count()).toBe(1);
    expect(await 二.locator("[data-testid=prof-undo-hint-priceSense]").innerText()).toBe("现在是「闻价止步」。要改请在项目画像里直接改这一项");
  } finally { await 二.close(); }
});

it("撤不掉②里的「项目看板」是链接（/projects），「项目画像」带 ?project=；两个链接各一个", async () => {
  const 话 = "画像项可在项目画像里逐项直接改；这次推进的节点你有权限直接在项目看板（先切到看板）把这张卡往前一列拖回（只能在同一大阶段内往前退，跨阶段不能退），也可找项目负责人 李四 拖";
  const page = await 开(false, {}, undefined, { 改过: {}, 推进: 话 });
  try {
    const 行 = page.locator("[data-testid=prof-undo-hint-push]");
    await 行.waitFor();
    expect(await 行.locator("a").count()).toBe(2);
    expect(await 行.locator("a", { hasText: "项目看板" }).getAttribute("href")).toBe("/projects");
    expect(await 行.locator("a", { hasText: "项目画像" }).getAttribute("href")).toBe("/customers/c1?project=p1");
  } finally { await page.close(); }
});

it("看者打不开项目（指引.可看 = false）：「项目画像」留纯文字不做链接，句子照出", async () => {
  const 句 = "写入后又被改过，请找 李四 在项目画像里改";
  const page = await 开(false, { budgetLevel: "改过" }, undefined, { 改过: { budgetLevel: 句 }, 可看: false });
  try {
    const 行 = page.locator("[data-testid=prof-undo-hint-budgetLevel]");
    expect(await 行.innerText()).toBe(句);
    expect(await 行.locator("a").count()).toBe(0);
  } finally { await page.close(); }
});

import fs from "node:fs";
it("手机（≤767）下一步灰字里的行内链接扩大命中区到 ≥44（伪元素扩区，不改行高）", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
  const m = css.match(/@media \(max-width: 767px\) \{ \.prop-done-item-h \.cli-link, \.prop-done-item-hi \.cli-link \{[^}]*\} \.prop-done-item-h \.cli-link::after, \.prop-done-item-hi \.cli-link::after \{([^}]*)\} \}/);
  expect(m).not.toBeNull();
  expect(m![1]).toMatch(/height: 44px/);
  expect(m![1]).not.toMatch(/!important/);
});

it("桌面 240 宽：灰字里「项目画像」「项目看板」链接不折行；整次撤销在扩区之上", async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://u.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='width:240px'></div>" }));
  await page.goto("http://u.test");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  const 话 = "画像项请找某某某某某某在项目画像里逐项直接改；节点要退回，请找项目负责人在项目看板把这张卡往前一列拖";
  await page.evaluate((g) => (window as unknown as { __渲: (a: boolean, b: object, d: object) => void }).__渲(true, { budgetLevel: "改过" }, g), { 改过: {}, 推进: 话 } as object);
  try {
    const 链 = page.locator("[data-testid=prof-undo-hint-push] a");
    await 链.nth(1).waitFor();
    for (let i = 0; i < 2; i++) expect(await 链.nth(i).evaluate((e) => e.getClientRects().length)).toBe(1);
    const z = await page.locator(".prof-undo-all").evaluate((e) => { const c = getComputedStyle(e); return [c.position, c.zIndex]; });
    expect(z).toEqual(["relative", "1"]);
  } finally { await page.close(); }
});

it("回执行内版本：容器带 prop-done-item-hi 扩区类（不带 -h，布局不变），样式表覆盖它", async () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../src/components/ProfileUndoHint.tsx"), "utf8");
  expect(src).toMatch(/行内 \? "prop-done-item-hi" : "prop-done-item-h"/);
  const css = fs.readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
  expect(css).toMatch(/\.prop-done-item-hi \.cli-link \{ display: inline-block; white-space: nowrap; \}/);
  expect(css).toMatch(/\.prof-undo-all \{ position: relative; z-index: 1; \}/);
});

it("390 宽：灰字里「项目画像」「项目看板」链接不折行（单段命中区 ≥44），长句不横滚", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://u.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='width:300px'></div>" }));
  await page.goto("http://u.test");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  const 话 = "画像项请找 某某某某某某某某 在项目画像里逐项直接改；节点要退回，请找项目负责人或系统管理员在项目看板（先切到看板）把这张卡往前一列拖（只能在同一大阶段内往前退，跨阶段不能退）";
  await page.evaluate((g) => (window as unknown as { __渲: (a: boolean, b: object, d: object) => void }).__渲(false, {}, g), { 改过: {}, 推进: 话 } as object);
  try {
    const 链 = page.locator("[data-testid=prof-undo-hint-push] a");
    await 链.nth(1).waitFor();
    expect(await 链.count()).toBe(2);
    for (let i = 0; i < 2; i++) {
      expect(await 链.nth(i).evaluate((e) => e.getClientRects().length)).toBe(1);
      const 区 = await 链.nth(i).evaluate((e) => parseFloat(getComputedStyle(e, "::after").height));
      expect(区).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});
