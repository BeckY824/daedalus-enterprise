/**
 * UI 1208-k1 第 1 条【P0】：客户列表 → 看板 → 列表切回，列表行不许重叠（残留的位移动画 / transform 会把行叠在一起）。
 * 桩法同 ent-design-lb-board-filter：看板体有没有 = 看板 / 列表（服务端换一屏的那一下由用例手动再画）。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 列表桩: Plugin = { name: "k1-view-switch", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D({open}){return <div data-testid='import-drawer' data-open={String(open)}/>}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  // 导出：window.__导出放 拿到放行的钩子（看导出中那一行），放了回一个结果（看导完那一句）
  stub(/^\.\/export-client$/, "export const 完整导出=async(f,b,进度)=>{进度('正在导出客户：18000 / 19497');await new Promise(r=>window.__导出放=r);return {客户:19497,跟进:63794}};");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=f,领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>[];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return <div className='new-proj-flow-stub'/>}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[];
    export const savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };


beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import {themeConfig} from '@/lib/theme';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    // 两位同名的销售（L-新6）：部门不同；还有一位超长名字的同事
    const users=[{id:'me',name:'小王',email:'s1',部门:'内贸一部'},{id:'u2',name:'张伟',email:'s2',部门:'内贸销售一部'},{id:'u3',name:'张伟',email:'s3',部门:'外贸销售二部'},{id:'u4',name:'一个名字特别特别长的同事'.repeat(2),email:'s4',部门:null}];
    const 行=(id,owner)=>({id,name:长+id,phone:'+86 138 0000 0000 转 8888',school:长,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'潜在',salesOwnerId:owner,salesOwnerName:users.find(u=>u.id===owner).name,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',lastFollowAt:'2000-11-01T00:00:00.000Z',signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:'阿拉伯联合酋长国',extra:{level:'A'},customerNo:12345678});
    const rows=Array.from({length:20},(_,i)=>行('c'+i,['me','u2','u3','u4'][i%4]));
    const 释义={潜在:'有过接触、还没有明确需求的客户；先建立联系、了解对方的业务和采购节奏，等待需求出现',意向:'对方有明确需求并愿意继续沟通，正在比较方案和报价，需要持续推进',成交:'已经签约或下单的客户',交付:'正在交付中的客户'};
    window.__render=(o={})=>{const 管=o.管!==false;const 范围={值:o.范围||(管?'visible':'mine'),默认:管?'visible':'mine',选项:管?['mine','joined','visible']:['mine','joined']};
      root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView 看板体={o.看板?<div className="board-stub" style={{display:"flex",flexWrap:"wrap",gap:8}}>{Array.from({length:20},(_,i)=><div key={i} data-morph-key={"c"+i} style={{width:200,height:90,border:"1px solid #ccc"}}>卡{i}</div>)}</div>:undefined} rows={rows} total={19497} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} 企业版 项目看板 能新建和领取={o.新建!==false}
        filters={{phase:'',node:'',scope:范围.值,...(o.筛||{})}} 排序币种={o.币种} 客户数={19497} 能导入导出={o.导入导出!==false} 待交接={o.交接===undefined?3:o.交接} 客户范围={范围}
        客户状态选项={['潜在','意向','成交','交付']} 字典释义={{状态:释义,类型:{}}}/>
      </我Provider></BusinessProvider></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [列表桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w = 1366): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://k1v.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://k1v.test/customers");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
  await page.addScriptTag({ content: 包 });
  await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({}));
  await page.locator(".page-head h1").waitFor();
  return page;
}
const 画 = (page: Page, o: object) => page.evaluate((x) => (window as unknown as { __render: (x: object) => void }).__render(x), o);
/** 相邻两行的盒子有没有叠（上一行 bottom 比下一行 top 大过 1px 就算叠） */
async function 行叠了吗(page: Page) {
  return page.evaluate(() => {
    const rs = [...document.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].map((r) => r.getBoundingClientRect());
    const 叠: number[] = [];
    for (let i = 1; i < rs.length; i++) if (rs[i - 1].bottom - rs[i].top > 1) 叠.push(i);
    return { 行数: rs.length, 叠 };
  });
}
async function 切(page: Page, 到: "列表" | "看板") {
  await page.locator(".ant-segmented-item", { hasText: 到 }).first().click();
  await 画(page, 到 === "看板" ? { 看板: true } : {});
}

it.each([768, 1024, 1366])("列表 → 看板 → 列表（%i 宽）：刚切回 / 动画放完，相邻行都不相交", async (w) => {
  const page = await 开(w);
  try {
    await page.locator("tbody tr[data-row-key]").first().waitFor();
    expect((await 行叠了吗(page)).行数).toBeGreaterThan(5);
    await 切(page, "看板");
    await page.locator(".board-stub").waitFor();
    await 切(page, "列表");
    await page.locator("tbody tr[data-row-key]").first().waitFor();
    // 刚切回时行正从看板卡的位置滑回来（原型的变形，在途重叠是设计），所以只量放完以后
    await page.waitForFunction(() => document.getAnimations().length === 0);
    expect((await 行叠了吗(page)).叠).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it.each([1024, 1366])("连着快切三个来回（%i 宽，上一轮动画没放完就切）：行不叠、行上不留 transform", async (w) => {
  const page = await 开(w);
  try {
    await page.locator("tbody tr[data-row-key]").first().waitFor();
    for (let i = 0; i < 3; i++) { await 切(page, "看板"); await 切(page, "列表"); }
    await page.locator("tbody tr[data-row-key]").first().waitFor();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    expect((await 行叠了吗(page)).叠).toEqual([]);
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("tbody tr")].filter((r) => r.style.transform || getComputedStyle(r).transform !== "none").length)).toBe(0);
  } finally { await page.close(); }
}, 60_000);
