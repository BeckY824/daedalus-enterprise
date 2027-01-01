/**
 * T-1816 甲：成员抽屉的「能用教练」开关。写入走现有动作（这里是桩）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 行=(id,name)=>({id,name,email:'login-'+id,title:'销售',role:'SALES',active:true,customerCount:1,oppCount:0,项目阶段:{线索:0,商机:0,订单:0},待认领:0,业务角色:['sales'],系统管理员:false,followCount:0});
    const 人=(id,name,line,bothLines)=>({教练关了:id==='u3'||undefined,id,name,deptId:null,bizRole:'sales',line,bothLines,managerId:null,dottedManagerId:null});
    window.__render=({宽,没装})=>{if(没装)document.documentElement.dataset.packsOff='教练';
      const 组织={部门:[],成员:[人('u1','两边甲',null,true),人('u2','没设乙',null,false),人('u3','内贸丙','内贸',false)],能改:true,是老板:true,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={[行('u1','两边甲'),行('u2','没设乙'),行('u3','内贸丙')]} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 企业版 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开抽屉 = async (名: string, 没装 = false) => {
  const w = 1366;
  const r = await 开页(browser, bundle, { 宽: 886, 没装 }, w);
  await r.page.locator(".member-table tr.ant-table-row", { hasText: 名 }).locator("td").nth(2).click();
  await r.page.getByTestId("member-drawer").waitFor();
  return r;
};
const 开关 = (page: Page) => page.locator('[data-set-id="org.member.coach"]');

it.each([["没设乙", "true"], ["内贸丙", "false"]])("%s：开关 %s", async (名, 开着) => {
  const { page, errors } = await 开抽屉(名);
  try {
    expect(await 开关(page).getAttribute("aria-checked")).toBe(开着);
    expect(await page.getByTestId("member-drawer").innerText()).toContain("关了以后，TA 的录音不点评，麦麦也不给 TA 用教练打法");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([["没设乙", "u2", false], ["内贸丙", "u3", true]])("%s 拨一下：只传 canCoach", async (名, id, 值) => {
  const { page, errors } = await 开抽屉(名);
  try {
    await 开关(page).click();
    await page.locator(".member-drawer-foot .ant-btn-primary").click();
    await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "设成员").length).toBe(1);
    expect((await 调用们(page)).find(([n]) => n === "设成员")![1]).toEqual([id, { canCoach: 值 }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没装教练包：不显示开关", async () => {
  const { page, errors } = await 开抽屉("没设乙", true);
  try {
    expect(await 开关(page).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
