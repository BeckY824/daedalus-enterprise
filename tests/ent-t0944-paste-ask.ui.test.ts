/**
 * T-0944：不能导入的人往首页 X³ 框里粘一段名单，不出「要切成客户吗」，字照样进框、能当普通文字发；能导入的人照旧出。
 * 真 HomeChat，服务端动作换桩（假数据）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "t0944-paste", setup(b) {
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
      <HomeChat 会话={null} userName="测试" suggestions={[]} context="" models={[]} 空库={false} 企业版 渠道名们={['展会']} />
    </能导入Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 名单 = Array.from({ length: 6 }, (_, i) => `示例客户${i + 1}，联系人测试${i + 1}，想了解报价和交期`).join("\n");
for (const 能 of [true, false]) it(`${能 ? "能" : "不能"}导入的人粘名单：${能 ? "出" : "不出"}「要切成客户吗」，字都在框里`, async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(8000);
  try {
    await page.route("http://t0944.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://t0944.test/dashboard"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate((x) => (window as unknown as { __画: (x: boolean) => void }).__画(x), 能);
    const 框 = page.locator("textarea").first();
    await 框.waitFor();
    // 合成一次粘贴：先发 paste 事件（页面据此认是不是名单），没被拦就照浏览器那样把字放进框里
    const 拦了 = await 框.evaluate((el, 字) => {
      const d = new DataTransfer(); d.setData("text/plain", 字);
      return !el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, 名单);
    expect(拦了).toBe(false);
    await 框.fill(名单);
    expect(await 框.inputValue()).toBe(名单);
    if (能) await page.getByText("要切成").waitFor(); else expect(await page.getByText("要切成").count()).toBe(0);
  } finally { await page.close(); }
});
