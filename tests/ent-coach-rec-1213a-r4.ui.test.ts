/**
 * F-071 录音断网续传 · 第四轮（真 Chromium + 真 IndexedDB；服务端用 page.route 记账，Web Locks 用页面里的假的）。全是行为用例，不读源码字符串：
 *   草稿条「接着传」：网关 413（HTML、没有 error）失败后那一行还在；本应用明说不行的也还在、另给「另存这段录音」（T-0871）；列表为空时点「先接着传」真的开始传
 *   录音面板补段被拒：不是本应用明说的（网关 413）不 drop、不清暂存、停在上传中；本应用明说的也一样（T-0871）
 *   锁的时序：停下收尾时 finish 没回来锁一直在、回来才放；开录抛错那条路 drop 没回来锁一直在、回来才放
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { statSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "coach-rec-r4-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(){}});");
  stub(/coach-topic-actions$/, "export const 发主题动作=async()=>({ok:true});export const 回复主题动作=async()=>({ok:true});export const 关闭主题动作=async()=>({ok:true});export const 删主题动作=async()=>({ok:true});export const 认可回复动作=async()=>({ok:true});export const 撤回认可动作=async()=>({ok:true});export const 改一句动作=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {CoachRecDrafts} from '@/components/CoachRecorder/CoachRecUpload';
    import {HoldToTalkPanel} from '@/components/CoachRecorder/HoldToTalkPanel';
    import {建浏览器片存储} from '@/components/CoachRecorder/chunk-store';
    import CoachTopics from '@/packs/coach/ui/projects/id/CoachTopics';
    const root=createRoot(document.getElementById('root'));
    window.__库=建浏览器片存储();
    const 数据={们:[],能发:true,填写人:{id:'u1',name:'教练',身份:'销售教练'},负责人:{id:'u2',name:'负责人'},项目名:'项目一',当前节点:'线索验证',待回复数:0,冻结:false,录音:{可录:true,草稿们:[]}};
    window.__渲染草稿条=(草稿们)=>root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}><CoachRecDrafts projectId='p1' 项目名='项目一' 草稿们={草稿们} 可提交={true} 数据={数据}/></div></App>);
    window.__渲染沟通=(草稿们)=>root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}><CoachTopics projectId='p1' 数据={{...数据,填写人:null,能发:false,我:'u1',录音:草稿们?{可录:true,草稿们}:undefined}}/></div></App>);
    window.__渲染面板=(续)=>root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}><HoldToTalkPanel projectId='p1' 项目名='项目一' 续={续} 关={()=>{}} 账号='u1'/></div></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 服务端怎么答：chunk = 每片的回答；finish / drop 可以挂着不回（测锁的时序），放行靠 放行() */
type 环境 = {
  请求: string[];
  chunk: "ok" | "网关413" | "本应用400" | "本应用403" | "第1片起409";
  /** 这条在别处已经结束：status 接口怎么答（没有 = 还在上传中） */
  结束?: "待提交" | "已放弃";
  /** finish / drop 挂着，直到调 放行() */
  挂: boolean;
  放行: () => void;
  闸: Promise<void>;
  /** 服务端「这条录音」现在的状态（status 接口 / resume 回） */
  段数: number;
  /** finish 答 500（本应用的 JSON 错）：传完了存不上 */
  finish失败: boolean;
  /** finish 答 409（片都传上去了，保存时才撞上）：配合 结束 用 */
  finish409?: boolean;
};
const 新环境 = (x: Partial<Pick<环境, "chunk" | "挂" | "段数">> = {}): 环境 => {
  let 放: () => void = () => {};
  const 闸 = new Promise<void>((ok) => { 放 = ok; });
  return { 请求: [], chunk: x.chunk ?? "ok", 挂: x.挂 ?? false, 放行: 放, 闸, 段数: x.段数 ?? 1, finish失败: false };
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
      // __单片：定时片只交一片。传片被拒的用例要数停下时留了哪几片，一直按 300 毫秒出片的话，机器忙时「被拒 → 停」之间会多出一片
      const 定时 = (window as unknown as { __单片?: boolean }).__单片 ? window.setTimeout : window.setInterval;
      this.钟 = 定时(() => this.ondataavailable?.({ data: new Blob([new Uint8Array(3000)]) }), 300);
    }
    stop() { clearInterval(this.钟); this.state = "inactive"; this.ondataavailable?.({ data: new Blob([new Uint8Array(500)]) }); queueMicrotask(() => this.onstop?.()); }
  };
};

async function 开页(ctx: BrowserContext, 环: 环境, opt: { 抛?: boolean; 无库?: boolean } = {}): Promise<Page> {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  await page.route("http://crec.test/**", async (r) => {
    const url = new URL(r.request().url());
    if (!url.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    环.请求.push(`${r.request().method()} ${url.pathname}`);
    const json = (b: unknown, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (/\/chunk\/\d+\/\d+$/.test(url.pathname)) {
      if (环.chunk === "网关413") return r.fulfill({ status: 413, contentType: "text/html", body: "<html>413 Request Entity Too Large</html>" });
      if (环.chunk === "本应用400" || 环.chunk === "本应用403") return json({ error: "这一段录音的格式和前面的不一样" }, Number(环.chunk.slice(-3)));
      if (环.chunk === "第1片起409" && !url.pathname.endsWith("/0")) return json({ error: 环.结束 === "已放弃" ? "这条录音已经放弃了" : "这条录音已经传完了" }, 409);
      return json({ ok: true });
    }
    if (url.pathname.endsWith("/status") && 环.结束) return 环.结束 === "已放弃" ? json({ error: "找不到这条录音" }, 404) : json({ ok: true, 录音: 录("待提交", 1) });
    if (url.pathname.endsWith("/status")) return json({ ok: true, 录音: 录("上传中", 环.段数) });
    if (url.pathname.endsWith("/resume")) return json({ ok: true, 录音: 录("上传中", 环.段数) });
    if (url.pathname.endsWith("/start")) return json({ ok: true, 录音: 录("上传中", 0) });
    if (url.pathname.endsWith("/finish")) { if (环.挂) await 环.闸; if (环.finish409) return json({ error: "这条录音已经放弃了" }, 409); if (环.finish失败) return json({ error: "没存上，请重试" }, 500); return json({ ok: true, 录音: 录("待提交", 环.段数 + 1) }); }
    if (url.pathname.endsWith("/drop")) { if (环.挂) await 环.闸; return json({ ok: true, 录音: 录("待提交", 环.段数) }); }
    return json({ error: "没有" }, 404);
  });
  await page.goto("http://crec.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(假锁);
  await page.evaluate(假麦, !!opt.抛);
  if (opt.无库) await page.evaluate(() => { Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined }); }); // 隐私模式 / 旧浏览器：根本没有 IndexedDB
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

it("接着传：本应用明说不行（400 带 error）后片还在、那一行还在，多给「另存这段录音」，存下的文件一字节不少（T-0871）", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const 环 = 新环境({ chunk: "本应用400" });
  const page = await 开页(ctx, 环);
  await 种片(page, 2, 0);
  await 种片(page, 2, 1);
  await 渲染草稿条(page);
  await page.getByTestId("crec-local-left").waitFor();
  expect(await page.getByTestId("crec-local-save").count()).toBe(0); // 没被拒之前不出
  await page.getByTestId("crec-local-resume").click();
  await page.getByTestId("crec-local-save").waitFor();
  expect((await 暂存键(page)).length).toBe(2);
  const [下] = await Promise.all([page.waitForEvent("download"), page.getByTestId("crec-local-save").click()]);
  expect(statSync(await 下.path()).size).toBe(80);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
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
  if (await page.getByTestId("ptt-float").isVisible()) await page.getByTestId("ptt-btn").click(); // 片被拒的已经自己停了（T-0871）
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

it("补段录着时片被拒（本应用 400 / 403）：不用点停就当场停下、说原因和怎么办；不 drop、片留着，能另存整段；不到 1 秒被拒也不当「太短」丢掉（T-0871）", async () => {
  for (const [chunk, 有, 没有] of [["本应用400", "再传也不会收", "接着传"], ["本应用403", "接着传", "再传也不会收"]] as const) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const 环 = 新环境({ chunk });
    const page = await 开页(ctx, 环);
    await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), { ...录("待提交", 1), 能补: true });
    await page.evaluate(() => Object.assign(window, { __单片: true }));
    await page.getByTestId("ptt-btn").click();
    await page.getByTestId("ptt-tip").waitFor(); // 第一片 300 毫秒就被拒，没点停
    expect(await page.getByTestId("ptt-float").count()).toBe(0);
    const 话 = await page.getByTestId("ptt-tip").innerText();
    for (const x of ["录音已停下", "格式和前面的不一样", "另存这段录音", 有]) expect(话).toContain(x);
    expect(话).not.toContain(没有);
    expect(环.请求.some((x) => x.endsWith("/drop") || x.endsWith("/finish"))).toBe(false);
    expect((await 暂存键(page)).sort()).toEqual(["u1/crec1/2/0", "u1/crec1/2/1"]); // 被拒的那片 + 停的时候交出来的最后一片
    const [下] = await Promise.all([page.waitForEvent("download"), page.getByTestId("ptt-save-file").click()]);
    expect(statSync(await 下.path()).size).toBe(3500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await ctx.close();
  }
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

// ---------- 第五轮：这一段还有没交完的片，面板里不许再录同一段 ----------

const 数 = (环: 环境, 头: string) => 环.请求.filter((x) => x.startsWith(头)).length;
const 切到按住 = async (page: Page) => { await page.getByTestId("ptt-mode").getByText("按住说话").click(); };
/** 按住空格 ms 毫秒（焦点在面板上） */
async function 按空格(page: Page, ms: number) {
  await page.getByTestId("ptt-panel").focus();
  await page.keyboard.down("Space");
  await page.waitForTimeout(ms);
  await page.keyboard.up("Space");
}
/** 面板里各处「会清片 / 会写同一段号」的入口，锁住后都不能动：录音钮禁用、提交 / 删掉不在 */
async function 该锁住(page: Page, 环: 环境) {
  expect(await page.getByTestId("ptt-btn").isDisabled()).toBe(true);
  expect(await page.getByTestId("ptt-btn").innerText()).toContain("上传中");
  expect(await page.getByTestId("ptt-submit").count()).toBe(0);
  expect(await page.getByTestId("ptt-delete").count()).toBe(0);
  const 前 = { 续: 数(环, "POST /api/coach-rec/crec1/resume"), 开: 数(环, "POST /api/coach-rec/start") };
  // 键盘：按住空格（按住式）长按 / 短按（不到 1 秒）都不开录
  await 切到按住(page);
  await 按空格(page, 1300);
  await 按空格(page, 300);
  await page.keyboard.press("Escape");
  // 强行点（不管禁用）也不开录
  await page.getByTestId("ptt-btn").dispatchEvent("click");
  await page.waitForTimeout(300);
  expect(数(环, "POST /api/coach-rec/crec1/resume")).toBe(前.续);
  expect(数(环, "POST /api/coach-rec/start")).toBe(前.开);
  expect(数(环, "POST /api/coach-rec/crec1/drop")).toBe(0);
  expect(数(环, "POST /api/coach-rec/crec1/finish")).toBe(环.finish失败 ? 1 : 0);
}

it("补段被网关 413 拒后：面板里录音钮禁用、空格长按 / 短按 / 强点都不发 resume / drop，本机片一片不少，提示指向草稿条", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "网关413" });
  const page = await 开页(ctx, 环);
  await 补一段并停(page);
  await page.getByTestId("ptt-tip").waitFor();
  await page.waitForTimeout(500);
  const 片前 = await 暂存键(page);
  expect(片前.length).toBeGreaterThan(0);
  await 该锁住(page, 环);
  expect(await 暂存键(page)).toEqual(片前);
  const 话 = await page.getByTestId("ptt-tip").innerText();
  expect(话).toContain("草稿条");
  expect(话).toContain("留在这台设备上"); // 存得下：片还在本机
  await ctx.close();
}, 60_000);

it("补段被网关 413 拒、本机又存不下（没有 IndexedDB）：提示不许说「还留在这台设备上」，改说存不下", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "网关413" });
  const page = await 开页(ctx, 环, { 无库: true });
  await 补一段并停(page);
  await page.getByTestId("ptt-tip").waitFor();
  const 话 = await page.getByTestId("ptt-tip").innerText();
  expect(话).not.toContain("留在这台设备上");
  expect(话).toContain("存不下");
  expect(await page.getByTestId("ptt-btn").isDisabled()).toBe(true); // 同样锁住
  await ctx.close();
}, 60_000);

it("传完 finish 没成（重试保存）：同样锁住录音钮，空格不开录；重试保存成功后才放开", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  环.finish失败 = true;
  const page = await 开页(ctx, 环);
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), null);
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await page.waitForTimeout(1300);
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-retry-finish").waitFor();
  expect(await page.getByTestId("ptt-btn").isDisabled()).toBe(true);
  expect(await page.getByTestId("ptt-btn").innerText()).toContain("上传中");
  await 切到按住(page);
  await 按空格(page, 1300);
  await 按空格(page, 300);
  await page.getByTestId("ptt-btn").dispatchEvent("click");
  await page.waitForTimeout(300);
  expect(数(环, "POST /api/coach-rec/start")).toBe(1); // 没有第二条
  expect(数(环, "POST /api/coach-rec/crec1/resume")).toBe(0);
  expect(数(环, "POST /api/coach-rec/crec1/drop")).toBe(0);
  环.finish失败 = false;
  await page.getByTestId("ptt-retry-finish").click();
  await page.getByTestId("ptt-pending").waitFor();
  await expect.poll(() => page.getByTestId("ptt-btn").isDisabled(), { timeout: 5000 }).toBe(false);
  await ctx.close();
}, 60_000);

it("补段被网关 413 拒后关面板，走草稿条「接着传」：本机留的这段片传上去、再保存，一片不少", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "网关413" });
  const page = await 开页(ctx, 环);
  await 补一段并停(page);
  await page.getByTestId("ptt-tip").waitFor();
  await page.waitForTimeout(500);
  const 片前 = await 暂存键(page);
  expect(片前.length).toBeGreaterThan(0);
  await 该锁住(page, 环);
  环.chunk = "ok"; // 关了面板、网络好了
  await 渲染草稿条(page);
  await page.getByTestId("crec-local-left").waitFor();
  await page.getByTestId("crec-local-resume").click();
  await expect.poll(() => 数(环, "POST /api/coach-rec/crec1/finish"), { timeout: 10_000 }).toBe(1);
  expect(await 暂存键(page)).toEqual([]);
  const 末 = 环.请求.findIndex((x) => x.endsWith("/finish"));
  for (const k of 片前) expect(环.请求.slice(0, 末).some((x) => x.startsWith("PUT ") && x.endsWith(`/chunk/${k.split("/")[2]}/${k.split("/")[3]}`))).toBe(true);
  expect(数(环, "POST /api/coach-rec/crec1/drop")).toBe(0);
  await ctx.close();
}, 60_000);

it("开录抛错那条路：drop 没回来之前面板不让再录（录音钮禁用，不回到「空」）；回来后放开", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ 挂: true });
  const page = await 开页(ctx, 环, { 抛: true });
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), null);
  await page.getByTestId("ptt-btn").click();
  await expect.poll(() => 数(环, "POST /api/coach-rec/crec1/drop"), { timeout: 8000 }).toBe(1);
  expect(await page.getByTestId("ptt-btn").isDisabled()).toBe(true);
  await page.getByTestId("ptt-btn").dispatchEvent("click"); // 强点也不能再开一条
  await page.waitForTimeout(300);
  expect(数(环, "POST /api/coach-rec/start")).toBe(1); // 没有再开一条
  环.放行();
  await expect.poll(() => page.getByTestId("ptt-btn").isDisabled(), { timeout: 5000 }).toBe(false);
  await ctx.close();
}, 60_000);

// ---------- 第五轮：接着传失败后重读本机，读失败 ≠ 一片不剩 ----------

/** 让本机暂存的读（getAll）从第 n 次起抛错；之前的读照常 */
const 第几次起读坏 = (page: Page, 让过: number) => page.evaluate((n) => {
  const 原 = IDBIndex.prototype.getAll;
  let 次 = 0;
  IDBIndex.prototype.getAll = function (this: IDBIndex, ...a: Parameters<IDBIndex["getAll"]>) { if (次++ >= n) throw new Error("读坏了"); return 原.apply(this, a); };
}, 让过);

it("接着传失败后重读本机：读失败（不是一片不剩）时那一行原样不动、段数不变", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境({ chunk: "网关413" });
  const page = await 开页(ctx, 环);
  await 种片(page, 2, 0);
  await 种片(page, 3, 0);
  await 渲染草稿条(page);
  await page.getByTestId("crec-local-left").waitFor();
  await 第几次起读坏(page, 1); // 点接着传时第一次读（取片）正常，传失败后的第二次读坏
  await page.getByTestId("crec-local-resume").click();
  await page.getByRole("alert").first().waitFor();
  await page.waitForTimeout(300);
  expect(await page.getByTestId("crec-local-left").count()).toBe(1);
  expect(await page.getByTestId("crec-local-left").innerText()).toContain("有 2 段没传完");
  expect((await 暂存键(page)).length).toBe(2);
  await ctx.close();
}, 60_000);

it("点「接着传」时本机读不出来：不说「已经没有没传的片了」，那一行不去掉、不发请求", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  await 种片(page, 2, 0);
  await 渲染草稿条(page);
  await page.getByTestId("crec-local-left").waitFor();
  await 第几次起读坏(page, 0);
  await page.getByTestId("crec-local-resume").click();
  await page.getByRole("alert").first().waitFor();
  expect(await page.getByRole("alert").first().innerText()).not.toContain("已经没有");
  expect(await page.getByTestId("crec-local-left").count()).toBe(1);
  expect(环.请求.some((x) => x.includes("/chunk/"))).toBe(false);
  await ctx.close();
}, 60_000);

// ---------- T-0871 首审：录着时这条在别处已经结束 ----------

for (const 结束 of ["已放弃", "待提交"] as const) it(`录着时这条在别处已经${结束}（409）：提示只说「另存这段录音」；关掉面板、重开页面后还能把整段（含已传上去的开头）另存；丢掉要先确认`, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const 环 = 新环境({ chunk: "第1片起409" });
  环.结束 = 结束;
  let page = await 开页(ctx, 环);
  await page.evaluate(() => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(null));
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-tip").waitFor();
  const 话 = await page.getByTestId("ptt-tip").innerText();
  expect(话).toContain("请先在这里点「另存这段录音」");
  expect(话).toContain("还看得到这个项目的沟通记录"); // 进了回收站、按业务线看不到沟通了就找不到：不许说「还能另存」
  expect(话).not.toContain("还能另存");
  expect(话).not.toContain("接着传");
  expect(await page.getByTestId("ptt-save-file").count()).toBe(1);
  const 片 = (await 暂存键(page)).sort();
  expect(片).toEqual(["u1/crec1/1/0", "u1/crec1/1/1", "u1/crec1/1/2"]);
  await page.close();

  page = await 开页(ctx, 环);
  await page.evaluate((d) => (window as unknown as { __渲染沟通: (x: unknown) => void }).__渲染沟通(d), 结束 === "待提交" ? [录("待提交", 1)] : null);
  await page.getByTestId("crec-leftover").waitFor();
  expect(await page.getByTestId("crec-local-resume").count()).toBe(0);
  const [下] = await Promise.all([page.waitForEvent("download"), page.getByTestId("crec-leftover-save").click()]);
  expect(statSync(await 下.path()).size).toBe(6500);
  expect((await 暂存键(page)).length).toBe(3); // 另存不等于丢掉
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByTestId("crec-leftover-drop").click();
  expect((await 暂存键(page)).length).toBe(3);
  await page.getByTestId("crec-leftover-drop-ok").click();
  await expect.poll(() => page.getByTestId("crec-leftover").count()).toBe(0);
  expect(await 暂存键(page)).toEqual([]);
  await ctx.close();
}, 60_000);

it("片都传上去了、保存时 409：这条已经结束的，整段留在本机、给「另存这段录音」，不出「重试保存」；没结束的（正在合成）照旧「重试保存」，本机不留假的「没传上去」", async () => {
  for (const 结束 of ["已放弃", undefined] as const) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const 环 = 新环境();
    环.finish409 = true;
    环.结束 = 结束;
    const page = await 开页(ctx, 环);
    await page.evaluate(() => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(null));
    await page.getByTestId("ptt-btn").click();
    await page.getByTestId("ptt-float").waitFor();
    await page.waitForTimeout(1300);
    await page.getByTestId("ptt-btn").click();
    await page.getByTestId("ptt-tip").waitFor();
    expect(await page.getByTestId("ptt-retry-finish").count()).toBe(结束 ? 0 : 1);
    expect(await page.getByTestId("ptt-save-file").count()).toBe(结束 ? 1 : 0);
    expect((await 暂存键(page)).length > 0).toBe(!!结束);
    if (结束) expect(await page.getByTestId("ptt-tip").innerText()).not.toContain("接着传");
    await ctx.close();
  }
}, 60_000);
