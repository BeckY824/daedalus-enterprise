/**
 * T-1755 乙：成员抽屉的业务线分清「两边都做」和「没设」。写入走现有动作（这里是桩）。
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
    const 人=(id,name,line,bothLines)=>({id,name,deptId:null,bizRole:'sales',line,bothLines,managerId:null,dottedManagerId:null});
    window.__render=({宽})=>{
      const 组织={部门:[],成员:[人('u1','两边甲',null,true),人('u2','没设乙',null,false),人('u3','内贸丙','内贸',false)],能改:true,是老板:true,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={[行('u1','两边甲'),行('u2','没设乙'),行('u3','内贸丙')]} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 企业版 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开抽屉 = async (名: string, w = 1366) => {
  const r = await 开页(browser, bundle, { 宽: w < 768 ? w - 24 : Math.min(w - 480, 1200) }, w);
  await r.page.locator(".member-table tr.ant-table-row", { hasText: 名 }).locator("td").nth(2).click();
  await r.page.getByTestId("member-drawer").waitFor();
  return r;
};
const 框 = (page: Page) => page.locator('.ant-select[data-set-id="org.member.line"], [data-set-id="org.member.line"]').first();
const 框字 = async (page: Page) => (await 框(page).innerText()).trim();
const 下拉项 = (page: Page) => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option");
const 选线 = async (page: Page, 字: string) => { await 框(page).click(); await 下拉项(page).filter({ hasText: 字 }).click(); };
const 存 = async (page: Page) => {
  await page.locator(".member-drawer-foot .ant-btn-primary").click();
  await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "设成员").length).toBe(1);
  return (await 调用们(page)).find(([n]) => n === "设成员")![1];
};

it.each([["两边甲", "两边都做"], ["没设乙", "没设"], ["内贸丙", "内贸"]])("%s 打开抽屉显示「%s」，下拉四项", async (名, 字) => {
  const { page, errors } = await 开抽屉(名);
  try {
    expect(await 框字(page)).toBe(字);
    await 框(page).click();
    expect((await 下拉项(page).allInnerTexts()).map((t) => t.trim())).toEqual(["两边都做", "内贸", "外贸", "没设"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([
  ["没设乙", "两边都做", "u2", { line: null, bothLines: true }],
  ["两边甲", "内贸", "u1", { line: "内贸", bothLines: false }],
  ["两边甲", "没设", "u1", { line: null, bothLines: false }],
  ["内贸丙", "两边都做", "u3", { line: null, bothLines: true }],
])("%s 改成「%s」：两格一起传", async (名, 字, id, 改) => {
  const { page, errors } = await 开抽屉(名);
  try {
    await 选线(page, 字);
    expect(await 存(page)).toEqual([id, 改]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("老数据空着：下拉停在没设，只改部门以外的东西时不带业务线那两格", async () => {
  const { page, errors } = await 开抽屉("没设乙");
  try {
    await 选线(page, "内贸");
    await 选线(page, "没设");
    await page.locator('[data-set-id="org.member.boss"]').first().click();
    await 下拉项(page).filter({ hasText: "内贸丙" }).click();
    expect(await 存(page)).toEqual(["u2", { managerId: "u3" }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 宽：下拉四项和框里的字不截断，页面不横滚", async () => {
  const { page, errors } = await 开抽屉("两边甲", 390);
  try {
    const 截了 = (sel: string) => page.locator(sel).evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    await 框(page).click();
    await 下拉项(page).first().waitFor();
    expect(await 下拉项(page).count()).toBe(4);
    expect(await 截了(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content")).toBe(0);
    expect(await 框字(page)).toBe("两边都做");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
