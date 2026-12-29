import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
/* 点消息落到卡以后，地址里指着它的 card 和锚点去掉：离开再回来（卡重挂）、刷新都不再被拉回去（T-1570）。数据全是编的 */
let browser: Browser, bundle: string;
type 窗 = { __挂: (卡们: string[]) => void; __做: string[]; __传: unknown[]; scrollTo: (x: number, y: number) => void };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {useLinkFocus,指着} from '@/lib/link-focus';
    window.__做=[];window.__传=[];
    const 原=history.replaceState.bind(history);history.replaceState=(s,t,u)=>{window.__传.push(s);原(s,t,u)};
    function 听({id,名}){useLinkFocus(id,'p1',u=>指着(u,id)||(id==='project-price'&&u.searchParams.has('bj')),()=>window.__做.push(名));return null}
    function 卡({id}){return <div id={id} style={{height:300}}><听 id={id} 名={id}/></div>}
    let root;
    window.__挂=们=>{root?.unmount();root=createRoot(document.getElementById('root'));flushSync(()=>root.render(们.map(x=>x.startsWith('缺:')?<听 key={x} id={x.slice(2)} 名={x}/>:<卡 key={x} id={x}/>)))};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 址 = "/customers/c1?project=p1&tab=2&todo=t1&bj=USD&askId=a1";
const 净 = "?project=p1&tab=2&todo=t1&bj=USD&askId=a1";
const 甲 = "project-shipment", 乙 = "project-refund";
const 挂 = (page: Page, 们: string[]) => page.evaluate((x) => { const w = window as unknown as 窗; w.__做 = []; w.scrollTo(0, 0); w.__挂(x); }, 们);
const 做了 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__做);
const 尾 = (page: Page) => page.evaluate(() => location.search + location.hash);
const 亮 = (page: Page, id: string) => page.evaluate((x) => !!document.getElementById(x)?.hasAttribute("data-flash"), id);
const 点 = (page: Page, 到: string) => page.evaluate((d) => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: d })), 到);
const 换址 = (page: Page, 到: string) => page.evaluate((d) => history.pushState(null, "", d), 到);
async function 开(到: string, 们: string[]) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://once.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0'><div style='height:1500px'></div><div id='root'></div><div style='height:2000px'></div>" }));
  await page.goto(`http://once.test${到}`);
  await page.addScriptTag({ content: bundle });
  await 挂(page, 们);
  return page;
}

it.each([`&card=${甲}`, `#${甲}`, `&card=${甲}#${甲}`])("%s 进来：照旧落、照旧亮，落完去记号、别的参数一个不少；重挂和刷新不再落", async (记) => {
  const page = await 开(址 + 记, [甲]);
  await expect.poll(() => 亮(page, 甲)).toBe(true);
  expect(await 尾(page)).toContain(甲); // 还在对齐：记号留给后挂上的那处
  await expect.poll(() => 尾(page), { timeout: 4000 }).toBe(净);
  // 传 null 才会让 Next 同步路由，传 history.state 时它会在下次刷新数据时把 card 写回来
  expect(await page.evaluate(() => (window as unknown as 窗).__传)).toEqual([null]);
  await 挂(page, [甲]);
  await page.waitForTimeout(300);
  expect(await 做了(page)).toEqual([]);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.reload(); await page.addScriptTag({ content: bundle }); await 挂(page, [甲]);
  await page.waitForTimeout(300);
  expect(await 做了(page)).toEqual([]);
  await page.close();
}, 30_000);

it.each(["", "#project-price"])("请财务补汇率（bj%s）：落完换成 bjs，币种还在；刷新不再落（T-1608）", async (井) => {
  const page = await 开(`/customers/c1?project=p1&bj=USD,EUR${井}`, ["project-price"]);
  await expect.poll(() => 亮(page, "project-price")).toBe(true);
  await expect.poll(async () => decodeURIComponent(await 尾(page)), { timeout: 4000 }).toBe("?project=p1&bjs=USD,EUR");
  await page.reload(); await page.addScriptTag({ content: bundle }); await 挂(page, ["project-price"]);
  await page.waitForTimeout(300);
  expect(await 做了(page)).toEqual([]);
  await page.close();
}, 30_000);

it("还在对齐时人先动手就走：当场去记号，浏览器后退回来不再落", async () => {
  const page = await 开(`${址}&card=${甲}#${甲}`, [甲]);
  await expect.poll(() => 亮(page, 甲)).toBe(true);
  await page.mouse.click(5, 5);
  expect(await 尾(page)).toBe(净);
  await 换址(page, "/customers"); await 挂(page, []);
  await page.evaluate(() => history.back());
  await expect.poll(() => 尾(page)).toBe(净);
  await 挂(page, [甲]);
  await page.waitForTimeout(300);
  expect(await 做了(page)).toEqual([]);
  await page.close();
}, 30_000);

it("落完又点同一条、点另一张卡的消息：照旧落；地址比最后一拍还晚换上的，人一动手也去掉", async () => {
  const page = await 开(`${址}&card=${甲}#${甲}`, [甲, 乙]);
  await expect.poll(() => 尾(page), { timeout: 4000 }).toBe(净);
  for (const id of [甲, 乙]) {
    await page.evaluate(() => { (window as unknown as 窗).__做 = []; window.scrollTo(0, 0); });
    await expect.poll(() => 亮(page, id)).toBe(false);
    await 点(page, `${址}&card=${id}#${id}`);
    await expect.poll(() => 亮(page, id)).toBe(true);
    expect(await 做了(page)).toEqual([id]);
    await page.waitForTimeout(1800);
    await 换址(page, `${址}&card=${id}#${id}`);
    await page.keyboard.press("Shift");
    expect(await 尾(page)).toBe(净);
  }
  await page.close();
}, 30_000);

it("两处听同一张卡：先落的不让晚一步挂上的落空；卡不在时记号留着，真卡来了照落", async () => {
  const page = await 开(`${址}&card=${甲}`, [`缺:${甲}`]);
  await expect.poll(() => 做了(page)).toEqual([`缺:${甲}`]);
  await page.mouse.click(5, 5);
  await page.waitForTimeout(1800);
  expect(await 尾(page)).toBe(`${净}&card=${甲}`);
  await 挂(page, [甲, `缺:${甲}`]);
  await expect.poll(() => 亮(page, 甲)).toBe(true);
  expect(await 做了(page)).toEqual([甲, `缺:${甲}`]);
  await expect.poll(() => 尾(page), { timeout: 4000 }).toBe(净);
  await page.close();
}, 30_000);

it("地址指着别的卡：不落也不动它", async () => {
  const page = await 开(`${址}&card=${乙}#${乙}`, [甲]);
  await page.mouse.click(5, 5);
  await page.waitForTimeout(1800);
  expect(await 尾(page)).toBe(`${净}&card=${乙}#${乙}`);
  expect(await 做了(page)).toEqual([]);
  await page.close();
}, 30_000);
