/**
 * T-1059 审查必改：切换视角看别人时，不摆点了没用的钮；只看的内容照旧看得到。
 * 每条都同时钉本人视角（没切换一切照旧）。服务端动作一律自动打桩，拒绝不在这里测（lib/enterprise/view-as.ts 管）。
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 导出名 } from "./helpers/action-stubs";
import { 项目只看 } from "@/app/(app)/projects/[id]/view-only";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "view-as-writes", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams(window.location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,href,...p}){return <a href={href} {...p}/>}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  // "use server" 文件一律换成记调用的桩：返回 window.__回[名]，没给就 {ok:true}
  b.onLoad({ filter: /\/src\/.*\.ts$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return null;
    return { loader: "js", contents: 导出名(源).map((n) => `export ${n === "default" ? "default " : `const ${n}=`}async(...a)=>{(window.__调||(window.__调=[])).push("${n}");return window.__回?.["${n}"]??{ok:true}};`).join("\n") };
  });
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {切换视图Provider,ViewOnlyArea} from '@/components/ViewAsContext';
    import InviteInbox from '@/app/(app)/projects/InviteInbox';
    import Composer from '@/app/(app)/dashboard/Composer';
    import DedupeKey from '@/app/(app)/dashboard/DedupeKey';
    import AuditTab from '@/app/(app)/settings/AuditTab';
    import InvoicingView from '@/packs/finance/ui/invoicing/InvoicingView';
    import ObjectionsView from '@/app/(app)/objections/ObjectionsView';
    import AttachView from '@/app/(app)/projects/attach/AttachView';
    import LeadsView from '@/app/(app)/leads/LeadsView';
    import {StartReviewButton} from '@/packs/coach/ui/projects/id/CoachTopics';
    import ProposalCard from '@/components/ProposalCard';
    import {记下回执,记下建议结果} from '@/lib/ai-jobs';
    import TrashTab from '@/app/(app)/settings/TrashTab';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    import ReceiveCalendar from '@/app/(app)/settings/ReceiveCalendar';
    记下回执('rc',{at:'10:00',结果话:'画像已写入',撤销:{kind:'project_profile',customerId:'c1',projectId:'p1',号:'n1'},画像项:[{键:'k',名:'规模',旧文:'空',新文:'大'}],项目:'p1'});记下建议结果('rc','done');
    const 日='2000-01-01T02:00:00.000Z';
    const 线索=(x)=>({id:x.id,name:x.name,contact:null,phone:'13800138000',email:null,industry:null,source:'',status:'跟进中',remark:null,ownerId:'u1',ownerName:'甲',customerId:null,createdAt:日,updatedAt:日,...x});
    const 异议=(x)=>({id:x.id,类别:'客户',对象:x.对象,状态:'可提',操作人:'甲',新负责人:'乙',转让于:日,截止:日,剩几天:3,过期:false,...x});
    const 页 = {
      invite: () => <InviteInbox 邀请们={[{id:'m1',projectId:'p1',项目:'甲项目',负责人:'组长',邀请人:'乙',角色:null,createdAt:日}]} 申请们={[{id:'a1',projectId:'p2',项目:'乙项目',申请人:'丙',createdAt:日}]}/>,
      composer: () => <div className='cli'><Composer 屏={{turns:[],running:null,runningKey:null,start:()=>{window.__开过=true},AI已用完:false}} scope='t' models={[{id:'m',name:'模型'}]} model='m' 模式='宽' suggestions={[{kind:'ask',label:'问一句示例',question:'问一句示例'}]} 空库={false} 渠道名们={['展会']} on发出={()=>{}} 企业版/></div>,
      dedupe: () => <DedupeKey 宽/>,
      audit: () => <ViewOnlyArea 段='audit'><AuditTab logs={[{id:'l1',at:日,userName:'甲',action:'ai_apply',entity:'Project',summary:'补画像',detail:'{"画像":[]}'}]} 更早={{at:日,id:'l1'}} 查客户/></ViewOnlyArea>,
      seg: () => <ViewOnlyArea 段='business'><button type='button'>保存</button></ViewOnlyArea>,
      invoicing: () => <InvoicingView 行={[{id:'r1',订单号:'项目甲',客户:'客户甲',客户id:'c1',金额:100,币种:'CNY',已开票:false,开票态:'partial',取消不给:null,开票:null,负责人:'甲',赢单日:日}]} 总数={1} 页={1} 每页={20} 能勾 去勾选 条件={{}}/>,
      objections: () => <ObjectionsView 能提={[异议({id:'o1',对象:'可提的客户甲'})]} 已提={[]} 打开={null} 天数={7} 上限={200} 待裁={[]} 全部={[]} 待手工={[]} 台账={[]} 月='2026-01' 月是默认 管理员={false} 台账已查={false} 取数页签={null} 裁定上限={200} 打开裁定={undefined}/>,
      attach: () => <AttachView 我的={[{id:'s1',客户名:'客户甲',撞的:'号码',状态:'已批准',申请时间:日}]}/>,
      leads: () => <LeadsView rows={[线索({id:'l1',name:'线索甲'}),线索({id:'l2',name:'线索乙',status:'已转化',customerId:'c2'})]} 总数={2} users={[{id:'u1',name:'甲'}]} filters={{}} 来源们={[]} me={{id:'u1',name:'甲'}} 能自动分配 企业版项目 />,
      review: () => <div data-testid='review'><StartReviewButton projectId='p1' 数据={{们:[],能发:true,填写人:{id:'u1',name:'甲',身份:'销售教练'},负责人:{id:'u2',name:'乙'},项目名:'项目甲',当前节点:'方案报价',待回复数:0,冻结:false}}/></div>,
    };
    Object.assign(页,{
      receipt: () => <ProposalCard 记号='rc' proposal={{id:'pp1',kind:'project_profile',customerId:'c1',projectId:'p1',targetId:'p1',followUpId:'f1',条们:[]}}/>,
      trash: () => <ViewOnlyArea 段='trash'><TrashTab/></ViewOnlyArea>,
      members: () => <ViewOnlyArea 段='members'><MembersTab users={[{id:'u1',name:'甲',email:'a@x',title:null,role:'SALES',active:true,customerCount:0,oppCount:0,followCount:0,项目阶段:{线索:2}}]} me={{id:'u1',name:'甲',role:'SALES'}} isAdmin={false} 企业版/></ViewOnlyArea>,
      calendar: () => <ViewOnlyArea 段='profile'><ReceiveCalendar 今天='2000-01-01'/></ViewOnlyArea>,
    });
    let root;
    window.__render=(名,看别人)=>{root&&flushSync(()=>root.unmount());root=createRoot(document.getElementById('root'));flushSync(()=>root.render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}} timeZone={null}><切换视图Provider value={看别人}>{页[名]()}</切换视图Provider></BusinessProvider></App></ConfigProvider>))};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(名: string, 看别人: boolean, 回: Record<string, unknown> = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.addInitScript("window.process={env:{}}");
  await page.goto("http://ent.test/x");
  await page.evaluate((v) => { (window as unknown as { __回: unknown }).__回 = v; }, 回);
  await page.addScriptTag({ content: bundle });
  if (errors.length) throw new Error("页面脚本报错：" + errors.join(" | "));
  await 画(page, 名, 看别人);
  return { page, errors };
}
const 画 = (page: Page, 名: string, 看别人: boolean) => page.evaluate(([n, v]) => (window as unknown as { __render: (n: string, v: boolean) => void }).__render(n as string, v as boolean), [名, 看别人] as const);
const 钮 = (page: Page, 字: RegExp) => page.getByRole("button", { name: 字 });
const 两视角 = [false, true] as const;

it("独立项目页：看别人时「并进另一个项目」「把同事的项目并进来」收掉", () => {
  const 后 = 项目只看({ p: { 并进: {}, 跨并: {} } } as never).p!;
  expect(后.并进).toBeNull();
  expect(后.跨并).toBeNull();
});

it("发起点评：看别人时不摆；本人照旧摆", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("review", 看别人);
    expect(await 钮(page, /发起点评/).count(), `看别人 ${看别人}`).toBe(看别人 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("项目列表的邀请、入组申请：看别人时「同意」「拒绝」灰着、点开写原因；本人照常能点", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("invite", 看别人);
    for (const 字 of [/^同\s*意$/, /^拒\s*绝$/]) {
      expect(await 钮(page, 字).count()).toBe(2);
      for (const b of await 钮(page, 字).all()) expect(await b.isDisabled(), `看别人 ${看别人}`).toBe(看别人);
    }
    if (看别人) { await 钮(page, /^同\s*意$/).first().hover({ force: true }); await page.getByText("正在切换视图（只读）：不能改任何数据", { exact: false }).first().waitFor(); }
    expect(errors).toEqual([]); await page.close();
  }
});

it("首页 AI 输入框：看别人时灰着写原因、不摆示例问题；回到本人，打过的草稿还在", async () => {
  const { page, errors } = await 开("composer", false);
  const 框 = page.locator("textarea");
  await 框.fill("还没发的问题");
  expect(await page.getByText("问一句示例").count()).toBeGreaterThan(0);
  await page.waitForTimeout(800); // 草稿是攒一下再写的
  await 画(page, "composer", true);
  expect(await 框.isDisabled()).toBe(true);
  expect(await page.getByRole("note").filter({ hasText: "正在切换视图（只读）" }).count()).toBe(1);
  expect(await 钮(page, /发送/).isDisabled()).toBe(true);
  expect(await page.getByText("问一句示例").count()).toBe(0);
  await 画(page, "composer", false);
  expect(await 框.isDisabled()).toBe(false);
  await page.waitForFunction(() => document.querySelector("textarea")?.value === "还没发的问题");
  expect(errors).toEqual([]); await page.close();
});

it("首页查重：看别人时照旧能查，结果里的认领钮不摆；本人照旧摆", async () => {
  const 结果 = { ok: true, 状态: "公海待捞", 提示: "这个号码在公海", 值: "13800138000", 撞: null, 归属地: null, 市场可领: true, 销售可领: null };
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("dedupe", 看别人, { 查号码: 结果 });
    await 钮(page, /查重/).click();
    await page.getByLabel("要查的号码").fill("13800138000");
    await page.getByLabel("要查的号码").press("Enter");
    await page.getByText("这个号码在公海").waitFor();
    expect(await page.locator(".ant-alert button").count() > 0, `看别人 ${看别人}`).toBe(!看别人);
    expect(errors).toEqual([]); await page.close();
  }
});

it("设置操作日志：看别人时展开、查客户、加载更早照常能用，补画像撤销钮不摆；写的段照旧整块禁用", async () => {
  const 撤态 = { 号: "n1", 项目: "p1", 画像项: [{ 键: "k", 名: "规模", 值: "大" }], 项态: {}, 本人: true, 可撤: true, 只读: false, 指引: null, customerId: "c1" };
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("audit", 看别人, { 取补画像撤销态Action: 撤态 });
    expect(await 钮(page, /加载更早的/).isDisabled()).toBe(false);
    await page.getByPlaceholder(/客户编号/).fill("C1");
    expect(await page.locator("[data-set-id='audit.cust.btn']").isDisabled()).toBe(false);
    const 展 = page.locator(".ant-table-row-expand-icon-collapsed").first();
    await 展.click({ timeout: 2000 });
    await page.locator(".audit-detail").waitFor();
    await page.waitForTimeout(500);
    expect(await 钮(page, /撤销|退回/).count() > 0, `看别人 ${看别人}`).toBe(!看别人);
    await 画(page, "seg", 看别人);
    expect(await 钮(page, /保\s*存/).isDisabled()).toBe(看别人);
    expect(errors).toEqual([]); await page.close();
  }
  expect(fs.readFileSync("src/app/(app)/settings/SettingsView.tsx", "utf8")).toContain("<ViewOnlyArea 段={x.key}>");
});

it("开票页：看别人时开票状态照实（按已开票金额的三态），只是没有操作列", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("invoicing", 看别人);
    await page.getByText("项目甲").first().waitFor();
    expect(await page.locator("tbody").getByText("部分", { exact: true }).count(), `看别人 ${看别人}`).toBe(1);
    expect(await 钮(page, /改可开票金额/).count()).toBe(看别人 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("转让异议：看别人时名单照列，只收「提异议」钮", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("objections", 看别人);
    expect(await page.getByText("可提的客户甲").count(), `看别人 ${看别人}`).toBeGreaterThan(0);
    // 锚定全名：页头说明改成 ⓘ 钮后，它的名字里也带「提异议」三个字
    expect(await 钮(page, /^提异议$/).count()).toBe(看别人 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("重复客户处理：看别人时「打开只读卡」照旧摆（只读不写）", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("attach", 看别人);
    expect(await 钮(page, /打开只读卡/).count(), `看别人 ${看别人}`).toBe(1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("线索列表：看别人时已转化行的「查看客户」还在，转项目、编辑、删除收掉", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("leads", 看别人);
    await page.getByText("线索甲").first().waitFor();
    expect(await page.getByRole("link", { name: /查看客户/ }).count(), `看别人 ${看别人}`).toBe(1);
    expect(await 钮(page, /转项目/).count()).toBe(看别人 ? 0 : 1);
    expect(await 钮(page, /^删除 线索甲$/).count()).toBe(看别人 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("补画像回执卡：看别人时回执文字留着，「撤销」「退回」「有用」「没用」不摆；本人照旧摆", async () => {
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("receipt", 看别人);
    await page.getByText("画像已写入").waitFor();
    expect(await page.getByText("规模：空 → 大").count()).toBe(1);
    for (const 字 of [/^撤销$/, /^退回/, /^有用$/, /^没用$/]) expect(await 钮(page, 字).count(), `看别人 ${看别人} ${字}`).toBe(看别人 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("设置回收站：看别人时照常翻页，「恢复」「彻底删除」灰着；本人照常能点", async () => {
  const 条目 = Array.from({ length: 51 }, (_, i) => ({ 表: "Customer", id: `c${i}`, 名称: `删掉的第${i}位`, deletedAt: "2000-01-01T02:00:00.000Z", 剩几天: 9 }));
  for (const 看别人 of 两视角) {
    const { page, errors } = await 开("trash", 看别人, { 回收站列表动作: { ok: true, 条目, 能彻底删除: true } });
    await page.getByText("删掉的第0位").waitFor();
    for (const 字 of [/^恢\s*复$/, /更多操作$/]) expect /* 彻底删除在「⋯」里（T-1091） */(await 钮(page, 字).first().isDisabled(), `看别人 ${看别人}`).toBe(看别人);
    await page.locator(".ant-pagination-next button").click();
    await page.getByText("删掉的第50位").waitFor();
    expect(errors).toEqual([]); await page.close();
  }
});

it("团队成员的项目数、接收日历的换月和设置：看别人时照常点开；日历里的写开关仍灰着", async () => {
  const 历 = { 今天: "2000-01-01", 夜里: null, 天们: [{ 日: "2000-01-01", 周: 4, 类: "周末", 接收: true, 请假: false, 点: null }], 设置: { 夜间: false, 周末: true, 节假日: false, 请假: false }, 请假段们: [] };
  for (const 看别人 of 两视角) {
    const 成员 = await 开("members", 看别人);
    await 成员.page.getByLabel("甲 的项目分阶段").click();
    await 成员.page.getByTestId("member-stages-u1").waitFor();
    expect(成员.errors).toEqual([]); await 成员.page.close();
    const { page, errors } = await 开("calendar", 看别人, { 读我的接收月历: { ok: true, 历 } });
    const 月 = page.getByTestId("receive-cal-month");
    const 原 = await 月.textContent();
    await page.getByTestId("receive-cal-prev").click();
    expect(await 月.textContent()).not.toBe(原);
    await page.getByTestId("receive-cal-gear").click();
    expect(await page.getByTestId("receive-sw-周末").isDisabled(), `看别人 ${看别人}`).toBe(看别人);
    expect(await page.getByTestId("receive-day-2000-01-01").isDisabled(), `看别人 ${看别人}`).toBe(看别人);
    expect(errors).toEqual([]); await page.close();
  }
});
