/**
 * 设置 → 业务配置 →「能力评估权重」卡（P2 6.1）：默认五项各 20、合计 100；改到不是 100 红字提示 + 保存灰着；
 * 改成 100 能保存、交给服务器动作的是五个数；非系统管理员只读（输入灰、没有保存键）；读不到（非企业版）不画。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ability-weights-card", setup(b) {
  b.onResolve({ filter: /\/ability-actions$/ }, () => ({ path: "act", namespace: "qa" }));
  b.onLoad({ filter: /.*/, namespace: "qa" }, () => ({ resolveDir: process.cwd(), loader: "js", contents: `
    export async function 读能力权重(){ return window.__概况 ?? null }
    export async function 设能力权重(w){ window.__calls.push(w); const v=(window.__概况.当前.版本)+1; window.__概况={...window.__概况,当前:{版本:v,权重:w}}; return {ok:true,概况:window.__概况} }` }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Card from '@/app/(app)/settings/AbilityWeightsCard';
    window.__calls=[];
    createRoot(document.getElementById('root')).render(<App><Card/></App>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 概况 = (能改: boolean, 版本 = 0, 权重 = [20, 20, 20, 20, 20], 只读原因?: string) => ({ 能改, 只读原因, 维度: ["维度一", "维度二", "维度三", "维度四", "维度五"], 当前: { 版本, 权重 } });
async function open(g: unknown): Promise<Page> {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://abw.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://abw.test/");
  await page.evaluate((x) => { Reflect.set(window, "__概况", x); }, g);
  await page.addScriptTag({ content: bundle });
  return page;
}

it("默认五项各 20、合计 100%、保存灰着、显示默认版", async () => {
  const page = await open(概况(true));
  await page.getByTestId("ability-weights").waitFor();
  for (const 名 of ["维度一", "维度二", "维度三", "维度四", "维度五"]) expect(await page.getByLabel(`${名}权重`).inputValue()).toBe("20");
  expect(await page.getByTestId("ability-weights-sum").innerText()).toContain("合计 100%");
  expect(await page.getByTestId("ability-weights-save").isDisabled()).toBe(true);
  expect(await page.getByTestId("ability-weights-ver").innerText()).toContain("默认各 20%");
  await page.close();
});
it("改到不是 100：红字说差多少、保存灰；改成 100 能存，交的是五个数，版本变 1", async () => {
  const page = await open(概况(true));
  await page.getByTestId("ability-weights").waitFor();
  await page.getByLabel("维度一权重").fill("30");
  await expect.poll(() => page.getByTestId("ability-weights-sum").innerText()).toContain("多了 10");
  expect(await page.getByTestId("ability-weights-save").isDisabled()).toBe(true);
  await page.getByLabel("维度二权重").fill("10");
  await expect.poll(() => page.getByTestId("ability-weights-sum").innerText()).toContain("合计 100%");
  expect(await page.getByTestId("ability-weights-save").isDisabled()).toBe(false);
  await page.getByTestId("ability-weights-save").click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__calls"))).toEqual([[30, 10, 20, 20, 20]]);
  await expect.poll(() => page.getByTestId("ability-weights-ver").innerText()).toContain("当前第 1 版");
  await page.close();
});
it("非系统管理员：只读，输入灰、没有保存键、提示只有系统管理员能改", async () => {
  const page = await open(概况(false, 2, [40, 10, 10, 20, 20]));
  await page.getByTestId("ability-weights").waitFor();
  expect(await page.getByLabel("维度一权重").inputValue()).toBe("40");
  expect(await page.getByLabel("维度一权重").isDisabled()).toBe(true);
  expect(await page.getByTestId("ability-weights-save").count()).toBe(0);
  expect(await page.getByTestId("ability-weights").innerText()).toContain("只有系统管理员能改");
  await page.close();
});
it("切换视图中：只读，提示按原因写「切换视图中不能改」，提示一行省略带 title", async () => {
  const page = await open(概况(false, 0, [20, 20, 20, 20, 20], "视图"));
  await page.getByTestId("ability-weights").waitFor();
  expect(await page.getByTestId("ability-weights").innerText()).toContain("切换视图中不能改");
  expect(await page.locator(".abw-extra").getAttribute("title")).toBe("切换视图中不能改");
  expect(await page.getByTestId("ability-weights-sum").getAttribute("title")).toContain("合计 100%");
  expect(await page.getByTestId("ability-weights-ver").getAttribute("title")).toContain("默认各 20%");
  await page.close();
});
it("读不到（非企业版回 null）：不画", async () => {
  const page = await open(null);
  await page.waitForTimeout(300);
  expect(await page.getByTestId("ability-weights").count()).toBe(0);
  await page.close();
});
