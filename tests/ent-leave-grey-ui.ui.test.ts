/**
 * T-0384 第二轮复审补用例（界面）：
 *   - 离职交接条「改接手人」下拉：暂停的人灰着写原因、点不动（1280 / 390）
 *   - 分配框 AssignLead（新线索）：暂停同事只灰露同线的（内贸项目：内贸暂停的灰着露；外贸的、没设线的暂停同事不露）
 *   - 转让框 TransferBox / TransferDialog：选了方向，同方向暂停同事灰着露、别的方向不露（候选表 / 灰显表形状同服务端真实返回，
 *     服务端那一份在 tests/ent-leave-direction-grey.test.ts 用真库钉死）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const plugin: Plugin = { name: "leave-grey", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/handover-actions$/, `
    const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return{ok:true,message:'好了'}};
    export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  stub(/project-verify-actions$|projects\/actions$/, "export const 撤回验证Action=async()=>({ok:true});");
  stub(/assign-actions$/, `
    const 记=(n,回)=>async(...a)=>{(window.__调||=[]).push([n,...a]);return 回};
    export const 分配线索=记('分配线索',{ok:true}),批量自动分配=记('批量自动分配',{ok:true,结果:[]}),我分出去的线索=async()=>[];
    export const 分配候选人=async()=>[
      {userId:'jia',name:'甲',line:'内贸',配额:null,已分:0,加额:0,暂停话:'已被管理员暂停接收'},
      {userId:'yi',name:'乙',line:'内贸',配额:null,已分:0,加额:0},
      {userId:'wai',name:'外',line:'外贸',配额:null,已分:0,加额:0,暂停话:'已被管理员暂停接收'},
      {userId:'wu',name:'无线',line:null,配额:null,已分:0,加额:0,暂停话:'已被管理员暂停接收'}];
    export const 项目分配线=async()=>({线:'内贸',可选:['yi'],市场转客户:false,原是市场成员:false,在公海:false});
    export const 分配带走的项目=async()=>({项目数:0,项目:[]});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import {AssignLeadModal} from '@/components/leads/AssignLead';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    import {成员选项,带暂停} from '@/lib/utils';
    const root=createRoot(document.getElementById('root'));
    const 外=(n)=>(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>{n}</BusinessProvider></App></ConfigProvider>);
    const 行={id:'h1',kind:'离职',要理由:false,从:'离职某',给:'接手某',发起人:'上级',自己的:false,way:'客户',reason:null,个数:{},确认说明:'确认后转给你',客户:['客户1'],客户总数:1,离职说:'1 位客户',createdAt:new Date(0).toISOString(),我能确认:false,我能撤回:false,我能改接手人:true,接手人id:'yi',状态:'待确认'};
    const 候选=[{id:'yi',name:'乙'},{id:'jia',name:'甲'},{id:'bing',name:'丙'}];
    window.__改接手人=()=>root.render(外(<HandoverPending 等我确认={[]} 我发起的={[行]} 候选={候选} 暂停话们={{jia:'已被管理员暂停接收'}} 我='me'/>));
    window.__分配=()=>root.render(外(<AssignLeadModal lead={{id:'p1',name:'某项目',ownerId:'m1',项目:true}} 关={()=>{}}/>));
    // 候选表 = 服务端校验表（不含暂停的人）；暂停候选表 = 灰显表。形状同 tests/ent-leave-direction-grey.test.ts 里真库返回的
    const 候选表={内贸:['yi'],外贸:[]}, 暂停候选表={内贸:['jia'],外贸:['wai']};
    const 话={jia:'已被管理员暂停接收',wai:'已被管理员暂停接收',gm:'已被管理员暂停接收'};
    const 全=成员选项(带暂停([{id:'yi',name:'乙',email:''},{id:'jia',name:'甲',email:''},{id:'wai',name:'外',email:''},{id:'gm',name:'总管',email:''}],话));
    const 自动={做:async()=>({ok:false,error:'x'}),取预览:async()=>({项目数:0,项目:[]}),可指定:['yi'],暂停可指定:['jia','wai']};
    window.__box=()=>root.render(外(<TransferBox open 客户名="某客户" 候选={全} 定向={{候选表,暂停候选表,默认方向:{线:'内贸',来源:'区域'}}} 要申请={false} 作废天数={7} 原因选项={[]}
      取预览={async()=>({项目数:0,项目:[]})} 做={async()=>({ok:true})} onClose={()=>{}} 自动={自动}/>));
    window.__dlg=()=>root.render(外(<TransferDialog open onClose={()=>{}} 题='把 1 位客户转给' 人们={全} 原因选项={[]} 做={async()=>({ok:true})}
      自动={{预看:async()=>({可:1,不可:[],可指定:['yi'],暂停可指定:['jia','wai'],定向:{候选表,暂停候选表,默认线:'内贸'}}),做:async()=>({ok:false,error:'x'})}}/>));
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(入口: string, width = 1280): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://grey.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://grey.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((e) => (Reflect.get(window, e) as () => void)(), 入口);
  return { page, errors };
}
const 项们 = (page: Page) => page.locator(".ant-select-dropdown:visible .ant-select-item-option").evaluateAll((os) => os.map((o) => ({ 字: (o.textContent ?? "").trim(), 禁: o.classList.contains("ant-select-item-option-disabled") })));
const 等项 = async (page: Page, 开下拉: () => Promise<void>) => {
  // 点一次就等它出来，等不到才再点：下拉动画慢时立刻再点会把刚开的又关上，读到空（12-15 CI 红过）
  const 有项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option").first();
  for (let i = 0; i < 4; i++) {
    await 开下拉();
    if (!(await 有项.waitFor({ timeout: 2500 }).then(() => true, () => false))) continue;
    const 前 = await 项们(page); // 连读两次一样才算稳
    await page.waitForTimeout(150);
    const 后 = await 项们(page);
    if (后.length && JSON.stringify(前) === JSON.stringify(后)) return 后;
  }
  return 项们(page);
};

it("离职交接条 改接手人：暂停的人灰着写原因、点不动（1280 / 390）", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await 开("__改接手人", w);
    try {
      await page.getByTestId("cu-handover-toggle").click();
      await page.getByText("改接手人", { exact: true }).first().click();
      const 弹 = page.locator(".ant-modal:visible");
      await 弹.waitFor();
      const 项 = await 等项(page, () => 弹.locator(".ant-select").click());
      expect(项).toEqual([{ 字: "甲（已被管理员暂停接收）", 禁: true }, { 字: "丙", 禁: false }]);
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option-disabled").evaluate((e) => (e as HTMLElement).click());
      expect(await page.locator(".ant-modal:visible .ant-select-selection-item").count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("分配框 AssignLead（内贸新线索）：同线暂停的甲灰着露；外贸的暂停同事、没设线的暂停同事不露", async () => {
  const { page, errors } = await 开("__分配");
  try {
    const 弹 = page.locator(".ant-modal:visible");
    await 弹.locator('[data-testid="assign-line-readonly"]', { hasText: "内贸" }).waitFor();
    const 项 = await 等项(page, () => 弹.locator(".ant-select").first().click());
    const 字 = 项.map((x) => x.字.replace(/\s/g, ""));
    expect(字.some((t) => t.startsWith("甲（内贸）（已被管理员暂停接收）"))).toBe(true);
    expect(项.find((x) => x.字.startsWith("甲"))!.禁).toBe(true);
    expect(项.find((x) => x.字.startsWith("乙"))!.禁).toBe(false);
    expect(字.some((t) => t.startsWith("外"))).toBe(false);
    expect(字.some((t) => t.startsWith("无线"))).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("TransferBox 选内贸：乙可选、甲灰着露；外（外贸）和总管（不是销售）不出现", async () => {
  const { page, errors } = await 开("__box");
  try {
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    await 框.getByRole("radio", { name: /指定分配/ }).click().catch(() => {});
    const 项 = await 等项(page, () => 框.getByLabel("转给谁").click());
    expect(项.map((x) => [x.字.replace(/（.*$/, ""), x.禁])).toEqual([["乙", false], ["甲", true]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("TransferDialog 选内贸：乙可选、甲灰着露；外和总管不出现", async () => {
  const { page, errors } = await 开("__dlg");
  try {
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    await 框.getByRole("radio", { name: /指定分配/ }).click().catch(() => {});
    const 项 = await 等项(page, () => 框.getByLabel("转给谁").click());
    expect(项.map((x) => [x.字.replace(/（.*$/, ""), x.禁])).toEqual([["乙", false], ["甲", true]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
