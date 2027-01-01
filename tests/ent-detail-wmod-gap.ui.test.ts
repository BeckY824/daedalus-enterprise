import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";
/* 11-01 用户：「客户详情页的整体设计要像项目详情页靠齐……客户详情页各个模块都要分开，和项目详情页一致。
   你看待办板块你就和沟通记录放一起了。另外模块的收起和新增都参考项目详情页的设计。」
   企业版项目模式客户页：每个模块一张卡、包 ProjectFold（卡头最右一颗收起钮），新增按钮摆在卡头 extra（标题 + 计数在左、按钮在右、收起钮最右）；
   待办单独一张卡，不在沟通记录卡里。照 ent-customer-detail-scroll 的渲染法，关联客户、客户背调用真组件（只桩掉服务端动作） */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "customer-modules", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 全称那格用真的 InlineField（能点着改、一行省略都是它画的），别的格照旧用假的。路径带 .tsx，不撞这条 filter
  stub(/(^|\/)InlineField$/, "import Real from '@/app/(app)/customers/[id]/InlineField.tsx';export default function Inline(p){return p.field==='name'?<Real {...p}/>:<div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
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
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/customer-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const patchCustomer=async()=>({ok:true});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true}),条线撤回转让=async()=>({ok:false});export const 项目沟通须知=async()=>({ok:false});export const 记项目沟通Action=async()=>({ok:true,followUpId:'f1'});export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});");
  stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true,followUpId:'f1'});"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
    export const 读同客户上一条=async()=>({ok:true,复制:false});export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=toggleTask,deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    const 长='超长联系人名字'.repeat(4);
    const contacts=Array.from({length:6},(_,i)=>({id:'c'+i,name:i?'联系人'+i:长,position:'采购',phone:'+86 138-0013-80'+String(i).padStart(2,'0'),email:'buyer'+i+'@example.com',wechat:'wx_'+i,isPrimary:!i,remark:null,updatedAt:new Date(Date.now()-90*86400000).toISOString()}));
    const tasks=Array.from({length:14},(_,i)=>({id:'t'+i,title:'待办事项'+i,dueAt:new Date(Date.now()+(1+i%9)*86400000).toISOString(),done:false}));
    const followUps=Array.from({length:30},(_,i)=>({id:'f'+i,type:'PHONE',title:'沟通'+i,content:'谈了交期和价格，'.repeat(3),status:'已完成',duration:null,occurredAt:new Date(Date.now()-(1+i%28)*86400000).toISOString(),dueAt:null,participants:null,sourceText:null,ownerName:'QA',contactName:null,contactPosition:null,contactId:null,opportunityId:null,updatedAt:new Date(Date.now()-20*86400000).toISOString(),项目:{id:'p1',名:'项目一'}}));
    const 项目们=[{id:'p1',name:'项目一'+'很长的项目名字'.repeat(3),phase:'进行中',node:'报价',result:null,pooledAt:null,amount:120000,currency:'CNY'},{id:'p2',name:'项目二',phase:'进行中',node:'打样',result:null,pooledAt:null,amount:0,currency:'CNY'}];
    const 参与项目们=[{projectId:'p9',名:'别家的项目',主:false,身份:['终端客户']}];
    const 关联们=[{id:'l1',otherId:'b',otherName:'关联的另一位客户',看得到:true,note:'同一集团',createdAt:new Date(Date.now()-40*86400000).toISOString()}];
    const 项目={跟进去处:[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:new Date(Date.now()+3*86400000).toISOString(),下一步文字:'寄样品'}],待办计划:[],followUps};
    const 名单=<aside className='pane pane-roster'><div className='pane-h'><span className='pane-t'>客户</span></div><div className='pane-rows'>{Array.from({length:40},(_,i)=><div key={i} style={{height:40}}>客户{i}</div>)}</div></aside>;
    window.__render=(ai)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className='shell'><nav className='rail' aria-label='主导航'/>{名单}<main className='main app-content' style={{padding:'22px 26px'}}><div><Record customer={{id:'a',extra:null,name:'客户A'+'某某超长贸易进出口有限公司'.repeat(5),shortName:'超长的简称'.repeat(8),customerNo:123456,phone:'13800138000',school:'某某学校',grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',signedAmount:0,updatedAt:new Date(Date.now()-90*86400000).toISOString()}} contacts={contacts} contracts={[]} opportunities={[]} tasks={tasks} plan={null} users={[]} channels={[]} aiEnabled={ai} followUpsHasMore={false} 项目们={项目们} 参与项目们={参与项目们} 关联们={关联们} 旺旺们={[]} {...项目}/></div></main></div></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, height = 800) {
  const page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(5000);
  await page.route("http://cust-modules.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://cust-modules.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: (ai: boolean) => void }).__render(false));
  await page.locator(".rec-contact").first().waitFor();
  return page;
}
/* 12-08 用户：客户详情页没参考首页的间隔和圆框。首页 = 浅底上白色大圆角面板（--r-pop、无描边、缝 --shell-card-gap）；
   详情页：左边客户列表栏成独立面板，卡与卡、栏与栏同一个缝。
   12-25 改版第 15 条：正文是一整块白壳，里面的卡改浅灰底、里层圆角 --r-inner、1px 细线、无影 */
const 令牌 = (page: Page, v: string, 属性: string) => page.evaluate(([名, 性]) => { const d = document.createElement("div"); d.style.setProperty(性, `var(${名})`); document.body.appendChild(d); const c = getComputedStyle(d).getPropertyValue(性); d.remove(); return c; }, [v, 属性]);

it("1280 / 1366：客户列表栏是独立圆角面板（--r-pop、无描边、离浅底边缘一个缝）；正文是一块白壳，里面的卡细线、里层圆角", async () => {
  for (const w of [1280, 1366]) {
    const page = await open(w);
    try {
      const 圆 = await 令牌(page, "--r-pop", "border-top-left-radius"), 缝 = parseFloat(await 令牌(page, "--shell-card-gap", "width"));
      const 栏 = await page.locator(".pane-roster").evaluate((e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return { 圆: c.borderTopLeftRadius, 边: c.borderTopWidth, 影: c.boxShadow, l: r.left, t: r.top, b: innerHeight - r.bottom }; });
      expect(栏.圆, `${w}`).toBe(圆);
      expect(栏.边).toBe("0px");
      expect([栏.l, 栏.t, 栏.b].map((x) => Math.round(x))).toEqual([缝 + 192, 缝, 缝]);
      const 卡们 = await page.locator(".rec-page .proj-fold > .ant-card").evaluateAll((es) => es.map((e) => { const c = getComputedStyle(e); return { 圆: c.borderTopLeftRadius, 边: c.borderTopWidth, 影: c.boxShadow }; }));
      expect(卡们.length).toBeGreaterThan(4);
      const 里 = await 令牌(page, "--r-inner", "border-top-left-radius"), 玻璃影 = await 令牌(page, "--glass-shadow", "box-shadow"); // 12-26：卡是白玻璃模块，带 --glass-shadow
      for (const 卡 of 卡们) expect(卡, `${w}`).toEqual({ 圆: 里, 边: "1px", 影: 玻璃影 });
      const 壳 = await page.locator(".shell > .main").evaluate((e) => { const c = getComputedStyle(e); return { 圆: c.borderTopLeftRadius, 白: c.backgroundColor !== "rgba(0, 0, 0, 0)", 缝: parseFloat(c.marginTop) }; });
      expect(壳, `${w}`).toEqual({ 圆: await 令牌(page, "--r-card", "border-top-left-radius"), 白: true, 缝 });
    } finally { await page.close(); }
  }
});

it("1280 / 1366：同一栏里卡与卡之间的缝 = --shell-card-gap（和首页两块面板之间同一个数）；左中两栏之间有缝", async () => {
  for (const w of [1280, 1366]) {
    const page = await open(w);
    try {
      const 缝 = parseFloat(await 令牌(page, "--shell-card-gap", "width"));
      const 栏缝 = await page.evaluate(() => [...document.querySelectorAll(".rec-page .rec > .rec-rail-blocks, .rec-page .rec > .rec-col-blocks")].map((栏) => { const 卡 = [...栏.querySelectorAll(":scope > .proj-fold")].map((f) => f.getBoundingClientRect()); return 卡.slice(1).map((r, i) => Math.round(r.top - 卡[i].bottom)); }));
      expect(栏缝.flat().length, `${w}`).toBeGreaterThan(3);
      for (const g of 栏缝.flat()) expect(g, `${w}`).toBe(缝);
      const 横 = await page.evaluate(() => { const [a, b] = [...document.querySelectorAll(".rec-page .rec > :is(.rec-rail-blocks, .rec-col-blocks)")].map((e) => e.getBoundingClientRect()); return b.left - a.right; });
      expect(横, `${w}`).toBeGreaterThanOrEqual(缝);
    } finally { await page.close(); }
  }
});

it("390 / 768：卡同款小卡、不横滚、卡不挤出视口", async () => {
  for (const w of [390, 768]) {
    const page = await open(w);
    try {
      await page.addStyleTag({ content: ".rail{display:none}" }); // 手机 / 平板上左导航收成顶栏，不占宽（这里的外壳不带那套）
      const 圆 = await 令牌(page, "--r-inner", "border-top-left-radius");
      const r = await page.evaluate(() => ({ 横滚: document.documentElement.scrollWidth - innerWidth, 卡: [...document.querySelectorAll(".rec-page .proj-fold > .ant-card")].map((e) => { const b = e.getBoundingClientRect(); return { 圆: getComputedStyle(e).borderTopLeftRadius, 边: getComputedStyle(e).borderTopWidth, 右: b.right, 宽: b.width }; }) }));
      expect(r.横滚, `${w}`).toBeLessThanOrEqual(0);
      expect(r.卡.length).toBeGreaterThan(4);
      for (const 卡 of r.卡) { expect(卡.圆).toBe(圆); expect(卡.边).toBe("1px"); expect(卡.右, `${w}`).toBeLessThanOrEqual(w); expect(卡.宽, `${w}`).toBeGreaterThan(280); }
    } finally { await page.close(); }
  }
});
