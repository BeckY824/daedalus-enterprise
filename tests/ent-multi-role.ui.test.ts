/**
 * 设置 → 成员与部门：业务角色多选（10-27 会议，服务端见 ent-multi-role.test.ts）。
 * 单 3 起角色不在行内改了：点成员行开右侧抽屉（data-testid=member-drawer），抽屉里的角色框 aria-label「{名} 的角色」，保存键 data-set-id=member.drawer.save。
 *
 *   兼两个角色的人显示两个标签；再加一个，保存交上去是规整的逗号串
 *   清空（删掉最后一个）不交：框里还留着，保存键不可点
 *   非老板：选项里没有总管理、管理员；老板有
 *   Windows 1024 / 1280 / 1366：抽屉里多个标签不横向撑出，角色框点得中
 * 「可标已开票」卡仍在 OrgTab（org-invoice-markers）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
const 长名 = "某某超长名字的业务员".repeat(3);
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const 长=${JSON.stringify(长名)};
    const 行=(id,name,角色)=>({id,name,email:id,title:'',role:'SALES',active:true,customerCount:1,oppCount:0,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:3});
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    // 开票：「可标已开票」卡多摆几位不能选的人——销售、管理员、销售教练、只看某人的，外加一位已在名单里后来改成教练的；
    // 候选（系统管理员和财务的）由服务端算好给：a 当系统管理员、g 当财务部门的
    // 通讯录同步卡挂上就会拉概况（读 .来源们 / .角色们）：套件默认回 {ok:true} 会让它读空报错，给一个空概况
    window.__act=(n)=>n==='飞书表概况'?{ok:false,error:'没接'}:n==='通讯录概况'?{ok:true,角色们:[],来源们:[]}:{ok:true};
    window.__render=({是老板,开票,财务开})=>{
      const 成员=[人('a',长,'sales_mgr,marketing_mgr'),人('b','小王','sales'),...(开票?[人('c','管理员甲','admin'),人('d','教练甲','coach'),人('e','只看甲','sales'),人('f','旧名单人','coach'),人('g','财务甲','sales')]:[])];
      const 们=成员.map(m=>行(m.id,m.name,m.bizRole.split(',')));
      const 组织={部门:[],成员,能改:true,是老板,
        ...(开票?{只看某人:{e:'b'},可标已开票:['f','h'],可标已开票停用:[{id:'h',name:'离职甲'}],可标已开票候选:['a','g'],财务管理开:!!财务开}:{}),
        规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{maxWidth:1100}}>
        <MembersTab users={们} me={{id:'a',name:长,email:'a',role:'SALES',title:'',avatar:null}} isAdmin 用邮箱登录={false} 企业版 下属可停用={[]} 部门={组织.部门} 组织={组织}/>
        {开票 && <OrgTab value={组织}/>}
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(是老板: boolean, width = 1366, 开票 = false, 财务开 = false) {
  const { page, errors } = await 开页(browser, bundle, { 是老板, 开票, 财务开 }, width);
  await page.locator(".member-table tr.ant-table-row").first().waitFor();
  return { page, errors };
}
/** 点成员行开右侧抽屉（同 ent-settings-members-tree.ui：点第 3 列，避开姓名按钮和勾选框） */
const 开抽屉 = async (page: Page, name: string) => {
  await page.locator(".member-table tr.ant-table-row", { hasText: name }).locator("td").nth(2).click();
  await page.getByTestId("member-drawer").waitFor();
  // 抽屉是从右侧滑入的：等滑完（外壳不再有位移）再量，否则负载高时量到滑动中途的位置（CI 量过 1762 > 1366）
  await expect.poll(() => page.locator(".ant-drawer-content-wrapper").last().evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m41), { timeout: 10_000 }).toBe(0);
};
const 保存 = (page: Page) => page.locator('[data-set-id="member.drawer.save"]');
const 设成员调用 = async (page: Page) => (await 调用们(page)).filter(([n]) => n === "设成员");
const 角色框 = (page: Page, name: string) => page.getByTestId("member-drawer").locator(".ant-select-multiple", { has: page.getByLabel(`${name} 的角色`) });
/*
  负载高时下拉偶尔没开、或开了又被收起（CI 和本机连跑都挂过）：没开就再点，直到一次读到的选项里有「市场管理」，返回这次读到的。
  「开没开」看输入框的 aria-expanded，不看下拉层露没露出来（10-28 单测片负载高时 10 秒都没读到选项）：
  点下去之后框已经是开着的，下拉层要等渲染、对位、入场动画才算「看得见」，慢的时候过了一轮还没出来；
  原来这时又点一下，而点选择框是「开 / 关」来回切的，等于亲手把它关上，下一轮再开、再关……
  现在只在它确实关着时才点；开着就等选项画出来再读。整段给 30 秒，用到它的用例自己放宽到 60 秒
*/
const 展开 = async (page: import("playwright").Page, name: string) => {
  const 框 = page.getByLabel(`${name} 的角色`);
  const 选项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
  let 字: string[] = [];
  await expect.poll(async () => {
    if ((await 框.getAttribute("aria-expanded")) !== "true") await 框.click();
    await 选项.first().waitFor({ timeout: 3_000 }).catch(() => {});
    // 每项第二行是「能做什么」（10-30），只取第一行的角色名
    字 = (await 选项.allInnerTexts()).map((t) => t.split("\n")[0]);
    return 字;
  }, { timeout: 30_000, interval: 300 }).toContain("市场管理");
  return 字;
};
const 慢 = 60_000;

it("兼两个角色显示两个标签；再加一个，保存交上去是规整的逗号串", async () => {
  const { page, errors } = await open(true);
  try {
    await 开抽屉(page, 长名);
    const 框 = 角色框(page, 长名);
    expect(await 框.locator(".ant-select-selection-item").allInnerTexts()).toEqual(["销售管理", "市场管理"]);
    await 展开(page, 长名);
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^销售成员/ }).click();
    await 保存(page).click();
    await page.getByTestId("member-drawer").waitFor({ state: "detached" });
    expect(await 设成员调用(page)).toEqual([["设成员", ["a", { bizRole: "sales_mgr,sales,marketing_mgr" }]]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 慢);

it("删掉最后一个角色：不交，框里还留着，保存键点不了", async () => {
  const { page, errors } = await open(true);
  try {
    await 开抽屉(page, "小王");
    const 框 = 角色框(page, "小王");
    await 框.locator(".ant-select-selection-item-remove").click();
    await page.waitForTimeout(300);
    expect(await 设成员调用(page)).toEqual([]);
    expect(await 框.locator(".ant-select-selection-item").allInnerTexts()).toEqual(["销售成员"]);
    expect(await 保存(page).isDisabled()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("非老板的选项里没有总管理、管理员；老板有", async () => {
  for (const [是老板, 有] of [[false, 0], [true, 1]] as const) {
    const { page, errors } = await open(是老板);
    try {
      await 开抽屉(page, "小王");
      const 字 = await 展开(page, "小王");
      expect(字.filter(t => t === "总管理").length).toBe(有);
      expect(字.filter(t => t === "管理员").length).toBe(有);
      expect(字).toContain("市场管理");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 慢);

it.each([1024, 1280, 1366])("Windows %ipx：抽屉里多个标签和超长名字不横向撑出，角色框点得中", async (w) => {
  const { page } = await open(true, w);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 开抽屉(page, 长名);
    const 框 = 角色框(page, 长名);
    await 框.scrollIntoViewIfNeeded();
    const box = (await 框.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(w);
    const 点中 = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-testid='member-drawer'] .ant-select-multiple"), [box.x + box.width / 2, box.y + box.height / 2]);
    expect(点中).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

it("名单卡开 / 关对照：「财务管理」关着叫「可标已开票」、没有财务名单说明；开着叫「财务名单」并写明能填结算、确认", async () => {
  for (const 开 of [false, true]) {
    const { page, errors } = await open(true, 1366, true, 开);
    try {
      const 卡 = page.getByTestId("org-invoice-markers");
      await 卡.waitFor();
      expect((await 卡.locator(".ant-card-head-title").innerText()).trim()).toBe(开 ? "财务名单" : "可标已开票");
      expect(await 卡.getByLabel(开 ? "财务名单" : "可标已开票").count()).toBeGreaterThan(0);
      expect(await page.getByTestId("org-finance-roster-note").count()).toBe(开 ? 1 : 0);
      if (开) expect(await page.getByTestId("org-finance-roster-note").innerText()).toContain("填结算");
      else expect(await 卡.innerText()).not.toContain("结算");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 慢);

it("可标已开票：只列系统管理员和财务（服务端给的候选），销售、只读管理员、销售教练、只看某人的人不在选项里；已在名单里后来不能选的照留一项、标明请去掉", async () => {
  const { page, errors } = await open(true, 1366, true);
  try {
    const 卡 = page.getByTestId("org-invoice-markers");
    expect(await 卡.locator(".ant-select-selection-item").allInnerTexts()).toEqual(["旧名单人（不能标，请去掉）", "离职甲（已停用，请去掉）"]);
    expect(await 卡.locator(".ant-select-selection-item span[title]").first().getAttribute("title")).toBe("已不符合条件（调出了财务、改了角色或设了只看某人），勾不进去");
    expect(await 卡.locator(".ant-select-selection-item span[title]").nth(1).getAttribute("title")).toBe("已停用（离职），不能再标已开票，请去掉；他之前勾的照旧留");
    const 框 = page.getByLabel("可标已开票");
    const 选项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
    let 字: string[] = [];
    await expect.poll(async () => {
      if ((await 框.getAttribute("aria-expanded")) !== "true") await 框.click();
      await 选项.first().waitFor({ timeout: 3_000 }).catch(() => {});
      字 = await 选项.allInnerTexts();
      return 字;
    }, { timeout: 30_000, interval: 300 }).toContain("财务甲");
    expect(字).toEqual([长名, "旧名单人（不能标，请去掉）", "财务甲", "离职甲（已停用，请去掉）"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 慢);
