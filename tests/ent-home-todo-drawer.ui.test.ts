/**
 * T-1092 第二单：
 *   ① 首页提醒 ≥2 条收成一条摘要条，「查看全部」点开原来每一条都在、去处不变
 *   ② 问过之后「待办 N」点开右侧抽屉：列本人待办（本会话提到的客户单独一组）、标完成、逾期红 / 今天琥珀、Esc 关并把焦点还给钮、390 全屏
 * 真 HomeChat，桩法同 ui-1208k1-home。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "k1-home", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  // 本人待办点开才取（next/dynamic）：按懒加载照画
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/^@\/lib\/ai-stream$/, `import {runJob} from '@/lib/ai-jobs';
    window.__发了=[];window.__完={};
    export const cancelStream=()=>{};
    export function runStream(key,body,meta,标签){window.__发了.push(body.question);runJob(key,()=>new Promise((r)=>{window.__完[key]=()=>r({ok:true,value:{ms:10,text:'答：'+body.question,steps:[],answer:{text:'答：'+body.question,records:[],customers:[{id:'cu-1',name:'测试客户甲',followStatus:'跟进中'}],proposals:[]}}})}),meta,标签);}`);
  stub(/(^|\/)chat-threads$/, "export async function 落一轮(){return {conversationId:'c1'}};export async function 重命名对话(){return {ok:true}};export async function 删除对话(){return {ok:true}};export async function 列对话(){return []};export async function 读对话(){return null};export async function 新建对话(){return {id:'c1'}}");
  stub(/^@\/actions\/research-actions$/, "export async function 背调价目(){return {可用:false,原因:'x'}};export async function 认号码动作(){return null}");
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine|HomeCards)$/, "export default function E(){return null}");
  stub(/(^|\/)todo-actions$/, `export async function 取首页待办(相关){window.__取=(window.__取||0)+1;window.__相关=相关;return {项:window.__项,项目:2,总数:window.__总数??window.__项.length,到期:window.__库到期??{逾期:window.__项.filter((x)=>x.状态==='逾期').length,今天:window.__项.filter((x)=>x.状态==='今天').length}}}`);
  stub(/customer-detail-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, `export async function toggleTask(id,done){window.__勾=[...(window.__勾||[]),['task',id,done]];if(window.__断网)throw new TypeError('Failed to fetch');if(window.__挡)return {ok:false,error:window.__挡};if(window.__慢)await new Promise((r)=>{window.__放=r});return {ok:true}};export async function completePlan(id,done=true){window.__勾=[...(window.__勾||[]),['plan',id,done]];return {ok:true}}`);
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
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {要跟Context} from '@/components/FollowDue';
    const 行 = <><div className="home-cth-todo">删除申请 1 条<a className="home-cth-todo-a" href="/delete-requests">去处理</a></div><div className="home-cth-todo">历史留存划转 2 条<a className="home-cth-todo-a" href="/pool/approvals">去审核</a></div></>;
    window.__画 = (el) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><要跟Context.Provider value={window.__要跟}>
      <HomeChat userName="测试" suggestions={[]} context="" models={[]} 空库={false} 企业版 指标卡={{ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 }}
        渠道名们={[]} 放弃条={行} 提醒话们={window.__话} 提醒数={window.__数??{删除:1,划转:1,共享:0,放弃:0,待分配:null,主题:null,客户:null,复核:0,超上限:0}} 待办数={window.__待办数??3} 待办到期={window.__到期} />
    </要跟Context.Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 基 = (9 * 24 + 4) * 3_600_000; // 固定基准：纪元后第 10 天 12:00（北京）
const 项 = [
  { id: "t1", kind: "task", 标题: "寄样品", 时间: new Date(基 - 4 * 86_400_000).toISOString(), 明确钟点: false, 状态: "逾期", customerId: "cu-9", 客户: "测试客户乙", 能勾: true },
  { id: "p1", kind: "plan", 标题: "回电确认", 时间: new Date(基 - 4 * 86_400_000).toISOString(), 明确钟点: false, 状态: "今天", customerId: "cu-1", 客户: "测试客户甲", 能勾: true },
  { id: "t2", kind: "task", 标题: "只能看的一条", 时间: null, 明确钟点: false, 状态: "", customerId: "cu-8", 客户: "测试客户丙", 能勾: false },
];

async function 开(宽: number, 高: number, 话: string[] = ["删除申请 1 条", "历史留存划转 2 条"], 加: Record<string, unknown> = {}, 触屏 = false): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 高 }, reducedMotion: "reduce", isMobile: 触屏, hasTouch: 触屏 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 壳 = `<div class='shell'><main class='main app-content' style='padding:${宽 < 768 ? 0 : "22px 26px"}'><div class='page-fade' id='root' style='max-width:1720px;margin:0 auto'></div></main></div>`;
  await page.route("http://t1092.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'>${壳}</body></html>` }));
  await page.clock.setFixedTime(基);
  await page.goto("http://t1092.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([项, 话, 加]) => { Object.assign(window, { __项: 项, __话: 话, __要跟: { 逾期: 1, 今天: 1 }, __到期: { 逾期: 1, 今天: 1 }, ...加 }); }, [项, 话, 加] as const);
  await page.evaluate(() => (window as unknown as { __画: (el: Element) => void }).__画(document.getElementById("root")!));
  await page.locator("textarea").first().waitFor().catch((e) => { throw new Error(errors.join("\n") || String(e)); });
  return { page, errors, close: () => ctx.close() };
}
const 问 = async (page: Page) => {
  const 框 = page.locator(".cli-composer textarea").first();
  await 框.fill("今天该跟谁");
  await 框.press("Enter");
  await page.locator(".cli-head-chip").waitFor();
  await page.evaluate(() => Object.values((window as unknown as { __完: Record<string, () => void> }).__完).forEach((f) => f()));
};

for (const [宽, 高] of [[1366, 900], [390, 760]] as const) {
  it(`① 提醒收成一条摘要条，「查看全部」点开每条都在、去处不变（${宽}）`, async () => {
    const { page, errors, close } = await 开(宽, 高);
    try {
      const 条 = page.locator("[data-testid=home-remind-sum]");
      expect(await 条.innerText()).toContain("删除申请 1 条");
      expect(await 条.innerText()).toContain("历史留存划转 2 条");
      expect(await page.locator(".home-cth-todo").first().isVisible()).toBe(false);
      expect((await 条.boundingBox())!.height, "只占一行").toBeLessThanOrEqual(宽 < 768 ? 60 : 52);
      await page.getByRole("button", { name: "查看全部" }).click();
      expect(await page.locator(".home-cth-todo:visible").count()).toBe(2);
      expect(await page.locator(".home-cth-todo-a").evaluateAll((a) => a.map((x) => x.getAttribute("href")))).toEqual(["/delete-requests", "/pool/approvals"]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  });
}

it("① 只有一段话：不出摘要条，那一条照旧摆着", async () => {
  const { page, errors, close } = await 开(1366, 900, ["删除申请 1 条"]);
  try {
    expect(await page.locator("[data-testid=home-remind-sum]").count()).toBe(0);
    expect(await page.locator(".home-cth-todo").first().isVisible()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("② 抽屉：N、逾期红、分组、标完成、只读没按钮、Esc 关回焦点（1366）", async () => {
  const { page, errors, close } = await 开(1366, 900);
  try {
    await 问(page);
    const 钮 = page.locator(".cli-head-chip");
    await expect.poll(() => 钮.textContent()).toBe("待办 5");
    const 色 = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
    expect(await 色(".cli-head-chip b")).toBe("rgb(185, 28, 28)");
    expect(await page.evaluate(() => (window as unknown as { __取?: number }).__取 ?? 0), "点开才取").toBe(0);
    await 钮.click();
    const 抽 = page.locator(".home-todo-drawer .ant-drawer-content-wrapper");
    await page.locator("[data-testid=home-todo-item]").first().waitFor();
    expect(await page.locator(".cli-head-pop .home-cth-todo:visible").count()).toBe(2);
    const 关组 = page.locator("[data-testid=home-todo-related]");
    expect(await 关组.innerText()).toContain("回电确认");
    expect(await 关组.innerText()).not.toContain("寄样品");
    expect(await 色("[data-state=逾期] .kit-row-when")).toBe("rgb(185, 28, 28)");
    // 只有逾期的时间用红字
    expect(await 色("[data-state=今天] .kit-row-when")).not.toBe("rgb(185, 28, 28)");
    // 和「消息」面板同一种浮起抽屉：宽 400、离边 8，标题带逾期数，分段带数
    await expect.poll(async () => { const b = (await 抽.boundingBox())!; return [b.width, b.x + b.width, b.y].map(Math.round); }).toEqual([400, 1358, 8]);
    expect(await page.locator(".home-todo-drawer .ant-drawer-title").innerText()).toBe("今天");
    expect(await page.getByRole("tab").allInnerTexts()).toEqual(["全部 3", "逾期 1", "今天 1"]);
    // 圈里的勾：平时透明，悬停和键盘聚焦时画出来
    const 圈 = page.locator("button.kit-row-done").first();
    const 勾色 = () => 圈.locator(".kit-row-ck").evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor, Math.round(e.querySelector("path")!.getBoundingClientRect().width)] as const);
    const 透 = "rgba(0, 0, 0, 0)";
    expect((await 勾色())[0]).toBe(透);
    for (const 上 of [() => 圈.hover(), async () => { await page.mouse.move(0, 0); await page.keyboard.press("Tab"); await 圈.focus(); }]) {
      await 上();
      await expect.poll(async () => (await 勾色())[0]).not.toBe(透);
      const [字, 底, 宽] = await 勾色();
      expect(字).not.toBe(底);
      expect(宽).toBeGreaterThan(5);
    }
    await page.getByRole("tab", { name: "全部 3" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => page.locator("[data-testid=home-todo-item]").count()).toBe(1);
    expect(await page.getByRole("tab", { name: "逾期 1" }).getAttribute("aria-selected")).toBe("true");
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => page.locator("[data-testid=home-todo-item]").count()).toBe(3);
    expect(await 抽.innerText()).toContain("项目下一步");
    expect(await page.locator("[data-testid=home-todo-item]", { hasText: "只能看的一条" }).getByRole("button").count()).toBe(0);
    // 公海那条的「跟」字和客户名一样进客户页
    expect(await page.locator("[data-testid=home-todo-item]", { hasText: "只能看的一条" }).getByRole("link", { name: "到客户页里完成" }).getAttribute("href")).toBe("/customers/cu-8");
    await page.getByRole("button", { name: "标完成：寄样品" }).click();
    await expect.poll(() => page.locator("[data-testid=home-todo-item]").count()).toBe(2);
    expect(await page.evaluate(() => (window as unknown as { __勾: unknown[] }).__勾)).toEqual([["task", "t1", true]]);
    await expect.poll(() => page.locator(".home-todo-drawer .ant-drawer-title").innerText(), { message: "逾期那条完成了", timeout: 10_000 }).toBe("今天");
    expect(await page.getByRole("tab").allInnerTexts()).toEqual(["全部 2", "今天 1"]);
    // 标完成后焦点落在 body 上，Esc 照样关
    await page.keyboard.press("Escape");
    await expect.poll(() => 抽.isVisible()).toBe(false);
    await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains("cli-head-chip"))).toBe(true);
    expect(await page.locator(".cli-head-chip").count(), "Esc 只关抽屉、对话还在").toBe(1);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("② 抽屉在 390 全屏", async () => {
  const { page, errors, close } = await 开(390, 760);
  try {
    await 问(page);
    await page.locator(".cli-head-chip").click();
    await page.locator("[data-testid=home-todo-item]").first().waitFor();
    await expect.poll(async () => Math.round((await page.locator(".home-todo-drawer .ant-drawer-content-wrapper").boundingBox())!.width)).toBe(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("标完成慢时连点两下只发一次、按钮置灰，撤销条只出一次", async () => {
  const { page, errors, close } = await 开(1366, 900, undefined, { __慢: true });
  try {
    await 问(page);
    await page.locator(".cli-head-chip").click();
    const 钮 = page.getByRole("button", { name: "标完成：寄样品" });
    await 钮.waitFor();
    await 钮.evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    await expect.poll(() => 钮.isDisabled()).toBe(true);
    expect(await page.getByRole("button", { name: "标完成：回电确认" }).isDisabled(), "只灰这一行").toBe(false);
    expect(await page.evaluate(() => (window as unknown as { __勾: unknown[] }).__勾)).toEqual([["task", "t1", true]]);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => page.locator("[data-testid=home-todo-item]").count()).toBe(2);
    expect(await page.getByText("已完成「寄样品」").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

// T-1265：只挡「手指没挪过、行刚收走」的那一下。钟停住：两下之间过了 0 秒；要过一阵就往后拨
const 三条 = ["甲", "乙", "丙"].map((n, i) => ({ ...项[0], id: `q${i}`, 标题: `快勾${n}` }));
async function 开抽屉(加: Record<string, unknown> = {}) {
  const 台 = await 开(1366, 900, undefined, 加);
  const { page } = 台;
  await 问(page);
  await page.locator(".cli-head-chip").click();
  await page.locator("button.kit-row-done").first().waitFor();
  // 等抽屉滑到位再记落点
  await page.waitForTimeout(400);
  await page.evaluate(() => { const t = performance.now() + 1000; performance.now = () => t; });
  return 台;
}
const 拨 = (page: Page, ms: number) => page.evaluate((ms) => { const t = performance.now() + ms; performance.now = () => t; }, ms);
const 落点 = async (page: Page, 名: string) => { const b = (await page.getByRole("button", { name: `标完成：${名}` }).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
const 勾号 = (page: Page) => page.evaluate(() => ((window as unknown as { __勾?: [string, string, boolean][] }).__勾 ?? []).map((x) => x[1]));
const 行数 = (page: Page) => page.locator("[data-testid=home-todo-item]").count();

it("连点两下只完成一条：头一条收走后下一行顶上来，手指没挪又点那一下不算；过了 0.4 秒再点照常", async () => {
  const { page, errors, close } = await 开抽屉({ __项: 三条 });
  try {
    const [x, y] = await 落点(page, "快勾甲");
    await page.mouse.click(x, y);
    await expect.poll(() => 行数(page), { timeout: 10_000 }).toBe(2);
    await page.mouse.click(x + 3, y + 3);
    await page.waitForTimeout(200);
    expect(await 勾号(page)).toEqual(["q0"]);
    await 拨(page, 500);
    await page.mouse.click(x, y);
    await expect.poll(() => 勾号(page), { timeout: 10_000 }).toEqual(["q0", "q1"]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("存得慢，行收走时手指没动又点一下：不勾到顶上来的下一条", async () => {
  const { page, errors, close } = await 开抽屉({ __项: 三条, __慢: true });
  try {
    const [x, y] = await 落点(page, "快勾甲");
    await page.mouse.click(x, y);
    await 拨(page, 2000);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => 行数(page), { timeout: 10_000 }).toBe(2);
    await page.mouse.click(x, y);
    await page.waitForTimeout(200);
    expect(await 勾号(page)).toEqual(["q0"]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("故意快速勾不同几行：挪过去点的都勾上（行刚收走也算）", async () => {
  const { page, errors, close } = await 开抽屉({ __项: 三条 });
  try {
    const 甲 = await 落点(page, "快勾甲"), 乙 = await 落点(page, "快勾乙");
    await page.mouse.click(...甲);
    await expect.poll(() => 行数(page), { timeout: 10_000 }).toBe(2);
    // 甲收走后丙顶到原来乙的位置：从甲挪到那里点
    await page.mouse.click(...乙);
    await expect.poll(() => 勾号(page), { timeout: 10_000 }).toEqual(["q0", "q2"]);
    await expect.poll(() => 行数(page), { timeout: 10_000 }).toBe(1);
    await page.mouse.click(...甲);
    await expect.poll(() => 勾号(page), { timeout: 10_000 }).toEqual(["q0", "q2", "q1"]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("存失败行回来：原地马上能再勾", async () => {
  const { page, errors, close } = await 开抽屉({ __项: 三条, __挡: "只有负责人能完成" });
  try {
    const [x, y] = await 落点(page, "快勾甲");
    await page.mouse.click(x, y);
    await page.getByText("只有负责人能完成").waitFor();
    await page.mouse.click(x, y);
    await expect.poll(() => 勾号(page), { timeout: 10_000 }).toEqual(["q0", "q0"]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("只有项目下一步逾期：N 不标红（按抽屉里的待办算，今天到期标琥珀）", async () => {
  const { page, errors, close } = await 开(1366, 900, undefined, { __到期: { 逾期: 0, 今天: 1 } });
  try {
    await 问(page);
    await expect.poll(() => page.locator(".cli-head-chip").textContent()).toBe("待办 5");
    expect(await page.locator(".cli-head-chip b").getAttribute("class")).toBe("is-today");
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("条数多只列前面的：底下写明总数并能点去跟进页；标完成后补一条进来", async () => {
  const { page, errors, close } = await 开(390, 760, undefined, { __总数: 1234, __待办数: 1234, __库到期: { 逾期: 90, 今天: 7 } });
  try {
    await 问(page);
    await page.locator(".cli-head-chip").click();
    await page.locator("[data-testid=home-todo-item]").first().waitFor();
    const 更多 = page.locator("[data-testid=home-todo-more]");
    expect(await 更多.innerText()).toContain("共 1234 条");
    // 只取回几条时分段和标题照库里数的写
    expect(await page.getByRole("tab").allInnerTexts()).toEqual(["全部 1234", "逾期 90", "今天 7"]);
    await page.getByRole("tab", { name: "逾期 90" }).click();
    await expect.poll(() => 更多.innerText()).toContain("逾期共 90 条");
    await page.getByRole("tab", { name: "全部 1234" }).click();
    expect(await 更多.getAttribute("href")).toBe("/follow-ups/plans?scope=mine");
    expect(await page.evaluate(() => (window as unknown as { __相关: string[] }).__相关), "带上本次对话的客户").toEqual(["cu-1"]);
    const 取前 = await page.evaluate(() => (window as unknown as { __取: number }).__取);
    await page.getByRole("button", { name: "标完成：寄样品" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __取: number }).__取)).toBe(取前 + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("首页那句：本人没有待办和计划（只有项目下一步到期）也点得开抽屉，看得到项目下一步那一条", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { __数: { 删除: 0, 划转: 0, 共享: 0, 放弃: 0, 复核: 0, 超上限: 0 }, __项: [], __待办数: 0, __到期: { 逾期: 0, 今天: 0 } });
  try {
    await page.getByRole("button", { name: "没有没做完的待办和计划" }).click();
    await page.getByRole("link", { name: /项目下一步今天到期或逾期 2 个/ }).waitFor();
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("390 触屏：待办行里的客户名链接可点高 44", async () => {
  const { page, errors, close } = await 开(390, 760, undefined, {}, true);
  try {
    await 问(page);
    await page.locator(".cli-head-chip").click();
    const 链 = page.locator(".home-todo-drawer .kit-row-meta a").first();
    await 链.waitFor();
    await expect.poll(async () => Math.round((await page.locator(".home-todo-drawer .ant-drawer-content-wrapper").boundingBox())!.x)).toBe(0);
    expect(await 链.evaluate((a) => {
      const r = a.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return [-21, 0, 21].map((d) => a.contains(document.elementFromPoint(x, y + d)));
    })).toEqual([true, true, true]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

// T-1281：断网点完成，行上说是网络；服务端回了原因照写原因
for (const [名, 加, 话] of [["断网", { __断网: true }, "网络断了一下，没连上服务器，请检查网络后再试"], ["服务端回原因", { __挡: "只有负责人能完成" }, "只有负责人能完成"]] as const) {
  it(`抽屉点完成（${名}）：行上写原因，行还在`, async () => {
    const { page, errors, close } = await 开(1366, 900, undefined, 加);
    try {
      await 问(page);
      await page.locator(".cli-head-chip").click();
      await page.getByRole("button", { name: "标完成：寄样品" }).click();
      await page.getByText(话).waitFor();
      expect(await page.locator("[data-testid=home-todo-item]").count()).toBe(3);
      expect(errors).toEqual([]);
    } finally { await close(); }
  });
}
