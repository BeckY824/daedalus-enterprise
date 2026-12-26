/**
 * 正在回答时点「新对话」/ 切到别的对话 / 离开页面：那一轮要照样答完、存进它原来的对话。
 * 原来落库只看「当前屏上的轮次」，屏一换，正在答的那一轮答完了也没人存。
 *
 * 真 HomeChat（真 useHomeTurns + 真 home-thread + 真 ai-jobs），runStream 换成手动答完的桩，落库换成记账的桩。
 * 首页（宽，桌面和手机抽屉走的是同一组 新起一屏 / 载入历史）和 AI 面板（窄，按页一屏，DockThreads 走同一组）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "turn-save-switch", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/^@\/lib\/ai-stream$/, `import {runJob} from '@/lib/ai-jobs';
    window.__发了=[];window.__完={};window.__败={};
    export const cancelStream=()=>{};
    export function runStream(key,body,meta,标签){window.__发了.push(body.question);runJob(key,()=>new Promise((r)=>{window.__败[key]=()=>r({ok:false,error:'已取消',value:{steps:[],text:'半截'}});window.__完[key]=()=>r({ok:true,value:{ms:10,text:'答：'+body.question,steps:[],answer:{text:'答：'+body.question,records:[],customers:[],proposals:window.__卡??[]}}})}),meta,标签);}`);
  stub(/(^|\/)threads$/, "export async function 落一轮(x){(window.__落||=[]).push(x);return {conversationId:x.conversationId||'新'+window.__落.length}};export async function 重命名对话(){return {ok:true}};export async function 删除对话(){return {ok:true}};export async function 列对话(){return []};export async function 读对话(){return null};export async function 新建对话(){return {id:'c1'}}");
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
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import HomeChat from '@/app/(app)/dashboard/HomeChat';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {新起一屏,载入对话,删掉对话的屏,当前对话,读屏} from '@/lib/home-thread';
    import {clearJob} from '@/lib/ai-jobs';
    function 台({窄}) {
      const [态,设] = useState({开:true,会话:null});
      window.__设 = 设;
      const scope = 窄 ? '/leads' : 'home';
      window.__屏 = { 新起:()=>新起一屏(scope,true), 载入:(id)=>载入对话(scope,id,[]), 当前:()=>当前对话(scope), 问句:()=>读屏(scope).map((t)=>t.question), 删:(id)=>{for(const i of 删掉对话的屏(id))clearJob('home:'+i)} };
      return 态.开 ? <HomeChat userName="测试" suggestions={[]} context="" models={[]} 空库={false} 会话={态.会话} {...(窄?{模式:'窄',scope,标题前缀:'线索'}:{})} /> : null;
    }
    window.__画 = (el,窄) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><台 窄={窄}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(窄: boolean, 手机 = false) {
  const ctx = await browser.newContext({ viewport: 手机 ? { width: 390, height: 844 } : { width: 1366, height: 900 }, hasTouch: 手机, isMobile: 手机 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://save.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><meta charset='utf-8'><body><div id='root'></div></body></html>" }));
  await page.goto("http://save.test/dashboard");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((窄) => (window as unknown as { __画: (el: Element, 窄: boolean) => void }).__画(document.getElementById("root")!, 窄), 窄);
  await page.locator("textarea").first().waitFor();
  return { page, errors, close: () => ctx.close() };
}

type 屏口 = { 新起(): void; 载入(id: string): void; 当前(): string | null; 问句(): string[]; 删(id: string): void };
type W = { __屏: 屏口; __设: (v: unknown) => void; __完: Record<string, () => void>; __败: Record<string, () => void>; __发了: string[]; __落?: { conversationId: string | null; question: string; answer: string; 标题前缀?: string }[] };
const 落的 = (page: Page) => page.evaluate(() => ((window as unknown as W).__落 ?? []).map((x) => [x.conversationId, x.question, x.answer]));
const 当前 = (page: Page) => page.evaluate(() => (window as unknown as W).__屏.当前());
const 问句 = (page: Page) => page.evaluate(() => (window as unknown as W).__屏.问句());
async function 发(page: Page, q: string) {
  const n = await page.evaluate(() => (window as unknown as W).__发了.length);
  const 框 = page.locator(".cli-composer textarea").first();
  await 框.fill(q);
  await 框.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__发了.length)).toBe(n + 1);
}
const 新起 = (page: Page) => page.evaluate(() => (window as unknown as W).__屏.新起());
const 切到 = (page: Page, id: string) => page.evaluate((id) => (window as unknown as W).__屏.载入(id), id);
const 页面 = (page: Page, 开: boolean) => page.evaluate((开) => (window as unknown as W).__设({ 开, 会话: null }), 开);
const 答完 = (page: Page, i: number) => page.evaluate((i) => Object.values((window as unknown as W).__完)[i](), i);
const 停 = (page: Page, i: number) => page.evaluate((i) => Object.values((window as unknown as W).__败)[i](), i);
const 静 = (page: Page) => page.waitForTimeout(200);

for (const [名, 窄, 手机] of [["首页", false, false], ["首页手机抽屉", false, true], ["AI 面板", true, false]] as const) {
  describe(名, () => {
    it("答到一半点新对话：首轮存成一条新对话，新屏不被占", async () => {
      const { page, errors, close } = await 开(窄, 手机);
      try {
        await 发(page, "第一问");
        await 新起(page);
        await 答完(page, 0);
        await expect.poll(() => 落的(page)).toEqual([[null, "第一问", "答：第一问"]]);
        await 静(page);
        expect(await 当前(page)).toBe(null);
        expect(await 问句(page)).toEqual([]);
        expect(errors).toEqual([]);
      } finally { await close(); }
    });

    it("答到一半切到别的对话：存进原来那条，不串到切过去的那条；切回去看得到、不重复存", async () => {
      const { page, errors, close } = await 开(窄, 手机);
      try {
        await 切到(page, "甲");
        await 发(page, "甲里问");
        await 切到(page, "乙");
        await 切到(page, "甲");
        expect(await 问句(page), "切回去那一轮还在屏上").toEqual(["甲里问"]);
        await 切到(page, "乙");
        await 发(page, "乙里问");
        await 答完(page, 0);
        await expect.poll(() => 落的(page)).toEqual([["甲", "甲里问", "答：甲里问"]]);
        await 静(page);
        expect(await 当前(page), "不抢当前选中").toBe("乙");
        expect(await 问句(page)).toEqual(["乙里问"]);
        await 答完(page, 1);
        await expect.poll(() => 落的(page)).toEqual([["甲", "甲里问", "答：甲里问"], ["乙", "乙里问", "答：乙里问"]]);
        await 静(page);
        expect((await 落的(page)).length).toBe(2);
        expect(errors).toEqual([]);
      } finally { await close(); }
    });

    it("离开页面时答完：当场就存；回来不重复存", async () => {
      const { page, errors, close } = await 开(窄, 手机);
      try {
        await 发(page, "走之前问");
        await 页面(page, false);
        await 答完(page, 0);
        await expect.poll(() => 落的(page)).toEqual([[null, "走之前问", "答：走之前问"]]);
        await 页面(page, true);
        await page.locator("textarea").first().waitFor();
        await 静(page);
        expect((await 落的(page)).length).toBe(1);
        expect(errors).toEqual([]);
      } finally { await close(); }
    });

    it("切走后停下 / 出错：照现有规矩不落库", async () => {
      const { page, errors, close } = await 开(窄, 手机);
      try {
        await 发(page, "会停的一问");
        await 新起(page);
        await 停(page, 0);
        await 静(page);
        expect(await 落的(page)).toEqual([]);
        expect(errors).toEqual([]);
      } finally { await close(); }
    });

    it("切走后那条对话被删了：不落库（落了会另起一条，等于删掉的又回来）", async () => {
      const { page, errors, close } = await 开(窄, 手机);
      try {
        await 切到(page, "甲");
        await 发(page, "删前问");
        await 新起(page);
        await page.evaluate(() => (window as unknown as W).__屏.删("甲"));
        await 答完(page, 0);
        await 静(page);
        expect(await 落的(page)).toEqual([]);
        expect(errors).toEqual([]);
      } finally { await close(); }
    });
  });
}
