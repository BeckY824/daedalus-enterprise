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
    import BoardBlockers from '@/packs/board/ui/overview/BoardBlockers';
    function 页(){
      const [换,set]=React.useState(false);
      __挂(()=>set(true));
      return <React.Suspense fallback={null}><慢件 换={换}/><BoardBlockers 开 全部 栏={{待接受:[],处理中:[],已解决:[]}} 已解决共={0} 统计={{未解决:1,已解决:0,按影响:[],按原因:[{id:'r1',名:'原因一',数:1,状态:'启用'}]}} 项目们={[]} 原因们={[{id:'r1',name:'原因一',status:'启用'},...(window.__多?Array.from({length:14},(_,i)=>({id:"m"+i,name:"更多原因"+i,status:"启用"})):[])]} 筛={{}}/></React.Suspense>;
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

it("手机筛选抽屉：选项多到带搜索框的下拉，点一下就开、开着不被抽屉抢走焦点，选了就进地址", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://blk.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>.rbk-filter .rbk-sels{display:none}</style><div id='root'></div>" }));
    await page.goto("http://blk.test/overview");
    await page.evaluate(() => { (window as unknown as { __多: boolean }).__多 = true; });
    await page.addScriptTag({ content: 包 });
    await page.getByRole("button", { name: "筛选" }).click();
    const 抽屉 = page.getByRole("dialog", { name: "筛选" });
    await 抽屉.waitFor();
    await page.waitForTimeout(600); // 等抽屉滑完
    await 抽屉.locator(".rbk-sel").first().click();
    await page.waitForTimeout(600);
    expect(await page.getByRole("option", { name: "更多原因3", exact: true }).isVisible()).toBe(true);
    expect(await page.evaluate(() => !!document.activeElement?.closest(".fp-pop"))).toBe(true);
    await page.getByRole("option", { name: "更多原因3", exact: true }).click();
    const 换 = await page.evaluate(() => (window as unknown as { __换: string[] }).__换);
    expect(new URL(换.at(-1)!, "http://x").searchParams.get("br")).toBe("m3");
  } finally { await page.close(); }
});
