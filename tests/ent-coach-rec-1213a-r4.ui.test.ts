/**
 * F-071 录音断网续传 · 第四轮（真 Chromium + 真 IndexedDB；服务端用 page.route 记账，Web Locks 用页面里的假的）。全是行为用例，不读源码字符串：
 *   草稿条「接着传」：网关 413（HTML、没有 error）失败后那一行还在；本应用明说不行的才去掉；列表为空时点「先接着传」真的开始传
 *   录音面板补段被拒：不是本应用明说的（网关 413）不 drop、不清暂存、停在上传中；本应用明说的照旧丢段
 *   锁的时序：停下收尾时 finish 没回来锁一直在、回来才放；开录抛错那条路 drop 没回来锁一直在、回来才放
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "coach-rec-r4-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(){}});");
  stub(/coach-topic-actions$/, "export const 发主题动作=async()=>({ok:true});export const 回复主题动作=async()=>({ok:true});export const 关闭主题动作=async()=>({ok:true});export const 删主题动作=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {CoachRecDrafts} from '@/app/(app)/projects/[id]/CoachRecUpload';
    import {HoldToTalkPanel} from '@/components/CoachRecorder/HoldToTalkPanel';
    import {建浏览器片存储} from '@/components/CoachRecorder/chunk-store';
    const root=createRoot(document.getElementById('root'));
    window.__库=建浏览器片存储();
    const 数据={们:[],能发:true,填写人:{id:'u1',name:'教练',身份:'销售教练'},负责人:{id:'u2',name:'负责人'},项目名:'项目一',当前节点:'线索验证',待回复数:0,冻结:false,录音:{可录:true,草稿们:[]}};
    window.__渲染草稿条=(草稿们)=>root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}><CoachRecDrafts projectId='p1' 项目名='项目一' 草稿们={草稿们} 可提交={true} 数据={数据}/></div></App>);
    window.__渲染面板=(续)=>root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}><HoldToTalkPanel projectId='p1' 项目名='项目一' 续={续} 关={()=>{}} 账号='u1'/></div></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 服务端怎么答：chunk = 每片的回答；finish / drop 可以挂着不回（测锁的时序），放行靠 放行() */
type 环境 = {
  请求: string[];
  chunk: "ok" | "网关413" | "本应用400";
  /** finish / drop 挂着，直到调 放行() */
  挂: boolean;
  放行: () => void;
  闸: Promise<void>;
  /** 服务端「这条录音」现在的状态（status 接口 / resume 回） */
  段数: number;
};
const 新环境 = (x: Partial<Pick<环境, "chunk" | "挂" | "段数">> = {}): 环境 => {
  let 放: () => void = () => {};
  const 闸 = new Promise<void>((ok) => { 放 = ok; });
  return { 请求: [], chunk: x.chunk ?? "ok", 挂: x.挂 ?? false, 放行: 放, 闸, 段数: x.段数 ?? 1 };
};
const 录 = (status: string, 段数: number) => ({ id: "crec1", status, sourceKind: "网页录", 文件名: null, 总字节: null, 已收字节: 0, 已收片: [], 格式: null, 开始于: "", 更新于: "1", 能听: false, 时长毫秒: 5000, 段数, 打断们: [], 能补: true, 错: null });

/** 页面里的假 Web Locks（http 页面没有真的）：同名只一个人持有；ifAvailable 抢不到回调给 null */
const 假锁 = () => {
  const 持有 = new Set<string>();
  Object.defineProperty(navigator, "locks", { configurable: true, value: {
    request: async (name: string, opt: { ifAvailable?: boolean }, cb: (l: unknown) => unknown) => {
      if (持有.has(name)) { if (opt?.ifAvailable) return cb(null); throw new Error("不支持排队"); }
      持有.add(name);
      try { return await cb({ name }); } finally { 持有.delete(name); }
    },
  } });
};
/** 页面里的假麦克风 / MediaRecorder；抛 = start() 抛错（开录抛错那条路） */
const 假麦 = (抛: boolean) => {
  localStorage.setItem("crec-rec-mode", "点按");
  class 轨 extends EventTarget { kind = "audio"; stop() { /* 假的 */ } }
  Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "granted" }) } });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => { const t = new 轨(); return { getTracks: () => [t], getAudioTracks: () => [t] }; } } });
  (window as unknown as { AudioContext?: unknown }).AudioContext = undefined;
  (window as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
    static isTypeSupported(t: string) { return t === "audio/mp4"; }
    state = "inactive"; mimeType = "audio/mp4"; ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null; onerror: (() => void) | null = null; 钟 = 0;
    start() {
      if (抛) throw new Error("开不起来");
      this.state = "recording";
      this.钟 = window.setInterval(() => this.ondataavailable?.({ data: new Blob([new Uint8Array(3000)]) }), 300);
    }
    stop() { clearInterval(this.钟); this.state = "inactive"; this.ondataavailable?.({ data: new Blob([new Uint8Array(500)]) }); queueMicrotask(() => this.onstop?.()); }
  };
};

async function 开页(ctx: BrowserContext, 环: 环境, opt: { 抛?: boolean } = {}): Promise<Page> {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  await page.route("http://crec.test/**", async (r) => {
    const url = new URL(r.request().url());
    if (!url.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    环.请求.push(`${r.request().method()} ${url.pathname}`);
    const json = (b: unknown, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (/\/chunk\/\d+\/\d+$/.test(url.pathname)) {
      if (环.chunk === "网关413") return r.fulfill({ status: 413, contentType: "text/html", body: "<html>413 Request Entity Too Large</html>" });
      if (环.chunk === "本应用400") return json({ error: "这一段录音的格式和前面的不一样" }, 400);
      return json({ ok: true });
    }
    if (url.pathname.endsWith("/status")) return json({ ok: true, 录音: 录("上传中", 环.段数) });
    if (url.pathname.endsWith("/resume")) return json({ ok: true, 录音: 录("上传中", 环.段数) });
    if (url.pathname.endsWith("/start")) return json({ ok: true, 录音: 录("上传中", 0) });
    if (url.pathname.endsWith("/finish")) { if (环.挂) await 环.闸; return json({ ok: true, 录音: 录("待提交", 环.段数 + 1) }); }
    if (url.pathname.endsWith("/drop")) { if (环.挂) await 环.闸; return json({ ok: true, 录音: 录("待提交", 环.段数) }); }
    return json({ error: "没有" }, 404);
  });
  await page.goto("http://crec.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(假锁);
  await page.evaluate(假麦, !!opt.抛);
  await page.addScriptTag({ content: bundle });
  return page;
}
const 种片 = (page: Page, 段: number, 片: number) => page.evaluate(async ([段, 片]) => {
  const 库 = (window as unknown as { __库: { 存: (k: object, d: Blob) => Promise<void> } }).__库;
  await 库.存({ 账号: "u1", 录音: "crec1", 段, 片, 项目: "p1", 存入于: 1 }, new Blob([new Uint8Array(40)]));
}, [段, 片]);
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
/** 这把锁现在有人持有吗（用同一个假锁抢一下：抢不到 = 有人持有） */
const 锁在 = (page: Page) => page.evaluate(() => (navigator as unknown as { locks: { request: (n: string, o: object, cb: (l: unknown) => unknown) => Promise<unknown> } }).locks.request("crec-rec:crec1", { ifAvailable: true }, (l) => !l));

const 草稿 = (段数: number) => [{ ...录("上传中", 段数), 能补: false }];
const 渲染草稿条 = (page: Page, 段数 = 1) => page.evaluate((d) => (window as unknown as { __渲染草稿条: (x: unknown) => void }).__渲染草稿条(d), 草稿(段数));

// ---------- 草稿条「接着传」 ----------

it("接着传：网关 413（HTML、没有 error）失败后，片还在本机，那一行还在、段数更新", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "网关413" });
  const page = await 开页(ctx, 环);
  await 种片(page, 2, 0);
  await 种片(page, 3, 0);
  await 渲染草稿条(page);
  await page.getByTestId("crec-local-left").waitFor();
  expect(await page.getByTestId("crec-local-left").innerText()).toContain("有 2 段没传完");
  await page.getByTestId("crec-local-resume").click();
  await page.getByRole("alert").first().waitFor();
  // 网关自己的 413 不是本应用明说的：队列不清暂存，本机的片还在，行不能被去掉
  expect((await 暂存键(page)).length).toBe(2);
  await page.getByTestId("crec-local-left").waitFor();
  expect(await page.getByTestId("crec-local-left").count()).toBe(1);
  await ctx.close();
}, 60_000);

it("接着传：本应用明说不行（400 带 error）后片已清掉，那一行去掉（按重读本机的结果，不按状态码猜）", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "本应用400" });
  const page = await 开页(ctx, 环);
  await 种片(page, 2, 0);
  await 渲染草稿条(page);
  await page.getByTestId("crec-local-left").waitFor();
  await page.getByTestId("crec-local-resume").click();
  await page.getByRole("alert").first().waitFor();
  await page.getByTestId("crec-local-left").waitFor({ state: "detached" });
  expect(await 暂存键(page)).toEqual([]);
  await ctx.close();
}, 60_000);

it("「先接着传」：组件早先读到的列表是空的（片是后来才有的），点了照样重读本机、真的开始传", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  await 渲染草稿条(page); // 挂载时本机一片没有 → 列表为空
  await page.getByTestId("crec-save-left").waitFor();
  expect(await page.getByTestId("crec-local-left").count()).toBe(0);
  await 种片(page, 2, 0); // 别的标签页后来存进来的
  await page.getByTestId("crec-save-left").click();
  await page.getByTestId("crec-save-ask").waitFor();
  await page.getByTestId("crec-save-ask-back").click();
  await expect.poll(() => 环.请求.filter((x) => x.startsWith("PUT ") && x.includes("/chunk/2/0")).length, { timeout: 8000 }).toBe(1);
  expect(环.请求.some((x) => x.endsWith("/finish") && x.startsWith("POST ") && 环.请求.indexOf(x) < 环.请求.findIndex((y) => y.includes("/chunk/")))).toBe(false); // 不是直接保存
  await ctx.close();
}, 60_000);

// ---------- 录音面板补段被拒 ----------

/** 补段（前面已有 1 段待提交）录一小段，停下 */
async function 补一段并停(page: Page) {
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), { ...录("待提交", 1), 能补: true });
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await page.waitForTimeout(1300); // 不到 1 秒会被当太短丢掉
  await page.getByTestId("ptt-btn").click();
}

it("补段被网关 413 拒（不是本应用说的）：不 drop、不清暂存，停在上传中，提示指向草稿条", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "网关413" });
  const page = await 开页(ctx, 环);
  await 补一段并停(page);
  await page.getByTestId("ptt-tip").waitFor();
  expect(await page.getByTestId("ptt-tip").innerText()).toContain("草稿条");
  expect(环.请求.some((x) => x.endsWith("/drop"))).toBe(false);
  expect(环.请求.some((x) => x.endsWith("/finish"))).toBe(false);
  expect((await 暂存键(page)).length).toBeGreaterThan(0); // 片还在，草稿条才有「接着传」
  await ctx.close();
}, 60_000);

it("补段被本应用明说拒（400 带 error）：照旧丢这段（drop）、清暂存、前面的还在", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "本应用400" });
  const page = await 开页(ctx, 环);
  await 补一段并停(page);
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/drop")).length, { timeout: 8000 }).toBe(1);
  await expect.poll(() => 暂存键(page), { timeout: 8000 }).toEqual([]);
  expect(await page.getByTestId("ptt-tip").innerText()).toContain("前面录的还在");
  await ctx.close();
}, 60_000);

// ---------- 锁的时序 ----------

it("锁的时序：停下收尾时 finish 没回来锁一直在，回来才放", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ 挂: true });
  const page = await 开页(ctx, 环);
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), null);
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await expect.poll(() => 锁在(page), { timeout: 5000 }).toBe(true); // 录着：锁在
  await page.waitForTimeout(1300);
  await page.getByTestId("ptt-btn").click();
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/finish")).length, { timeout: 8000 }).toBe(1);
  await page.waitForTimeout(300);
  expect(await 锁在(page)).toBe(true); // finish 还没回来
  环.放行();
  await page.getByTestId("ptt-pending").waitFor();
  await expect.poll(() => 锁在(page), { timeout: 5000 }).toBe(false);
  await ctx.close();
}, 60_000);

it("锁的时序：开录抛错那条路，drop 没回来锁一直在，回来才放", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ 挂: true });
  const page = await 开页(ctx, 环, { 抛: true });
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), null);
  await page.getByTestId("ptt-btn").click();
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/drop")).length, { timeout: 8000 }).toBe(1);
  await expect.poll(() => 锁在(page), { timeout: 3000 }).toBe(true); // drop 还没回来：另一个窗口仍要认得出「这条在处理」
  环.放行();
  await expect.poll(() => 锁在(page), { timeout: 5000 }).toBe(false);
  await ctx.close();
}, 60_000);
