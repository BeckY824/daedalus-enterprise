/**
 * 设置页「销售教练只看被设的人」：每位教练一行的下拉只列在职且有销售 / 销售管理角色的人（T-0450，E-1360）。
 * 真渲染设置页（OrgTab）：成员、部门编造；点开下拉读选项。已在名单里的非销售人照旧显示、可去掉；教练自己不列；部门底下没有销售的不列。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    window.__act=(n)=>n==='通讯录概况'||n==='飞书表概况'?{ok:false,error:'不测'}:{ok:true};
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><OrgTab value={{
      部门:x.部门,成员:x.成员,新建限角色待拦ids:null,能改:true,是老板:true,线索不设配额:null,
      功能开关:{market_judge:false,scan_detect:true,repeat_sleep_assign:false,pending_claim_remind:false,pool_by_line:false,create_roles:false,coach_scope:x.教练关?false:true,paste_direct_write:false,paste_confirm_first:false,paste_autofill:true,paste_autoadvance:true,feishu_inbound:false},
      教练范围名单:x.名单,教练范围停用们:x.停用们,
      规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = (id: string, name: string, bizRole: string, deptId: string | null) => ({ id, name, deptId, bizRole, line: null, managerId: null, dottedManagerId: null });
const 部门 = [{ id: "d1", name: "东区", parentId: null, sort: 0 }, { id: "d2", name: "东区下组", parentId: "d1", sort: 0 }, { id: "d3", name: "市场部", parentId: null, sort: 0 }, { id: "d4", name: "空部", parentId: null, sort: 0 }];
const 成员 = [人("c1", "教练甲", "coach", "d1"), 人("c2", "兼销教练", "coach,sales", "d1"), 人("s1", "销售乙", "sales", "d2"), 人("m1", "销管丙", "sales_mgr", "d1"), 人("k1", "市场丁", "marketing", "d3"), 人("o1", "运营戊", "ops", "d4"), 人("b1", "总管己", "director", null)];

const 选项们 = async (page: Page, 教练: string) => {
  await page.getByTestId(`coach-scope-select-${教练}`).click();
  await page.locator(".ant-select-item-option").first().waitFor();
  return (await page.locator(".ant-select-item-option").allInnerTexts()).map((t) => t.trim()).sort();
};

it("下拉只列在职销售 / 销售管理（含兼教练的别人）和有销售的部门；教练自己、市场、运营、总管、没有销售的部门都不列", async () => {
  const { page, errors } = await 开页(browser, 包, { 部门, 成员, 名单: { c1: [] }, 停用们: [] });
  try {
    await page.getByTestId("coach-scope-list").waitFor();
    expect(await 选项们(page, "c1")).toEqual(["兼销教练", "销售乙", "销管丙", "部门：东区（含下级）", "部门：东区下组（含下级）"].sort());
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("兼销售的教练自己也不列在自己的下拉里", async () => {
  const { page } = await 开页(browser, 包, { 部门, 成员, 名单: { c2: [] }, 停用们: [] });
  try {
    expect(await 选项们(page, "c2")).not.toContain("兼销教练");
  } finally { await page.close(); }
});

it("已在名单里的非销售人照旧显示、可去掉；停用的照旧显示", async () => {
  const { page } = await 开页(browser, 包, { 部门, 成员, 名单: { c1: ["k1", "x9"] }, 停用们: [{ id: "x9", name: "已离职庚", 角色们: ["sales"] }] });
  try {
    const 已选 = await page.getByTestId("coach-scope-row-c1").locator(".ant-select-selection-item").allInnerTexts();
    expect(已选.map((t) => t.trim()).sort()).toEqual(["已离职庚（已停用）", "市场丁"].sort());
  } finally { await page.close(); }
});

it("停用的人：没存角色的列出并写「没存角色」；存着销售的列；存着非销售的不列", async () => {
  const { page } = await 开页(browser, 包, { 部门, 成员, 名单: { c1: [] }, 停用们: [{ id: "x1", name: "停甲", 角色们: [] }, { id: "x2", name: "停乙", 角色们: ["sales"] }, { id: "x3", name: "停丙", 角色们: ["marketing"] }] });
  try {
    const 们 = await 选项们(page, "c1");
    expect(们).toContain("停甲（已停用，没存角色）");
    expect(们).toContain("停乙（已停用）");
    expect(们.some((t) => t.startsWith("停丙"))).toBe(false);
  } finally { await page.close(); }
});

it("打开开关前的提醒按展开后的人数：只有部门项而部门里没有销售 = 提醒；部门里有销售 = 不提醒直接打开", async () => {
  const a = await 开页(browser, 包, { 部门, 成员, 名单: { c1: ["dept:d4"], c2: ["s1"] }, 停用们: [], 教练关: true });
  try {
    await a.page.getByTestId("feat-switch-coach-scope").click();
    const 框 = a.page.getByRole("dialog");
    await 框.waitFor();
    const 字 = await 框.innerText();
    expect(字).toContain("教练甲");
    expect(字).not.toContain("兼销教练");
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 部门, 成员, 名单: { c1: ["dept:d1"], c2: ["dept:d2"] }, 停用们: [], 教练关: true });
  try {
    await b.page.getByTestId("feat-switch-coach-scope").click();
    await expect.poll(async () => (await 调用们(b.page)).filter(([n]) => n === "设教练范围开关").map(([, x]) => x[0])).toEqual([true]);
    expect(await b.page.getByRole("dialog").count()).toBe(0);
  } finally { await b.page.close(); }
});
