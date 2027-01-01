/**
 * T-1690 第一刀：抽屉「今天」分 要定的 / 要办的。欢迎态只列「种类 · 几件」，问过话后放能操作的提醒行。
 * 真 HomeChat，桩法同 ent-home-todo-drawer.ui。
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
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine|HomeCards|CapOverMark)$/, "export default function E(){return null}");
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
    import {切换视图Provider} from '@/components/ViewAsContext';
    const 行 = <><div className="home-cth-todo" data-testid="home-share-confirm" style={{marginTop:8}}>待你确认的项目<button>同意</button></div></>;
    const 复核 = <div id="verify-inbox">待复核的线索</div>;
    window.__画 = (el) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><切换视图Provider value={!!window.__看别人}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><要跟Context.Provider value={window.__要跟}>
      <HomeChat userName="测试" suggestions={[]} context="" models={[]} 空库={false} 企业版 指标卡={{ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 }}
        渠道名们={[]} 放弃条={行} 待复核={window.__复核话 ? <div id="verify-inbox">{window.__复核话}</div> : 复核} 没读出={window.__没读出} 提醒话们={window.__话} 提醒数={window.__数} 超上限们={window.__超} 待办数={window.__待办数??3} 待办到期={window.__到期} />
    </要跟Context.Provider></BusinessProvider></切换视图Provider></App></ConfigProvider>);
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

async function 开(宽: number, 高: number, 话: string[] = ["待你确认的项目 1 个", "待复核的线索 2 条"], 加: Record<string, unknown> = {}, 触屏 = false): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 高 }, reducedMotion: "reduce", isMobile: 触屏, hasTouch: 触屏 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 壳 = `<div class='shell'><main class='main app-content' style='padding:${宽 < 768 ? 0 : "22px 26px"}'><div class='page-fade' id='root' style='max-width:1720px;margin:0 auto'></div></main></div>`;
  await page.route("http://t1690.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'>${壳}</body></html>` }));
  await page.clock.setFixedTime(基);
  await page.goto("http://t1690.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([项, 话, 加]) => { Object.assign(window, { __项: 项, __话: 话, __要跟: { 逾期: 1, 今天: 1 }, __到期: { 逾期: 1, 今天: 1 }, ...加 }); }, [项, 话, { __数: 全, ...加 }] as const);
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


const 零 = { 删除: 0, 划转: 0, 共享: 0, 放弃: 0, 待分配: null, 主题: null, 客户: null, 复核: 0, 超上限: 0, 待补: 0, 错线: 0 };
const 全 = { ...零, 删除: 1, 共享: 1, 复核: 2, 待分配: { 条数: 3 }, 待补: 1, 待补去: "/customers?f=name-todo" };
const 抽行 = (page: Page) => page.locator(".home-todo-drawer [data-testid^=today-row-]").allInnerTexts().then((a) => a.map((x) => x.split("\n")[0].replace("去处理", "").trim()));
// 那一句里的钮是弹性布局（gap 隔开各段），innerText 各段换行：连续空白并成一个空格再比；逗号前那格不算
const 句文 = (page: Page) => page.locator(".home-today-go").first().innerText().then((x) => x.replace(/\s+/g, " ").replaceAll(" ，", "，").trim());
const 打开 = async (page: Page) => { await page.locator(".home-today-go").first().click(); await page.locator(".home-todo-drawer [data-testid=today-do]").waitFor(); };
const 有题 = async (page: Page, 名: string) => page.locator(".home-todo-drawer").getByText(名, { exact: true }).count();
const 全空项 = { __项: [], __待办数: 0, __到期: { 逾期: 0, 今天: 0 } };

it("有定有办：句子、两组的行、抽屉标题「今天」，欢迎态没有操作钮、id 不重复；问过后件数一样", async () => {
  const { page, errors, close } = await 开(1366, 900);
  try {
    // 定 = 删除 1 + 共享 1 + 复核 2；那句的办 = 待分配 3 + 待补 1 + 本人到期 2（没写时间的那条不算今天的）
    expect(await 句文(page)).toBe("今天有 4 件要你定，6 件要办");
    await 打开(page);
    await page.locator("[data-testid=home-todo-item]").first().waitFor();
    expect(await page.locator(".home-todo-drawer .ant-drawer-title").innerText()).toBe("今天");
    expect(await 抽行(page)).toEqual(["删除申请 · 1 件", "待你确认的项目 · 1 件", "待复核的线索 · 2 件", "待分配新线索 · 3 件", "客户名称待补 · 1 件"]);
    expect([await 有题(page, "要定的"), await 有题(page, "要办的")]).toEqual([1, 1]);
    expect((await page.locator(".home-todo-drawer [data-testid=today-decide] button").allInnerTexts()).every((x) => x.includes("去处理"))).toBe(true);
    expect(await page.locator("#verify-inbox").count()).toBe(1);
    expect(await page.locator("[data-testid=home-share-confirm]").count()).toBe(1);
    // 欢迎态的行不和首页提醒行同名
    expect(await page.locator(".home-todo-drawer :is(.home-cth-todo, .home-cth-todo-a)").count()).toBe(0);
    await page.keyboard.press("Escape");
    await 问(page);
    await expect.poll(() => page.locator(".cli-head-chip").textContent()).toBe("待办 11");
    await page.locator(".cli-head-chip").click();
    await page.locator(".home-todo-drawer [data-testid=home-share-confirm]").waitFor();
    expect(await page.locator("#verify-inbox").count()).toBe(1);
    expect(await page.locator("[data-testid=home-share-confirm]").count()).toBe(1);
    expect(await page.locator(".home-todo-drawer [data-testid=today-decide] #verify-inbox").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("点一行：有页面的给链接；只在摘要条上的关抽屉、摊开、滚过去", async () => {
  const { page, errors, close } = await 开(1366, 900);
  try {
    await 打开(page);
    const 去 = (k: string) => page.locator(`[data-testid=today-row-${k}] a`).getAttribute("href");
    expect([await 去("delete"), await 去("await"), await 去("name")]).toEqual(["/delete-requests", "/customers?view=projects&phase=线索&f=await-assign", "/customers?f=name-todo"]);
    expect(await page.locator("#verify-inbox").isVisible()).toBe(false);
    await page.locator("[data-testid=today-row-verify] button").click();
    await expect.poll(() => page.locator("#verify-inbox").isVisible()).toBe(true);
    await expect.poll(() => page.locator(".home-todo-drawer .ant-drawer-content-wrapper").isVisible()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("只有办：没有「要定的」，那句和改前逐字一样，只数本人到期的", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { __数: { ...零, 待分配: { 条数: 3 } } });
  try {
    expect(await 句文(page)).toBe("今天有 2 条待办 要处理，其中 1 条已逾期");
    await 打开(page);
    expect([await 有题(page, "要定的"), await 有题(page, "要办的")]).toEqual([0, 1]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("只有定、本人待办 0：句子只说要定，没有「要办的」", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { ...全空项, __数: { ...零, 划转: 2 } });
  try {
    expect(await 句文(page)).toBe("今天有 2 件要你定");
    await 打开(page);
    expect(await 抽行(page)).toEqual(["历史留存划转 · 2 件"]);
    expect([await 有题(page, "要定的"), await 有题(page, "要办的")]).toEqual([1, 0]);
    // 上面列着要定的，清单空着就不再写「没有没做完的待办和计划」
    await page.locator(".home-todo-list").waitFor({ state: "attached" });
    expect(await page.locator(".home-todo-list", { hasText: "没有没做完" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("全空、以及不能审的人（取数处给 0）：没有删除、划转、分错线的行和组题", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { ...全空项, __数: 零 });
  try {
    expect(await 句文(page)).toBe("没有没做完的待办和计划");
    await 打开(page);
    expect(await 抽行(page)).toEqual([]);
    expect([await 有题(page, "要定的"), await 有题(page, "要办的")]).toEqual([0, 0]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("勾完成后钮和那句的数减少，撤销加回", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { __数: { ...零, 删除: 1 } });
  try {
    await 打开(page);
    await page.locator("button.kit-row-done").first().click();
    await expect.poll(() => 句文(page)).toBe("今天有 1 件要你定，1 件要办");
    await page.evaluate(() => { const w = window as unknown as { __项: unknown[] }; w.__项 = [...w.__项]; });
    await page.getByRole("button", { name: /撤\s*销/ }).click();
    await expect.poll(() => 句文(page)).toBe("今天有 1 件要你定，2 件要办");
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("看别人时没有操作钮：对话框锁着问不了话，本人待办没有完成圈，行里只有去处理", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { __看别人: true, __数: { ...零, 删除: 1 } });
  try {
    const 圈 = page.locator(".home-todo-drawer button.kit-row-done");
    await 打开(page);
    await page.locator("[data-testid=home-todo-item]").first().waitFor();
    expect(await 圈.count()).toBe(0);
    expect((await page.locator(".home-todo-drawer [data-testid^=today-row-] :is(a, button)").allInnerTexts()).map((x) => x.trim())).toEqual(["去处理"]);
    expect(await page.locator(".cli-composer textarea").first().isDisabled()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("每种 1 件时：N = 抽屉里画出来的行（种类行 + 本人待办）", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { __数: { ...零, 删除: 1, 复核: 1, 待分配: { 条数: 1 } } });
  try {
    await 打开(page);
    await page.locator("[data-testid=home-todo-item]").first().waitFor();
    const 行数 = await page.locator(".home-todo-drawer :is([data-testid^=today-row-], [data-testid=home-todo-item])").count();
    expect(行数).toBe(6);
    await page.keyboard.press("Escape");
    await 问(page);
    await expect.poll(() => page.locator(".cli-head-chip").textContent()).toBe(`待办 ${行数}`);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("一件要办的都没有、抽屉里只剩状态提示：钮还在，只写「待办」不带 0", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { __数: 零, __待办数: 0, __项: [], __到期: { 逾期: 0, 今天: 0 }, __超: [{}] });
  try {
    await 问(page);
    expect(await page.locator(".cli-head-chip").textContent()).toBe("待办");
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("375 宽：两组的行不横滚", async () => {
  const { page, errors, close } = await 开(375, 760, undefined, {}, true);
  try {
    await 打开(page);
    await page.locator("[data-testid=today-row-await]").waitFor();
    expect(await page.evaluate(() => [...document.querySelectorAll(".home-todo-drawer .ant-drawer-body, .home-todo-drawer .home-today-row")].every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("只有代判还有别的没列出（复核 0 件）：问过后它在不计数那块，钮写「待办」不带 0、点开看得到", async () => {
  const 话 = "可能还有等你代判的线索，去项目列表看";
  const { page, errors, close } = await 开(1366, 900, [], { ...全空项, __数: 零, __复核话: 话 });
  try {
    await 问(page);
    await expect.poll(() => page.locator(".cli-head-chip").isVisible()).toBe(true);
    expect(await page.locator(".cli-head-chip").textContent()).toBe("待办");
    await page.locator(".cli-head-chip").click();
    await expect.poll(() => page.locator(".home-todo-drawer #verify-inbox").isVisible()).toBe(true);
    expect(await page.locator(".home-todo-drawer [data-testid=today-decide] #verify-inbox").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("有一种没读出来：抽屉里写「某某没读出来」，那句不写「没有」，问过后钮还在", async () => {
  const { page, errors, close } = await 开(1366, 900, [], { ...全空项, __数: 零, __没读出: ["删除申请", "待分配新线索"] });
  try {
    expect(await 句文(page)).toBe("待办");
    await 打开(page);
    const 话 = () => page.locator(".home-todo-drawer [data-testid=today-unread]").allInnerTexts();
    expect(await 话()).toEqual(["删除申请没读出来", "待分配新线索没读出来"]);
    await page.keyboard.press("Escape");
    await 问(page);
    await expect.poll(() => page.locator(".cli-head-chip").isVisible()).toBe(true);
    await page.locator(".cli-head-chip").click();
    await expect.poll(话).toEqual(["删除申请没读出来", "待分配新线索没读出来"]);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("首页接线：七种取数出错各记一个名字，递给 HomeChat", () => {
  const 首页 = readFileSync(path.resolve("src/app/(app)/dashboard/page.tsx"), "utf8");
  for (const 名 of ["分错业务线", "删除申请", "待分配新线索", "待复核的线索", "等你代判的线索", "待你确认的项目", "客户名称待补"]) expect(首页).toContain(`没读出.push("${名}")`);
  expect(首页).toMatch(/没读出=\{没读出\}/);
});
