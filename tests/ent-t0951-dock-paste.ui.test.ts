/**
 * T-0951：别的页面右侧 X³ 面板（窄、不传 渠道名们）里那颗「把一段聊天记录粘进来，切成客户记录」只通向导入向导，
 * 不能导入的人不摆，免得走到「下一步」才被服务端拦；能导入的人照旧有。粘进框里当普通文字发不受影响。
 * 真 HomeChat，服务端动作换桩（假数据）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "t0951-paste", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "const r={refresh(){},push(){},replace(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/dashboard';const s=new URLSearchParams();export const useSearchParams=()=>s;");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine)$/, "export default function E(){return null}");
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
    import {能导入Provider} from '@/lib/can-import-client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__画 = (能) => createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><能导入Provider value={能}>
      <HomeChat 会话={null} userName="测试" suggestions={[]} context="" models={[]} 空库={false} 企业版 模式="窄" />
    </能导入Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

for (const 宽 of [1280, 390]) for (const 能 of [true, false]) it(`${宽}：${能 ? "能" : "不能"}导入的人，面板里${能 ? "有" : "没有"}粘聊天切客户那颗，粘的字照样进框`, async () => {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(8000);
  try {
    await page.route("http://t0951.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://t0951.test/customers"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate((x) => (window as unknown as { __画: (x: boolean) => void }).__画(x), 能);
    const 框 = page.locator("textarea").first();
    await 框.waitFor();
    const 左 = page.locator(".cli-bar2-l");
    await 左.locator("button").first().waitFor(); // 工具栏已画出（附件那颗谁都有），再数粘贴那颗
    expect(await 左.locator('button[title^="把一段聊天记录粘进来"]').count()).toBe(能 ? 1 : 0);
    const 字 = "示例客户一，今天电话聊了报价\n对方下周给答复\n帮我记一笔";
    await 框.fill(字);
    expect(await 框.inputValue()).toBe(字);
    if (process.env.T0951_SHOT) await page.screenshot({ path: `${process.env.T0951_SHOT}/T-0951-${宽}-${能 ? "can" : "cannot"}.png` });
  } finally { await page.close(); }
});
