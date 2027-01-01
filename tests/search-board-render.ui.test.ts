/**
 * 项目看板搜索的真渲染（12-16 审后修）：
 *   带词只剩命中列；0 结果的空状态、「去掉其他筛选再搜」去的地址；0 → 有结果后「还有 N 列」对、横滚记位的监听重新挂上；
 *   客户页看板词对得上客户但没有项目时写「没有对得上的项目」；首页卡「只看：」标签在 390 / 768 / 1024 / 1280 / 1440 不横滚、小叉不被裁。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "search-board-render", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){(window.__去||=[]).push(u)},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "", 好));
  stub(/project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${好};export const 编辑项目=f,改项目画像Action=f,勾项目交付=f,补填项目底价=f;`);
  stub(/assign-actions$/, `const f=${好};export const 分配线索=f,自动分配线索=f,撤销自动分配=f,批量自动分配=f,分配候选人=async()=>({月:'2026-11',人:[]}),我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});`);
  stub(/blocker-actions$/, `const f=${好};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>null;");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),再看项目页一列=async()=>({ok:true,行:[],总:0}),项目标签筛选项=async()=>[];");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 壳 = "<div class='has-ai-fab'><main class='app-content'><div id='root'></div></main></div>";
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Projects from '@/app/(app)/projects/ProjectsView';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const row=(id,node)=>({id,name:'项目'+id,customerId:'c'+id,customerName:'客户'+id,ownerId:'u0',ownerName:'王0',phase:'线索',node,result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1000,currency:'CNY',updatedAt:new Date(0).toISOString()});
    /* 数 = 每列的项目总数；N 列、第 k 列有 数[k] 个 */
    const 列们=(数)=>数.map((n,k)=>({列:'节点'+k,名:'节点'+k,色:'线索',阶段:'线索',空态:'还没有',数:n,合计:[],行:Array.from({length:n},(_,i)=>row('p'+k+'_'+i,'节点'+k))}));
    const root=createRoot(document.getElementById('root'));
    window.__画=(o={})=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>
      <Projects 行={[]} 列={列们(o.数||[0,0,0])} 每列={{}} 总数={(o.数||[]).reduce((a,b)=>a+b,0)} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'}]}
        filters={{keyword:'',ownerId:'',pool:'',phase:'',...(o.筛||{})}} 企业版 客户页={!!o.客户页}/>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 数?: number[]; 筛?: Record<string, string>; 客户页?: boolean };
async function 开(w: number, o: 参, 查询 = ""): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://sb.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><html><style>body{margin:0}</style>${壳}</html>` }));
  await page.goto(`http://sb.test/projects${查询}`);
  await page.evaluate(() => { try { localStorage.setItem("projects-view", JSON.stringify("看板")); } catch { /* 默认 */ } });
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: w >= 768 ? ".app-content{display:block;margin-left:0;padding:22px 26px}" : ".app-content{display:block}" });
  await page.addScriptTag({ content: 包 });
  await 画(page, o);
  return { page, errors };
}
const 画 = (page: Page, o: 参) => page.evaluate((x) => (window as unknown as { __画: (x: object) => void }).__画(x), o);

it("带搜索词：只剩命中的列、写「搜到 N 个项目」；没搜词一列不少", async () => {
  const 无词 = await 开(1280, { 数: [0, 0, 2, 0, 0, 0, 0, 0] });
  try {
    await 无词.page.locator(".pipe").waitFor();
    expect(await 无词.page.locator(".pipe-col").count()).toBe(8);
    expect(await 无词.page.locator(".pipe-found").count()).toBe(0);
    expect(无词.errors).toEqual([]);
  } finally { await 无词.page.close(); }
  const { page, errors } = await 开(1280, { 数: [0, 0, 2, 0, 0, 0, 0, 0], 筛: { keyword: "项目" } });
  try {
    await page.locator(".pipe").waitFor();
    expect(await page.locator(".pipe-col").count()).toBe(1);
    expect(await page.locator(".pipe-col").getAttribute("aria-label")).toMatch(/节点2/);
    expect(await page.locator(".pipe-found").innerText()).toBe("搜到 2 个项目");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("0 个结果：空状态、没有看板框；点「去掉其他筛选再搜」去的地址只留搜索词", async () => {
  const { page, errors } = await 开(1280, { 数: [0, 0, 0], 筛: { keyword: "没有的词", ownerId: "u0" } }, "?keyword=没有的词&ownerId=u0");
  try {
    await page.locator("[data-testid=pipe-search-none]").waitFor();
    expect(await page.locator(".pipe").count()).toBe(0);
    expect(await page.locator("[data-testid=pipe-search-none]").innerText()).toContain("没有搜到「没有的词」");
    expect(await page.locator("[data-testid=pipe-search-none]").innerText()).toContain("当前还带着别的筛选");
    await page.getByRole("button", { name: "去掉其他筛选再搜" }).click();
    const 去 = await page.evaluate(() => (window as unknown as { __去: string[] }).__去);
    expect(去).toHaveLength(1);
    const u = new URL(去[0], "http://sb.test");
    expect(u.pathname).toBe("/projects");
    expect(u.searchParams.get("keyword")).toBe("没有的词");
    expect(u.searchParams.get("ownerId") ?? "").toBe("");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("0 个结果 → 又有结果：「还有 N 列」对，横滚记位的监听重新挂上（记得住横向位置）", async () => {
  const { page, errors } = await 开(900, { 数: [0, 0, 0, 0, 0, 0, 0, 0], 筛: { keyword: "没有的词" } });
  try {
    await page.locator("[data-testid=pipe-search-none]").waitFor();
    expect(await page.locator(".pipe").count()).toBe(0);
    await 画(page, { 数: [1, 1, 1, 1, 1, 1, 1, 1], 筛: { keyword: "项目" } });
    await page.locator(".pipe").waitFor();
    const 钮字 = () => page.locator(".pipe-more-right").innerText();
    await expect.poll(async () => (await page.locator(".pipe-more-right").count()) > 0).toBe(true);
    const 实际 = await page.locator(".pipe").evaluate((el) => { const 右 = el.getBoundingClientRect().right; return Array.from(el.children).filter((c) => c.getBoundingClientRect().right > 右 + 1).length; });
    expect(实际).toBeGreaterThan(0);
    expect(await 钮字()).toContain(`还有 ${实际} 列`);
    await page.locator(".pipe").evaluate((el) => { el.scrollLeft = 260; });
    await expect.poll(() => page.evaluate(() => {
      const 存 = (s: Storage) => Object.keys(s).filter((k) => k.includes("/projects")).map((k) => { try { return JSON.parse(s.getItem(k) ?? "null")?.x ?? 0; } catch { return 0; } });
      return Math.max(0, ...存(sessionStorage), ...存(localStorage));
    }), { timeout: 3000 }).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户页看板：词对得上客户但名下没有项目写「没有对得上的项目」；带着别的筛选再提醒一句（不放按钮）", async () => {
  const 带 = await 开(1280, { 数: [0, 0, 0], 客户页: true }, "?keyword=某词&level=A");
  try {
    await 带.page.locator("[data-testid=pipe-search-none]").waitFor();
    const 字 = await 带.page.locator("[data-testid=pipe-search-none]").innerText();
    expect(字).toContain("没有对得上的项目");
    expect(字).toContain("当前还带着别的筛选");
    expect(await 带.page.getByRole("button", { name: "去掉其他筛选再搜" }).count()).toBe(0);
    expect(带.errors).toEqual([]);
  } finally { await 带.page.close(); }
  const 单 = await 开(1280, { 数: [0, 0, 0], 客户页: true }, "?keyword=某词");
  try {
    await 单.page.locator("[data-testid=pipe-search-none]").waitFor();
    const 字 = await 单.page.locator("[data-testid=pipe-search-none]").innerText();
    expect(字).toContain("没有对得上的项目");
    expect(字).not.toContain("当前还带着别的筛选");
    expect(单.errors).toEqual([]);
  } finally { await 单.page.close(); }
});

it("客户页看板：带搜索词也只画有结果的列并写搜到几个，没搜词一列不少", async () => {
  const 搜 = await 开(1280, { 数: [0, 2, 0], 客户页: true }, "?keyword=某词");
  try {
    await 搜.page.locator(".pipe-card").first().waitFor();
    expect(await 搜.page.locator(".pipe-col").count()).toBe(1);
    expect(await 搜.page.locator(".pipe-found").innerText()).toContain("搜到 2 个项目");
    expect(搜.errors).toEqual([]);
  } finally { await 搜.page.close(); }
  const 全 = await 开(1280, { 数: [0, 2, 0], 客户页: true }, "");
  try {
    await 全.page.locator(".pipe-card").first().waitFor();
    expect(await 全.page.locator(".pipe-col").count()).toBe(3);
    expect(await 全.page.locator(".pipe-found").count()).toBe(0);
  } finally { await 全.page.close(); }
});

for (const w of [390, 768, 1024, 1280, 1440]) {
  it(`筛选行带「只看：」标签（${w} 宽）：页面不横滚，标签小叉整个在屏内`, async () => {
    const { page, errors } = await 开(w, { 数: [1, 0, 0], 筛: { f: "month-new" } });
    try {
      await page.locator(".proj-card-filter").waitFor();
      expect(await page.locator(".proj-card-filter").innerText()).toContain("只看：");
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      const 叉 = await page.locator(".proj-card-filter .anticon-close").evaluate((el) => { const r = el.getBoundingClientRect(); const t = el.closest(".proj-card-filter")!.getBoundingClientRect(); return { 右: r.right, 宽: r.width, 标右: t.right }; });
      expect(叉.宽).toBeGreaterThan(0);
      expect(叉.右).toBeLessThanOrEqual(叉.标右 + 0.5);
      expect(叉.右).toBeLessThanOrEqual(w);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

/* ---- 12-16 同类显示补齐：批标 / 待补筛标 / 渠道们标 / 口径们标也进筛选行，不挂标题旁 ---- */
const 多标: Record<string, string> = { batch: "-xbm-incr-1", histTodo: "1", channelIds: "a,b", open: "1", onlyNew: "1" };

it("项目页：批标、待补筛、渠道们、口径们都在筛选行（不在标题旁），文案都是「只看：」「不含：」开头，小叉各清各的参数", async () => {
  const { page, errors } = await 开(1280, { 数: [1, 0, 0], 筛: 多标 }, "?batch=-xbm-incr-1&histTodo=1&channelIds=a,b&open=1&onlyNew=1");
  try {
    await page.locator(".batch-filter-tag").first().waitFor();
    expect(await page.locator(".page-head-t .batch-filter-tag, .page-head-t .proj-card-filter").count()).toBe(0);
    const 字们 = await page.locator(".batch-filter-tag").allInnerTexts();
    expect(字们).toHaveLength(5);
    for (const t of 字们) expect(t).toMatch(/^(只看|不含)：/);
    expect(字们.some((t) => t.startsWith("不含：导入批次"))).toBe(true);
    expect(字们.some((t) => t.startsWith("不含：补建项目"))).toBe(true);
    const 高 = await page.locator(".batch-filter-tag").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(高).size).toBe(1);
    const 清 = [["清掉导入批次筛选", "batch"], ["清掉渠道筛选", "channelIds"], ["去掉「只看没结局的」", "open"], ["去掉「不含补建项目」", "onlyNew"]] as const;
    for (const [名, 参] of 清) {
      await page.evaluate(() => { (window as unknown as { __去: string[] }).__去 = []; });
      await page.locator(`[aria-label="${名}"]`).click();
      const 去 = await page.evaluate(() => (window as unknown as { __去: string[] }).__去);
      expect(去, 名).toHaveLength(1);
      const u = new URL(去[0], "http://sb.test");
      expect(u.searchParams.get(参) ?? "", 名).toBe("");
      expect(u.searchParams.get("histTodo") ?? "", 名).toBe("1");
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [390, 768, 1024, 1199, 1200, 1280, 1440]) {
  it(`项目页挂 3 枚标签（${w} 宽）：不横滚，小叉点得到`, async () => {
    const { page, errors } = await 开(w, { 数: [1, 0, 0], 筛: { batch: "-xbm-incr-20261119-pool", histTodo: "1", open: "1" } });
    try {
      await page.locator(".batch-filter-tag").first().waitFor();
      expect(await page.locator(".batch-filter-tag").count()).toBe(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      for (const el of await page.locator(".batch-filter-tag .anticon-close").all()) {
        const r = await el.evaluate((n) => { const b = n.getBoundingClientRect(); return { 右: b.right, 宽: b.width }; });
        expect(r.宽).toBeGreaterThan(0);
        expect(r.右).toBeLessThanOrEqual(w);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
