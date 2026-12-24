/** 复盘卡点筛选：上一项还没回来就选下一项，两项都留在地址里 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "blocker-pick-twice", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  // replace 之后一直不回来（useTransition 一直 pending），地址参数停在旧的
  stub(/^next\/navigation$/, "import React from 'react';const 不回=new Promise(()=>{});let 挂;export const __挂=(f)=>{挂=f};export const useRouter=()=>({refresh(){},push(){},prefetch(){},replace(u){(window.__换??=[]).push(u);挂?.()}});export const useSearchParams=()=>new URLSearchParams();export const usePathname=()=>'/overview';export const 慢=不回;");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/projects\/BlockerPanel$/, "export const BlockerList=()=>null,BlockerTable=()=>null;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {__挂,慢} from 'next/navigation';
    import BoardBlockers from '@/app/(app)/overview/BoardBlockers';
    function 页(){
      const [换,set]=React.useState(false);
      __挂(()=>set(true));
      return <React.Suspense fallback={null}><慢件 换={换}/><BoardBlockers 开 全部 栏={{待接受:[],处理中:[],已解决:[]}} 已解决共={0} 统计={{未解决:1,已解决:0,按影响:[],按原因:[{id:'r1',名:'原因一',数:1,状态:'启用'}]}} 项目们={[]} 原因们={[{id:'r1',name:'原因一',status:'启用'}]} 筛={{}}/></React.Suspense>;
    }
    function 慢件({换}){ if(换) React.use(慢); return null }
    createRoot(document.getElementById('root')).render(<页/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("先点原因，没回来又点「我认领的」：第二次的地址里两项都在", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  try {
    await page.route("http://blk.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://blk.test/overview");
    await page.addScriptTag({ content: 包 });
    await page.getByRole("button", { name: /原因一/ }).click();
    await page.locator('.rbk[aria-busy="true"]').waitFor();
    await page.getByText("我认领的").click();
    const 换 = await page.evaluate(() => (window as unknown as { __换: string[] }).__换);
    const q = new URL(换.at(-1)!, "http://x").searchParams;
    expect([q.get("br"), q.get("bm")]).toEqual(["r1", "1"]);
  } finally { await page.close(); }
});
