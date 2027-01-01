import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
import { 要移交话, 移交中灰话 } from "@/lib/biz-core/project-handover-text";
/* T-1777 项目页单独转让：本人转自己的先说要审核再确认；移交没走完时写等谁、能撤回、别的入口灰着；看别人时不摆撤回 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "project-detail-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  // 教练主题（11-17）的动作：服务端那串（prisma、通知）进不了浏览器包
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
  // 发起项目移交记下入参，回「待审核」；另一份移交动作照旧空跑
  for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, 文.endsWith("project-handover-actions.ts") ? "export const 发起项目移交=async(...a)=>{(window.__发移交||=[]).push(a);return{ok:true,移交:'待审核'}};" : ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新&&window.__刷新()},push(u){window.__push=u;window.__走时记号=window.__在离开?.(location.pathname)},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "/* 顺序同真的 next/link：a 自己的 onClick 里就跳，外层冒泡再拦来不及 */export default function L({prefetch,onClick,...p}){return <a {...p} onClick={e=>{onClick&&onClick(e);if(!window.__跳||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();window.__跳.push(p.href)}}/>}");
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", `export const 填项目结算=async(...a)=>{(window.__填结算||=[]).push(a);if(window.__填结算抛)throw new Error('断网');return window.__填结算回??{ok:true,变了:true,状态:'待确认'}};export const 确认项目结算=async(...a)=>{(window.__确认结算||=[]).push(a);await new Promise(r=>setTimeout(r,60));if(window.__确认结算抛)throw new Error('断网');return window.__确认结算回??{ok:true,变了:true,状态:'已确认',固定了提成:true}};export const 撤销项目结算确认=async(...a)=>{(window.__撤销结算||=[]).push(a);if(window.__撤销结算抛)throw new Error('断网');return window.__撤销结算回??{ok:true,变了:true,状态:'待确认',退回提成:1}};export const 改项目已开票金额=async(...a)=>{(window.__改开票||=[]).push(a);return window.__改开票回??{ok:true,变了:true,状态:'已确认'}};`));
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.{1,2}\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `const f=${空跑};export const 看板推进预检=async(...a)=>{(window.__预检||=[]).push(a);return window.__预检回??{ok:true,还差:[]}},改项目节点=async(...a)=>{(window.__改节点||=[]).push(a);return window.__改节点回??{ok:true}},记完成节点被拦=async(...a)=>{(window.__被拦||=[]).push(a)},终止项目进程=async(...a)=>{(window.__终止||=[]).push(a);return window.__终止回??{ok:true}},勾项目交付=f,勾项目已开票=async(...a)=>{(window.__开票||=[]).push(a);return window.__开票回??{ok:true,变了:true}},删除项目=f,放回项目公海=async(...a)=>{(window.__放回||=[]).push(a);return{ok:true}},项目放回额度预告=async(...a)=>window.__放回预告??{会挂起:0,已用:0,审批人:null},领取项目=f,记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return window.__记沟通回??{ok:true,followUpId:'fx'}},判MQLAction=f,线索初判Action=f,市场复核Action=f,销售终验Action=f,总管理终判Action=f,销售认领Action=f,撤回验证Action=f,编辑项目=async(...a)=>{(window.__编辑||=[]).push(a);return window.__编辑回||{ok:true}},改项目画像Action=async(...a)=>{(window.__画像存||=[]).push(a);return window.__画像回||{ok:true}},改项目沟通=async(...a)=>{(window.__改沟通||=[]).push(a);return window.__改沟通回??{ok:true}},删项目沟通=async(...a)=>{(window.__删沟通||=[]).push(a);return{ok:true}},加项目组员=f,换项目组员角色=f,移出项目组员=f;`));
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=async(...a)=>{(window.__存底价||=[]).push(a);if(window.__存底价抛)throw new Error('断网');return window.__存底价回??{ok:true,变了:true}},存提成分配=f,更正实际提成=f;`);
  // 定时分配（11-17）改 / 取消 / 现在分：服务端那串（prisma、通知）进不了浏览器包
  stub(/schedule-actions$|(^|\/)schedule-actions$/, 补全动作桩("src/actions/schedule-actions.ts", `const f=${空跑};export const 改定时分配=f,取消定时分配=f,定时分配现在分=f;`));
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=async(...a)=>{(window.__记回款||=[]).push(a);return window.__记回款回??{ok:true}},删回款=async(...a)=>{(window.__删回款||=[]).push(a);return window.__删回款回??{ok:true}}; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/actions/project-readonly-card-actions.ts", "export const 打开客户只读卡Action=async(...a)=>{(window.__开卡||=[]).push(a);return window.__卡结果??{ok:false,error:'打不开'}};"));
  stub(/contract-actions$/, 补全动作桩("src/actions/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
  stub(/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/follow-draft-actions$/, `export const parseFollowUpDraft=async()=>({ok:false,error:"未启用"});`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=async(...a)=>{(window.__身份存||=[]).push(a);return{ok:true}},解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=async(...a)=>{(window.__角色存||=[]).push(a);return{ok:true}},解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/favorite-actions$|^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  stub(/lib\/enterprise\/cross-line-preview$/, "export const 跨线预看=async(...a)=>{(window.__跨看||=[]).push(a);return{位们:window.__跨位??[],能发起:true,拒:null}};");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  // T-1116：渠道级联框真页面是分包载入的。window.__级联慢 时停在和 ChannelPicker 一样的置灰占位框，测试调 __放级联() 才换成真框
  stub(/^\.\/ChannelCascader$/, "import {useEffect,useState} from 'react';import 真 from '@/components/ChannelCascader';export default function C(p){const [好,set]=useState(!window.__级联慢);useEffect(()=>{window.__放级联=()=>set(true)},[]);return 好?<真 {...p}/>:<input disabled aria-label='渠道选择正在载入'/>}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {原因手写Provider} from '@/components/ReasonWriteGate';import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {切换视图Provider} from '@/components/ViewAsContext';
    const root=createRoot(document.getElementById('root'));
    const 基={id:'p1',name:'示例项目',remark:null,amount:1000,currency:'CNY',customer:{id:'c1',name:'示例客户',school:'示例单位'},contact:null,来源线索:null,原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'组长甲',creatorName:'组长甲',createdAt:'2023-11-01T00:00:00.000Z',historyOwners:[],
      phase:'订单',node:'生产备货',result:null,exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:true,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],nextStepAt:null,回收日:null,expectedDealAt:null,要下一步:true,必填:null,不给推:null,能改节点:true,能转让:true,能删:true,
      balanceSettled:false,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:false,acceptancePassedBy:null,acceptancePassedAt:null,logs:[],followUps:[],members:[],删前清点:{留痕:0,组员:0,沟通:0},企业版:true,能记沟通:true,提成:null};
    window.__页=(x,看别人)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><原因手写Provider 门槛={null}><切换视图Provider value={看别人}><ProjectDetail key={JSON.stringify([x,看别人])} p={{...基,...x}} 能改={true} 候选={[{id:'qa',name:'组长甲',email:'qa@x.test'},{id:'u3',name:'接手乙',email:'u3@x.test'}]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={{们:[],能发:true,默认:{默认类型:'中度卡点',默认影响:'短期不影响'},原因们:['价格']}}/></切换视图Provider></原因手写Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(x: object, 看别人 = false) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(1_700_000_000_000));
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/projects/[id]/timeline.css") }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([v, o]) => (window as unknown as { __页: (x: object, o: boolean) => void }).__页(v as object, o as boolean), [x, 看别人] as const);
  await page.getByText("进程变更").first().waitFor();
  return { page, errors };
}
const 记下 = (page: Page) => page.evaluate(() => { const w = window as unknown as { __发移交?: unknown[][]; __编辑?: unknown[]; __push?: string }; return { 发: w.__发移交 ?? [], 编辑: w.__编辑 ?? [], push: w.__push ?? null }; });

describe("项目页单独转让（T-1777）", () => {
  it("转让框按转法说明；先审核点确认只发起移交，框关、不走开、原处写已送审", async () => {
    for (const 转让要 of ["直接确认", undefined, "先审核"] as const) {
      const { page, errors } = await open(转让要 ? { 转让要 } : {});
      await page.getByRole("button", { name: "项目转让" }).click();
      const 框 = page.getByRole("dialog", { name: "项目转让" });
      const 选 = 框.getByRole("combobox", { name: "转给谁" }); // 输名字按回车选：机器忙时点下拉项会点空
      await 选.click();
      await 选.fill("接手乙");
      await page.locator(".ant-select-item-option-active").filter({ hasText: "接手乙" }).waitFor();
      await 选.press("Enter");
      await 框.getByText(/确认转给 接手乙/).waitFor();
      const 话 = await 框.innerText();
      expect(话).toContain(转让要 ? 要移交话(转让要) : "转了不能撤销");
      if (转让要) expect(话).not.toContain("转了不能撤销");
      expect(await 框.getByRole("textbox", { name: "转让理由" }).count()).toBe(转让要 ? 1 : 0);
      if (转让要 === "先审核") {
        await 框.getByRole("textbox", { name: "转让理由" }).fill("  换区域  ");
        await 框.getByRole("button", { name: "确认转让" }).click();
        await 框.waitFor({ state: "hidden" });
        await page.getByText("已送直属上级审核").waitFor();
        const r = await 记下(page);
        expect(r.发).toEqual([[["p1"], "u3", { p1: "qa" }, [], "换区域"]]);
        expect(r.编辑).toEqual([]);
        expect(r.push).toBeNull();
      }
      expect(errors).toEqual([]);
      await page.close();
    }
  }, 60_000);

  it("移交中：本人看写在等谁、入口灰着写原因、有撤回；看别人时没有撤回", async () => {
    const 移交中 = { id: "h1", 给: "接手乙", 位数: 1, 审核中: true as const, 审核人: ["经理丙"], 能撤: true };
    const { page, errors } = await open({ 转让要: "先审核", 移交中 });
    const 行 = page.getByTestId("handover-waiting");
    expect(await 行.innerText()).toContain("移交给「接手乙」，等经理丙审核");
    expect(await 行.getByRole("button", { name: /撤\s*回/ }).count()).toBe(1);
    const 灰话 = 移交中灰话(移交中);
    for (const name of ["项目转让", "项目退回公海"]) {
      const 钮 = page.getByRole("button", { name });
      expect(await 钮.isDisabled()).toBe(true);
      await 钮.hover({ force: true });
      await page.getByRole("tooltip").filter({ hasText: 灰话 }).last().waitFor();
      await page.mouse.move(0, 0);
      await page.getByRole("tooltip").filter({ hasText: 灰话 }).first().waitFor({ state: "hidden" });
    }
    await page.getByRole("button", { name: "项目的更多操作" }).click();
    const 删 = page.getByRole("menuitem", { name: /删除项目/ });
    expect(await 删.getAttribute("aria-disabled")).toBe("true");
    expect(await 删.innerText()).toContain(灰话);
    expect(errors).toEqual([]);
    await page.close();

    const 别 = await open({ 转让要: "先审核", 移交中 }, true);
    expect(await 别.page.getByTestId("handover-waiting").innerText()).toContain("移交给「接手乙」");
    expect(await 别.page.getByTestId("handover-waiting").getByRole("button").count()).toBe(0);
    expect(别.errors).toEqual([]);
    await 别.page.close();
  }, 60_000);
});
