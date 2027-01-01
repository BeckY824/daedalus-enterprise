import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "history-server-boundaries", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)InlineField$/, "export default function Inline(p){return <div data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__refresh++},push(){}});export const usePathname=()=>\"/customers/x\";");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick)$/, "export default function Empty(){return null}");
  stub(/^\.\/(LinkedCustomers|NewProjectEntry)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  stub(/^\.\/ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
  stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
  stub(/customer-check-actions$|customer-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/customer-actions.ts", "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true});"));
  stub(/^\.\/useCustomerResearch$/, "export function CustomerResearchCard(){return null} export function CustomerResearchTag(){return null}");
  stub(/^\.\/EntResearchCard$/, "export default function EntResearchCard(){return null}");
  stub(/follow-history-actions$/, `
    export async function loadFollowHistory(customerId,before){window.__requests.push({customerId,before});if(window.__fail){window.__fail=false;throw Error('QA网络中断，请重试')};
      if(window.__delay){window.__delay=false;await new Promise(r=>window.__resolve=r)};
      const rows=window.__rows[customerId].filter(x=>!before||x.occurredAt<before.occurredAt||(x.occurredAt===before.occurredAt&&x.id<before.id));return {ok:true,rows:rows.slice(0,50),hasMore:rows.length>50};}
    export const loadCustomerFeed=loadFollowHistory;
    export const readCustomerFeedRow=async(customerId,id)=>({ok:true,row:window.__rows[customerId].find(x=>x.id===id)??null});
    export const readFollowHistoryRow=async(customerId,id)=>({ok:true,row:window.__rows[customerId].find(x=>x.id===id)??null});
  `);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>(window.__须知??{ok:true,能记:false}),记项目沟通Action=async(id,x)=>{window.__项目存={id,...x};return{ok:true,followUpId:'f1',自动推到:window.__推到}};"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
    export const 读同客户上一条=async()=>({ok:true,复制:false});export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({跟进:0,商机:0,计划和待办:0,签约:0,签约金额:[],联系人:0,线索:0}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export async function saveFollowUp(x){window.__saved=x;const row=window.__rows[x.customerId].find(r=>r.id===x.id);Object.assign(row,x,{updatedAt:'2026-10-08T12:00:00.000Z'});return {ok:true,id:x.id}}
    export async function deleteFollowUp(id,customerId){const rows=window.__rows[customerId],i=rows.findIndex(r=>r.id===id);rows.splice(i,1);return {ok:true}}
  
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__rows={};window.__refresh=0;window.__requests=[];
    for(const customer of ['a','b'])window.__rows[customer]=Array.from({length:153},(_,n)=>({id:customer+'-'+String(152-n).padStart(4,'0'),type:n%2?'PHONE':'EMAIL',title:customer+'记录'+(152-n),content:customer+'内容'+(152-n),status:'已完成',duration:null,occurredAt:'2026-01-01T02:00:00.000Z',dueAt:null,participants:null,sourceText:null,ownerName:'QA',contactName:null,contactPosition:null,contactId:null,opportunityId:null,updatedAt:'2026-01-01T02:00:00.000Z'}));
    const root=createRoot(document.getElementById('root'));
    window.__render=(id='a',users=[],extra=null)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><Record customer={{id,extra,name:'客户'+id,phone:'',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',signedAmount:0,updatedAt:'2026-01-01T02:00:00.000Z'}} contacts={[]} contracts={[]} opportunities={[]} tasks={[]} plan={null} users={users} channels={[]} aiEnabled={false} followUps={window.__rows[id].slice(0,50)} followUpsHasMore={window.__rows[id].length>50}/></BusinessProvider></App></ConfigProvider>);
    window.__render();
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open() {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } }); page.setDefaultTimeout(5000);
  await page.route("http://history.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://history.test"); await page.addScriptTag({ content: bundle }); await page.locator("#fu-a-0152").waitFor(); return page;
}
it("真实详情页加载第51条及153条，旧记录表单编辑/删除及时更新（删了不给撤销），筛选与重载可用", async () => {
  const page = await open(); const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    expect(await page.locator(".rec-tl-item[id^='fu-']").count()).toBe(50);
    await page.getByRole("button", { name: "加载更早的跟进" }).click(); await page.locator("#fu-a-0102").waitFor();
    await page.evaluate(() => {
      const rows = Reflect.get(window, "__rows") as unknown as Record<string, { id: string; opportunity: unknown }[]>;
      const row = rows.a.find(r => r.id === "a-0102")!; row.opportunity = { id: "unique-closed-opp", name: "同名商机" };
    });
    const row = page.locator("#fu-a-0102"); await row.getByRole("button", { name: "编辑跟进" }).click();
    const dialog = page.getByRole("dialog"); await dialog.locator("#content").fill("第51条已改好"); await dialog.getByRole("button", { name: /保\s*存/ }).click();
    // 保存键里对勾放完（原型 g.save，约 1.4 秒）才关框、交回去刷新这一行
    await expect.poll(() => row.locator(".rec-tl-content").innerText(), { timeout: 4000 }).toBe("第51条已改好");
    // 商机页删了：只标名字，不再是指向 /opportunities 的链接
    expect(await row.getByText("关联商机：同名商机").count()).toBe(1);
    expect(await row.getByRole("link", { name: "关联商机：同名商机" }).count()).toBe(0);
    expect(await page.evaluate(() => (Reflect.get(window, "__saved") as unknown as { 版本: string }).版本)).toBe("2026-01-01T02:00:00.000Z");
    await row.getByRole("button", { name: "删除跟进" }).click(); await row.locator(".inlc-yes").click();
    await expect.poll(() => row.count()).toBe(0);
    expect(await page.getByRole("button", { name: /撤\s*销/ }).count()).toBe(0);
    await page.getByRole("button", { name: "加载更早的跟进" }).click(); await page.locator("#fu-a-0003").waitFor();
    await page.getByRole("button", { name: "加载更早的跟进" }).click(); await page.locator("#fu-a-0000").waitFor();
    expect(await page.locator(".rec-tl-item[id^='fu-']").count()).toBe(152); expect(await page.getByRole("button", { name: "加载更早的跟进" }).count()).toBe(0);
    await page.locator(".rec-chip").filter({ hasText: /邮件/ }).click(); await expect.poll(() => page.locator(".rec-tl-item[id^='fu-']").count()).toBe(76);
    await page.getByRole("button", { name: "重新加载历史" }).click();
    await expect.poll(() => page.locator(".rec-tl-item[id^='fu-']").count()).toBe(25);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it("加载失败可重试且不推进游标，切换客户后旧在途响应不混入新客户", async () => {
  const page = await open();
  try {
    await page.evaluate(() => Object.assign(window, { __fail: true })); await page.getByRole("button", { name: "加载更早的跟进" }).click(); await page.getByText("QA网络中断，请重试", { exact: true }).waitFor();
    expect(await page.locator(".rec-tl-item[id^='fu-']").count()).toBe(50);
    await page.getByRole("button", { name: "加载更早的跟进" }).click(); await page.locator("#fu-a-0102").waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__requests").slice(0,2).map((x: {before: unknown})=>x.before))).toEqual([{ id: "a-0103", occurredAt: "2026-01-01T02:00:00.000Z" }, { id: "a-0103", occurredAt: "2026-01-01T02:00:00.000Z" }]);
    await page.evaluate(() => Object.assign(window, { __delay: true })); await page.getByRole("button", { name: "加载更早的跟进" }).click();
    await page.evaluate(() => Reflect.get(window, "__render")("b")); await page.locator("#fu-b-0152").waitFor();
    await page.evaluate(() => Reflect.get(window, "__resolve")());
    await page.getByRole("button", { name: "加载更早的跟进" }).click(); await page.locator("#fu-b-0102").waitFor();
    await expect.poll(() => page.locator("[id^='fu-a-']").count()).toBe(0); expect(await page.locator("[id^='fu-b-']").count()).toBe(100);
  } finally { await page.close(); }
});

it("单人详情与时间线隐藏自己的归属，同名历史成员和未知ID保留", async () => {
  const page=await open();
  try {
    await page.evaluate(()=>{for(const row of Reflect.get(window,"__rows").a)row.ownerId="qa";Reflect.get(window,"__render")("a",[{id:"qa",name:"QA"}])});
    await expect.poll(()=>page.locator(".rec-tl-meta").first().innerText()).not.toContain("QA");
    expect(await page.locator(".rec-tl-meta").filter({hasText:"QA"}).count()).toBe(0);
    await page.evaluate(()=>{Reflect.get(window,"__rows").a[0].ownerId="inactive-same-name";Reflect.get(window,"__rows").a[1].ownerId=undefined;Reflect.get(window,"__render")("a",[{id:"qa",name:"QA"}])});
    await expect.poll(()=>page.locator("#fu-a-0152 .rec-tl-meta").innerText()).toContain("QA");
    expect(await page.locator("#fu-a-0151 .rec-tl-meta").innerText()).toContain("QA");
    await page.evaluate(()=>Reflect.get(window,"__render")("a",[{id:"qa",name:"QA"},{id:"other",name:"同事"}]));
    await expect.poll(()=>page.locator("#fu-a-0150 .rec-tl-meta").innerText()).toContain("QA");
  } finally {await page.close()}
});

it("W-038 通用模版仍可见历史外贸档案，搜索命中有可解释内容",async()=>{
 const page=await open();try{
 await page.evaluate(()=>Reflect.get(window,"__render")("a",[],{country:"德国",whatsapp:"4912345678",wechat:"历史微信",email:"history@example.test",source:"展会"}));
 await page.locator('[data-field="country"]').waitFor();
 for(const [field,value] of [["country","德国"],["whatsapp","4912345678"],["wechat","历史微信"],["email","history@example.test"],["source","展会"]])expect(await page.locator(`[data-field="${field}"]`).innerText()).toContain(value);
 }finally{await page.close()}
});
