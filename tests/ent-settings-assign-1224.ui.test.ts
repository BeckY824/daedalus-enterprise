/**
 * T-1090：线索分配排成一段 5 步（进来、分给谁、怎么轮、收回、节假日）；分配方式与「谁能用」合成一张表放第③步（U365）；
 * 企业选项左右两栏（U363），390 宽先列后进。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";
import { 项段 } from "@/lib/enterprise/settings-groups";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    import HolidayCard from '@/app/(app)/settings/HolidayCard';
    import EntDictSection, {AssignUseSection} from '@/app/(app)/settings/EntDictSection';
    import {字典种类们,字典定义} from '@/lib/enterprise/dict-kinds';
    window.__act=(n)=>n==='读线部门设置'?null:n==='读公司自定日'?{ok:true,列表:[],最近:[],缺表年:[],能改:true}:n.startsWith('读')||n.includes('概况')?{ok:false,error:'不测'}:{ok:true};
    const 各类=Object.fromEntries(字典种类们.map(k=>[k,字典定义[k].默认.map((name,i)=>({id:'dict-'+k+'-'+i,name,active:!(k==='assign'&&i===2),用的人:0}))]));
    const 选项块={各类,谁能用配置:{},挡:null};
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><div className="set"><div/><div className="set-body"><div className="set-sec">{x.页==='dicts'
      ?<EntDictSection value={选项块} 分配在别处 />
      :<OrgTab 段="lead" 插槽={{分配方式:<AssignUseSection value={选项块}/>,节假日:<HolidayCard/>}} value={{部门:[],成员:[],能改:true,是老板:true,线索不设配额:false,线索分配:[],
        规则开着:{线索分配:true,市场复核:true,超时自动转:true},功能开关:{scan_detect:true,auto_assign:true,stop_clock:false},字段权限:{},字段权限挡:null,改权限:{}}}/>}</div></div></div></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 框 = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

it("线索分配一段 5 步，复核人在第①步、放假日在第⑤步，各只一份；分配方式一张表在第③步（1366 / 390）", async () => {
  for (const 宽 of [1366, 390]) {
    const { page, errors } = await 开页(browser, 包, { 页: "lead" }, 宽);
    try {
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
      await page.getByTestId("company-days").waitFor();
      expect(await page.locator(".lead-step > h3").allInnerTexts()).toEqual(["① 线索进来", "② 分给谁", "③ 怎么轮", "④ 没跟进怎么收回", "⑤ 夜里和节假日"]);
      const 在步 = (步: number, sel: string) => page.locator(`.lead-step[data-step="${步}"]`).locator(sel).count();
      for (const [步, sel] of [[1, '[data-testid="org-orphan-reviewer"]'], [1, '[data-testid="feat-switch-scan-detect"]'], [1, '[data-testid="org-rule-market-review"]'],
        [2, '[data-testid="org-lead-assign"]'], [3, '[data-testid="assign-table"]'], [3, '[data-testid="org-rule-lead-no-quota"]'], [3, '[data-testid="feat-switch-auto-assign"]'],
        [4, '[data-testid="org-rule-reply-overdue"]'], [5, '[data-testid="company-days"]'], [5, '[data-testid="feat-switch-stop-clock"]']] as const) {
        expect(await 在步(步, sel), `第${步}步 ${sel}`).toBe(1);
        expect(await page.locator(sel).count(), `只一份 ${sel}`).toBe(1);
      }
      // 总开关在 5 步之上
      expect((await 框(page, '[data-testid="org-rule-lead-assign"]')).y).toBeLessThan((await 框(page, '.lead-step[data-step="1"]')).y);
      // 表：一行一种方式，名字、开没开、谁能用
      const 行们 = page.locator('[data-testid="assign-table"] .assign-row');
      expect(await 行们.count()).toBe(5);
      const 名 = await 框(page, ".assign-row:nth-of-type(1) .assign-name"), 态 = await 框(page, ".assign-row:nth-of-type(1) .assign-state");
      const 勾们 = await page.locator(".assign-row").first().locator(".ant-checkbox").evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return { y: r.y + r.height / 2, x: r.x }; }));
      expect(勾们).toHaveLength(5);
      const 中 = (b: { y: number; height: number }) => b.y + b.height / 2;
      expect(Math.abs(中(名) - 中(态))).toBeLessThan(8);
      if (宽 === 1366) {
        for (const g of 勾们) expect(Math.abs(g.y - 中(名))).toBeLessThan(8);
        // 表头的角色名和下面的勾对齐成列
        const 头 = await page.locator(".assign-head .assign-col").evaluateAll((es) => es.map((e) => e.getBoundingClientRect().x));
        expect(头).toHaveLength(5);
        头.forEach((x, i) => expect(Math.abs(x - 勾们[i].x), `第${i}列`).toBeLessThan(2));
      }
      expect(await page.getByRole("button", { name: "启用" }).count()).toBe(1);
      expect(await 不横滚(page), `${宽} 不横滚`).toBeLessThanOrEqual(0);
      // 保存走原动作、交整张表
      await page.getByRole("group", { name: "「公海捞取」谁能用" }).getByText("销售成员").click();
      await page.locator('[data-testid="assign-table"]').getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "存分配谁能用").length).toBe(1);
      expect(Object.keys((await 调用们(page)).find(([n]) => n === "存分配谁能用")![1][0] as object)).toHaveLength(5);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("企业选项左右两栏；390 先列后进；分配方式不再在这里", async () => {
  const 宽页 = (await 开页(browser, 包, { 页: "dicts" })).page;
  try {
    await 宽页.getByText("企业选项 · 客户类型").waitFor();
    const 栏 = await 框(宽页, ".ent-dict-nav"), 右 = await 框(宽页, ".ent-dict-main");
    expect(右.x).toBeGreaterThanOrEqual(栏.x + 栏.width);
    expect(Math.abs(右.y - 栏.y)).toBeLessThan(8);
    expect(栏.width).toBeLessThanOrEqual(220);
    const 项 = await 宽页.locator(".ent-dict-nav .ant-segmented-item").evaluateAll((es) => es.map((e) => e.getBoundingClientRect().x));
    expect(new Set(项.map(Math.round)).size).toBe(1);
    expect(await 宽页.locator(".ent-dict-nav").getByText("分配方式").count()).toBe(0);
  } finally { await 宽页.close(); }
  const { page } = await 开页(browser, 包, { 页: "dicts" }, 390);
  try {
    await page.locator(".ent-dict-nav").waitFor();
    expect(await page.locator(".ent-dict-main").isVisible()).toBe(false);
    await page.locator(".ent-dict-nav").getByText("回收原因").click();
    await page.getByText("企业选项 · 回收原因").waitFor();
    expect(await page.locator(".ent-dict-nav").isVisible()).toBe(false);
    expect(await 不横滚(page)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "全部分类" }).click();
    expect(await page.locator(".ent-dict-nav").isVisible()).toBe(true);
  } finally { await page.close(); }
});

it("设置搜索和深链：分配方式落到线索分配", () => {
  for (const id of ["dict.assign", "project.assign_use", "project.act.projectsettingstab1"]) expect(项段("business", id), id).toBe("lead");
  expect(项段("business", "dict.custType")).toBe("dicts");
  expect(项段("business", "business.holiday")).toBe("lead");
});
