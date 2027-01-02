/**
 * 设计语言 HC-4（11-22，首页对话列表；依据 现在-首页对话-20261122.md HC-05 / HC-06，落地计划 HC-4 节；用户选 C4-B）：
 *   C4-B 选中行：行照现在内缩圆角（和左栏导航同一种行），当前对话只用 --brand-bg 浅蓝底，不加左竖条；悬停出 ⋯；组名 muted
 *   C13-A 390 抽屉：82% 宽，顶上「新建对话」，行 44 高，⋯ 触屏常显、点击区 44；点一条换过去并关抽屉；切换视角时抽屉里同样是空的
 *   电脑上中栏太窄时那只抽屉照旧 280
 *
 * 外面只摆一个 flex 外壳 + ConversationList 真组件（对话动作文件换桩，路由换桩）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-hc4", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__去=u},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/(^|\/)chat-threads$/, 补全动作桩("src/actions/chat-threads.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ConversationList from '@/app/(app)/dashboard/ConversationList';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import {设抽屉} from '@/lib/roster';
    import {标题去ID} from '@/lib/chat-title';
    const 时 = (天前, 时) => { const d = new Date(); d.setDate(d.getDate() - 天前); d.setHours(时, 12, 0, 0); return d.toISOString(); };
    const 长 = '某某超长贸易进出口有限公司上海分公司'.repeat(3);
    const 行们 = [
      { id: 'c1', title: '今天该跟谁', lastAskedAt: 时(0, 14), 条数: 4 },
      { id: 'c2', title: '今天该跟谁', lastAskedAt: 时(0, 9), 条数: 2 },
      { id: 'c3', title: 标题去ID('查 cmw8nn0xk3a7b9d2e4f6g8h1j 的情况', (片) => (片.startsWith('cmw8nn0x') ? '示例客户甲' : undefined)), lastAskedAt: 时(1, 20), 条数: 6 },
      { id: 'c4', title: '帮我记一条：' + 长, lastAskedAt: 时(5, 10), 条数: 1 },
    ];
    window.__开抽屉 = () => 设抽屉('chat', true);
    window.__画 = (el, 在看) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><切换视图Provider value={在看}><ConversationList rows={在看 ? [] : 行们} /></切换视图Provider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 最近一个北京周三的 20:00（按今天往前推）：只把星期几和钟点定死 */
function 最近周三晚八点(): Date {
  const 时 = 3_600_000;
  const 京 = new Date(Date.now() + 8 * 时);
  const 京零点 = Math.floor(京.getTime() / (24 * 时)) * 24 * 时;
  return new Date(京零点 - ((京.getUTCDay() + 4) % 7) * 24 * 时 + 12 * 时);
}

type 开参 = { 宽: number; 在看?: boolean; 触屏?: boolean };
async function 开(o: 开参): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: o.宽, height: 844 }, reducedMotion: "reduce", timezoneId: "Asia/Shanghai", hasTouch: !!o.触屏 });
  page.setDefaultTimeout(5000);
  // 钟固定在周三晚上：列表按今天 / 本周 / 更早分组，跟真实日期走的话每逢周一「昨天」那条掉进默认收起的「更早」，必红
  await page.clock.setFixedTime(最近周三晚八点());
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://hc4.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'><div class='shell' style='display:flex;min-height:100vh'><nav style='width:220px;flex:none'></nav><div id='root' style='display:contents'></div><main class='main'></main></div></body></html>` }));
  await page.goto("http://hc4.test/dashboard?c=c2");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((在看) => (window as unknown as { __画: (el: Element, v: boolean) => void }).__画(document.getElementById("root")!, 在看), !!o.在看);
  await page.waitForTimeout(80);
  if (errors.length) throw new Error(errors.join("\n"));
  return { page, errors };
}
const 盒 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, w: r.width, h: r.height }; });
const 样 = (page: Page, sel: string, 属: string) => page.locator(sel).first().evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), 属);
/** 把一个 token 解析成真颜色（rgb(...)），好和 getComputedStyle 对 */
const 色 = (page: Page, token: string) => page.evaluate((t) => { const d = document.createElement("div"); d.style.background = `var(${t})`; document.body.appendChild(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, token);
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

it("C4-B（1366 中栏）：当前对话浅蓝底 + 墨色字（12-25 用户：和列表行同一套）、不加竖条，行内缩圆角 10；悬停别的行灰底、⋯ 悬停才出；组名 muted", async () => {
  const { page, errors } = await 开({ 宽: 1366 });
  try {
    await page.locator(".pane-chat .chat-row.on").waitFor();
    expect(await page.locator(".chat-row.on").count()).toBe(1);
    const 选 = ".pane-chat .chat-row.on";
    expect(await 样(page, 选, "background-color")).toBe(await 色(page, "--shell-pane-on-bg"));
    expect(await 样(page, 选, "color")).toBe(await 色(page, "--ink"));
    // 不加竖条、不抬起：和列表行同一套，只换底色（12-25 用户）
    expect(await 样(page, 选, "box-shadow")).toBe("none");
    expect(await 样(page, 选, "border-left-width")).toBe("0px");
    expect(await 样(page, 选, "border-top-left-radius")).toBe("10px");
    // 内缩：行左右都离中栏边 ≥ 8
    const 栏 = await 盒(page, ".pane-chat"), 行 = await 盒(page, 选);
    expect(行.l - 栏.l).toBeGreaterThanOrEqual(8);
    expect(栏.r - 行.r).toBeGreaterThanOrEqual(8);
    // 指上去还是选中那个底，不被悬停底盖掉
    await page.locator(选).hover();
    expect(await 样(page, 选, "background-color")).toBe(await 色(page, "--shell-pane-on-bg"));
    // 选中那行：日期让位给「⋯」
    await expect.poll(() => page.locator(选).locator(".chat-row-m").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    await expect.poll(() => page.locator(选).locator(".chat-row-tm").evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
    // 别的行：平时没底色、⋯ 不显，悬停灰底 + ⋯ 出来
    const 别 = page.locator(".pane-chat .chat-row:not(.on)").nth(1);
    await page.mouse.move(1300, 800);
    // 不悬停：⋯ 不显（透明），右侧是极淡日期；悬停日期淡出、⋯ 淡入（12-07）
    expect(await 别.locator(".chat-row-m").evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
    expect(await 别.locator(".chat-row-tm").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    expect(await 别.locator(".chat-row-b").evaluate((e) => !e.hasAttribute("title"))).toBe(true);
    await 别.hover();
    await expect.poll(() => 别.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    await expect.poll(() => 别.locator(".chat-row-tm").evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
    await expect.poll(() => 别.locator(".chat-row-m").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    // 行内改名（12-07）：⋯ → 重命名 = 就地换成输入框；Esc 取消、回车保存
    await 别.hover();
    await 别.locator(".chat-row-m").click();
    await page.getByRole("menuitem", { name: "重命名" }).click();
    const 改 = 别.locator(".chat-row-edit");
    await 改.waitFor();
    await page.waitForTimeout(300);
    expect(await 改.count()).toBe(1);
    await 改.press("Escape");
    await expect.poll(() => 别.locator(".chat-row-edit").count()).toBe(0);
    await 别.hover();
    await 别.locator(".chat-row-m").click();
    await page.getByRole("menuitem", { name: "重命名" }).click();
    await 别.locator(".chat-row-edit").fill("新名字");
    await 别.locator(".chat-row-edit").press("Enter");
    await expect.poll(() => 别.locator(".chat-row-edit").count()).toBe(0);
    // 组名 muted
    expect(await 样(page, ".chat-g-h", "color")).toBe(await page.evaluate(() => { const d = document.createElement("div"); d.style.color = "var(--text-muted)"; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }));
    // 每行都带日期（HC-1 原只同名带；12-07 起每行）
    expect(await page.locator(".pane-chat .chat-row-tm").count()).toBe(await page.locator(".pane-chat .chat-row-b").count());
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C13-A（390）：左抽屉 82% 宽，顶上「新建对话」，行 44 高，⋯ 常显、44 见方；超长标题省略不撑宽；点一条换过去并关抽屉", async () => {
  const { page, errors } = await 开({ 宽: 390, 触屏: true });
  try {
    expect(await page.locator(".pane-drawer-chat").count()).toBe(0);
    await page.evaluate(() => (window as unknown as { __开抽屉: () => void }).__开抽屉());
    await page.locator(".pane-drawer-phone .chat-new").waitFor();
    // 「更早」默认收起（12-08）：第 4 条按今天星期几可能落在里面，先点开，行数不随星期几变
    const 更早钮 = page.locator(".pane-drawer-phone .chat-g-h-b");
    if ((await 更早钮.count()) && (await 更早钮.getAttribute("aria-expanded")) === "false") await 更早钮.click();
    const 抽 = await 盒(page, ".pane-drawer-phone .ant-drawer-content-wrapper");
    expect(Math.abs(抽.w - 390 * 0.82)).toBeLessThanOrEqual(1);
    expect(Math.abs(抽.l)).toBeLessThanOrEqual(1);
    // 「新建对话」在最上面（组名和行之前），整颗 44 高
    const 新 = await 盒(page, ".pane-drawer-phone .chat-new"), 首行 = await 盒(page, ".pane-drawer-phone .chat-row");
    expect(新.b).toBeLessThanOrEqual(首行.t);
    expect(新.h).toBeGreaterThanOrEqual(44);
    // 每行 44 高、⋯ 常显 44 见方、都在抽屉里
    const 行们 = await page.locator(".pane-drawer-phone .chat-row").evaluateAll((es) => es.map((e) => {
      const r = e.getBoundingClientRect(), m = e.querySelector(".chat-row-m");
      const mr = m?.getBoundingClientRect();
      return { h: r.height, l: r.left, r: r.right, m: mr ? { w: mr.width, h: mr.height, r: mr.right, op: getComputedStyle(m!).opacity } : null };
    }));
    expect(行们.length).toBe(4);
    for (const x of 行们) {
      expect(x.h, JSON.stringify(x)).toBeGreaterThanOrEqual(44);
      expect(x.l).toBeGreaterThanOrEqual(抽.l);
      expect(x.r).toBeLessThanOrEqual(抽.r + 0.5);
      expect(x.m!.w).toBeGreaterThanOrEqual(44);
      expect(x.m!.h).toBeGreaterThanOrEqual(44);
      expect(x.m!.op).toBe("1");
      expect(x.m!.r).toBeLessThanOrEqual(抽.r + 0.5);
    }
    // 当前那条：和桌面一致（12-25：浅蓝底墨色字）
    expect(await 样(page, ".pane-drawer-phone .chat-row.on", "background-color")).toBe(await 色(page, "--shell-pane-on-bg"));
    expect(await 样(page, ".pane-drawer-phone .chat-row.on", "color")).toBe(await 色(page, "--ink"));
    expect(await 样(page, ".pane-drawer-phone .chat-row.on", "box-shadow")).toBe("none");
    expect(await 样(page, ".pane-drawer-phone .chat-row:not(.on)", "background-color")).not.toBe(await 色(page, "--shell-pane-on-bg"));
    expect(await 样(page, ".pane-drawer-phone .chat-row:not(.on)", "box-shadow")).toBe("none");
    // 超长标题一行省略
    const 长行 = page.locator(".pane-drawer-phone .chat-row-n").last();
    expect(await 长行.evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === "ellipsis")).toBe(true);
    expect(await 不横滚(page)).toBe(true);
    // ⋯：重命名 / 删掉
    await page.locator(".pane-drawer-phone .chat-row-m").first().click();
    await page.getByRole("menuitem", { name: "重命名" }).waitFor();
    expect(await page.getByRole("menuitem", { name: "删掉" }).count()).toBe(1);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    // 点一条：换过去、抽屉关上
    await page.locator(".pane-drawer-phone .chat-row-b").nth(2).click();
    expect(await page.evaluate(() => (window as unknown as { __去: string }).__去)).toBe("/dashboard?c=c3");
    await expect.poll(() => page.locator(".pane-drawer-phone .ant-drawer-content-wrapper").isVisible()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 切换视角：抽屉里同样是空的，只写一句为什么", async () => {
  const { page, errors } = await 开({ 宽: 390, 在看: true, 触屏: true });
  try {
    await page.evaluate(() => (window as unknown as { __开抽屉: () => void }).__开抽屉());
    await page.locator(".pane-drawer-phone .pane-empty").waitFor();
    expect(await page.locator(".pane-drawer-phone .pane-empty").textContent()).toBe("视角查看时不显示对方的 AI 对话");
    expect(await page.locator(".pane-drawer-phone .chat-row").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1024（中栏太窄成抽屉）：电脑上那只抽屉照旧 280、行照旧 30 档，不套手机样子", async () => {
  const { page, errors } = await 开({ 宽: 1024 });
  try {
    await page.evaluate(() => (window as unknown as { __开抽屉: () => void }).__开抽屉());
    await page.locator(".pane-drawer-chat .chat-row").first().waitFor();
    expect(await page.locator(".pane-drawer-phone").count()).toBe(0);
    expect(Math.round((await 盒(page, ".pane-drawer-chat .ant-drawer-content-wrapper")).w)).toBe(280);
    expect((await 盒(page, ".pane-drawer-chat .chat-row")).h).toBeLessThan(40);
    expect(await 样(page, ".pane-drawer-chat .chat-row.on", "background-color")).toBe(await 色(page, "--shell-pane-on-bg"));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("对话标题不露数据库 ID（12-07 首页定稿）：列表行与展开态（⋯ 的 aria-label、重命名输入框）里含 cuid 的标题显示客户名", async () => {
  const { page, errors } = await 开({ 宽: 1366 });
  try {
    const 行 = page.locator(".pane-chat .chat-row", { hasText: "示例客户甲" });
    expect(await 行.count()).toBe(1);
    const 整列 = await page.locator(".pane-chat").innerText();
    expect(整列).not.toMatch(/cm[a-z0-9]{8,}/);
    // 展开态：⋯ 的读屏名 + 重命名输入框里也是客户名，没有 ID
    const 名 = await 行.locator(".chat-row-m").getAttribute("aria-label");
    expect(名).toContain("示例客户甲");
    expect(名).not.toMatch(/cm[a-z0-9]{8,}/);
    await 行.hover();
    await 行.locator(".chat-row-m").click();
    await page.getByRole("menuitem", { name: "重命名" }).click();
    const 值 = await page.locator(".chat-row-edit input, .chat-row-edit textarea, input.chat-row-edit").first().inputValue();
    expect(值).toContain("示例客户甲");
    expect(值).not.toMatch(/cm[a-z0-9]{8,}/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
