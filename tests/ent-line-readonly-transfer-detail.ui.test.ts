/**
 * 1213A 客户详情：条线总管理名下「本线非下属」的客户整页只读，但能转让——「更多操作 ▾」里出「客户转让」，其余（退回公海等）仍只读不摆。
 *   只读 = "全" + 只读能转让：有「客户转让」、没有「客户退回公海」；
 *   只读 = "全"、不能转（别线 / 虚线下属 / 普通销售管理）：没有「客户转让」；
 *   不只读：照旧有「客户转让」（对照）。
 * 服务端把 只读能转让 算好传下来（customers/[id]/page.tsx，判定 lib/enterprise/line-transfer.ts，和 assignSalesOwner 同一处）。没有日期相关逻辑。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 详情包: string;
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
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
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
  详情包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'qa',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true}];
    const 项目们=[{id:'p1',name:'项目一',phase:'进行中',node:'报价',result:null,pooledAt:null,amount:0,currency:'CNY'}];
    const 项目={跟进去处:[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:null,下一步文字:null}],待办计划:[],followUps:[]};
    window.__render=({能放,只读,能转})=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className='shell'><nav className='rail' aria-label='主导航'/><main className='main app-content' style={{padding:'22px 26px'}}><div>
      <Record customer={{id:'a',extra:null,name:长,phone:'13800138000',school:长,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'u2',salesOwnerName:'小张',signedAmount:0,updatedAt:'2000-01-01T02:00:00.000Z'}} contacts={[]} contracts={[]} opportunities={[]} tasks={[]} plan={null} users={users} channels={[]} aiEnabled={false} followUpsHasMore={false} 项目们={项目们} 参与项目们={[]} 关联们={[]} 旺旺们={[]} 企业版 能放公海={能放} 能转让客户 只读={只读} 只读能转让={能转} {...项目}/>
    </div></main></div></BusinessProvider></App></ConfigProvider>);
  `, 详情桩);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(参: object) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://line-ro.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://line-ro.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 详情包 });
  await page.evaluate(x => (window as unknown as { __render: (x: object) => void }).__render(x), 参);
  await page.locator(".rec-head").first().waitFor();
  return { page, errors };
}
/** 打开「更多操作 ▾」，回菜单里有哪些项（没有这颗按钮 = 空） */
async function 菜单项(参: object) {
  const { page, errors } = await 开(参);
  try {
    const 头钮 = page.locator(".rec-head-acts button").filter({ hasText: /更多操作/ });
    let 项: string[] = [];
    if (await 头钮.count()) {
      await 头钮.click();
      await page.locator(".rec-head-menu").last().getByRole("menuitem").first().waitFor();
      项 = await page.locator(".rec-head-menu").last().getByRole("menuitem").allInnerTexts();
    }
    expect(errors).toEqual([]);
    return 项;
  } finally { await page.close(); }
}

it("整页只读 + 只读能转让（条线总管理看本线非下属）：「更多操作」里有「客户转让」，没有「客户退回公海」", async () => {
  const 项 = await 菜单项({ 能放: true, 只读: "全", 能转: true });
  expect(项.some((t) => /^客户转让/.test(t)), 项.join("|")).toBe(true);
  expect(项.some((t) => /客户退回公海/.test(t)), 项.join("|")).toBe(false);
});

it("整页只读、不能转（别线 / 虚线下属 / 普通销售管理）：没有「客户转让」", async () => {
  const 项 = await 菜单项({ 能放: true, 只读: "全", 能转: false });
  expect(项.some((t) => /^客户转让/.test(t)), 项.join("|")).toBe(false);
});

it("对照：不只读照旧有「客户转让」和「客户退回公海」", async () => {
  const 项 = await 菜单项({ 能放: true, 只读: false, 能转: false });
  expect(项.some((t) => /^客户转让/.test(t)), 项.join("|")).toBe(true);
  expect(项.some((t) => /客户退回公海/.test(t)), 项.join("|")).toBe(true);
});
