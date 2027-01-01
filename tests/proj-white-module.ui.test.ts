/**
 * T-0906 项目页（列表 / 看板）、新线索页跟上客户页的白色模块：
 *   雾蓝底 + 一张纸（正文本身，12-25 一页一块白壳；12-26 起 .list-wmod 是纸上的一块白模块）；表格没有外框、行线照旧；看板筛选条是和客户页同一套白底细边控件（.list-bar）；
 *   邀请卡同白模块（1px 玻璃细边、16 圆角）、「同意 / 拒绝」是全站常规按钮（32 高）；四种宽度、窄栏、AI 面板开着页面都不横滚
 * 看样子：PROJ_SHOT=<目录> 时每屏存一张
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "proj-white-module", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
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

/** 壳同 AppShell：.shell > .rail + .main.app-content（+ .dock） */
const 壳 = (窄栏: boolean, 面板: boolean) => `<div class="shell has-ai-fab${窄栏 ? " rail-mini" : ""}${面板 ? " shell-dock-open" : ""}"><aside class="rail 桌"></aside><main class="main app-content"><div id="root"></div></main>${面板 ? '<aside class="dock"></aside>' : ""}</div>`;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Projects from '@/app/(app)/projects/ProjectsView';import {themeConfig} from '@/lib/theme';import {看板分列} from '@/lib/project/board';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期';
    const 固定日='2000-01-01T01:00:00.000Z';
    window.__render=(o={})=>{
      const 段=o.新线索||o.挤一列?[['线索','潜客培育']]:[['线索','潜客培育'],['商机','需求确认'],['商机','方案敲定']];
      const 短=!o.长;
      const row=(i)=>({id:'p'+i,name:短?'项目'+i:长+i,customerId:'c'+i,customerName:短?'客户'+i:长+i,ownerId:'u'+(i%2),ownerName:'王'+i,phase:段[i%段.length][0],node:段[i%段.length][1],result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1234567,currency:'CNY',updatedAt:固定日,下一步时间:固定日});
      const 行=o.空?[]:Array.from({length:o.挤一列?40:20},(_,i)=>row(i+1));
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>
      <Projects 行={行} 列={看板分列(行)} 总数={o.空?0:57} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'},{id:'u1',name:'王1',email:'b'}]}
        邀请们={o.邀请?[{id:'i1',projectId:'p1',项目:'编造项目甲',负责人:'王0',邀请人:'王1',角色:'技术支持',createdAt:固定日},{id:'i2',projectId:'p2',项目:长,负责人:'王0',邀请人:'王1',角色:null,createdAt:固定日}]:[]}
        filters={{keyword:'',ownerId:'',pool:'',phase:'',...(o.筛||{})}} 阶段={o.新线索?'线索':undefined} 线索分配开着={!!o.新线索} 能自动分配={!!o.新线索} 企业版 能新建 待交接={null}/>
      </BusinessProvider></App></ConfigProvider>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 空?: boolean; 长?: boolean; 邀请?: boolean; 新线索?: boolean; 挤一列?: boolean; 筛?: Record<string, string>; 窄栏?: boolean; 面板?: boolean };
async function 开(w: number, 看法: "列表" | "看板", o: 参 = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: w < 768 ? 800 : 900 }, ...(w < 768 ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://proj-wmod.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><html><style>body{margin:0}</style>${壳(!!o.窄栏, !!o.面板)}</html>` }));
  await page.goto("http://proj-wmod.test/projects");
  await page.evaluate((v) => localStorage.setItem("projects-view", JSON.stringify(v)), 看法);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: w >= 768 ? ".app-content{padding:22px 26px}" : ".rail{display:none!important}" });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (window as unknown as { __render: (x: object) => void }).__render(x), o);
  await page.locator(看法 === "看板" ? ".pipe-col" : o.空 ? ".empty-state, .ant-table, .page-head" : "tr.ant-table-row, .dl-card").first().waitFor();
  if (process.env.PROJ_SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.PROJ_SHOT}/${w}-${o.新线索 ? "新线索" : 看法}-${Object.keys(o).filter((k) => k !== "新线索").join("_") || "常规"}.png` }); }
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const 样 = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => { const c = getComputedStyle(el); return { 底: c.backgroundColor, 框: c.borderTopWidth, 圆角: c.borderTopLeftRadius, 影: c.boxShadow, 高: Math.round(el.getBoundingClientRect().height) }; });

const 场: [number, "列表" | "看板", 参][] = [];
for (const w of [390, 1024, 1280, 1440]) 场.push([w, "看板", { 邀请: true, 长: true }], [w, "列表", { 邀请: true }], [w, "列表", { 新线索: true }]);
场.push([1440, "看板", { 挤一列: true, 筛: { ownerId: "u0" } }], [1440, "列表", { 空: true }], [1440, "看板", { 空: true }], [1440, "看板", { 窄栏: true }], [1440, "看板", { 面板: true }], [1440, "列表", { 面板: true }], [1440, "列表", { 新线索: true, 空: true }]);
for (const [w, 看法, o] of 场) it(`${w} ${o.新线索 ? "新线索" : 看法} ${Object.keys(o).join("、")}：雾蓝底上一张纸、列表在纸上的白模块里，页面不横滚`, async () => {
  const { page, errors } = await 开(w, 看法, o);
  try {
    expect(await 不横滚(page)).toBe(true);
    expect(await page.locator(".list-wmod").count()).toBe(1);
    const 块 = await 样(page, ".list-wmod");
    // 12-26 起列表、看板也坐在一块白模块上（不直接铺在大底上）；看板的列各自成块，整块不带影
    const 玻璃影 = "rgba(30, 41, 70, 0.07) 0px 0px 0px 0.5px, rgba(30, 41, 70, 0.04) 0px 1px 2px 0px, rgba(30, 41, 70, 0.16) 0px 8px 24px -14px";
    expect([块.框, 块.圆角, 块.底, 块.影]).toEqual(["1px", "16px", "rgba(0, 0, 0, 0)", 看法 === "看板" ? "none" : 玻璃影]);
    // 纸是正文本身：宽屏圆角 16、手机整页就是那张纸；纸底和雾蓝底不是同一个色
    const 纸 = await 样(page, ".shell > .main");
    expect(纸.圆角).toBe(w < 768 ? "0px" : "16px");
    expect(纸.底).toBe(await page.locator(".shell > .main").evaluate((el) => { const i = document.createElement("i"); i.style.backgroundColor = "var(--shell-card-bg)"; el.appendChild(i); const v = getComputedStyle(i).backgroundColor; i.remove(); return v; }));
    expect(纸.底).not.toBe("rgba(0, 0, 0, 0)");
    expect(纸.底).not.toBe((await 样(page, ".shell")).底);
    expect(await page.locator(".page-head").innerText()).toContain(o.新线索 ? "新线索" : "项目");
    // 手机：筛选控件不贴住白块的边
    if (w < 768 && !o.空) expect(await page.locator(".list-bar .ant-input-affix-wrapper").first().evaluate((el) => el.getBoundingClientRect().left - el.closest(".main")!.getBoundingClientRect().left)).toBeGreaterThanOrEqual(8);
    if (看法 === "看板") {
      // 1280、1440 没选筛选时阶段、进程都在外面，不被收进「更多筛选」
      if (w >= 1280 && !o.面板 && !o.筛) expect(await page.locator(".list-bar").getByText(/^全部(阶段|进程)$/).count()).toBe(2);
      // 「→ 还有 N 列」和筛选条同一行，不另占一行
      if (w >= 768) expect(await page.evaluate(() => { const 中 = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return r.top + r.height / 2; }; return Math.abs(中(".pipe-more-right") - 中(".list-bar .ant-input-affix-wrapper")); })).toBeLessThan(3);
      // 看板在模块里面自己横滚，模块不被撑宽
      expect(await page.locator(".list-wmod").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      // 筛选控件全站一套：白底 1px 细边（styles/20-home-final.css，12-25 改版）
      expect((await 样(page, ".list-bar .ant-select")).框).toBe("1px");
    }
    if (看法 === "列表" && !o.空 && w >= 768) {
      expect((await 样(page, ".list-wmod .ant-table")).影).toBe("none");
      expect(await page.locator("tr.ant-table-row td").first().evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe("1px");
    }
    if (o.邀请) {
      const 卡 = await 样(page, ".proj-inbox");
      expect([卡.框, 卡.圆角]).toEqual(["1px", "16px"]); // 邀请卡也是一块白模块（认外层圆角 --r-card）
      for (const 名 of ["同意", "拒绝"]) {
        const 钮 = page.locator(".proj-inbox").getByRole("button", { name: 名, exact: true }).first();
        expect((await 钮.boundingBox())!.height).toBeGreaterThanOrEqual(32);
      }
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
