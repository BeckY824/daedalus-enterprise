/**
 * T-1477 界面：恢复确认框里的入职日期、成员资料「入职日期」、「就用这天」。1280 和 390 两个宽度。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 行=(id,name,角色,多={})=>({id,name,email:'login-'+id,title:'销售',role:'SALES',active:true,customerCount:0,oppCount:0,项目阶段:{线索:0,商机:0,订单:0},待认领:0,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:0,飞书已绑:false,...多});
    const 人=(id,name,bizRole)=>({id,name,deptId:'d1',bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__render=({宽,能改=true})=>{
      const 们=[行('boss','老板',['director'],{入职日期:null}),行('u1','销售甲',['sales'],{入职日期:null,恢复过日:'2000-03-01'}),行('u2','销售乙',['sales'],{入职日期:'2000-02-01'}),行('u4','走了的丁',['sales'],{active:false,上次离职日:'2000-02-10'})];
      const 组织={部门:[{id:'d1',name:'内贸',parentId:null,sort:0}],成员:[人('boss','老板','director'),人('u1','销售甲','sales'),人('u2','销售乙','sales')],能改,是老板:能改,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      (window.__root??=createRoot(document.getElementById('root'))).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin={能改} 用邮箱登录={false} 企业版 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (w = 1366, props: object = {}) => {
  const r = await 开页(browser, bundle, { 宽: w < 768 ? w - 24 : Math.min(w - 480, 1200), ...props }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
};
const 行 = (page: Page, 名: string) => page.locator(".member-table tr.ant-table-row", { hasText: 名 });
const 选项 = async (page: Page, 锚: string, 字: string) => {
  await page.locator(`[data-set-id="${锚}"]`).first().click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: 字 }).first().click();
};
const 开抽屉 = async (page: Page, 名: string) => {
  await 行(page, 名).locator("td").nth(2).click();
  await page.getByTestId("member-drawer").waitFor();
};

const 调 = async (page: Page, n: string) => (await 调用们(page)).filter(([x]) => x === n).map(([, a]) => a);
const 等调 = (page: Page, n: string) => page.waitForFunction((名) => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([x]) => x === 名), n);

describe.each([1280, 390])("宽 %i", (宽) => {
  it("恢复框：写上次离职日，入职日期默认今天、不早于离职日，改了按改的传", async () => {
    const { page, errors } = await 开(宽);
    try {
      await 选项(page, "member.status_filter", "已停用");
      await 开抽屉(page, "走了的丁");
      await page.locator('[data-set-id="members.act.memberstab4"]').click();
      const 框 = page.locator(".ant-modal");
      await 框.getByText("上次离职：2000 年 2 月 10 日").waitFor();
      const 日 = 框.getByLabel("入职日期");
      expect(await 日.getAttribute("min")).toBe("2000-02-10");
      expect(await 日.inputValue()).toBe(await 日.getAttribute("max"));
      await 日.fill("2000-03-01");
      await 框.getByRole("button", { name: "恢复", exact: true }).click();
      await 等调(page, "reactivateUser");
      expect(await 调(page, "reactivateUser")).toEqual([["u4", "2000-03-01"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("资料格：没填写「全部都算」；改了才出存钮，传新日期；不横向撑出", async () => {
    const { page, errors } = await 开(宽);
    try {
      await 开抽屉(page, "销售乙");
      const 格 = page.getByTestId("member-tenure");
      expect(await 格.getByLabel("入职日期").inputValue()).toBe("2000-02-01");
      expect(await 格.getByRole("button", { name: "存入职日期" }).count()).toBe(0);
      await 格.getByLabel("入职日期").fill("");
      await 格.getByText("没填（全部都算）").waitFor();
      await 格.getByLabel("入职日期").fill("2000-03-02");
      await 格.getByRole("button", { name: "存入职日期" }).click();
      await 等调(page, "改入职日期Action");
      expect(await 调(page, "改入职日期Action")).toEqual([["u2", "2000-03-02"]]);
      expect(await 格.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("恢复过账号、还没填的：提示并「就用这天」", async () => {
    const { page, errors } = await 开(宽);
    try {
      await 开抽屉(page, "销售甲");
      const 格 = page.getByTestId("member-tenure");
      await 格.getByText("3 月 1 日恢复过账号，要从那天算起吗").waitFor();
      await 格.getByRole("button", { name: "就用这天" }).click();
      await 等调(page, "就用恢复那天Action");
      expect(await 调(page, "就用恢复那天Action")).toEqual([["u1"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

it("不能改的人打开别人的抽屉：只读，没有输入框和钮", async () => {
  const { page, errors } = await 开(1280, { 能改: false });
  try {
    await 开抽屉(page, "销售乙");
    const 格 = page.getByTestId("member-tenure");
    expect(await 格.innerText()).toContain("2000-02-01");
    expect(await 格.locator("input, button").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
