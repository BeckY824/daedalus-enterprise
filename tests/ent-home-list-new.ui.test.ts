/**
 * T-1175（12-25 用户）：首页对话列表照客户列表的样子——悬停 --row-hover、选中 --brand-bg；「新建对话」不要白框，
 * 点了列表最上面立刻多一条蓝的「新对话」、光标进问话框、没问之前不写库。
 * 真 ConversationList + 真 HomeChat（桩同 ent-hc3-queue-new）；AI 面板的 DockThreads 单独挂。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 图 = process.env.SHOT_DIR;
const plugin: Plugin = { name: "ent-home-list-new", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, `import {useSyncExternalStore} from 'react';
    const L=new Set();const 换=(u)=>{history.replaceState(null,'',u);L.forEach(f=>f())};
    const R={refresh(){},push:换,replace:换,prefetch(){}};
    export const useRouter=()=>R;export const usePathname=()=>'/dashboard';
    export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore((f)=>{L.add(f);return()=>L.delete(f)},()=>location.search));`);
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/^@\/lib\/ai-stream$/, `import {runJob} from '@/lib/ai-jobs';
    window.__发了=[];window.__完={};
    export const cancelStream=()=>{};
    export function runStream(key,body,meta,标签){window.__发了.push(body.question);runJob(key,()=>new Promise((r)=>{window.__完[key]=()=>r({ok:true,value:{ms:10,text:'答：'+body.question,steps:[],answer:{text:'答：'+body.question,records:[],customers:[],proposals:window.__卡??[]}}})}),meta,标签);}`);
  stub(/(^|\/)threads$/, "export async function 落一轮(x){(window.__落||=[]).push(x);return {conversationId:'c1'}};export async function 重命名对话(){return {ok:true}};export async function 删除对话(){return {ok:true}};export async function 列对话(){return []};export async function 读对话(){return null};export async function 新建对话(){return {id:'c1'}}");
  stub(/^@\/lib\/research\/actions$/, "export async function 背调价目(){return {可用:false,原因:'x'}};export async function 认号码动作(){return null}");
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine|HomeCards)$/, "export default function E(){return null}");
  // 服务端动作（"use server" 打头的文件）：浏览器里画不了，一律换成什么都不做的异步函数
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const src = readFileSync(a.path, "utf8");
    if (!/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(src)) return undefined;
    const 名们 = [...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([\p{L}\p{N}_$]+)/gu)].map((m) => m[1]);
    return { contents: 名们.map((n) => `export async function ${n}(){return null}`).join("\n"), loader: "js" };
  });
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import HomeChat from '@/app/(app)/dashboard/HomeChat';
    import ConversationList from '@/app/(app)/dashboard/ConversationList';
    import DockThreads from '@/components/DockThreads';
    import ChatHead from '@/app/(app)/dashboard/ChatHead';
    import {设抽屉} from '@/lib/roster';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 现在 = new Date(0).toISOString();
    const 行 = [{id:'a',title:'这个月的回款',lastAskedAt:现在,条数:1},{id:'b',title:'这条线怎么接',lastAskedAt:现在,条数:1}];
    const 包 = (x) => <ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>{x}</BusinessProvider></App></ConfigProvider>;
    window.__开抽屉 = () => 设抽屉('chat', true);
    window.__画 = (el, 多) => createRoot(el).render(包(<><ConversationList rows={多 ? [{id:'c1',title:多,lastAskedAt:现在,条数:1},...行] : 行} /><HomeChat userName="测试" suggestions={[]} context="" models={[]} 空库={false} 企业版 /></>));
    // 和线上一样：React 根就是 document，框头的 Esc 监听和 React 的事件代理在同一个节点上
    window.__整页 = () => createRoot(document).render(<html><head/><body><div className="shell">{包(<><ConversationList rows={行} /><ChatHead 标题="这个月的回款" 对话id="a" 能改 /></>)}</div></body></html>);
    window.__面板 = (el) => createRoot(el).render(包(<><DockThreads scope="/leads" /><div className="cli cli-narrow"><div className="cli-composer"><textarea /></div></div></>));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
  if (图) mkdirSync(图, { recursive: true });
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __画: (el: Element) => void; __面板: (el: Element) => void; __开抽屉: () => void; __落?: unknown[]; __完: Record<string, () => void> };

async function 开(宽: number, 高: number, 面板 = false): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const 手机 = 宽 < 768;
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 高 }, reducedMotion: "reduce", hasTouch: 手机, isMobile: 手机 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://list.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'><div class='shell' id='root'></div></body></html>" }));
  await page.clock.setFixedTime(new Date(0)); // 造的对话都在这一刻，要落在「今天」组，不进默认收起的「更早」
  await page.goto("http://list.test/dashboard?c=a");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((p) => { const w = window as unknown as W; const el = document.getElementById("root")!; if (p) w.__面板(el); else w.__画(el); }, 面板);
  await page.locator("textarea").first().waitFor();
  return { page, errors, close: () => ctx.close() };
}

/** 变量在这一页算出来的颜色 */
const 变量色 = (page: Page, 名: string) => page.evaluate((n) => { const d = document.body.appendChild(document.createElement("div")); d.style.background = `var(${n})`; const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, 名);
const 底色 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);
const 等底色 = (page: Page, sel: string, 色: string) => expect.poll(() => 底色(page, sel), { timeout: 3000 }).toBe(色);
const 焦点在问话框 = (page: Page) => expect.poll(() => page.evaluate(() => document.activeElement?.closest(".cli-composer") != null && document.activeElement?.tagName === "TEXTAREA"), { timeout: 3000 }).toBe(true);
const 无白框 = async (page: Page) => {
  const s = await page.locator(".chat-new").evaluate((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopWidth, c.boxShadow]; });
  expect(s).toEqual(["rgba(0, 0, 0, 0)", "0px", "none"]);
};
const 第一条 = ".pane-rows > .chat-row-new";

it("1366：悬停 / 选中颜色、新建对话无白框；点新建 → 蓝的「新对话」在最上面、焦点进框、不写库、草稿不丢；点老对话占位不留；发第一句仍一条", async () => {
  const { page, errors, close } = await 开(1366, 800);
  try {
    const 灰 = await page.locator(".chat-new").evaluate((el) => { const d = el.parentElement!.appendChild(document.createElement("div")); d.style.background = "var(--row-hover)"; const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }), 蓝 = await 变量色(page, "--shell-pane-on-bg");
    await page.mouse.move(900, 400);
    await 无白框(page);
    await 等底色(page, ".chat-row.on", 蓝);
    await page.locator(".chat-row.on").hover();
    await 等底色(page, ".chat-row.on", 蓝);
    await page.locator(".chat-row:not(.on)").first().hover();
    await 等底色(page, ".chat-row:not(.on)", 灰);
    if (图) await page.screenshot({ path: `${图}/T-1175-1366-悬停.png` });
    await page.locator(".chat-new").hover();
    await 等底色(page, ".chat-new", 灰);

    await page.locator(".cli-composer textarea").fill("没发出去的半句");
    // 键盘走到「新建对话」看得见焦点（全站规矩 24-focus.css：不画框，叠一层 --focus-tint）
    await page.locator(".pane-h button").focus();
    await page.keyboard.press("Tab");
    expect(await page.locator(".chat-new").evaluate((e) => [e === document.activeElement, getComputedStyle(e).backgroundImage.startsWith("linear-gradient")])).toEqual([true, true]);
    await page.locator(".chat-new").click();
    await page.locator(".chat-new").click();
    await page.mouse.move(900, 400);
    expect(await page.locator(".chat-row-new").count()).toBe(1);
    expect(await page.locator(第一条).innerText()).toBe("新对话");
    await 等底色(page, 第一条, 蓝);
    expect(await page.locator(".chat-row.on").count()).toBe(1);
    await 焦点在问话框(page);
    expect(await page.locator(".cli-composer textarea").inputValue()).toBe("没发出去的半句");
    expect(await page.evaluate(() => (window as unknown as W).__落)).toBeUndefined();
    if (图) await page.screenshot({ path: `${图}/T-1175-1366-新建.png` });

    await page.locator(".chat-row-b", { hasText: "这条线怎么接" }).click();
    await expect.poll(() => page.locator(".chat-row-new").count()).toBe(0);

    await page.locator(".chat-new").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("演示的第一句");
    await page.keyboard.press("Enter");
    await expect.poll(() => page.locator(第一条).innerText()).toBe("演示的第一句");
    expect(await page.locator(".chat-row-new").count()).toBe(1);
    await page.evaluate(() => Object.values((window as unknown as W).__完).forEach((f) => f()));
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__落?.length ?? 0)).toBe(1);
    expect(await page.locator(".chat-row-new").count()).toBe(1);
    await 等底色(page, 第一条, 蓝);
    expect(errors).toEqual([]);
  } finally { await close(); }
}, 60_000);

it("390 抽屉：同一套颜色、无白框、行 ≥44；点新建 → 抽屉收起、焦点进框；再开抽屉第一条是蓝的「新对话」", async () => {
  const { page, errors, close } = await 开(390, 780);
  try {
    const 蓝 = await 变量色(page, "--shell-pane-on-bg");
    await page.evaluate(() => (window as unknown as W).__开抽屉());
    await page.locator(".chat-new").waitFor();
    await 无白框(page);
    await 等底色(page, ".chat-row.on", 蓝);
    expect((await page.locator(".chat-new").boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.locator(".chat-new").tap();
    await expect.poll(() => page.locator(".pane-drawer-chat.ant-drawer-open").count()).toBe(0);
    await page.waitForTimeout(500);
    await 焦点在问话框(page);
    await page.evaluate(() => (window as unknown as W).__开抽屉());
    await page.locator(第一条).waitFor();
    expect(await page.locator(第一条).innerText()).toBe("新对话");
    await 等底色(page, 第一条, 蓝);
    await page.waitForTimeout(400);
    if (图) await page.screenshot({ path: `${图}/T-1175-390-抽屉.png` });
    expect(errors).toEqual([]);
  } finally { await close(); }
}, 60_000);

it("AI 面板：点「新对话」焦点进框；历史下拉最上面一条蓝的「新对话」", async () => {
  const { page, errors, close } = await 开(1366, 800, true);
  try {
    const 蓝 = await 变量色(page, "--brand-bg");
    await page.getByRole("button", { name: "新对话", exact: true }).click();
    await 焦点在问话框(page);
    await page.getByRole("button", { name: "这一页的历史对话" }).click();
    const 项 = ".ant-dropdown-menu-item:has(.dock-hist-r.on)";
    await page.locator(项).waitFor();
    expect(await page.locator(项).innerText()).toBe("新对话");
    await 等底色(page, 项, 蓝);
    expect(errors).toEqual([]);
  } finally { await close(); }
}, 60_000);

it.each([1366, 390])("中栏删对话就地确认（%i）：焦点在「取消」、问句不截字、手机两颗键高 ≥44，取消后焦点回这一行的「⋯」", async (宽) => {
  const { page, errors, close } = await 开(宽, 800);
  try {
    if (宽 < 768) await page.evaluate(() => (window as unknown as W).__开抽屉());
    const 更多 = page.getByRole("button", { name: "这条线怎么接 的操作" });
    await 更多.locator("xpath=..").hover();
    await 更多.click();
    await page.getByRole("menuitem", { name: /删掉/ }).click();
    const 问 = page.locator(".chat-row .inlc-ask");
    await 问.waitFor();
    await expect.poll(() => page.evaluate(() => document.activeElement?.className)).toBe("inlc-no");
    await expect.poll(() => 问.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    const 量 = await 问.evaluate((e) => {
      const 行 = e.closest(".chat-row")!.getBoundingClientRect(), q = e.querySelector(".inlc-q")!;
      return {
        字: q.textContent,
        截了: q.scrollWidth > q.clientWidth + 1,
        键: [...e.querySelectorAll("button")].map((b) => { const r = b.getBoundingClientRect(); return { 高: r.height, 在行里: r.left >= 行.left - 1 && r.right <= 行.right + 1 && r.bottom <= 行.bottom + 1 }; }),
      };
    });
    expect([量.字, 量.截了]).toEqual(["连同问答一起删，找不回", false]);
    for (const k of 量.键) {
      expect(k.在行里).toBe(true);
      if (宽 < 768) expect(k.高).toBeGreaterThanOrEqual(44);
      else expect(k.高).toBeLessThan(30);
    }
    await 问.getByRole("button", { name: "取消" }).click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("这条线怎么接 的操作");
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("左边列表和右边框头同时在（React 根挂在 document）：列表点「删掉」、改名框删空时按 Esc 只收起这一处，右边对话不关", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.route("http://list.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>" }));
    await page.clock.setFixedTime(new Date(0));
    await page.goto("http://list.test/dashboard?c=a");
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __整页: () => void }).__整页());
    await page.addStyleTag({ content: 读全局样式() });
    const 行 = page.locator(".chat-row", { hasText: "这个月的回款" });
    const 菜单 = async (项: string) => {
      await 行.hover();
      await 行.locator(".chat-row-m").click();
      await page.getByRole("menuitem", { name: 项 }).click();
    };
    await 菜单("删掉");
    await page.locator(".inlc-ask").waitFor();
    await page.keyboard.press("Escape");
    await expect.poll(() => page.locator(".inlc-ask").count()).toBe(0);
    expect(new URL(page.url()).search).toBe("?c=a");

    await 菜单("重命名");
    await page.locator(".chat-row-edit").fill("");
    await page.keyboard.press("Escape");
    await expect.poll(() => page.locator(".chat-row-edit").count()).toBe(0);
    expect(new URL(page.url()).search).toBe("?c=a");
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});
