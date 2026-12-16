/**
 * 列表搜索框的输入法组字与回包（12-16 审后修）：真浏览器里用 CDP 的输入法接口模拟组字。
 *   1. 组字中外部把值改回（回包 / 重置）：浏览器不发 compositionend，原来「组字」一直为真，之后打字、回车都不筛；现在失焦归零、框里正在打的字不被冲掉。
 *   2. 选好第一个词 → 停顿后筛选发出 → 回包前开始打第二个词的拼音 → 回包把框改回第一个词：第二个词不许被冲掉。
 *   3. 非组字的英文连打被回包冲掉是同一条路。
 *   4. 清筛选 / 重置这类外部主动改值照样生效。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page, type CDPSession } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
    import ListSearch from '@/components/ListSearch';
    function P(){const [q,setQ]=useState('');window.__外部=(v)=>setQ(v);
      return <div><ListSearch value={q} onChange={setQ} onSearch={(v)=>{(window.__发||=[]).push(v)}} placeholder="搜"/><button id="别处">别处</button><button id="重置" onClick={()=>{(window.__发||=[]).push('重置');setQ('')}}>重置</button></div>;}
    createRoot(document.getElementById('root')).render(<P/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __发?: string[]; __外部: (v: string) => void };
async function 开(): Promise<{ page: Page; cdp: CDPSession; errors: string[]; 发: () => Promise<string[]>; 值: () => Promise<string> }> {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ls.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ls.test/x");
  await page.addScriptTag({ content: bundle });
  const cdp = await page.context().newCDPSession(page);
  await page.getByPlaceholder("搜").focus();
  return { page, cdp, errors, 发: () => page.evaluate(() => (window as unknown as W).__发 ?? []), 值: () => page.getByPlaceholder("搜").inputValue() };
}
const 组 = (cdp: CDPSession, text: string) => cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
const 上屏 = (cdp: CDPSession, text: string) => cdp.send("Input.insertText", { text });
const 外部 = (page: Page, v: string) => page.evaluate((x) => (window as unknown as W).__外部(x), v);

it("组字中外部改回、失焦后：再打英文、回车都会筛（原来组字一直为真，一律不筛）", async () => {
  const { page, cdp, errors, 发 } = await 开();
  try {
    await 组(cdp, "ni");
    await 外部(page, "");
    await page.locator("#别处").click();
    await page.getByPlaceholder("搜").click();
    await page.keyboard.type("abc");
    await page.waitForTimeout(450);
    expect(await 发()).toContain("niabc");
    await page.keyboard.type("d");
    await page.keyboard.press("Enter");
    expect((await 发()).at(-1)).toBe("niabcd");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("第二个词的拼音打到一半，上一个词的回包把框改回第一个词：第二个词不被冲掉，选好后只发完整的词", async () => {
  const { page, cdp, errors, 发, 值 } = await 开();
  try {
    await 组(cdp, "ni"); await 上屏(cdp, "你");
    await page.waitForTimeout(450);
    expect(await 发()).toEqual(["你"]);
    await 组(cdp, "hao");
    await 外部(page, "你"); // 回包：筛选的初始值把框改回「你」
    await page.waitForTimeout(100);
    expect(await 值()).toBe("你hao");
    await 上屏(cdp, "好");
    await page.waitForTimeout(450);
    expect(await 值()).toBe("你好");
    expect(await 发()).toEqual(["你", "你好"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("非组字的英文连打：回包把框改回旧词，框里的字不丢，最后发的是完整的词", async () => {
  const { page, errors, 发, 值 } = await 开();
  try {
    await page.keyboard.type("ab");
    await page.waitForTimeout(450);
    await page.keyboard.type("c");
    await 外部(page, "ab"); // 上一次的回包晚到
    await page.waitForTimeout(100);
    expect(await 值()).toBe("abc");
    await page.waitForTimeout(450);
    expect(await 发()).toEqual(["ab", "abc"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("外部主动改值（清筛选 / 重置）照样生效：框清空、再打同一个词会重新发", async () => {
  const { page, errors, 发, 值 } = await 开();
  try {
    await page.keyboard.type("ab");
    await page.waitForTimeout(450);
    await 外部(page, "ab"); // 回包
    await 外部(page, ""); // 点「清筛选」
    await page.waitForTimeout(100);
    expect(await 值()).toBe("");
    await page.keyboard.type("ab");
    await page.waitForTimeout(450);
    expect(await 发()).toEqual(["ab", "ab"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("空框里敲拼音又删光：不发筛选", async () => {
  const { page, cdp, errors, 发 } = await 开();
  try {
    await 组(cdp, "ni"); await 组(cdp, "");
    await cdp.send("Input.insertText", { text: "" });
    await page.waitForTimeout(450);
    expect(await 发()).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("搜两次后光标不离开框、按浏览器后退：框里的词跟着回到前一个，失焦后也不变回去", async () => {
  const { page, errors, 发, 值 } = await 开();
  try {
    await page.keyboard.type("ab");
    await page.waitForTimeout(450);
    await 外部(page, "ab");
    await page.keyboard.type("c");
    await page.waitForTimeout(450);
    await 外部(page, "ab"); // 后退：地址和列表回到 ab
    await page.waitForTimeout(100);
    expect(await 值()).toBe("ab");
    await page.locator("#别处").click();
    await page.waitForTimeout(450);
    expect(await 值()).toBe("ab");
    expect(await 发()).toEqual(["ab", "abc"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const 先搜 of [false, true]) it(`刚打完字、停顿没到就点重置（${先搜 ? "之前搜过" : "之前没搜过"}）：重置是最后一下，字不再回来`, async () => {
  const { page, errors, 发, 值 } = await 开();
  try {
    if (先搜) { await page.keyboard.type("zz"); await page.waitForTimeout(450); }
    await page.keyboard.type("y");
    await page.locator("#重置").click();
    await page.waitForTimeout(600);
    expect(await 值()).toBe("");
    expect((await 发()).at(-1)).toBe("重置");
    await page.getByPlaceholder("搜").click();
    await page.keyboard.type("y");
    await page.waitForTimeout(450);
    expect((await 发()).at(-1)).toBe("y");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("停顿没到就离开框、上一个词的回包这时才到：打的字仍然会筛", async () => {
  const { page, errors, 发 } = await 开();
  try {
    await page.keyboard.type("zz");
    await page.waitForTimeout(450);
    await page.keyboard.type("y");
    await page.evaluate(() => { (document.activeElement as HTMLElement).blur(); (window as unknown as W).__外部("zz"); });
    await page.waitForTimeout(500);
    expect(await 发()).toEqual(["zz", "zzy"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
