/**
 * UI 1208-k1 首页两条：
 *   2. 问过之后标题行的「待办 N」：点开浮层里不再有「本月被系统收回 N 次 · 已暂停接收」胶囊（它在标题下自己一行）
 *   5. 欢迎态输入「/」：命令表在输入框下方、不被外层裁掉、不盖问候语
 * 真 HomeChat，桩法同 ent-hc3-queue-new。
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
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/^@\/lib\/agent\/ai-stream$/, `import {runJob} from '@/lib/ai-jobs';
    window.__发了=[];window.__完={};
    export const cancelStream=()=>{};
    export function runStream(key,body,meta,标签){window.__发了.push(body.question);runJob(key,()=>new Promise((r)=>{window.__完[key]=()=>r({ok:true,value:{ms:10,text:'答：'+body.question,steps:[],answer:{text:'答：'+body.question,records:[],customers:[],proposals:[]}}})}),meta,标签);}`);
  stub(/(^|\/)chat-threads$/, "export async function 落一轮(){return {conversationId:'c1'}};export async function 重命名对话(){return {ok:true}};export async function 删除对话(){return {ok:true}};export async function 列对话(){return []};export async function 读对话(){return null};export async function 新建对话(){return {id:'c1'}}");
  stub(/^@\/actions\/research-actions$/, "export async function 背调价目(){return {可用:false,原因:'x'}};export async function 认号码动作(){return null}");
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
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__画 = (el) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <HomeChat userName="测试" suggestions={window.__建议||[]} context="" models={[]} 空库={false} 企业版 指标卡={{ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 }}
        渠道名们={['展会']} 提醒数={{删除:0,划转:0,共享:0,放弃:1,复核:0,超上限:0}} 回收暂停={{次数:3,由:'直属上级'}} 放弃条={<div className="k1-todo">新分到你的线索，可以放弃</div>} />
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number, 高: number, 建议: unknown[] = []): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 高 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 壳 = `<div class='shell'><nav style='width:220px;flex:none'></nav><main class='main app-content' style='padding:22px 26px'><div class='page-fade' id='root' style='max-width:1720px;margin:0 auto'></div></main></div>`;
  await page.route("http://k1h.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'>${壳}</body></html>` }));
  await page.goto("http://k1h.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => { (window as unknown as { __建议: unknown[] }).__建议 = x; }, 建议);
  await page.evaluate(() => (window as unknown as { __画: (el: Element) => void }).__画(document.getElementById("root")!));
  await page.locator("textarea").first().waitFor().catch((e) => { throw new Error(errors.join("\n") || String(e)); });
  if (errors.length) throw new Error(errors.join("\n"));
  return { page, errors, close: () => ctx.close() };
}

it("问过之后点「待办 N」：浮层里没有暂停胶囊，胶囊在标题下自己一行；N 只数真待办", async () => {
  const { page, errors, close } = await 开(1366, 900);
  try {
    const 框 = page.locator(".cli-composer textarea").first();
    await 框.fill("今天该跟谁");
    await 框.press("Enter");
    await page.locator(".cli-head-chip").waitFor();
    expect(await page.locator(".cli-head-chip b").innerText()).toBe("1");
    await page.locator(".cli-head-chip").click();
    await page.locator(".cli-head-pop:not([hidden])").waitFor();
    expect(await page.locator(".cli-head-pop [data-testid=home-recycle-pause]").count()).toBe(0);
    expect(await page.locator(".cli-head-pop .k1-todo").isVisible()).toBe(true);
    // 胶囊在页面上（标题下），不在浮层里，也没被浮层盖住
    const 胶囊 = page.locator("[data-testid=home-recycle-pause]");
    expect(await 胶囊.count()).toBe(1);
    expect(await 胶囊.isVisible()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

for (const [宽, 高] of [[1366, 900], [1024, 768]] as const) {
  it(`欢迎态输入「/」（${宽}）：命令表在输入框下方、整块在可见范围内、不盖问候语`, async () => {
    const { page, errors, close } = await 开(宽, 高);
    try {
      const 框 = page.locator(".cli-composer textarea").first();
      await 框.fill("/");
      const 表 = page.locator(".cli-cmds-float > .cli-cmds").first();
      await 表.waitFor();
      const 盒 = (sel: string) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });
      // 输入框随字数 / 命令表出现会再挪几帧：轮询到「表顶不高于输入底」成立再量后面几项，不拿挪动途中的坐标比
      await expect.poll(async () => { const t = await 表.evaluate((e) => e.getBoundingClientRect().top); const b = (await 盒(".cli-composer .cli-input")).bottom; return t >= b - 1; }, { message: "命令表在输入框下沿以下" }).toBe(true);
      const 表盒 = await 表.evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });
      expect(表盒.bottom, "没跑出视口底").toBeLessThanOrEqual(高 + 1);
      const 问候 = await 盒(".cli-welcome-t");
      expect(问候.bottom, "问候语在命令表上面、没被盖").toBeLessThanOrEqual(表盒.top);
      // 没被外层 overflow 裁掉：表的左上 / 右下角（往里 10，避开 20 的圆角）、第一行中点都点得到表自己
      const 命中 = await 表.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const 点 = (x: number, y: number) => { const h = document.elementFromPoint(x, y); return !!h && e.contains(h); };
        const 行 = e.querySelector(".cli-cmd")?.getBoundingClientRect();
        return { 左上: 点(r.left + 10, r.top + 10), 右下: 点(r.right - 10, Math.min(r.bottom, innerHeight) - 10), 首行: !!行 && 点(行.left + 行.width / 2, 行.top + 行.height / 2) };
      });
      expect(命中).toEqual({ 左上: true, 右下: true, 首行: true });
      expect(errors).toEqual([]);
    } finally { await close(); }
  });
}

// T-0466（2-四-1b）：欢迎态快捷提问摆着时，「+」点得开、「/」命令表不压住底下那行提示
it("T-0466 快捷提问显示时点「+」有菜单（1280 / 1440 / 390）", async () => {
  for (const [w, h] of [[1280, 720], [1440, 900], [390, 760]] as const) {
    const { page, errors, close } = await 开(w, h, [{ label: "今天该跟谁", question: "今天该跟谁", kind: "ask" }, { label: "记一条", question: "帮我记一条：", kind: "fill" }, { label: "回款", question: "这周回款多少", kind: "ask" }]);
    try {
      const 加 = page.locator("button[aria-label='更多入口']");
      await 加.waitFor();
      const 挡 = await 加.evaluate((b) => { const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && b.contains(t) ? "" : (t as HTMLElement | null)?.className ?? "无"; });
      expect(挡, `宽 ${w}：「+」被挡`).toBe("");
      await 加.click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item").first().waitFor();
      
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});
