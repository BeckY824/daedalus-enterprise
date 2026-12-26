/**
 * 设置 → 成员与部门（部门树）：改部门名前的提醒（B-09）。旧名是线索分配按名兜底在用的（营销企划部、带「档口」的）：
 * 第一次点保存先出一句白话提示、不保存；再点「仍然保存」才存；改字或取消提示就收；别的部门照旧一下存。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 行=(id,name,角色)=>({id,name,email:id,title:'',role:'SALES',active:true,customerCount:1,oppCount:0,业务角色:角色,followCount:3});
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__render=({能改})=>{
      const 部门=[{id:'d1',name:'营销企划部',parentId:null,sort:0},{id:'d2',name:'内贸一组',parentId:null,sort:1}];
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><MembersTab users={[行('a','某某超长名字的业务员'.repeat(3),['sales_mgr']),行('b','小王',['sales'])]}
        me={{id:'a',name:'a',email:'a',role:'SALES',title:'',avatar:null}} isAdmin={能改} 用邮箱登录={false} 企业版 部门={部门}
        组织={{部门,成员:[人('a','某某超长名字的业务员'.repeat(3),'sales_mgr'),人('b','小王','sales')],能改,是老板:true,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}}}/></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(能改: boolean, width = 1366) {
  const r = await 开页(browser, bundle, { 能改 }, width);
  await r.page.getByTestId("org-depts").waitFor();
  return r;
}

/** 部门行的操作收进「⋯」（T-1091） */
async function 改名(page: Page, 名: string) {
  await page.locator(".team-dept-row", { hasText: 名 }).locator('[data-set-id="org.dept.more"]').click();
  await page.locator('.ant-dropdown:not(.ant-dropdown-hidden):not([class*="-leave"]) .ant-dropdown-menu-item', { hasText: "改名、换上级" }).click(); // 上一行收着的菜单不算
}

it("营销企划部改名：先提示不保存，再点才存；改字、取消提示收起；普通部门直接存", async () => {
  const { page, errors } = await open(true);
  try {
    const 改们 = () => page.evaluate(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).filter(([n]) => n === "改部门").map(([, a]) => a));
    const 行 = (名: string) => page.locator(".team-dept-row", { hasText: 名 });
    await 改名(page, "营销企划部");
    const 框 = page.getByLabel("部门名字");
    await 框.fill("市场推广部");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    const 提示 = page.getByTestId("dept-rename-warn");
    await 提示.waitFor();
    expect(await 提示.innerText()).toContain("需要联系我们");
    expect(await 改们()).toEqual([]);
    await 框.fill("市场推广部二");
    expect(await 提示.count()).toBe(0);
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await 提示.waitFor();
    await page.locator(".team-dept-edit .ant-btn-primary", { hasText: "仍然保存" }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).filter(([n]) => n === "改部门").length === 1);
    expect(await 改们()).toEqual([["d1", { name: "市场推广部二", parentId: null }]]);
    await 改名(page, "内贸一组");
    await 框.fill("内贸二组");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).filter(([n]) => n === "改部门").length === 2);
    expect(await 提示.count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("提示出来后按 Esc / 换别的部门改：提示状态清掉，下一次编辑按钮仍是「保存」", async () => {
  const { page, errors } = await open(true);
  try {
    const 行 = (名: string) => page.locator(".team-dept-row", { hasText: 名 });
    const 框 = page.getByLabel("部门名字");
    await 改名(page, "营销企划部");
    await 框.fill("市场推广部");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await page.getByTestId("dept-rename-warn").waitFor();
    await 框.press("Escape");
    await 改名(page, "内贸一组");
    expect((await page.locator(".team-dept-edit .ant-btn-primary").innerText()).replace(/\s/g, "")).toBe("保存");
    // 提示出来后直接点别的部门「改」，同样清掉
    await 改名(page, "营销企划部");
    await 框.fill("市场推广部");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await page.getByTestId("dept-rename-warn").waitFor();
    await 改名(page, "内贸一组");
    expect((await page.locator(".team-dept-edit .ant-btn-primary").innerText()).replace(/\s/g, "")).toBe("保存");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
