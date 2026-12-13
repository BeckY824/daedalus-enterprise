/**
 * 界面小包 17-1：新线索页「下一步时间」列，表头文字和格里数值（能改的是按钮、不能改的是纯文字）左缘对齐（差 ≤1px）。
 * 页面是真 ProjectsView（同 ent-design-e3-layout 的桩）；时刻按注入时钟的当前时间往后推，不写死日期；1024 / 1280 / 1440 / 390 各量一次。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "design-e3-leads", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "", 好));
  stub(/^\.\.\/actions$/, `const f=${好};export const 编辑项目=f,改项目画像Action=f,勾项目交付=f;`);
  stub(/assign-actions$/, `const f=${好};export const 分配线索=f,自动分配线索=async()=>({ok:true,toUserId:'u1',接手人:'王1',已分:1,配额:null,为什么:'按顺序',还原:{原:'u1',待分配:null,公海:null}}),撤销自动分配=f,批量自动分配=f,分配候选人=async()=>({月:'2026-11',人:[]}),我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});`);
  stub(/blocker-actions$/, `const f=${好};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/customers\/\[id\]\/pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(/project-actions$/, "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});");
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
    import {dayjs} from '@/lib/utils';
    const 墙 = dayjs().add(3,'day').format('YYYY-MM-DD')+' 09:30';
    const row=(i)=>({id:'p'+i,name:'项目'+i,customerId:'c'+i,customerName:'客户'+i,ownerId:'u0',ownerName:'王0',phase:'线索',node:'潜客培育',result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1234,currency:'CNY',updatedAt:dayjs().toISOString(),下一步时间:dayjs().add(3,'day').toISOString(),下一步墙钟:墙,能改下一步:i%2===1});
    const 行=[row(1),row(2),row(3),row(4)];
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>
      <Projects 行={行} 列={[]} 总数={4} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'}]}
        filters={{keyword:'',ownerId:'',pool:'',phase:''}} 阶段="线索" 企业版 存下一步={async()=>({ok:true})} 能新建/>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

for (const w of [1024, 1280, 1440, 390]) {
  it(`新线索页：「下一步时间」表头文字与格内文字左缘对齐，能改 / 不能改两种行都一样（${w} 宽）`, async () => {
    const page = await browser.newPage({ viewport: { width: w, height: 900 }, ...(w < 768 ? { isMobile: true, hasTouch: true } : {}) });
    page.setDefaultTimeout(8000);
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.route("http://ui17.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><html><style>body{margin:0}</style>${壳}</html>` }));
      await page.goto("http://ui17.test/leads");
      await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ content: w >= 768 ? ".app-content{display:block;margin-left:220px;padding:22px 26px}" : ".app-content{display:block}" });
      await page.addScriptTag({ content: 包 });
      await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
      await page.locator("tr.ant-table-row").first().waitFor();
      // 真页：全站样式的 <link> 在 head 最前，antd 的服务端样式在它后面，同权重 antd 的 .ant-btn 内边距压过 .nst-btn；
      // 页内追加的 <style> 默认排在 antd 之后，会让 .nst-btn 误赢，所以把全站样式挪回 head 最前，还原真页的先后
      await page.evaluate(() => { const 全站 = [...document.head.querySelectorAll("style:not([data-rc-order]):not([data-css-hash])")]; 全站.reverse().forEach((e) => document.head.prepend(e)); });
      expect("DIAG " + w + JSON.stringify(await page.evaluate(() => { const b = document.querySelector(".nst-btn")!; const out: string[] = []; [...document.styleSheets].forEach((sh, si) => { try { [...sh.cssRules].forEach((r) => { const cr = r as CSSStyleRule; if (cr.selectorText && cr.style && (cr.style.paddingInline || cr.style.paddingLeft || cr.style.padding) && b.matches(cr.selectorText.replace(/:hover|:active|:focus[-a-z]*/g, ""))) out.push(si + "|" + cr.selectorText.slice(0, 90) + "|" + (cr.style.padding || cr.style.paddingInline || cr.style.paddingLeft)); }); } catch { /* */ } }); return out; }))).toBe("");
      const 差 = await page.evaluate(() => {
        const 文左 = (el: Element) => { // 量第一个有字的文本节点：按钮自己的内边距在盒内，量盒左缘会把偏移漏掉
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n: Node | null;
          while ((n = w.nextNode())) { if ((n.textContent || "").trim()) { const r = document.createRange(); r.selectNodeContents(n); const 盒 = r.getClientRects(); return 盒.length ? 盒[0].left : NaN; } }
          return NaN; };
        const ths = [...document.querySelectorAll("thead th")];
        const i = ths.findIndex((t) => (t.textContent || "").trim() === "下一步时间");
        if (i < 0) return { 缺: true, 差们: [] as number[] };
        const 头 = 文左(ths[i]);
        const 差们 = [...document.querySelectorAll("tbody tr.ant-table-row")].map((tr) => 文左(tr.querySelectorAll("td")[i]) - 头);
        return { 缺: false, 差们 };
      });
      expect(差.缺).toBe(false);
      expect(差.差们.length).toBe(4);
      expect(差.差们.some((d) => Number.isNaN(d))).toBe(false);
      for (const d of 差.差们) expect(Math.abs(d)).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
