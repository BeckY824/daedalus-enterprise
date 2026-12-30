/**
 * T-0905 录音面板（CoachRecorder/panel-store.ts、panel-host.tsx + HoldToTalkPanel.tsx）：
 *   - 录着时页面换成同客户的另一个项目：面板仍写原来的项目，不能再开始新的一段，停下的那段照样能另存；关掉再开才是新项目
 *   - 录着时项目进公海（入口没了）：面板和「另存」不因刷新消失，到人自己关；录音不因此中断
 *   - 停下时保存没成、随后项目进公海：重试被拒后给「另存」；还没结束的照旧留「重试保存」
 *   - 刚按开始就被拒而入口同时没了：面板留着说原因；换了登录人照旧收掉；面板自己出错只收面板，不波及整页
 *   - 草稿条「再录一段」开的面板同样；手上没东西的面板照旧收起；录着离开这一页照旧当作松手存下；换了登录人不留
 * 麦克风、MediaRecorder、网络都是页面里的假的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "rec-panel-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(){}});export const usePathname=()=>window.__路??'/customers/c1';");
  stub(/coach-topic-actions$/, "export const 发主题动作=async()=>({ok:true});export const 回复主题动作=async()=>({ok:true});export const 关闭主题动作=async()=>({ok:true});export const 删主题动作=async()=>({ok:true});export const 认可回复动作=async()=>({ok:true});export const 撤回认可动作=async()=>({ok:true});export const 改一句动作=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import CoachTopics,{StartReviewButton} from '@/packs/coach/ui/projects/id/CoachTopics';
    import {RecPanelHost} from '@/components/CoachRecorder/panel-host';
    import {开录音面板} from '@/components/CoachRecorder/panel-store';
    const root=createRoot(document.getElementById('root'));
    const 坏面板=()=>{throw new Error('面板坏了')};window.__开坏的=()=>开录音面板({面板:坏面板,projectId:'p1',项目名:'项目甲',账号:'u1'});
    window.__画=({项目,名,能发=true,草稿们=[],人='u1',路='/customers/c1'})=>{window.__路=路;
      const 数据={们:[],能发,我:'u1',填写人:能发?{id:'u1',name:'教练',身份:'销售教练'}:null,负责人:null,项目名:名,当前节点:'线索验证',待回复数:0,冻结:!能发,...(能发?{录音:{可录:true,草稿们}}:{})};
      root.render(<App><div style={{maxWidth:560,margin:'0 auto',padding:16}}>{项目&&<><StartReviewButton 数据={数据} projectId={项目}/><CoachTopics 数据={数据} projectId={项目}/></>}</div><RecPanelHost 人={人}/></App>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 窗 = { __请求: string[]; __开始体: Record<string, unknown>[]; __拒: boolean; __拒开: boolean; __存: "" | "断" | "拒" | "没权"; __态: string; __开坏的: () => void; __画: (x: unknown) => void };
const 假环境 = () => {
  const w = window as unknown as 窗;
  Object.assign(w, { __请求: [], __开始体: [], __拒: false, __拒开: false, __存: "", __态: "" });
  localStorage.setItem("crec-rec-mode", "点按");
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => {
    const t = Object.assign(new EventTarget(), { kind: "audio", stop() {} });
    return { getTracks: () => [t], getAudioTracks: () => [t] };
  } } });
  Object.assign(window, { AudioContext: undefined, MediaRecorder: class {
    static isTypeSupported(t: string) { return t === "audio/mp4"; }
    state = "inactive"; mimeType = "audio/mp4"; ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null; 钟 = 0;
    start() { this.state = "recording"; this.钟 = window.setInterval(() => this.ondataavailable?.({ data: new Blob([new Uint8Array(3000)]) }), 300); }
    stop() { clearInterval(this.钟); this.state = "inactive"; this.ondataavailable?.({ data: new Blob([new Uint8Array(500)]) }); queueMicrotask(() => this.onstop?.()); }
  } });
  const 回 = (status: number, x: unknown) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
  const 条 = (x: object) => ({ id: "crec1", status: "上传中", sourceKind: "网页录", 文件名: null, 总字节: null, 已收字节: 0, 已收片: [], 格式: null, 开始于: "", 更新于: "1", 能听: false, 时长毫秒: null, 段数: 0, 打断们: [], 能补: false, 错: null, ...x });
  window.fetch = (async (url: string, init?: RequestInit) => {
    w.__请求.push(`${init?.method ?? "GET"} ${url}`);
    if (url.endsWith("/start") && w.__拒开) { await new Promise((k) => setTimeout(k, 1200)); return 回(403, { error: "现在不能在这个项目上录" }); }
    if (url.endsWith("/finish") && w.__存 === "断") throw new TypeError("offline");
    if (url.endsWith("/finish") && w.__存 === "拒") return 回(409, { error: "这条录音已经放弃了" });
    if (url.endsWith("/finish") && w.__存 === "没权") return 回(403, { error: "你没有权限再录这个项目" });
    if (url.endsWith("/status") && w.__态) return 回(200, { 录音: 条({ status: w.__态 }) });
    if (url.endsWith("/start")) { w.__开始体.push(JSON.parse(String(init!.body))); return 回(200, { ok: true, 录音: 条({}) }); }
    if (url.endsWith("/resume")) return 回(200, { ok: true, 录音: 条({ 段数: 1 }) });
    if (url.includes("/chunk/")) return w.__拒 ? 回(409, { error: "这条录音已经放弃了" }) : 回(200, { ok: true });
    if (url.endsWith("/finish")) return 回(200, { ok: true, 录音: 条({ status: "待提交", 段数: 1, 能补: true, 时长毫秒: 5000 }) });
    return 回(404, { error: "找不到这条录音" });
  }) as typeof fetch;
};
const 甲 = { 项目: "p1", 名: "项目甲" }, 乙 = { 项目: "p2", 名: "项目乙" };
const 画 = (page: Page, x: object) => page.evaluate((p) => (window as unknown as 窗).__画(p), x);
const 请求们 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__请求);
const 拒片 = (page: Page) => page.evaluate(() => { (window as unknown as 窗).__拒 = true; });
const 牌 = (page: Page, t: string) => page.getByTestId(t);
async function 开页(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(6000);
  await page.route("http://crec.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://crec.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(假环境);
  await page.addScriptTag({ content: bundle });
  return page;
}
const 开面板 = async (page: Page) => {
  await 牌(page, "coach-topic-new").click();
  await 牌(page, "coach-review-voice").click();
  await 牌(page, "ptt-panel").waitFor();
};
const 开录 = async (page: Page) => {
  await 牌(page, "ptt-btn").click();
  await 牌(page, "ptt-float").waitFor();
  await page.waitForTimeout(1200);
};
const 能另存 = async (page: Page) => {
  const [下] = await Promise.all([page.waitForEvent("download"), 牌(page, "ptt-save-file").click()]);
  expect(await 下.failure()).toBeNull();
};
const 关面板 = async (page: Page) => {
  await page.locator(".ptt-modal .ant-modal-close").click();
  await expect.poll(() => 牌(page, "ptt-panel").count()).toBe(0);
};

it("录着时换成同客户的另一个项目：面板仍是原来的项目、录着不断；停下后不能再开新的一段、照样能另存；关掉再开才是新项目", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await 开面板(page);
    await 开录(page);
    await 画(page, 乙);
    expect(await 牌(page, "ptt-upload-notice").innerText()).toContain("「项目甲」");
    expect(await 牌(page, "ptt-panel").innerText()).not.toContain("项目乙");
    expect(await 牌(page, "ptt-float").count()).toBe(1);
    await 拒片(page);
    await 牌(page, "ptt-save-file").waitFor();
    expect(await 牌(page, "ptt-btn").isDisabled()).toBe(true);
    expect(await 牌(page, "ptt-moved").innerText()).toContain("不能再录新的一段");
    await 能另存(page);
    await 关面板(page);
    await page.evaluate(() => { (window as unknown as 窗).__拒 = false; });
    await 开面板(page);
    expect(await 牌(page, "ptt-upload-notice").innerText()).toContain("「项目乙」");
    await 开录(page);
    expect(await page.evaluate(() => (window as unknown as 窗).__开始体.map((x) => x.projectId))).toEqual(["p1", "p2"]);
  } finally { await page.close(); }
}, 60_000);

it("录着时进公海、入口没了：停下前录着不断，停下后面板和「另存」都在，再刷新也在，人自己关了才没", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await 开面板(page);
    await 开录(page);
    await 画(page, { ...甲, 能发: false });
    expect(await 牌(page, "ptt-float").count()).toBe(1);
    await 拒片(page);
    await 牌(page, "ptt-save-file").waitFor();
    for (let i = 0; i < 2; i++) await 画(page, { ...甲, 能发: false });
    await page.waitForTimeout(300);
    expect(await 牌(page, "ptt-btn").isDisabled()).toBe(true);
    await 能另存(page);
    await 关面板(page);
  } finally { await page.close(); }
}, 60_000);

it("草稿条「再录一段」开的面板：停下后草稿条刷没了，面板和「另存」还在", async () => {
  const page = await 开页();
  try {
    const 草稿 = { id: "crec1", status: "待提交", sourceKind: "网页录", 文件名: null, 总字节: null, 已收字节: 0, 已收片: [], 格式: "mp4", 开始于: "", 更新于: "1", 能听: false, 时长毫秒: 5000, 段数: 1, 打断们: [], 能补: true, 错: null };
    await 画(page, { ...甲, 草稿们: [草稿] });
    await page.getByRole("button", { name: "再录一段" }).click();
    await 牌(page, "ptt-panel").waitFor();
    await 开录(page);
    await 拒片(page);
    await 牌(page, "ptt-save-file").waitFor();
    await 画(page, { ...甲, 能发: false });
    await page.waitForTimeout(300);
    await 能另存(page);
    await 关面板(page);
  } finally { await page.close(); }
}, 60_000);

it("手上没东西的面板：入口没了照旧收起；录着离开这一页照旧当作松手存下，存好就收起；换了登录人不留", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await 开面板(page);
    await 画(page, { ...甲, 能发: false });
    await expect.poll(() => 牌(page, "ptt-panel").count()).toBe(0);
    await 画(page, 甲);
    await 开面板(page);
    await 开录(page);
    await 画(page, { 路: "/overview" });
    await expect.poll(() => 牌(page, "ptt-panel").count()).toBe(0);
    expect(await 请求们(page)).toContain("POST /api/coach-rec/crec1/finish");
    await 画(page, 甲);
    await 开面板(page);
    await 开录(page);
    await 拒片(page);
    await 牌(page, "ptt-save-file").waitFor();
    await 画(page, { ...甲, 人: "u2" });
    await expect.poll(() => 牌(page, "ptt-panel").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

const 设 = (page: Page, x: Partial<窗>) => page.evaluate((v) => { Object.assign(window, v); }, x);

it("停下时保存断网、随后项目进公海：重试被拒后给「另存」、不再给没用的重试；还没结束的照旧能重试；换了登录人不留", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await 开面板(page);
    await 开录(page);
    await 设(page, { __存: "断" });
    await 牌(page, "ptt-btn").click();
    await 牌(page, "ptt-retry-finish").waitFor();
    await 画(page, { ...甲, 能发: false });
    await 设(page, { __存: "拒", __态: "上传中" });
    await 牌(page, "ptt-retry-finish").click();
    await expect.poll(() => 牌(page, "ptt-tip").innerText()).toContain("已经放弃了");
    expect(await 牌(page, "ptt-save-file").count()).toBe(0);
    expect(await 牌(page, "ptt-retry-finish").count()).toBe(1);
    await 设(page, { __态: "已放弃" });
    await 牌(page, "ptt-retry-finish").click();
    await 牌(page, "ptt-save-file").waitFor();
    expect(await 牌(page, "ptt-retry-finish").count()).toBe(0);
    expect(await 牌(page, "ptt-tip").innerText()).toContain("另存这段录音");
    await 能另存(page);
    await 画(page, { ...甲, 能发: false, 人: "u2" });
    await expect.poll(() => 牌(page, "ptt-panel").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it("刚按开始就被拒、入口同时没了：面板留着说原因，人自己关；换了登录人照旧收掉", async () => {
  const page = await 开页();
  try {
    for (const 换人 of [false, true]) {
      await 设(page, { __拒开: true });
      await 画(page, 甲);
      await 开面板(page);
      await 牌(page, "ptt-btn").click();
      await 牌(page, "ptt-float").waitFor();
      await 画(page, { ...甲, 能发: false });
      await 牌(page, "ptt-tip").waitFor();
      await page.waitForTimeout(300);
      expect(await 牌(page, "ptt-tip").innerText()).toContain("现在不能在这个项目上录");
      if (换人) {
        await 画(page, { ...甲, 能发: false, 人: "u2" });
        await expect.poll(() => 牌(page, "ptt-panel").count()).toBe(0);
      } else await 关面板(page);
    }
  } finally { await page.close(); }
}, 60_000);

it("面板自己出错：只收掉面板、说一声，页面照常，再打开能用", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await page.evaluate(() => (window as unknown as 窗).__开坏的());
    await page.getByText("录音面板出错了").waitFor();
    expect(await 牌(page, "coach-topic-new").count()).toBe(1);
    await 开面板(page);
    await 开录(page);
  } finally { await page.close(); }
}, 60_000);

it("停下时一片都没录到（麦克风没给数据）：说没录到、把空的这条收掉，录音钮马上能再点；不去保存、不锁死", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await 开面板(page);
    await page.evaluate(() => {
      const M = window.MediaRecorder as unknown as { prototype: { start: () => void; stop: () => void } };
      M.prototype.start = function (this: { state: string }) { this.state = "recording"; };
      M.prototype.stop = function (this: { state: string; ondataavailable?: (e: { data: Blob }) => void; onstop?: () => void }) { this.state = "inactive"; this.ondataavailable?.({ data: new Blob([]) }); queueMicrotask(() => this.onstop?.()); };
      const 原 = window.fetch;
      window.fetch = (async (u: string, i?: RequestInit) => {
        const 答 = (s: number, x: unknown) => new Response(JSON.stringify(x), { status: s, headers: { "content-type": "application/json" } });
        if (u.endsWith("/drop") || u.endsWith("/finish")) (window as unknown as 窗).__请求.push(`POST ${u}`);
        return u.endsWith("/drop") ? 答(200, { ok: true, 录音: null }) : u.endsWith("/finish") ? 答(409, { error: "还没传任何内容" }) : 原(u, i);
      }) as typeof fetch;
    });
    await 开录(page);
    await 牌(page, "ptt-btn").click();
    await 牌(page, "ptt-tip").waitFor();
    expect(await 牌(page, "ptt-tip").innerText()).toContain("没录到声音");
    await expect.poll(() => 牌(page, "ptt-btn").isEnabled()).toBe(true);
    const 们 = await 请求们(page);
    expect(们.filter((x) => x.endsWith("/drop"))).toHaveLength(1);
    expect(们.filter((x) => x.endsWith("/finish"))).toHaveLength(0);
  } finally { await page.close(); }
}, 60_000);

it("片都传完、保存那一步才没权限（403，录音还在上传中）：头一次保存和「重试保存」都给「另存」，不留没用的重试", async () => {
  for (const 先断 of [false, true]) {
    const page = await 开页();
    try {
      await 画(page, 甲);
      await 开面板(page);
      await 开录(page);
      await 设(page, { __存: 先断 ? "断" : "没权", __态: "上传中" });
      await 牌(page, "ptt-btn").click();
      if (先断) {
        await 牌(page, "ptt-retry-finish").waitFor();
        await 设(page, { __存: "没权" });
        await 牌(page, "ptt-retry-finish").click();
      }
      await 牌(page, "ptt-save-file").waitFor();
      expect(await 牌(page, "ptt-retry-finish").count()).toBe(0);
      expect(await 牌(page, "ptt-tip").innerText()).toBe("你没有权限再录这个项目，录音已停下。先点「另存这段录音」存成文件，再关窗口");
      await 能另存(page);
    } finally { await page.close(); }
  }
}, 60_000);

it("停了等满 3 秒录音器还没停、一片都没有（T-1022）：照「没录下来」收掉，不去保存，录音钮能再按", async () => {
  const page = await 开页();
  try {
    await 画(page, 甲);
    await 开面板(page);
    await page.evaluate(() => {
      const M = window.MediaRecorder as unknown as { prototype: { start: () => void; stop: () => void } };
      M.prototype.start = function (this: { state: string }) { this.state = "recording"; };
      M.prototype.stop = function (this: { state: string }) { this.state = "inactive"; }; // 不吐片、也不回 onstop
      const 原 = window.fetch;
      window.fetch = (async (u: string, i?: RequestInit) => {
        const 答 = (s: number, x: unknown) => new Response(JSON.stringify(x), { status: s, headers: { "content-type": "application/json" } });
        if (u.endsWith("/drop") || u.endsWith("/finish")) (window as unknown as 窗).__请求.push(`POST ${u}`);
        return u.endsWith("/drop") ? 答(200, { ok: true, 录音: null }) : u.endsWith("/finish") ? 答(409, { error: "还没传任何内容" }) : 原(u, i);
      }) as typeof fetch;
    });
    await 开录(page);
    await 牌(page, "ptt-btn").click();
    await 牌(page, "ptt-tip").waitFor({ timeout: 15_000 });
    expect(await 牌(page, "ptt-tip").innerText()).toContain("没录到声音");
    await expect.poll(() => 牌(page, "ptt-btn").isEnabled()).toBe(true);
    const 们 = await 请求们(page);
    expect(们.filter((x) => x.endsWith("/drop"))).toHaveLength(1);
    expect(们.filter((x) => x.endsWith("/finish"))).toHaveLength(0);
  } finally { await page.close(); }
}, 60_000);

it("没录到声音，又没能收掉 / 开始就被拒：说真原因，不在按钮锁着时叫人「再录一次」", async () => {
  for (const 哪种 of ["收不掉", "开始被拒"] as const) {
    const page = await 开页();
    try {
      await 画(page, 甲);
      await 开面板(page);
      await page.evaluate((种) => {
        const M = window.MediaRecorder as unknown as { prototype: { start: () => void; stop: () => void } };
        M.prototype.start = function (this: { state: string }) { this.state = "recording"; };
        M.prototype.stop = function (this: { state: string; onstop?: () => void }) { this.state = "inactive"; queueMicrotask(() => this.onstop?.()); };
        const 原 = window.fetch;
        window.fetch = (async (u: string, i?: RequestInit) => {
          const 答 = (s: number, x: unknown) => new Response(JSON.stringify(x), { status: s, headers: { "content-type": "application/json" } });
          if (种 === "收不掉" && u.endsWith("/drop")) throw new TypeError("offline");
          if (种 === "开始被拒" && u.endsWith("/start")) { await new Promise((k) => setTimeout(k, 4000)); return 答(409, { error: "没传完的录音太多了" }); }
          return 原(u, i);
        }) as typeof fetch;
      }, 哪种);
      await 开录(page);
      await 牌(page, "ptt-btn").click();
      await 牌(page, "ptt-tip").waitFor();
      const 句 = await 牌(page, "ptt-tip").innerText();
      if (哪种 === "收不掉") {
        expect(句).toBe("没录到声音，也没能收掉这一段（网络或服务器没回应）：到草稿条保存或删掉；这个窗口先不能再录");
        expect(await 牌(page, "ptt-btn").isDisabled()).toBe(true);
      } else {
        expect(句).toBe("没传完的录音太多了");
        await expect.poll(() => 牌(page, "ptt-btn").isEnabled()).toBe(true);
      }
    } finally { await page.close(); }
  }
}, 60_000);
