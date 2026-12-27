/**
 * T-1220 界面：停用确认框（设置页单个 / 批量、交接页办离职）写明几笔转让会作废；
 * 交接页那一行默认带出停用时作废掉的原接手人；接手人那张待确认卡在数据没了以后消失。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';
    window.__act=(名)=>名==='交接前留别线'?null:名==='停用清点'?{ok:true,原地:{客户:1,项目:0},录音:0,作废转让:['h1','h2']}:{ok:true,message:'好了'};
    const 外=(n)=>{(window.__root??=createRoot(document.getElementById('root'))).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><BusinessProvider value={DEFAULT_BUSINESS}>{n}</BusinessProvider></App></ConfigProvider>)};
    const 行=(id,name)=>({id,name,email:'login-'+id,title:'',role:'SALES',active:true,customerCount:1,oppCount:0,项目阶段:{线索:0,商机:0,订单:0},待认领:0,业务角色:['sales'],系统管理员:{on:false,有线:true},不管设置:false,followCount:0});
    const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:0,拒收过:['接手乙'],客户:[{id:'c1',name:'客户一',项目数:0,原接手:'x',原定:'接手甲'},{id:'c2',name:'客户二',项目数:0}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}];
    const 卡行={id:'h1',kind:'转让',要理由:false,从:'离职甲',给:'接手甲',发起人:'离职甲',自己的:false,way:null,reason:null,个数:{},确认说明:'确认后转给你',客户:['客户一','客户二'],客户总数:2,createdAt:new Date(0).toISOString(),我能确认:true,我能撤回:false,我能改接手人:false,接手人id:'x',状态:'待确认'};
    window.__render=(页)=>{
      if(页==='设置') 外(<MembersTab users={[行('boss','老板'),行('u1','销售甲'),行('u2','销售乙')]} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 用邮箱登录={false} 企业版/>);
      if(页==='交接') 外(<HandoverView 人们={人们} 候选={[{id:'x',name:'接手甲'},{id:'y',name:'接手乙'}]} 项目模式={false} 系统管理员 下属={[{id:'u1',name:'销售甲'}]}/>);
      if(页==='卡') 外(<HandoverPending 等我确认={[卡行]} 我发起的={[]} 候选={[]} 我='x'/>);
      if(页==='转') 外(<TransferBox open 客户名='客户一' 候选={[{value:'x',label:'接手甲'}]} 要申请={false} 提醒='这位正在离职交接，转走后就不交给「接手乙」了' 作废天数={7} 原因选项={[]} 取预览={async()=>null} 做={async()=>({ok:true})} onClose={()=>{}}/>);
      if(页==='卡没了') 外(<HandoverPending 等我确认={[]} 我发起的={[]} 候选={[]} 我='x'/>);
    };
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 话 = "2 笔没确认的客户转让会作废";
const 框 = async (page: Page) => { const m = page.locator(".ant-modal:visible"); await m.waitFor(); return m.innerText(); };

describe.each([1440, 390])("%i 宽", (w) => {
  it("设置页单个停用：确认框写明几笔转让会作废、恢复账号也不回来", async () => {
    const { page, errors } = await 开页(browser, bundle, "设置", w);
    try {
      await page.locator('[aria-label="停用成员 销售甲"]').filter({ visible: true }).first().click();
      const 字 = await 框(page);
      expect(字).toContain(话);
      expect(字).toContain("以后恢复账号，这些转让也不会回来");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("交接页办离职的确认框写明笔数；那一行默认带出原接手人，点一下就交给他", async () => {
    const { page, errors } = await 开页(browser, bundle, "交接", w);
    try {
      const 带出 = page.locator("tr[data-row-key='c1'] .ls-ho-give");
      expect((await 带出.innerText()).replace(/\s/g, "")).toBe("交给接手甲");
      expect((await page.locator("tr[data-row-key='c2'] .ls-ho-give").innerText()).replace(/\s/g, "")).toBe("交接");
      expect(await page.locator("tr[data-row-key='c1']").innerText()).toContain("原来定给「接手甲」");
      expect(await page.locator("tr[data-row-key='c2']").innerText()).not.toContain("原来定给");
      expect(await page.getByTestId("ho-rejected-line").innerText()).toBe("「接手乙」拒收过");
      await 带出.click();
      await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "交接客户").map(([, a]) => a)).toEqual([["a", "c1", "x"]]);
      await page.locator(".ant-select").filter({ hasText: "选成员" }).click();
      await page.locator(".ant-select-item-option", { hasText: "销售甲" }).click();
      await page.getByRole("button", { name: "办离职" }).click();
      expect(await 框(page)).toContain(话);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("离职交接中的客户开转让框：先写明转走就不交给原定的人，「转让」照样能点（不拦）", async () => {
    const { page, errors } = await 开页(browser, bundle, "转", w);
    try {
      expect(await page.getByTestId("transfer-offboard-note").innerText()).toBe("这位正在离职交接，转走后就不交给「接手乙」了");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("接手后少转了：回执写明哪几位，行上的位数改成真转来的（T-1226）", async () => {
    const { page, errors } = await 开页(browser, bundle, "卡", w);
    try {
      const 说 = "原来这笔是 2 位客户，少转了 1 位：客户二";
      await page.evaluate((说) => { (window as unknown as { __act: unknown }).__act = () => ({ ok: true, 客户: 1, 说, 现名单: ["客户一"], 接手: { 总数: 1, 客户: [{ id: "c1", name: "客户一" }] } }); }, 说);
      await page.getByTestId("cu-handover-toggle").click();
      await page.getByRole("button", { name: "确认接手" }).click();
      await page.getByText(说).waitFor();
      await page.evaluate(() => (window as unknown as { __render: (x: string) => void }).__render("卡没了"));
      await expect.poll(() => page.getByTestId("cu-ho-names-h1").innerText()).toContain("1 位客户");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("接手人那张待确认卡：这笔作废、刷新拿到空列表后整条消失", async () => {
    const { page, errors } = await 开页(browser, bundle, "卡", w);
    try {
      await page.getByTestId("cu-handover").waitFor();
      await page.evaluate(() => (window as unknown as { __render: (x: string) => void }).__render("卡没了"));
      await expect.poll(() => page.getByTestId("cu-handover").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
});

it("设置页批量停用：两位清点到同一笔只数一次", async () => {
  const { page, errors } = await 开页(browser, bundle, "设置", 1440);
  try {
    for (const 名 of ["销售甲", "销售乙"]) await page.locator(".member-table tr.ant-table-row", { hasText: 名 }).locator(".ant-checkbox-input").check();
    await page.locator('[data-set-id="member.deactivate_bulk"]').click();
    expect(await 框(page)).toContain(话);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
