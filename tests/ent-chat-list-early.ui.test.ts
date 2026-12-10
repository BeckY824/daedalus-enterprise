/**
 * 首页 AI 对话：新对话答完落库、认领上 id、地址换成 ?c= 之后，router.refresh 带回真行之前
 * （1–3 秒），左侧列表那一行占位不能先消失——旧内容留到新内容就绪（3703 r66）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-chat-list-early", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/\/threads$/, 补全动作桩("src/app/(app)/dashboard/threads.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ConversationList from '@/app/(app)/dashboard/ConversationList';
    import {addTurn, 认领对话, 首页屏, 新起一屏, 删掉对话的屏} from '@/lib/home-thread';
    let root;
    const 真行 = (id, title) => ({ id, title, lastAskedAt: new Date().toISOString(), 条数: 1 });
    window.__画 = (el, 行) => { root ||= createRoot(el); root.render(<ConfigProvider locale={zhCN}><App component={false}><ConversationList rows={行} /></App></ConfigProvider>); };
    window.__发 = (q) => addTurn(首页屏, { question: q });
    window.__认 = (id) => 认领对话(首页屏, id);
    window.__真行 = 真行;
    window.__新 = () => 新起一屏(首页屏);
    window.__删 = (id) => 删掉对话的屏(id);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __画: (el: Element, 行: unknown[]) => void; __发: (q: string) => void; __认: (id: string) => void; __真行: (id: string, t: string) => unknown; __新: () => void; __删: (id: string) => void };

it("发出第一句 → 占位先出；认领 id 且地址已是 ?c= 但列表还没真行 → 占位仍在；真行到了 → 只剩一行", async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://early.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://early.test/dashboard");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  try {
    await page.evaluate(() => { const w = window as unknown as W; w.__画(document.getElementById("root")!, []); w.__发("演示用的一句通用问题"); });
    await page.locator(".chat-row-new").waitFor();
    // 答完落库：认领 id，地址 replace 成 ?c=
    await page.evaluate(() => { history.replaceState(null, "", "/dashboard?c=n1"); (window as unknown as W).__认("n1"); });
    await page.waitForTimeout(80);
    expect(await page.locator(".chat-row-new").count()).toBe(1);
    expect(await page.locator(".chat-row-new").innerText()).toContain("演示用的一句通用问题");
    // router.refresh 带回真行：占位让位，只剩一行
    await page.evaluate(() => { const w = window as unknown as W; w.__画(document.getElementById("root")!, [w.__真行("n1", "演示用的一句通用问题")]); });
    await page.waitForTimeout(80);
    expect(await page.locator(".chat-row-new").count()).toBe(0);
    expect(await page.locator(".chat-row-b").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

async function 开(browser: Browser, 假钟 = false) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  if (假钟) await page.clock.install();
  await page.route("http://early.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://early.test/dashboard");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => { const w = window as unknown as W; w.__画(document.getElementById("root")!, []); w.__发("演示用的一句通用问题"); });
  await page.locator(".chat-row-new").waitFor();
  await page.evaluate(() => { history.replaceState(null, "", "/dashboard?c=n1"); (window as unknown as W).__认("n1"); });
  await page.waitForTimeout(80);
  return page;
}

it("真行到过之后 rows 里又没了这条（别的标签删了、本页刷新）而屏还停在这条上 → 占位不再冒出", async () => {
  const page = await 开(browser);
  try {
    expect(await page.locator(".chat-row-new").count()).toBe(1);
    await page.evaluate(() => { const w = window as unknown as W; w.__画(document.getElementById("root")!, [w.__真行("n1", "演示用的一句通用问题")]); });
    await page.waitForTimeout(80);
    expect(await page.locator(".chat-row-new").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as W).__画(document.getElementById("root")!, []); });
    await page.waitForTimeout(80);
    expect(await page.locator(".chat-row-new").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it("认领后新起一屏 / 删掉对话的屏 → 占位消失", async () => {
  for (const 动作 of ["新", "删"] as const) {
    const page = await 开(browser);
    try {
      expect(await page.locator(".chat-row-new").count()).toBe(1);
      await page.evaluate((k) => { const w = window as unknown as W; if (k === "新") w.__新(); else w.__删("n1"); }, 动作);
      await page.waitForTimeout(80);
      expect(await page.locator(".chat-row-new").count()).toBe(0);
    } finally { await page.close(); }
  }
}, 60_000);

it("兜底：认领后 rows 一直不含该 id → 10 秒后占位消失；之前真行到了 → 立即换真行", async () => {
  const page = await 开(browser, true);
  try {
    await page.clock.fastForward(9000);
    expect(await page.locator(".chat-row-new").count()).toBe(1);
    await page.clock.fastForward(2000);
    await page.waitForTimeout(80);
    expect(await page.locator(".chat-row-new").count()).toBe(0);
  } finally { await page.close(); }
  const p2 = await 开(browser, true);
  try {
    await p2.clock.fastForward(3000);
    await p2.evaluate(() => { const w = window as unknown as W; w.__画(document.getElementById("root")!, [w.__真行("n1", "演示用的一句通用问题")]); });
    await p2.waitForTimeout(80);
    expect(await p2.locator(".chat-row-new").count()).toBe(0);
    expect(await p2.locator(".chat-row-b").count()).toBe(1);
  } finally { await p2.close(); }
}, 60_000);

it("对话列表分组：今天 / 本周 / 更早，标题带数量；「更早」默认收起、点标题展开；选中的在更早里时自动展开；空组不显示", async () => {
  const 开列表 = async (url: string) => {
    const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(5000);
    await page.route("http://early.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto(url);
    await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
    await page.addScriptTag({ content: bundle });
    // 今天一条、很早以前（30 天前，任何星期几都落在更早）两条
    await page.evaluate(() => { const w = window as unknown as W; const 旧 = (id: string) => ({ ...(w.__真行(id, "旧" + id) as object), lastAskedAt: new Date(Date.now() - 30 * 86_400_000).toISOString() }); w.__画(document.getElementById("root")!, [w.__真行("a", "今天的"), 旧("o1"), 旧("o2")]); });
    await page.locator(".chat-g").first().waitFor();
    return page;
  };
  const p1 = await 开列表("http://early.test/dashboard");
  try {
    expect(await p1.locator(".chat-g-h").allInnerTexts()).toEqual(["今天 1", "更早 2"]);
    expect(await p1.locator(".chat-row-n").allInnerTexts()).toEqual(["今天的"]);
    expect(await p1.locator(".chat-g-h-b").getAttribute("aria-expanded")).toBe("false");
    await p1.locator(".chat-g-h-b").click();
    expect(await p1.locator(".chat-row-n").allInnerTexts()).toEqual(["今天的", "旧o1", "旧o2"]);
    await p1.locator(".chat-g-h-b").click();
    expect(await p1.locator(".chat-row-n").count()).toBe(1);
  } finally { await p1.close(); }
  const p2 = await 开列表("http://early.test/dashboard?c=o2");
  try {
    expect(await p2.locator(".chat-g-h-b").getAttribute("aria-expanded")).toBe("true");
    expect(await p2.locator(".chat-row.on .chat-row-n").innerText()).toBe("旧o2");
  } finally { await p2.close(); }
}, 60_000);
