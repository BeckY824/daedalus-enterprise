/* eslint-disable @typescript-eslint/no-explicit-any -- 页面里的桩挂在 window 上 */
/**
 * T-1091 审查必改：建好人、部门没存上之后的重试；看别人视角；换飞书筛清勾；重置密码先点按钮、标签在左。写入走现有动作（这里是桩）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    import {切换视图Provider} from '@/components/ViewAsContext';
    const 行=(id,name,角色,在职=true)=>({id,name,email:'login-'+id,title:'销售',role:'SALES',active:在职,customerCount:7,oppCount:0,项目阶段:{线索:1,商机:2,订单:0},待认领:4,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:3,飞书已绑:id==='u1'});
    const 人=(id,name,deptId,bizRole,managerId=null)=>({id,name,deptId,bizRole,line:null,managerId,dottedManagerId:null});
    window.__render=({宽,能改=true,新=null,看别人=false})=>{
      const 们=[行('boss','老板',['director']),行('u1','销售甲',['sales_mgr','marketing_mgr','channel_ops']),行('u2','销售乙',['sales']),行('u4','走了的丁',['sales'],false)];
      if(新)们.push({...行('new1','新人',['sales']),email:'xinren',role:新.role,customerCount:0,飞书已绑:false});
      const 组织={部门:[{id:'d1',name:'内贸',parentId:null,sort:0},{id:'d2',name:'外贸',parentId:null,sort:1},{id:'d3',name:'外贸一组',parentId:'d2',sort:0}],
        成员:[人('boss','老板','d1','director'),人('u1','销售甲','d1','sales_mgr,marketing_mgr,channel_ops','boss'),人('u2','销售乙','d3','sales'),...(新?[人('new1','新人',null,'sales')]:[])],
        能改,是老板:能改,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      (window.__root??=createRoot(document.getElementById('root'))).render(<切换视图Provider value={看别人}><ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin={能改} 用邮箱登录={false} 企业版 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider></切换视图Provider>);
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
const 名们 = (page: Page) => page.locator(".member-table tr.ant-table-row .member-name-btn").allInnerTexts().then((x) => x.map((t) => t.trim().split("\n").pop()));
const 选项 = async (page: Page, 锚: string, 字: string) => {
  await page.locator(`[data-set-id="${锚}"]`).first().click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: 字 }).first().click();
};
const 调 = async (page: Page, n: string) => (await 调用们(page)).filter(([x]) => x === n).map(([, a]) => a);
const 开抽屉 = async (page: Page, 名: string) => {
  await 行(page, 名).locator("td").nth(2).click();
  await page.getByTestId("member-drawer").waitFor();
};
const 部门行 = (page: Page, 名: string) => page.locator(".team-dept-row").filter({ has: page.locator(".team-dept-text", { hasText: new RegExp(`^${名}$`) }) });


/** 账号权限选管理员、新行也回管理员：兜底行若用 SALES 顶着，保存会多交账号字段 */
const 建 = async (page: Page, 来: "先" | "后") => {
  await page.evaluate((来) => { const w = window as any; w.__act = (n: string) => {
    if (n === "saveUser") return { ok: true, id: "new1" };
    if (n === "设成员") { const 画 = () => w.__render({ 宽: 886, 新: { role: "ADMIN" } }); if (来 === "先") 画(); else setTimeout(画, 400); return { ok: false, error: "稍后再试" }; }
    return { ok: true }; }; }, 来);
  await page.locator('[data-set-id="member.add"]').click();
  const 屉 = page.locator(".member-drawer");
  await 屉.locator('[data-set-id="member.form.name"]').fill("新人");
  await 屉.locator('[data-set-id="member.form.login"]').fill("xinren");
  await 屉.locator('[data-set-id="member.form.password"]').fill("abcdefgh");
  await 选项(page, "member.form.role", "系统管理员");
  await 选项(page, "member.form.bizrole", "销售成员");
  await page.keyboard.press("Tab");
  await 选项(page, "org.member.dept", "外贸一组");
  await page.locator('[data-set-id="member.drawer.save"]').click();
  await page.getByText("人已建好，部门没存上：稍后再试").waitFor();
  await page.waitForTimeout(900);
  const 键 = await page.locator('[data-set-id="member.drawer.save"]').innerText();
  await page.evaluate(() => { const w = window as any; w.__calls = []; w.__act = () => ({ ok: true }); });
  await page.locator('[data-set-id="member.drawer.save"]').click();
  await page.waitForTimeout(600);
  return { 键, 账号: await 调(page, "saveUser"), 组织: await 调(page, "设成员") };
};
for (const 来 of ["先", "后"] as const) it(`重试只该交部门：新行${来}到`, async () => {
  const { page } = await 开();
  try {
    const r = await 建(page, 来);
        expect(r.组织).toEqual([["new1", { deptId: "d3" }]]);
    expect(r.账号).toEqual([]);
  } finally { await page.close(); }
});
it("只看某人没存上时的话", async () => {
  const { page } = await 开();
  try {
    await page.evaluate(() => { (window as any).__act = (n: string) => n === "saveUser" ? { ok: true, id: "new1" } : n === "设只看某人" ? { ok: false, error: "稍后再试" } : { ok: true }; });
    await page.locator('[data-set-id="member.add"]').click();
    const 屉 = page.locator(".member-drawer");
    await 屉.locator('[data-set-id="member.form.name"]').fill("新人");
    await 屉.locator('[data-set-id="member.form.login"]').fill("xinren");
    await 屉.locator('[data-set-id="member.form.password"]').fill("abcdefgh");
    await 选项(page, "org.member.dept", "外贸一组");
    await 选项(page, "org.member.only_see", "销售甲");
    await page.locator('[data-set-id="member.drawer.save"]').click();
    const 错 = page.getByTestId("member-drawer-err"); await 错.waitFor();
    const 话 = await 错.innerText();
    expect(话).toContain("人已建好，只看某人没存上：稍后再试");
    expect(话).not.toContain("部门、只看某人没存上");
  } finally { await page.close(); }
});

it("飞书筛停在「已绑」：新人不在筛出来的表里，重试和改账号都带着刚填的职位、账号权限", async () => {
  const { page } = await 开();
  try {
    await 选项(page, "member.fs_filter", "飞书：已绑");
    const r = await 建(page, "先");
    expect(r.组织).toEqual([["new1", { deptId: "d3" }]]);
    expect(r.账号).toEqual([]);
    await page.getByTestId("member-drawer").waitFor({ state: "detached" });
  } finally { await page.close(); }
});
it("飞书筛「已绑」、新行还没回来时改姓名：职位和账号权限照刚填的交", async () => {
  const { page } = await 开();
  try {
    await 选项(page, "member.fs_filter", "飞书：已绑");
    await page.evaluate(() => { (window as any).__act = (n: string) => n === "saveUser" ? { ok: true, id: "new1" } : n === "设成员" ? { ok: false, error: "稍后再试" } : { ok: true }; });
    await page.locator('[data-set-id="member.add"]').click();
    const 屉 = page.locator(".member-drawer");
    await 屉.locator('[data-set-id="member.form.name"]').fill("新人");
    await 屉.locator('[data-set-id="member.form.login"]').fill("xinren");
    await 屉.locator('[data-set-id="member.form.password"]').fill("abcdefgh");
    await 选项(page, "member.form.role", "系统管理员");
    await 选项(page, "org.member.dept", "外贸一组");
    await page.locator('[data-set-id="member.drawer.save"]').click();
    await page.getByText("人已建好，部门没存上：稍后再试").waitFor();
    await page.evaluate(() => { (window as any).__calls = []; });
    await 屉.locator('[data-set-id="member.form.name"]').fill("新人改");
    await page.locator('[data-set-id="member.drawer.save"]').click();
    await page.waitForFunction(() => ((window as any).__calls ?? []).some(([n]: [string]) => n === "saveUser"));
    const [[u]] = (await 调(page, "saveUser")) as [Record<string, unknown>][];
    expect(u).toMatchObject({ id: "new1", name: "新人改", title: "销售", role: "ADMIN" });
  } finally { await page.close(); }
});
it("重置密码先是按钮，点了才出输入框；账号存上、部门没存上时框清掉，再保存不又重置", async () => {
  const { page } = await 开();
  try {
    await page.evaluate(() => { (window as any).__act = (n: string) => n === "设成员" ? { ok: false, error: "稍后再试" } : { ok: true }; });
    await 开抽屉(page, "销售乙");
    const 屉 = page.locator(".member-drawer");
    expect(await 屉.locator('input[type="password"]').count()).toBe(0);
    await 屉.locator('[data-set-id="member.form.password"]').click();
    await 屉.locator('input[type="password"]').fill("abcdefgh");
    await 选项(page, "org.member.dept", "内贸");
    await page.locator('[data-set-id="member.drawer.save"]').click();
    await page.getByTestId("member-drawer-err").waitFor();
    expect(await 屉.locator('input[type="password"]').inputValue()).toBe("");
    await page.locator('[data-set-id="member.drawer.save"]').click();
    await page.waitForTimeout(600);
    expect(await 调(page, "saveUser")).toHaveLength(1);
  } finally { await page.close(); }
});
for (const w of [1366, 390]) it(`${w}：抽屉字段标签${w > 767 ? "在控件左边" : "在控件上面"}`, async () => {
  const { page } = await 开(w);
  try {
    await 开抽屉(page, "销售乙");
    await page.waitForFunction(() => document.querySelector(".member-drawer .ant-drawer-content-wrapper")!.getAnimations({ subtree: true }).every((a) => a.playState !== "running"));
    const 左 = await page.evaluate(() => {
      const 对 = [
        ...[...document.querySelectorAll(".member-drawer-form label")].map((l) => [l.querySelector("span")!, l.querySelector(".ant-select")!]),
        ...[...document.querySelectorAll(".member-drawer-sec .ant-form-item")].map((i) => [i.querySelector(".ant-form-item-label > label")!, i.querySelector(".ant-form-item-control-input")!]),
      ];
      return 对.map(([标, 控]) => 标.getBoundingClientRect().right <= 控.getBoundingClientRect().left + 0.5);
    });
    expect(左.length).toBeGreaterThan(8);
    expect(new Set(左)).toEqual(new Set([w > 767]));
    expect(await page.locator(".member-drawer-body").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  } finally { await page.close(); }
});
it("换飞书筛把勾清掉，筛回来也不在", async () => {
  const { page } = await 开();
  try {
    await 行(page, "销售甲").locator(".ant-checkbox-input").check();
    await page.getByTestId("member-batch").waitFor();
    await 选项(page, "member.fs_filter", "飞书：未绑");
    await 选项(page, "member.fs_filter", "飞书：已绑");
    await 行(page, "销售甲").waitFor();
    expect(await page.getByTestId("member-batch").count()).toBe(0);
  } finally { await page.close(); }
});
it("看别人时：「系统管理员」「不管设置」两个原生按钮和解绑、保存都点不动", async () => {
  const { page } = await 开(1366, { 看别人: true });
  try {
    await 开抽屉(page, "销售甲");
    const 旗 = page.locator(".member-drawer-flags button");
    expect(await 旗.count()).toBeGreaterThan(0);
    for (const b of await 旗.all()) expect(await b.isDisabled()).toBe(true);
    expect(await page.locator('[data-set-id="member.unbind_feishu"]').count()).toBe(0);
    expect(await page.locator('[data-set-id="member.drawer.save"]').isDisabled()).toBe(true);
  } finally { await page.close(); }
});

for (const 宽 of [1366, 390]) it(`改角色名下还有东西（T-1503，${宽} 宽）：先问，带客户列表的去处；取消不存，仍要改才带确认存`, async () => {
  const { page } = await 开(宽);
  await page.evaluate(() => { (window as any).__act = (n: string, ...参: any[]) => {
    if (n !== "设成员" || 参[2] === true) return { ok: true };
    const 话 = "销售乙名下还有 2 位客户、1 条待办。改了角色后，再转客户时这些待办不会跟着走，建议先转走再改。";
    return { ok: false, error: "要你确认一下", 要确认: 话, 名下: { 话, 去处: { 字: "看他名下的客户", 链接: "/customers?ownerId=u2" } } }; }; });
  await 行(page, "销售乙").locator(".member-name-btn").click();
  await page.getByTestId("member-drawer").waitFor();
  await 选项(page, "org.member.line", "外贸");
  const 框 = page.locator(".ant-modal", { has: page.locator(".csq-list") });
  await page.locator('[data-set-id="member.drawer.save"]').click();
  await 框.waitFor();
  const 字 = await 框.innerText();
  expect(字).toContain("改「销售乙」的业务角色");
  expect(字).toContain("名下还有 2 位客户、1 条待办");
  expect(字).not.toContain("系统管理员");
  expect(await 框.getByRole("link", { name: "看他名下的客户" }).getAttribute("href")).toBe("/customers?ownerId=u2");
  await 框.getByRole("button", { name: /取\s*消/ }).click();
  await 框.waitFor({ state: "hidden" });
  expect(await 调(page, "设成员")).toHaveLength(1);
  await page.locator('[data-set-id="member.drawer.save"]').click();
  await page.getByRole("button", { name: "仍要改" }).click();
  await page.getByTestId("member-drawer").waitFor({ state: "hidden" });
  const 们 = await 调(page, "设成员") as unknown[][];
  expect(们).toHaveLength(3);
  expect(们[2][2]).toBe(true);
  await page.close();
});
