/**
 * T-0491 全局搜索「看全部」：人已在项目页（看板视图）时点，是同路由只换查询参数、不重挂，vw=list 也要生效（只临时，不改存的看法）。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-board-no-skeleton-flash", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  // router.push 回一个等测试放行的 promise：startTransition 一直挂着 = 「等筛选回包」；放行时把新一屏画上去
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){(window.__去||=[]).push(u);return new Promise(r=>{window.__放=(新)=>{window.__画(新);r()}})},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "", "async()=>({ok:true})"));
  stub(/project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const 好=async()=>({ok:true});export const 编辑项目=好,改项目画像Action=好,勾项目交付=好,补填项目底价=好;export const 项目沟通须知=async()=>({ok:false});");
  stub(/assign-actions$/, "export const 分配线索=async()=>({ok:true}),自动分配线索=async()=>({ok:true}),撤销自动分配=async()=>({ok:true}),批量自动分配=async()=>({ok:true,结果:[]}),分配候选人=async()=>[],我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});");
  stub(/blocker-actions$/, "const 好=async()=>({ok:true});export const 发布卡点Action=好,认领卡点Action=好,完成卡点Action=好,卡点登记料Action=好,删卡点Action=好,存卡点默认Action=好,存卡点角色开关Action=好,新增原因Action=好,改原因名Action=好,改原因状态Action=好,删原因Action=好,合并原因Action=好;");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>null;");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),再看项目页一列=async()=>({ok:true,行:[],总:0}),项目标签筛选项=async()=>[];");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Projects from '@/app/(app)/projects/ProjectsView';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const row=(id,node)=>({id,name:'项目'+id,customerId:'c'+id,customerName:'客户'+id,ownerId:'u0',ownerName:'王0',phase:'线索',node,result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1000,currency:'CNY',updatedAt:new Date(0).toISOString()});
    const 列=(ids)=>[
      {列:'潜客培育',名:'潜客培育',色:'线索',阶段:'线索',空态:'还没有',数:ids.length,合计:[],行:ids.map((i)=>row(i,'潜客培育'))},
      {列:'线索验证',名:'线索验证',色:'线索',阶段:'线索',空态:'还没有在线索验证的项目',数:0,合计:[],行:[]},
    ];
    window.__画=(o={})=>{const root=(window.__root||=createRoot(document.getElementById('root')));
      const ids=o.ids??['p1','p2','p3'];
      root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <Projects 行={[]} 列={列(ids)} 每列={{}} 总数={ids.length} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'}]} filters={{keyword:o.keyword??'',ownerId:'',pool:'',phase:''}} 企业版 客户页={false}/>
      </BusinessProvider></App>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/projects");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: "try{localStorage.setItem('projects-view',JSON.stringify('看板'))}catch{}" });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __画: (o: unknown) => void }).__画({}));
  await page.locator(".pipe-card").first().waitFor();
  return { page, errors };
}

it("同路由从看板换到带 vw=list&keyword 的地址：不重挂也显示列表视图，存的看法不变", async () => {
  const { page, errors } = await 打开();
  try {
    expect(await page.locator(".pipe").count()).toBe(1);
    await page.evaluate(() => { history.pushState(null, "", "/projects?keyword=%E9%A1%B9%E7%9B%AE&vw=list"); (window as unknown as { __画: (o: unknown) => void }).__画({ keyword: "项目" }); });
    await expect.poll(() => page.locator(".pipe").count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("projects-view"))).toBe(JSON.stringify("看板"));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
