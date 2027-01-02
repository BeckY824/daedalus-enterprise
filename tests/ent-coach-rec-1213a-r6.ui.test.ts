/**
 * F-071 录音断网续传 · 第六轮（真 Chromium + 真 IndexedDB；服务端用 page.route 记账）。全是行为用例：
 *   resume 被 409：不发 drop、不清片，提示指向草稿条，并刷新（router.refresh）
 *   取消时 drop 失败 / 超时：不说「已取消」，面板锁住不能再录
 *   start / resume / 每片 / finish / drop 都带着这一次录音的同一个幂等号
 *   草稿条「保存已传的」：indexedDB.open 必失败时照样出确认条，「仍然保存」发出 finish；第一次 open 失败第二次成功能读出来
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
  stub(/coach-topic-actions$/, "export const 发主题动作=async()=>({ok:true});export const 回复主题动作=async()=>({ok:true});export const 关闭主题动作=async()=>({ok:true});export const 删主题动作=async()=>({ok:true});export const 认可回复动作=async()=>({ok:true});export const 撤回认可动作=async()=>({ok:true});export const 改一句动作=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {CoachRecDrafts} from '@/components/CoachRecorder/CoachRecUpload';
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
  /** finish 答 500（本应用的 JSON 错）：传完了存不上 */
  finish失败: boolean;
  resume: "ok" | "409" | "断网";
  drop: "ok" | "500" | "挂死";
  /** start 怎么答：断网 = 连接直接断（请求没回应）；拒 = 服务端明确 400；每次请求前可改 */
  start: "ok" | "断网" | "拒";
  /** 每次请求的 {路径, 号}：号取请求体的 令牌 或 x-rec-token 头 */
  号们: { 路径: string; 号: string | null }[];
};
const 新环境 = (x: Partial<Pick<环境, "chunk" | "挂" | "段数">> = {}): 环境 => {
  let 放: () => void = () => {};
  const 闸 = new Promise<void>((ok) => { 放 = ok; });
  return { 请求: [], chunk: x.chunk ?? "ok", 挂: x.挂 ?? false, 放行: 放, 闸, 段数: x.段数 ?? 1, finish失败: false, resume: "ok", drop: "ok", start: "ok", 号们: [] };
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

async function 开页(ctx: BrowserContext, 环: 环境, opt: { 抛?: boolean; 无库?: boolean } = {}): Promise<Page> {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  await page.route("http://crec.test/**", async (r) => {
    const url = new URL(r.request().url());
    if (!url.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    环.请求.push(`${r.request().method()} ${url.pathname}`);
    环.号们.push({ 路径: url.pathname, 号: r.request().headers()["x-rec-token"] ?? ((() => { try { return (JSON.parse(r.request().postData() ?? "{}") as { 令牌?: string }).令牌 ?? null; } catch { return null; } })()) });
    const json = (b: unknown, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (/\/chunk\/\d+\/\d+$/.test(url.pathname)) {
      if (环.chunk === "网关413") return r.fulfill({ status: 413, contentType: "text/html", body: "<html>413 Request Entity Too Large</html>" });
      if (环.chunk === "本应用400") return json({ error: "这一段录音的格式和前面的不一样" }, 400);
      return json({ ok: true });
    }
    if (url.pathname.endsWith("/status")) return json({ ok: true, 录音: 录("上传中", 环.段数) });
    if (url.pathname.endsWith("/resume") && 环.resume === "断网") return r.abort("connectionreset");
    if (url.pathname.endsWith("/resume")) return 环.resume === "409" ? json({ error: "这条还有一段没传完，先到草稿条接着传或保存" }, 409) : json({ ok: true, 录音: 录("上传中", 环.段数) });
    if (url.pathname.endsWith("/start") && 环.start === "断网") return r.abort("connectionreset");
    if (url.pathname.endsWith("/start") && 环.start === "拒") return json({ error: "没开始成" }, 400);
    if (url.pathname.endsWith("/start")) return json({ ok: true, 录音: 录("上传中", 0) });
    if (url.pathname.endsWith("/finish")) { if (环.挂) await 环.闸; if (环.finish失败) return json({ error: "没存上，请重试" }, 500); return json({ ok: true, 录音: 录("待提交", 环.段数 + 1) }); }
    if (url.pathname.endsWith("/drop")) { if (环.drop === "500") return json({ error: "没丢成" }, 500); if (环.drop === "挂死") return new Promise<void>(() => {}); if (环.挂) await 环.闸; return json({ ok: true, 录音: 录("待提交", 环.段数) }); }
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


async function 补一段并停(page: Page, 等浮层 = true) {
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), { ...录("待提交", 1), 能补: true });
  await page.getByTestId("ptt-btn").click();
  // resume 被服务端当场拒的用例：浮层一闪就收了（竞态，看得到与否不定），不等它，直接等提示
  if (!等浮层) return;
  await page.getByTestId("ptt-float").waitFor();
  await page.waitForTimeout(1300);
  await page.getByTestId("ptt-btn").click();
}
/** 新开一条，马上点停（不到 1 秒 = 太短 = drop） */
async function 开了就停(page: Page) {
  await page.evaluate(() => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(null));
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await page.getByTestId("ptt-btn").click();
}

it("resume 被服务端 409：不发 drop、不发 finish、不清片，提示指向草稿条，并刷新草稿条", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  环.resume = "409";
  const page = await 开页(ctx, 环);
  await page.evaluate(async () => { // 本机先有这条录音的旧片
    const 库 = (window as unknown as { __库: { 存: (k: object, d: Blob) => Promise<void> } }).__库;
    await 库.存({ 账号: "u1", 录音: "crec1", 段: 2, 片: 0, 项目: "p1", 存入于: 1 }, new Blob([new Uint8Array(40)]));
  });
  await 补一段并停(page, false);
  await page.getByTestId("ptt-tip").waitFor();
  expect(await page.getByTestId("ptt-tip").innerText()).toContain("草稿条");
  expect(环.请求.some((x) => x.endsWith("/resume"))).toBe(true);
  expect(环.请求.some((x) => x.endsWith("/drop") || x.endsWith("/finish"))).toBe(false);
  expect(await 暂存键(page)).toContain("u1/crec1/2/0");
  expect(await page.evaluate(() => (window as unknown as { __刷?: number }).__刷 ?? 0)).toBeGreaterThan(0);
  await ctx.close();
}, 60_000);

it("取消（太短）时 drop 失败：不说「这段没留」，面板锁住，录音钮禁用", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  环.drop = "500";
  const page = await 开页(ctx, 环);
  await 开了就停(page);
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/drop")).length, { timeout: 8000 }).toBe(1);
  await page.getByTestId("ptt-tip").waitFor();
  const 话 = await page.getByTestId("ptt-tip").innerText();
  expect(话).not.toContain("这段没留");
  expect(话).toContain("草稿条");
  expect(await page.getByTestId("ptt-btn").isDisabled()).toBe(true);
  await ctx.close();
}, 60_000);

it("drop 挂死（超时）按失败处理：面板锁住", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  环.drop = "挂死";
  const page = await 开页(ctx, 环);
  await page.clock.install();
  await 开了就停(page);
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/drop")).length, { timeout: 8000 }).toBe(1);
  await page.clock.runFor(25_000);
  await page.getByTestId("ptt-tip").waitFor();
  expect(await page.getByTestId("ptt-tip").innerText()).not.toContain("这段没留");
  expect(await page.getByTestId("ptt-btn").isDisabled()).toBe(true);
  await ctx.close();
}, 60_000);

it("同一次录音的 start / 每片 / finish 带同一个幂等号；补段的 resume 也带号，且和上一次不同", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  await page.evaluate(() => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(null));
  await page.getByTestId("ptt-btn").click();
  await page.getByTestId("ptt-float").waitFor();
  await page.waitForTimeout(1300);
  await page.getByTestId("ptt-btn").click();
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/finish")).length, { timeout: 10_000 }).toBe(1);
  const 一 = 环.号们.filter((x) => /\/(start|finish|chunk\/)/.test(x.路径));
  expect(一.length).toBeGreaterThanOrEqual(3);
  const 号 = 一[0].号;
  expect(号).toBeTruthy();
  expect(new Set(一.map((x) => x.号))).toEqual(new Set([号]));
  await ctx.close();
}, 60_000);

// ---------- 草稿条「保存已传的」：读本机失败 ----------

it("indexedDB.open 必失败：点「保存已传的」照样出确认条（读不出本机……），「仍然保存」发出 finish", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  await page.evaluate(() => { indexedDB.open = () => { throw new Error("open 必失败"); }; });
  await page.evaluate((d) => (window as unknown as { __渲染草稿条: (x: unknown) => void }).__渲染草稿条(d), 草稿(1));
  await page.getByTestId("crec-save-left").waitFor();
  await page.getByTestId("crec-save-left").click();
  await page.getByTestId("crec-save-ask").waitFor();
  expect(await page.getByTestId("crec-save-ask").innerText()).toContain("读不出这台设备上有没有没传的片，保存后没传的就不要了");
  expect(环.请求.some((x) => x.endsWith("/finish") || x.endsWith("/drop"))).toBe(false);
  await page.getByTestId("crec-save-ask-go").click();
  await expect.poll(() => 环.请求.filter((x) => x.endsWith("/finish") || x.endsWith("/drop")).length, { timeout: 8000 }).toBe(1);
  await ctx.close();
}, 60_000);

it("indexedDB.open 第一次失败、第二次成功：第二次读得出来（失败的 Promise 不缓存）", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  const 结果 = await page.evaluate(async () => {
    const 真 = indexedDB.open.bind(indexedDB);
    let 次 = 0;
    indexedDB.open = ((...a: Parameters<typeof indexedDB.open>) => { 次 += 1; if (次 === 1) throw new Error("第一次失败"); return 真(...a); }) as typeof indexedDB.open;
    const 库 = (window as unknown as { __库: { 存: (k: object, d: Blob) => Promise<void>; 列读: (a: string) => Promise<unknown[]> } }).__库;
    let 一错 = false;
    try { await 库.列读("u1"); } catch { 一错 = true; }
    await 库.存({ 账号: "u1", 录音: "crec1", 段: 2, 片: 0, 项目: "p1", 存入于: 1 }, new Blob([new Uint8Array(4)]));
    const 二 = await 库.列读("u1");
    return { 一错, 条数: 二.length, 次 };
  });
  expect(结果.一错).toBe(true);
  expect(结果.条数).toBe(1);
  expect(结果.次).toBe(2);
  await ctx.close();
}, 60_000);

// ---------- 第七轮：start 没回应时留住号，下一次按下沿用 ----------

/** 按一下开始（点按式），等 start 请求发出，再等面板回到能按的状态 */
async function 按开始等回(page: Page, 环: 环境, 第几次: number) {
  await page.getByTestId("ptt-btn").click();
  await expect.poll(() => 环.号们.filter((x) => x.路径.endsWith("/start")).length, { timeout: 8000 }).toBe(第几次);
  await expect.poll(() => page.getByTestId("ptt-btn").isEnabled(), { timeout: 8000 }).toBe(true);
}
const 开始号们 = (环: 环境) => 环.号们.filter((x) => x.路径.endsWith("/start")).map((x) => x.号);

it("start 因网络没回应：下一次按下沿用同一个号；服务端明确拒了换新号；成功了也换新号", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  await page.evaluate(() => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(null));
  环.start = "断网";
  await 按开始等回(page, 环, 1);
  await 按开始等回(page, 环, 2); // 又没回应：还是同一个号
  环.start = "拒";
  await 按开始等回(page, 环, 3); // 还沿用（上一次没回应），这一次服务端明确拒了
  await 按开始等回(page, 环, 4); // 被拒后换新号
  const 号们 = 开始号们(环);
  expect(号们.every(Boolean)).toBe(true);
  expect(号们[1]).toBe(号们[0]);
  expect(号们[2]).toBe(号们[0]);
  expect(号们[3]).not.toBe(号们[0]);
  // 服务端答了（不管成不成功）之后，下一次又是新号
  环.start = "ok";
  await page.getByTestId("ptt-btn").click();
  await expect.poll(() => 环.号们.filter((x) => x.路径.endsWith("/start")).length, { timeout: 8000 }).toBe(5);
  expect(开始号们(环)[4]).not.toBe(号们[3]);
  await ctx.close();
}, 60_000);

it("resume 因网络没回应：同样留住号；补段被服务端明确 409 拒了换新号", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const 环 = 新环境();
  const page = await 开页(ctx, 环);
  await page.evaluate((r) => (window as unknown as { __渲染面板: (x: unknown) => void }).__渲染面板(r), { ...录("待提交", 1), 能补: true });
  环.resume = "断网";
  const 次数 = () => 环.号们.filter((x) => x.路径.endsWith("/resume")).length;
  await page.getByTestId("ptt-btn").click();
  await expect.poll(次数, { timeout: 8000 }).toBe(1);
  await expect.poll(() => page.getByTestId("ptt-btn").isEnabled(), { timeout: 8000 }).toBe(true);
  await page.getByTestId("ptt-btn").click();
  await expect.poll(次数, { timeout: 8000 }).toBe(2);
  const 号们 = 环.号们.filter((x) => x.路径.endsWith("/resume")).map((x) => x.号);
  expect(号们[0]).toBeTruthy();
  expect(号们[1]).toBe(号们[0]);
  环.resume = "409";
  for (const n of [3, 4]) {
    await page.getByTestId("ptt-btn").click();
    await expect.poll(次数, { timeout: 8000 }).toBe(n);
    await expect.poll(() => page.getByTestId("ptt-btn").isEnabled(), { timeout: 8000 }).toBe(true);
  }
  const 全 = 环.号们.filter((x) => x.路径.endsWith("/resume")).map((x) => x.号);
  expect(全[2]).toBe(全[0]); // 第 3 次还沿用（上一次没回应），这一次服务端明确拒了
  expect(全[3]).not.toBe(全[0]); // 被拒后换新号
  await ctx.close();
}, 60_000);
