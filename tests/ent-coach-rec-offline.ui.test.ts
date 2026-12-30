/**
 * F-071 第二批 · 断网暂存续传（真 Chromium + 真 IndexedDB + 真断网 / 恢复；麦克风与 MediaRecorder 用页面里的假的，服务端用 page.route 记账）
 *   - 录着断网：新片留在本机 IndexedDB（键里带账号）、面板写「网络断了…先别关页面」；恢复后（online 事件）自动补传，每片服务端只成功一次，暂存清空
 *   - 暂存写不进去（IndexedDB 抛错）：当前录音照录照传，面板说「存不下暂存…传完前别关页」
 *   - 浏览器没有 IndexedDB：同上，不丢当前录音
 * 真实环境的同类实操见 ~/CRM/wt/handson-specs/1213A/recresume/（Chromium 假麦克风，本机 3703 / 3704）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "coach-rec-offline-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(){}});export const usePathname=()=>'/customers/c1';");
  stub(/coach-topic-actions$/, "export const 发主题动作=async()=>({ok:true});export const 回复主题动作=async()=>({ok:true});export const 关闭主题动作=async()=>({ok:true});export const 删主题动作=async()=>({ok:true});export const 认可回复动作=async()=>({ok:true});export const 撤回认可动作=async()=>({ok:true});export const 改一句动作=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {StartReviewButton} from '@/packs/coach/ui/projects/id/CoachTopics';import {RecPanelHost} from '@/components/CoachRecorder/panel-host';
    const root=createRoot(document.getElementById('root'));
    const 数据={们:[],能发:true,填写人:{id:'u1',name:'教练',身份:'销售教练'},负责人:{id:'u2',name:'负责人'},项目名:'项目一',当前节点:'线索验证',待回复数:0,冻结:false,录音:{可录:true,草稿们:[]}};
    window.__render=()=>root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}><StartReviewButton 数据={数据} projectId='p1'/></div><RecPanelHost 人="u1"/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 环境 = { 断: boolean; 收: Record<string, number>; 请求: string[] };

/** 页面里的假麦克风、假 MediaRecorder（每 300 毫秒吐一片，和面板传的每片毫秒无关，只为测试快） */
const 假麦 = ([坏库, 无库]: [boolean, boolean]) => {
  localStorage.setItem("crec-rec-mode", "点按");
  const w = window as unknown as Record<string, unknown>;
  class 轨 extends EventTarget { kind = "audio"; stop() { /* 假的 */ } }
  Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "granted" }) } });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => { const t = new 轨(); return { getTracks: () => [t], getAudioTracks: () => [t] }; } } });
  (window as unknown as { AudioContext?: unknown }).AudioContext = undefined;
  (window as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
    static isTypeSupported(t: string) { return t === "audio/mp4"; }
    state = "inactive"; mimeType = "audio/mp4"; ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null; onerror: (() => void) | null = null; 钟 = 0;
    start() { this.state = "recording"; this.钟 = window.setInterval(() => this.ondataavailable?.({ data: new Blob([new Uint8Array(3000)]) }), 300); }
    stop() { clearInterval(this.钟); this.state = "inactive"; this.ondataavailable?.({ data: new Blob([new Uint8Array(500)]) }); queueMicrotask(() => this.onstop?.()); }
  };
  if (无库) Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined });
  else if (坏库) {
    const 真 = indexedDB;
    Object.defineProperty(window, "indexedDB", { configurable: true, value: { open: (...a: [string, number?]) => { const q = 真.open(...a); return q; } } });
    // 写入时炸（模拟配额满）：事务的 put 抛 QuotaExceededError
    const P = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof P>) { if (this.name === "chunks") throw new DOMException("满", "QuotaExceededError"); return P.apply(this, args); };
  }
  w.__就绪 = true;
};

async function 开(ctx: BrowserContext, 环 : 环境, opt: { 坏库?: boolean; 无库?: boolean } = {}) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://crec.test/**", async (r) => {
    const url = new URL(r.request().url());
    if (!url.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    const 法 = r.request().method();
    if (环.断) return r.abort("internetdisconnected");
    环.请求.push(`${法} ${url.pathname}`);
    const json = (b: unknown, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    const 录 = (status: string, 段数 = 0) => ({ id: "crec1", status, sourceKind: "网页录", 文件名: null, 总字节: null, 已收字节: 0, 已收片: [], 格式: null, 开始于: "", 更新于: "1", 能听: false, 时长毫秒: null, 段数, 打断们: [], 能补: false });
    if (url.pathname === "/api/coach-rec/start") return json({ ok: true, 录音: 录("上传中") });
    const m = /\/chunk\/(\d+)\/(\d+)$/.exec(url.pathname);
    if (m) { const k = `${m[1]}/${m[2]}`; 环.收[k] = (环.收[k] ?? 0) + 1; return json({ ok: true }); }
    if (url.pathname.endsWith("/finish")) return json({ ok: true, 录音: 录("待提交", 1) });
    if (url.pathname.endsWith("/resume")) return json({ ok: true, 录音: 录("上传中") });
    return json({ error: "没有" }, 404);
  });
  await page.goto("http://crec.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(假麦, [!!opt.坏库, !!opt.无库] as [boolean, boolean]);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.getByTestId("coach-topic-new").click();
  await page.getByTestId("coach-review-voice").click();
  await page.getByTestId("ptt-panel").waitFor();
  return { page, errors };
}
const 暂存键 = (page: Page) => page.evaluate(() => new Promise<string[]>((ok) => {
  const q = indexedDB.open("crec-chunks", 1);
  q.onerror = () => ok([]);
  q.onsuccess = () => {
    const db = q.result;
    if (!db.objectStoreNames.contains("chunks")) return ok([]);
    const r = db.transaction("chunks").objectStore("chunks").getAll();
    r.onsuccess = () => ok((r.result as { 账号: string; 录音: string; 段: number; 片: number }[]).map((x) => `${x.账号}/${x.录音}/${x.段}/${x.片}`));
    r.onerror = () => ok([]);
  };
}));

it("录着断网：新片留在本机暂存（带账号）、提示别关页；恢复后自动补传，每片服务端只成功一次，暂存清空，再停下能存", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环: 环境 = { 断: false, 收: {}, 请求: [] };
  const { page, errors } = await 开(ctx, 环);
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await expect.poll(() => Object.keys(环.收).length, { timeout: 8000 }).toBeGreaterThan(0);
  // 断网
  环.断 = true;
  await ctx.setOffline(true);
  const 断前 = Object.keys(环.收).length;
  await page.waitForTimeout(1800);
  const 留着 = await 暂存键(page);
  expect(留着.length).toBeGreaterThan(0);
  for (const k of 留着) expect(k.startsWith("u1/crec1/")).toBe(true); // 键里带账号
  expect(Object.keys(环.收).length).toBe(断前); // 断着没有新片成功
  expect(await page.getByTestId("ptt-slow").innerText()).toContain("先别关页面");
  // 恢复
  环.断 = false;
  await ctx.setOffline(false);
  await expect.poll(() => 暂存键(page), { timeout: 10_000 }).toEqual([]);
  // 停下、存
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-pending").waitFor();
  expect(await 暂存键(page)).toEqual([]);
  expect(Object.values(环.收).every((n) => n === 1)).toBe(true); // 每片只成功一次
  expect(Object.keys(环.收).length).toBeGreaterThanOrEqual(留着.length + 断前);
  expect(errors).toEqual([]);
  await ctx.close();
}, 60_000);

it("暂存写不进去（空间满）：当前录音照录照传，面板说清楚「存不下暂存…传完前别关页」", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环: 环境 = { 断: false, 收: {}, 请求: [] };
  const { page } = await 开(ctx, 环, { 坏库: true });
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await page.getByTestId("ptt-nostash").waitFor();
  expect(await page.getByTestId("ptt-nostash").innerText()).toContain("传完前别关页");
  await expect.poll(() => Object.keys(环.收).length, { timeout: 8000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1200); // 不到 1 秒的录音会被当太短丢掉
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-pending").waitFor();
  await ctx.close();
}, 60_000);

it("浏览器没有 IndexedDB（隐私模式 / 旧浏览器）：不丢当前录音，面板说清楚", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环: 环境 = { 断: false, 收: {}, 请求: [] };
  const { page } = await 开(ctx, 环, { 无库: true });
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await page.getByTestId("ptt-nostash").waitFor();
  await expect.poll(() => Object.keys(环.收).length, { timeout: 8000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1200); // 不到 1 秒的录音会被当太短丢掉
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-pending").waitFor();
  await ctx.close();
}, 60_000);
