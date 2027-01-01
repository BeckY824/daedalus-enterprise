/**
 * T-1058：客户页项目行，合计是主币种，别的币种在下面小字写全、悬停看全。
 * 桩同 ent-pool-return-button.ui.test.ts
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string, 区包: string;
// 项目区的合同金额那一行（钱组行）：周边件只留个壳
const 区桩: Plugin = { name: "money-rows", setup(b) {
  const 壳: Record<string, string> = {
    ProjectInlineField: "export default function F(p){return <span>{p.显示(p.值)}</span>}",
    ProjectSettle: "export default ()=>null", ProjectInvoicedRow: "export default ()=>null", ProjectSignDateRow: "export default ()=>null", OnlyFilled: "export default p=>p.children",
    ProjectFeeRows: "export const 币种不同提示=()=>null,FeeRows=()=>null;", "contract-cell": "export const 合同格=(字)=>字;", ProjectInvoiceCard: "export const 发票卡落点='';",
    "locate-block": "export const 定位到模块=()=>{};", OrderFx: "export const 折人民币后缀=()=>null,OrderFxDetail=()=>null;", "money-cell": "export const 钱编辑器=()=>null,钱字=(x)=>x,费编辑器=()=>null;",
  };
  const 名 = (p: string) => p.slice(p.lastIndexOf("/") + 1);
  b.onResolve({ filter: /^(\.|@\/packs\/finance\/ui\/projects\/id|@\/app\/\(app\)\/projects\/\[id\]|@\/components\/project)\// }, (a) => (壳[名(a.path)] ? { path: a.path, namespace: "shell", pluginData: 壳[名(a.path)] } : undefined));
  b.onLoad({ filter: /.*/, namespace: "shell" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 详情桩: Plugin = { name: "customer-modules", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)InlineField$/, "export default function Inline(p){return <div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>\"/customers/x\";");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|NewProjectEntry|ResearchRun|ResearchPerson|EntResearchCard)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
  stub(/research\/ResearchEntry$/, "export const useResearchEntry=()=>false;");
  stub(/research-actions$/, "export const 最近背调=async()=>null,背调价目=async()=>({可用:false,原因:'桩'});");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
  stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async(ids,因)=>{window.__放因=因;return{ok:false}},领取=async()=>({ok:false}),撤销公海=领取,退回原因选项=async()=>[];");
  stub(/customer-check-actions$|customer-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/customer-actions.ts", "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true});"));
  stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true,followUpId:'f1'});"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
    export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=toggleTask,deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export const 读同客户上一条=async()=>({ok:true,上一条:null});
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 打包 = async (contents: string, plugin: Plugin) => (await build({ stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {原因手写Provider} from '@/components/ReasonWriteGate';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 项目们=[{id:'p1',name:'项目一',phase:'订单',node:'生产备货',result:null,pooledAt:null,amount:1,currency:'CNY',contractAmount:130,contractCurrency:'CNY',别币:[{币种:'EUR',数:50},{币种:'USD',数:7}]}];
    createRoot(document.getElementById('root')).render(<ConfigProvider><App><BusinessProvider value={DEFAULT_BUSINESS}><原因手写Provider 门槛={null}>
      <Record customer={{id:'a',extra:null,name:'编造客户',phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'u2',salesOwnerName:'小张',signedAmount:0,updatedAt:'2000-01-01T02:00:00.000Z'}} contacts={[]} contracts={[]} opportunities={[]} tasks={[]} plan={null} users={[]} channels={[]} aiEnabled={false} followUpsHasMore={false} 项目们={项目们} 参与项目们={[]} 关联们={[]} 旺旺们={[]} 企业版 跟进去处={[]} 待办计划={[]} followUps={[]}/>
    </原因手写Provider></BusinessProvider></App></ConfigProvider>);
  `, 详情桩);
  区包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {钱组行} from '@/packs/finance/ui/projects/id/ProjectAmountCard';
    const p={id:'p1',企业版:true,phase:'订单',currency:'CNY',成交钱:{contractAmount:130,contractCurrency:'CNY',depositAmount:null,depositCurrency:null,别币:[{币种:'EUR',数:50}]}};
    const c={p,资料行:()=>({className:'proj-info-row'}),键:{className:'proj-info-k'},字段能改:()=>false,存钱格:()=>{},待填:()=>'—',折钱:false,钱展开:false,set钱展开:()=>{}};
    createRoot(document.getElementById('root')).render(<div className="proj-info" style={{width:300}}>{钱组行(c)}</div>);
  `, 区桩);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("客户页项目行：主币种合计下面小字写别的币种，悬停看全", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://other-cur.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://other-cur.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  const 小字 = page.getByTestId("other-currency").first();
  await 小字.waitFor();
  expect(await 小字.innerText()).toMatch(/^另有 .*50.*、.*7/);
  // 悬停看全走全站 TruncTip（不再挂原生 title）：它认「单行省略号、真被截了」的元素
  expect(await 小字.evaluate((e) => { const s = getComputedStyle(e); return [s.overflowX, s.textOverflow, s.whiteSpace]; })).toEqual(["hidden", "ellipsis", "nowrap"]);
  expect(await 小字.evaluate((e) => !!e.closest("[data-no-tip]"))).toBe(false);
  expect(await 小字.evaluate((e) => getComputedStyle(e).fontSize)).toBe("12px");
  expect(errors).toEqual([]);
  await page.close();
});

it("客户页项目区合同金额那一行：写「另有 50 …」，不挤出这一栏", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://other-cur.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://other-cur.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 区包 });
  const 行 = page.locator(".proj-info-row", { hasText: "合同金额" });
  const 小字 = 行.getByTestId("other-currency");
  await 小字.waitFor();
  expect(await 小字.innerText()).toMatch(/^另有 50 /);
  expect(await 小字.evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= e.closest(".proj-info")!.getBoundingClientRect().right + 1)).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});
