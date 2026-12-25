/** T-1095：AI 框快捷提问按本人常用排前——只记在本浏览器、按账号分开；没点过照旧顺序。 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { 北京日 } from "./helpers/beijing-date";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import AiQuickAsks from '@/components/AiQuickAsks';import {useQuickHabit} from '@/lib/quick-habit';import {useHomeAsks} from './src/app/(app)/dashboard/use-home-asks';
    const 原=[{label:'总结这位客户',动作:()=>{window.__做='总结'}},{label:'起草跟进话术',问:'起草'},{label:'现在卡在哪',问:'卡'}];
    const 钟=()=>new Date(window.__now);
    function 页({人}){const 项=useQuickHabit(人,钟)(原);return <AiQuickAsks 项={项} 问={(q)=>{window.__做=q}}/>}
    const 八=['甲','乙','丙','丁','戊','己','庚','辛'].map((label)=>({label,...(label==='丁'?{不记:true}:{})}));
    function 首页(){const 项=useHomeAsks('h1',八,钟);return <div role="group" aria-label="快捷提问">{项.map((x)=><button key={x.label} onClick={x.记}>{x.label}</button>)}</div>}
    window.__首页=()=>{root?.unmount();root=createRoot(document.getElementById('root'));root.render(<首页/>)};
    let root;window.__画=(人)=>{root?.unmount();root=createRoot(document.getElementById('root'));root.render(<页 人={人}/>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 天 = 86_400_000;
/** 注入的时钟：和日历无关的一个起点，往后数天 */
const 起 = 20_000 * 天 + 4 * 3_600_000;
async function 开(page: Page, 人: string, 第几天 = 0) {
  await page.goto("http://habit.test/");
  await page.evaluate((n) => { (window as unknown as { __now: number }).__now = n; }, 起 + 第几天 * 天);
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

async function 新页() {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://habit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  return { page, errors };
}
const 点 = async (page: Page, 名: string, 次 = 1) => { for (let i = 0; i < 次; i++) await page.getByRole("button", { name: 名 }).click(); };
const 存的 = (page: Page, 人: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), `crm:ai-quick:${人}`);

it("只认近 14 天：15 天前点得多的退回原顺序，存的只有按钮名、次数和日期", async () => {
  const { page, errors } = await 新页();
  await 开(page, "r1");
  await 点(page, "现在卡在哪", 5);
  await 开(page, "r1", 10);
  await 点(page, "起草跟进话术", 2);
  await 开(page, "r1", 13);
  expect(await 顺序(page)).toEqual(["现在卡在哪", "起草跟进话术", "总结这位客户"]);
  await 开(page, "r1", 14);
  expect(await 顺序(page)).toEqual(["起草跟进话术", "总结这位客户", "现在卡在哪"]);
  await 点(page, "总结这位客户");
  const v = await 存的(page, "r1");
  expect(Object.keys(v).sort()).toEqual(["天"]);
  expect(Object.values(v.天)).toEqual([{ 起草跟进话术: 2 }, { 总结这位客户: 1 }]);
  await 开(page, "r1", 40);
  expect(await 顺序(page)).toEqual(["总结这位客户", "起草跟进话术", "现在卡在哪"]);
  expect(errors).toEqual([]); await page.close();
}, 60_000);

it("老的累计数当底数：升级当天照旧排，之后随天数退出，新点的逐步超过，14 天后清掉", async () => {
  const { page, errors } = await 新页();
  await page.goto("http://habit.test/");
  await page.evaluate(() => localStorage.setItem("crm:ai-quick:o1", JSON.stringify({ 现在卡在哪: 8, 起草跟进话术: 2 })));
  await 开(page, "o1");
  expect(await 顺序(page)).toEqual(["现在卡在哪", "起草跟进话术", "总结这位客户"]);
  // 一下没点，起算日也记下了
  await expect.poll(async () => (await 存的(page, "o1"))?.底?.次).toEqual({ 现在卡在哪: 8, 起草跟进话术: 2 });
  await 点(page, "总结这位客户", 3);
  expect(await 顺序(page)).toEqual(["现在卡在哪", "总结这位客户", "起草跟进话术"]);
  await 开(page, "o1", 10); // 底数剩 4/14
  expect(await 顺序(page)).toEqual(["总结这位客户", "现在卡在哪", "起草跟进话术"]);
  await 开(page, "o1", 14);
  expect(await 顺序(page)).toEqual(["总结这位客户", "起草跟进话术", "现在卡在哪"]);
  await 点(page, "现在卡在哪");
  expect((await 存的(page, "o1")).底).toBeUndefined();
  expect(errors).toEqual([]); await page.close();
}, 60_000);

it("首页：没问过照原顺序只摆 6 个；常问的排前面（原来排在 6 个之外的也进得来）；点完当场不换位", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://habit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  const 开首页 = async () => {
    await page.goto("http://habit.test/");
    await page.evaluate((n) => { (window as unknown as { __now: number }).__now = n; }, 起);
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __首页: () => void }).__首页());
    await page.getByRole("group", { name: "快捷提问" }).waitFor();
  };
  await 开首页();
  expect(await 顺序(page)).toEqual(["甲", "乙", "丙", "丁", "戊", "己"]);
  await page.getByRole("button", { name: "己" }).click();
  expect(await 顺序(page)).toEqual(["甲", "乙", "丙", "丁", "戊", "己"]);
  await page.evaluate((日) => localStorage.setItem("crm:ai-quick:h1", JSON.stringify({ 天: { [日]: { 辛: 3, 己: 1 } } })), 北京日(new Date(起)));
  await 开首页();
  expect(await 顺序(page)).toEqual(["辛", "己", "甲", "乙", "丙", "丁"]);
  await page.close();
}, 60_000);

it("首页真用了这套排序，点示例记一次", () => {
  const 读 = (f: string) => readFileSync(path.resolve("src/app/(app)/dashboard", f), "utf8");
  expect(读("HomeChat.tsx")).toContain("useHomeAsks(用户id, suggestions)");
  expect(读("HomeChat.tsx")).toContain("suggestions={快问}");
  expect(读("Composer.tsx")).toContain("x.记?.()");
});

it("首页：按钮名带客户名的那条（不记）点了不存进本机、不参与排序", async () => {
  const { page, errors } = await 新页();
  await 开(page, "h1");
  const 画 = async () => { await page.evaluate(() => (window as unknown as { __首页: () => void }).__首页()); await page.getByRole("button", { name: "甲" }).waitFor(); };
  await 画();
  await page.getByRole("button", { name: "丁" }).click(); await page.getByRole("button", { name: "丁" }).click();
  await page.getByRole("button", { name: "丙" }).click();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain("丁");
  await 画();
  expect((await 顺序(page))[0]).toBe("丙");
  expect(errors).toEqual([]); await page.close();
}, 60_000);
