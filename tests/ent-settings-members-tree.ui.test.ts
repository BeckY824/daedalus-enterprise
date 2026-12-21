/**
 * 设置 → 成员与部门（单 3）：左部门树（带人数，点部门筛右表）+ 一张成员表 + 右侧抽屉 + 勾选批量条。
 * 写入全走现有 设成员 / 设只看某人（这里是桩，只看调用参数和界面反馈）；窄屏树收成下拉、表不横滚。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 行=(id,name,角色,在职=true)=>({id,name,email:id,title:'',role:'SALES',active:在职,customerCount:1,oppCount:0,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:3});
    const 人=(id,name,deptId,bizRole,managerId=null)=>({id,name,deptId,bizRole,line:null,managerId,dottedManagerId:null});
    window.__render=({宽})=>{
      const 们=[行('boss','老板',['director']),行('u1','销售甲',['sales']),行('u2','销售乙',['sales']),行('u3','销售丙',['sales']),行('u4','走了的丁',['sales'],false)];
      const 组织={部门:[{id:'d1',name:'内贸',parentId:null,sort:0},{id:'d2',name:'外贸',parentId:null,sort:1},{id:'d3',name:'外贸一组',parentId:'d2',sort:0}],
        成员:[人('boss','老板','d1','director'),人('u1','销售甲','d1','sales','boss'),人('u2','销售乙','d3','sales'),人('u3','销售丙',null,'sales')],
        只看某人:{u1:'u4'},只看某人停用:[{id:'u4',name:'走了的丁'}],能改:true,是老板:true,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 用邮箱登录={false} 企业版 下属可停用={[]} 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (w = 1366) => {
  const r = await 开页(browser, bundle, { 宽: Math.min(w - 32, 732) }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
};
const 行数 = (page: Page) => page.locator(".member-table tr.ant-table-row").count();
const 选项 = async (page: Page, 锚: string, 字: string) => {
  await page.locator(`[data-set-id="${锚}"]`).first().click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: 字 }).first().click();
};
const 设成员调用 = async (page: Page) => (await 调用们(page)).filter(([n]) => n === "设成员");

describe("成员与部门：树 + 一张表", () => {
  it("只有一张成员表，树上有人数，点部门筛右表（含下级）", async () => {
    const { page, errors } = await 开();
    try {
      expect(await page.locator(".member-table").count()).toBe(1);
      expect(await 行数(page)).toBe(5);
      expect(await page.locator("[data-testid=org-depts]").innerText()).toMatch(/全部\s*5/);
      await page.locator(".member-tree-item", { hasText: "外贸" }).first().click();
      expect(await 行数(page)).toBe(1);
      await page.locator(".member-tree-item", { hasText: "未分部门" }).click();
      expect(await 行数(page)).toBe(1);
      await page.locator(".member-tree-item", { hasText: "内贸" }).first().click();
      expect(await 行数(page)).toBe(2);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("成员抽屉", () => {
  it("点一行开抽屉，改部门保存：调 设成员 一次、抽屉收起", async () => {
    const { page, errors } = await 开();
    try {
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await 设成员调用(page)).toEqual([["设成员", ["u1", { deptId: "d3" }]]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("T-0676 只看某人的目标已停用：下拉显示「名字（已停用）」不显示编号；不改它保存不调 设只看某人", async () => {
    const { page, errors } = await 开();
    try {
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      const 值 = await page.locator('[data-set-id="org.member.only_see"]').first().innerText();
      expect(值, "只看某人这一格显示的文字").toContain("走了的丁（已停用）");
      expect(值).not.toContain("u4");
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect((await 调用们(page)).filter(([n]) => n === "设只看某人")).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("服务端回 提示：抽屉收起，用 warning 显示那句提示", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "设成员" ? { ok: true, 提示: "销售甲 不再是系统管理员，只管内贸线" } : { ok: true }); });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("td").nth(2).click();
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await page.locator('.set-note[data-tone="提醒"]').innerText()).toContain("不再是系统管理员，只管内贸线");
      expect(await page.locator("body").innerText()).not.toContain("已保存「销售甲」");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("有未存改动时右上角 X 和 Esc 先问放弃；没改动直接关", async () => {
    const { page, errors } = await 开();
    try {
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售乙" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      await page.keyboard.press("Escape");
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售乙" }).locator("td").nth(2).click();
      await 选项(page, "org.member.dept", "内贸");
      await page.locator(".member-drawer .ant-drawer-close").click();
      await page.getByRole("button", { name: "放弃改动" }).waitFor();
      expect(await page.getByTestId("member-drawer").count()).toBe(1);
      await page.getByRole("button", { name: "放弃改动" }).click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await 设成员调用(page)).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("服务端拒绝：原话显示在抽屉里，抽屉不收", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "设成员" ? { ok: false, error: "他已经是别人的下属，不能再当上级" } : { ok: true }); });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售乙" }).locator("td").nth(2).click();
      await 选项(page, "org.member.dept", "内贸");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer-err").waitFor();
      expect(await page.getByTestId("member-drawer-err").innerText()).toContain("他已经是别人的下属，不能再当上级");
      expect(await page.getByTestId("member-drawer").count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("批量条", () => {
  it("勾两行浮出批量条，改部门：逐人调 设成员；服务端拒绝的原话列出", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string, id: string) => unknown }).__act = (n, id) => (n === "设成员" && id === "u2" ? { ok: false, error: "这个部门满员了" } : { ok: true }); });
      expect(await page.getByTestId("member-batch").count()).toBe(0);
      for (const 名 of ["销售甲", "销售乙"]) await page.locator(".member-table tr.ant-table-row", { hasText: 名 }).locator("input[type=checkbox]").check();
      await page.getByTestId("member-batch").waitFor();
      await 选项(page, "member.batch.dept", "内贸");
      await page.getByRole("button", { name: "确定改" }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length >= 2);
      expect((await 设成员调用(page)).map(([, a]) => (a as unknown[])[0])).toEqual(["u1", "u2"]);
      expect(await page.locator("body").innerText()).toContain("销售乙：这个部门满员了");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("批量里改到自己", () => {
  it("服务端要确认的单独写「改自己的请在抽屉里改」，不混进没改成", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string, id: string) => unknown }).__act = (n, id) => (n === "设成员" && id === "boss" ? { ok: false, error: "要你确认一下", 要确认: "改完你将不再是系统管理员" } : { ok: true }); });
      for (const 名 of ["老板", "销售甲"]) await page.locator(".member-table tr.ant-table-row").filter({ has: page.getByRole("button", { name: `打开 ${名} 的详情` }) }).locator("input[type=checkbox]").check();
      await 选项(page, "member.batch.dept", "外贸一组");
      await page.getByRole("button", { name: "确定改" }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length >= 2);
      const t = await page.locator('.set-note[data-tone="提醒"]').innerText();
      expect(t).toContain("老板：改自己的请在抽屉里改");
      expect(t).not.toContain("没改成");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("窄屏", () => {
  for (const w of [390, 767]) {
    it(`${w} 宽：树收成顶部下拉，页面和表都不横滚`, async () => {
      const { page, errors } = await 开(w);
      try {
        expect(await page.locator("[data-testid=org-depts]").count()).toBe(0);
        expect(await page.locator('[data-set-id="member.tree_sel"]').count()).toBe(1);
        const o = await page.evaluate(() => { const c = document.querySelector(".member-table .ant-table-content, .member-table .ant-table-body") as HTMLElement; return { 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 表: c.scrollWidth - c.clientWidth }; });
        expect(o.页).toBeLessThanOrEqual(0);
        expect(o.表).toBeLessThanOrEqual(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
});
