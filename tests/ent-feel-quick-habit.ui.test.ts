/** T-1095：AI 框快捷提问按本人常用排前——只记在本浏览器、按账号分开；没点过照旧顺序。 */
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import AiQuickAsks from '@/components/AiQuickAsks';import {useQuickHabit} from '@/lib/quick-habit';
    const 原=[{label:'总结这位客户',动作:()=>{window.__做='总结'}},{label:'起草跟进话术',问:'起草'},{label:'现在卡在哪',问:'卡'}];
    function 页({人}){const 项=useQuickHabit(人)(原);return <AiQuickAsks 项={项} 问={(q)=>{window.__做=q}}/>}
    let root;window.__画=(人)=>{root?.unmount();root=createRoot(document.getElementById('root'));root.render(<页 人={人}/>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(page: Page, 人: string) {
  await page.goto("http://habit.test/");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => (window as unknown as { __画: (v: string) => void }).__画(v), 人);
  await page.getByRole("group", { name: "快捷提问" }).waitFor();
}
const 顺序 = (page: Page) => page.getByRole("group", { name: "快捷提问" }).getByRole("button").allInnerTexts();

it("没点过照旧；点得多的排前、刷新还在；别的账号照旧；问与动作照样生效", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://habit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await 开(page, "u1");
  expect(await 顺序(page)).toEqual(["总结这位客户", "起草跟进话术", "现在卡在哪"]);
  await page.getByRole("button", { name: "现在卡在哪" }).click();
  expect(await page.evaluate(() => (window as unknown as { __做: string }).__做)).toBe("卡");
  await page.getByRole("button", { name: "现在卡在哪" }).click();
  await page.getByRole("button", { name: "起草跟进话术" }).click();
  await 开(page, "u1");
  expect(await 顺序(page)).toEqual(["现在卡在哪", "起草跟进话术", "总结这位客户"]);
  await page.getByRole("button", { name: "总结这位客户" }).click();
  expect(await page.evaluate(() => (window as unknown as { __做: string }).__做)).toBe("总结");
  await 开(page, "u2");
  expect(await 顺序(page)).toEqual(["总结这位客户", "起草跟进话术", "现在卡在哪"]);
  expect(errors).toEqual([]); await page.close();
}, 60_000);
