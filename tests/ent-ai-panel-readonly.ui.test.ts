/**
 * 客户页 AI 面板的只读说明（U218）：有只读话就在输入框下常显一行，切换视图时换成看别人那句；能写的人没有。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 视图只读话 } from "@/lib/enterprise/view-as-words";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ai-ro-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/research\/actions$/, "export const 最近背调=async()=>null,背调价目=async()=>({可用:false,原因:''}),认号码动作=async()=>null,存背调到客户=async()=>({ok:true,id:'x'}),认联系方式=async()=>({email:'',phone:''}),新建客户并存背调=async()=>({ok:true}),找同名客户=async()=>[];");
  stub(/\/(dashboard|channels)\/ai$|^@\/packs\/channels\/ui\/ai$/, "export const draftWakeup=async()=>({ok:true,message:''}),draftInvite=async()=>({ok:true,message:''});");
  stub(/research\/(ResearchRun|ResearchPerson)$/, "export default function Empty(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import AiPanel from '@/app/(app)/customers/[id]/AiPanel';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    window.__render=(话)=>root.render(<App><BusinessProvider value={DEFAULT_BUSINESS}><div style={{maxWidth:360}}>
      <AiPanel customerId='c1' customerName={'某某超长客户名有限公司'.repeat(4)} 档案={null} fingerprint='f' signed={false} hasRecords AI写不了话={话}/>
    </div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(话: string | null, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://airo.test/**", r => r.request().url().endsWith("/api/ai/meter") ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:16px'></div>" }));
  await page.goto("http://airo.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(x => (window as unknown as { __render: (x: string | null) => void }).__render(x), 话);
  await page.locator(".rec-ai").waitFor();
  return { page, errors };
}

it.each([1366, 390])("%ipx：只读账号在输入框下有一行说明，不横向溢出", async (w) => {
  const { page, errors } = await open("管理员只能看，不能改任何数据", w);
  try {
    const 行 = page.locator(".rec-ai .cli-ro");
    expect(await 行.count()).toBe(1);
    expect((await 行.innerText()).trim()).toBe("只读账号能问，不能让 AI 记录或修改");
    const [框, 条] = await Promise.all([page.locator(".rec-composer").boundingBox(), 行.boundingBox()]);
    expect(条!.y).toBeGreaterThanOrEqual(框!.y + 框!.height);
    expect(条!.x + 条!.width).toBeLessThanOrEqual(w);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("切换视图：是看别人那句，不写「只读账号」", async () => {
  const { page, errors } = await open(视图只读话, 390);
  try {
    expect((await page.locator(".rec-ai .cli-ro").innerText()).trim()).toBe(视图只读话);
    expect(await page.locator(".rec-ai").innerText()).not.toContain("只读账号");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("能写的人没有这一行", async () => {
  const { page, errors } = await open(null, 1366);
  try {
    expect(await page.locator(".rec-ai .cli-ro").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
