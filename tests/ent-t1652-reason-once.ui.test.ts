/** T-1652 交接条上的转让原因：接手人、发起人两侧都只出现一次，没有客户名单的那条也显示 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-t1652", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default function d(f){const C=React.lazy(f);return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>}");
  stub(/handover-pick-actions$/, "export const 取改接手人候选=async()=>({ok:true,可选:null,话:null})");
  stub(/handover-actions$/, "const a=async()=>({ok:true,客户:0});export const 确认交接=a,撤回交接=a,拒收交接=a,改接手人=a;");
  stub(/handover-review-actions$/, "const a=async()=>({ok:true});export const 审核通过交接=a,审核驳回交接=a;");
  stub(/handover-gone-actions$/, "export const 最近移交结局=async()=>null");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 行 = (id: string, o: Record<string, unknown> = {}) => ({
  id, kind: "转让", 从: "甲", 给: "乙", 发起人: "甲", 自己的: true, way: null, reason: "区域调整",
  个数: {}, 确认说明: "", 客户: ["编的客户"], 客户总数: 1, createdAt: new Date(1_700_020_000_000).toISOString(),
  我能确认: true, 我能撤回: false, 我能改接手人: false, 接手人id: "u1", 状态: "待确认", ...o,
});

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    window.__画=(等我,我发)=>createRoot(document.getElementById('root')).render(<App><HandoverPending 等我确认={等我} 我发起的={我发} 候选={[]} 我="u1"/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(等我: unknown[], 我发: unknown[]) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://why.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://why.test/customers");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([x, y]) => (window as unknown as { __画: (x: unknown, y: unknown) => void }).__画(x, y), [等我, 我发] as const);
  await page.getByTestId("cu-handover-toggle").click();
  const 次数 = async (id: string) => (await page.getByTestId(`cu-ho-row-${id}`).innerText()).split("区域调整").length - 1;
  return { page, errors, 次数 };
}

it.each([["接手人", true], ["发起人看自己那条", false]])("%s：展开客户名单后原因只出现一次；没有名单的那条也显示", async (_名, 接手) => {
  const 两条 = [行("有名单"), 行("无名单", { 客户: [] })];
  const { page, errors, 次数 } = await 开(接手 ? 两条 : [], 接手 ? [] : 两条);
  try {
    await page.getByTestId("cu-ho-names-有名单").click();
    await page.getByTestId("cu-ho-namelist-有名单").waitFor();
    expect(await 次数("有名单")).toBe(1);
    expect(await page.getByTestId("cu-ho-names-无名单").count()).toBe(0);
    expect(await 次数("无名单")).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
