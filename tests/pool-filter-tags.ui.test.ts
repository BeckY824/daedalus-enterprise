/**
 * 公海页筛选标签的真渲染（12-16 同类显示补齐）：
 *   名单标 / 批标 / 进行中标都在筛选行（.pool-fl）、不在标题旁；文案「只看：」「不含：」开头；池子总数仍在标题旁；
 *   每枚小叉只清自己的参数、别的筛选不丢；各宽度不横滚、小叉在屏内点得到、不被别的元素盖住；回收站态、只读角色也正常。
 * 公海页同一时刻最多 2 枚（进行中标在有渠道 / 批 / 创建时间名单时不出，PoolView 里写死），所以「挂满」= 名单标 + 批标。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "pool-filter-tags", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 好 = "async()=>({ok:true,updated:0})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(u){(window.__去||=[]).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/pool-claim-actions$|customers\/pool-actions$/, `const f=${好};export const 领取=f,分配公海=f,撤销公海=f;`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 领取项目=${好};`));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/actions$|\/pool-mark-actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,0]));
    const 现在=new Date(0).toISOString();
    const 本线={id:'c:1',种:'客户',customerId:'1',projectId:null,客户名:'本线客户甲',项目名:'本线项目甲',进程:'商机-方案',属性:'商机池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false};
    window.__画=(o)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
        <Pool 行={[本线]} 总数={1} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:7,线索池:1,商机池:1,订单池:0,客户池:0}} 截断={false} 库里有
          filters={{keyword:'',attr:'',quick:'',sort:'',channelId:'',projChannel:'',phase:'',createdFrom:'',createdTo:'',batch:'',open:'',onlyNew:'',ss:'',...(o.筛||{})}}
          渠道筛选项={[{value:'ch1',label:'渠道甲'}]} 能分配={!o.只读} 能标无效={false} 能恢复={!!o.能恢复} 只读={!!o.只读}
          本线数={1} 别线数={0} users={[{id:'u1',name:'同事甲',email:'a'}]} 持有={null}/>
      </main></div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 筛?: Record<string, string>; 只读?: boolean; 能恢复?: boolean };
async function 开(w: number, o: 参): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const 查 = new URLSearchParams(Object.entries(o.筛 ?? {}).filter(([, v]) => v)).toString();
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto(`http://route.test/pool${查 ? `?${查}` : ""}`);
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (window as unknown as { __画: (x: object) => void }).__画(x), o);
  return { page, errors };
}
const 去们 = (page: Page) => page.evaluate(() => (window as unknown as { __去: string[] }).__去 ?? []);

const 多: Record<string, string> = { projChannel: "ch1", phase: "商机", batch: "-xbm-incr-1", keyword: "某词" };

it("公海页：名单标、批标在筛选行不在标题旁，「只看：」「不含：」开头；池子总数仍在标题旁；小叉各清各的", async () => {
  const { page, errors } = await 开(1280, { 筛: 多 });
  try {
    await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
    expect(await page.locator(".page-head-t .batch-filter-tag, .page-head-t .ant-tag").count()).toBe(0);
    expect(await page.locator(".page-head-t .pool-head-n").innerText()).toContain("7");
    const 字们 = await page.locator(".pool-fl .batch-filter-tag").allInnerTexts();
    expect(字们).toHaveLength(2);
    for (const t of 字们) expect(t).toMatch(/^(只看|不含)：/);
    expect(字们.some((t) => t.startsWith("只看：渠道名单"))).toBe(true);
    expect(字们.some((t) => t.startsWith("不含：导入批次"))).toBe(true);
    expect(await page.locator(".batch-filter-tag").count()).toBe(2);
    const 高 = await page.locator(".batch-filter-tag").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(高).size).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("公海页：清批标只清 batch、清名单标只清 projChannel / phase，搜索词和另一枚都不丢（各开一页，页面状态不串）", async () => {
  for (const [名, 清, 留] of [["清掉导入批次筛选", ["batch"], ["projChannel", "keyword"]], ["清掉渠道名单筛选", ["projChannel", "phase"], ["batch", "keyword"]]] as const) {
    const { page, errors } = await 开(1280, { 筛: 多 });
    try {
      await page.locator(`[aria-label="${名}"]`).click();
      const 去 = await 去们(page);
      expect(去, 名).toHaveLength(1);
      const u = new URL(去[0], "http://route.test");
      for (const k of 清) expect(u.searchParams.get(k) ?? "", 名 + k).toBe("");
      for (const k of 留) expect(u.searchParams.get(k), 名 + k).toBe(多[k]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("公海页：进行中标在筛选行、「只看：」开头，小叉只清 ss / open，别的筛选不丢", async () => {
  const { page, errors } = await 开(1280, { 筛: { open: "1", ss: "1", keyword: "某词", attr: "商机池" } });
  try {
    await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
    expect(await page.locator(".page-head-t .ant-tag").count()).toBe(0);
    expect(await page.locator(".pool-fl .batch-filter-tag").innerText()).toMatch(/^只看：公海里进行中的项目/);
    await page.locator('[aria-label="清掉进行中项目筛选"]').click();
    const u = new URL((await 去们(page))[0], "http://route.test");
    expect(u.searchParams.get("open") ?? "").toBe("");
    expect(u.searchParams.get("ss") ?? "").toBe("");
    expect(u.searchParams.get("keyword")).toBe("某词");
    expect(u.searchParams.get("attr")).toBe("商机池");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [390, 768, 1024, 1199, 1200, 1280, 1440]) {
  it(`公海页挂满标签（${w} 宽）：不横滚，小叉在屏内、点得到、不被盖住`, async () => {
    const { page, errors } = await 开(w, { 筛: { projChannel: "ch1", phase: "商机", batch: "-xbm-incr-20261119-pool" } });
    try {
      await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      for (const el of await page.locator(".batch-filter-tag .anticon-close").all()) {
        const r = await el.evaluate((n) => { const b = n.getBoundingClientRect(); const 中 = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { 右: b.right, 宽: b.width, 左: b.left, 盖: !!中 && !n.contains(中) && !中.contains(n) }; });
        expect(r.宽).toBeGreaterThan(0);
        expect(r.左).toBeGreaterThanOrEqual(0);
        expect(r.右).toBeLessThanOrEqual(w);
        expect(r.盖).toBe(false);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("回收站态 + 批标：标签仍在筛选行，标题旁只有「无效客户」数；能点叉", async () => {
  const { page, errors } = await 开(1280, { 筛: { quick: "无效客户", batch: "xbm-incr-1" }, 能恢复: true });
  try {
    await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
    expect(await page.locator(".page-head-t .ant-tag").count()).toBe(0);
    expect(await page.locator(".page-head-t .pool-head-n").innerText()).toContain("位无效客户");
    expect(await page.locator(".pool-fl .batch-filter-tag").innerText()).toMatch(/^只看：导入批次/);
    await page.locator('[aria-label="清掉导入批次筛选"]').click();
    const u = new URL((await 去们(page))[0], "http://route.test");
    expect(u.searchParams.get("batch") ?? "").toBe("");
    expect(u.searchParams.get("quick")).toBe("无效客户");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只读角色（没有领取权限）：标签照样在筛选行、小叉能点", async () => {
  const { page, errors } = await 开(1024, { 筛: { projChannel: "ch1", batch: "-xbm-incr-1" }, 只读: true });
  try {
    await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
    expect(await page.locator(".page-head-t .ant-tag").count()).toBe(0);
    expect(await page.locator(".pool-fl .batch-filter-tag").count()).toBe(2);
    await page.locator('[aria-label="清掉渠道名单筛选"]').click();
    expect((await 去们(page)).length).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
