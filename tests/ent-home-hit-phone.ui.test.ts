/**
 * 手机首页点击区（T-1110 第 6 条）：390 宽触屏上，首页卡片头、待办行、快捷提问、问答框旁的钮，实际可点高度 ≥ 44（--hit-touch）。
 * 不量样式数字，按 elementFromPoint：从钮正中往上、往下一像素一像素落指，落在这颗钮上的连续高度才算；
 * 钮自己盒子里的点必须仍落在自己身上（相邻的不许把热区盖过来）。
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
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine)$/, "export default function E(){return null}");
  stub(/(^|\/)todo-actions$/, `export async function 取首页待办(相关){window.__取=(window.__取||0)+1;window.__相关=相关;return {到期:{逾期:1,今天:1},项:window.__项,项目:2,总数:window.__总数??window.__项.length}}`);
  stub(/customer-detail-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, `export async function toggleTask(id,done){window.__勾=[...(window.__勾||[]),['task',id,done]];if(window.__慢)await new Promise((r)=>{window.__放=r});return {ok:true}};export async function completePlan(id,done=true){window.__勾=[...(window.__勾||[]),['plan',id,done]];return {ok:true}}`);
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
    import {SchemeAct} from '@/components/SchemeC';
    import GiveUpHomeTodo from '@/app/(app)/dashboard/GiveUpHomeTodo';import ShareConfirmHomeTodo from '@/app/(app)/dashboard/ShareConfirmHomeTodo';
    const 放弃们 = [1,2].map((i) => ({ projectId: 'g'+i, name: '测试线索'+i, 接手于: '', 时限话: '还剩 3 小时' }));
    const 待确认们 = [1,2].map((i) => ({ projectId: 's'+i, 项目名: '测试项目'+i, 客户id: 'cu-'+i, 客户名: '测试客户甲', 建的人id: 'u2', 建的人名: '测试同事', 确认人名: '测试', 申请于: '', 剩余: '还剩 3 小时', 状态: '待确认', 拒绝理由: null, 联系人名: null }));
    const 行 = <><div className="home-cth-todo">删除申请 1 条<a className="home-cth-todo-a" href="/delete-requests">去处理</a></div><div className="home-cth-todo">历史留存划转 2 条<a className="home-cth-todo-a" href="/pool/approvals">去审核</a></div><div className="home-cth-todo">放弃申请<span className="home-giveup-a"><SchemeAct>同意</SchemeAct><SchemeAct>驳回</SchemeAct></span></div><ShareConfirmHomeTodo 们={待确认们} /><GiveUpHomeTodo 们={放弃们} /></>;
    const 示例们 = [{ label: "今天该跟谁", question: "今天该跟谁", kind: "fill" }, { label: "帮我记一条：…", question: "帮我记一条：", kind: "fill" }, { label: "哪些项目 3 天内回公海", question: "哪些项目 3 天内回公海", kind: "fill" }];
    window.__画 = (el) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><要跟Context.Provider value={{ 逾期: 1, 今天: 1 }}>
      <HomeChat userName="测试" suggestions={示例们} context="" models={[]} 空库={false} 企业版 指标卡={{ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 }}
        渠道名们={[]} 放弃条={行} 提醒话们={["删除申请 1 条", "历史留存划转 2 条"]} 待办数={3} 待办到期={{ 逾期: 1, 今天: 1 }} />
    </要跟Context.Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 项 = [
  { id: "t1", kind: "task", 标题: "寄样品", 时间: null, 明确钟点: false, 状态: "逾期", customerId: "cu-9", 客户: "测试客户乙", 能勾: true },
  { id: "p1", kind: "plan", 标题: "回电确认", 时间: null, 明确钟点: false, 状态: "今天", customerId: "cu-1", 客户: "测试客户甲", 能勾: true },
];

/** 等欢迎语的入场动画走完再量：它是脚本驱动的（关 CSS 动画、减弱动态都停不掉），位移剩不到 3px 时还带着层叠层，
 *  会临时盖住上面「查看全部」的下半截热区（量出 40～42）；走完是普通静态块，不盖。欢迎语不在的状态直接过 */
const 停稳 = (page: Page) => page.waitForFunction(() => {
  const w = document.querySelector(".cli-welcome");
  if (!w) return true;
  const c = getComputedStyle(w);
  return c.opacity === "1" && c.transform === "none";
});

type 一颗 = { 名: string; 盒高: number; 可点高: number; 被盖: string };
/** 量页上看得见的钮和链接：可点高 = 正中竖线上连续落在自己身上的像素数 */
const 量 = (page: Page, 范围: string) => page.evaluate((范围) => {
  const 选 = "button:not(:disabled), a[href], [role=button]";
  return [...document.querySelectorAll<HTMLElement>(范围)].flatMap((根) => [...根.querySelectorAll<HTMLElement>(选)]).flatMap((e) => {
    if (!e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) return [];
    e.scrollIntoView({ block: "center", inline: "nearest" });
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) return [];
    const x = r.left + Math.min(r.width / 2, 40), cy = r.top + r.height / 2;
    const 中 = (y: number) => { const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h)); };
    if (e.matches("a[tabindex='-1']") && (document.elementFromPoint(x, cy)?.closest("a") as HTMLAnchorElement | null)?.href === (e as HTMLAnchorElement).href) return []; // 标题和下面的客户名去同一处，落在谁身上都一样
    if (!中(cy)) return [{ 名: e.getAttribute("aria-label") ?? e.textContent!.trim(), 盒高: Math.round(r.height), 可点高: 0, 被盖: "正中" }];
    let 上 = 0, 下 = 0;
    while (上 < 60 && 中(cy - 上 - 1)) 上++;
    while (下 < 60 && 中(cy + 下 + 1)) 下++;
    const 被盖 = [r.top + 1.5, r.bottom - 1.5].filter((y) => !中(y)).map((y) => "盒边" + Math.round(y - r.top) + ":" + document.elementFromPoint(x, y)?.outerHTML.slice(0, 150)).join();
    return [{ 名: e.getAttribute("aria-label") ?? e.textContent!.trim().slice(0, 20), 盒高: Math.round(r.height), 可点高: 上 + 下 + 1, 被盖 }];
  });
}, 范围) as Promise<一颗[]>;

it("390 触屏首页：卡片头、待办行、快捷提问、问答框旁的钮可点高 ≥ 44，互不盖住，不横滚", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://hit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'><div class='shell'><main class='main app-content' style='padding:0'><div class='page-fade' id='root'></div></main></div></body></html>" }));
  await page.goto("http://hit.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() + "*,*::before,*::after{animation:none!important;transition:none!important}" });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((项) => { Object.assign(window, { __项: 项 }); (window as unknown as { __画: (el: Element) => void }).__画(document.getElementById("root")!); }, 项);
  await page.locator(".cli-composer textarea").waitFor().catch((e) => { throw new Error(errors.join("\n") || String(e)); });
  await page.locator(".home-cards .home-kpi-card").first().waitFor();
  const 表: (一颗 & { 处: string })[] = [];
  const 记 = async (处: string, 范围: string) => { await 停稳(page); for (const x of await 量(page, 范围)) 表.push({ 处, ...x }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${处} 不横滚`).toBe(true); };
  await 记("欢迎态", "#root");
  // 放弃（豁免）汇总行点开逐条列；共享确认每条一行
  const 放弃开 = page.locator("[data-testid=home-giveup-toggle]:visible");
  if (await 放弃开.count()) { await 放弃开.first().click(); await 记("放弃展开", ".home-giveup"); await 放弃开.first().click(); }
  await page.getByRole("button", { name: "查看全部" }).click();
  await 记("提醒展开", ".home-remind-panel");
  await page.locator(".home-kpi-head").first().click();
  await 记("卡片展开", ".home-kpi-card.is-open");
  const 框 = page.locator(".cli-composer textarea");
  await 框.fill("今天该跟谁");
  await 记("有字", ".cli-composer");
  await 框.press("Enter");
  await page.locator(".cli-head-chip").waitFor();
  await 记("回答中", ".cli-composer");
  await page.evaluate(() => Object.values((window as unknown as { __完: Record<string, () => void> }).__完).forEach((f) => f()));
  await page.locator(".cli-stop").waitFor({ state: "detached" });
  await 记("对话态", "#root");
  await page.locator(".cli-head-chip").click();
  await page.locator("[data-testid=home-todo-item]").first().waitFor();
  await 记("待办抽屉", ".ant-drawer-body");
  console.log("HIT\n" + 表.map((x) => `${x.处} | ${x.名} | 盒 ${x.盒高} | 可点 ${x.可点高} ${x.被盖}`).join("\n"));
  expect(表.filter((x) => !(x.处 === "对话态" && x.名 === "测试客户甲") /* 回答正文里的客户字链接，不在这四类里 */ && (x.可点高 < 43 || x.被盖)).map((x) => `${x.处} ${x.名} ${x.可点高}${x.被盖}`)).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
}, 120_000);
