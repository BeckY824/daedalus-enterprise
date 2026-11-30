/**
 * 设置 → 组织架构：业务角色多选（10-27 会议，服务端见 ent-multi-role.test.ts）。
 *
 *   兼两个角色的人显示两个标签；再加一个，交上去是规整的逗号串
 *   清空（删掉最后一个）不交
 *   非老板：选项里没有总管理、管理员；老板有
 *   Windows 1024 / 1280 / 1366：多个标签不横向撑出，角色框点得中
 * 组织架构这一屏只有企业版有（开关关时设置里没这个标签，见 enterprise-org-actions.test.ts 的开关关闭用例）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { 补全动作桩 } from "./helpers/action-stubs";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const 长名 = "某某超长名字的业务员".repeat(3);
const plugin: Plugin = { name: "multi-role-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^\.\/OrgSyncCard$|^\.\/LeadAssignCard$/, "export default function C(){return null}");
  stub(/^\.\/org-actions$/, 补全动作桩("src/app/(app)/settings/org-actions.ts", `const f=${空跑};export const 建部门=f,改部门=f,删部门=f,设规则=f,设字段权限=f,设改权限=f,设市场部门=f,设只看某人=f,设回收站副手=f,设成员=async(id,改)=>{(window.__交??=[]).push([id,改]);return{ok:true}};`));
  // 规则「线索分配」里的「不设配额」开关（10-30）：OrgTab 直接调 设不设配额
  stub(/^\.\.\/leads\/assign-actions$/, `export const 设不设配额=${空跑};export const 设扫库检测=${空跑};export const 设重复咨询自动落定=${空跑};export const 读线部门设置=async()=>null;export const 设线部门=${空跑};`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const root=createRoot(document.getElementById('root'));
    const 长=${JSON.stringify(长名)};
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    // 开票：「可标已开票」卡（12-15 第三批）多摆几位不能选的人——销售、管理员、销售教练、只看某人的，外加一位已在名单里后来改成教练的；
    // 候选（系统管理员和财务的，E-373 ②）由服务端算好给：a 当系统管理员、g 当财务部门的
    window.__render=({是老板,开票})=>root.render(<App><div style={{maxWidth:1100}}><OrgTab value={{
      部门:[],成员:[人('a',长,'sales_mgr,marketing_mgr'),人('b','小王','sales'),...(开票?[人('c','管理员甲','admin'),人('d','教练甲','coach'),人('e','只看甲','sales'),人('f','旧名单人','coach'),人('g','财务甲','sales')]:[])],能改:true,是老板,
      ...(开票?{只看某人:{e:'b'},可标已开票:['f','h'],可标已开票停用:[{id:'h',name:'离职甲'}],可标已开票候选:['a','g']}:{}),
      规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/></div></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(是老板: boolean, width = 1366, 开票 = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://role.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://role.test"); await page.addStyleTag({ path: path.resolve("src/app/globals.css") }); await page.addScriptTag({ content: bundle });
  await page.evaluate(x => (window as unknown as { __render: (x: { 是老板: boolean; 开票: boolean }) => void }).__render(x), { 是老板, 开票 });
  await page.getByTestId("org-members").waitFor();
  return { page, errors };
}
const 交了 = (page: import("playwright").Page) => page.evaluate(() => (Reflect.get(window, "__交") ?? []) as [string, { bizRole?: string }][]);
const 角色框 = (page: import("playwright").Page, id: string) => page.getByTestId(`org-member-${id}`).locator(".ant-select-multiple");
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

it("兼两个角色显示两个标签；再加一个，交上去是规整的逗号串", async () => {
  const { page, errors } = await open(true);
  try {
    const 框 = 角色框(page, "a");
    expect(await 框.locator(".ant-select-selection-item").allInnerTexts()).toEqual(["销售管理", "市场管理"]);
    await 展开(page, 长名);
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^销售成员/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__交"));
    expect(await 交了(page)).toEqual([["a", { bizRole: "sales_mgr,sales,marketing_mgr" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 慢);

it("删掉最后一个角色：不交", async () => {
  const { page, errors } = await open(true);
  try {
    const 框 = 角色框(page, "b");
    await 框.locator(".ant-select-selection-item-remove").click();
    await page.waitForTimeout(300);
    expect(await 交了(page)).toEqual([]);
    expect(await 框.locator(".ant-select-selection-item").allInnerTexts()).toEqual(["销售成员"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("非老板的选项里没有总管理、管理员；老板有", async () => {
  for (const [是老板, 有] of [[false, 0], [true, 1]] as const) {
    const { page, errors } = await open(是老板);
    try {
      const 字 = await 展开(page, "小王");
      expect(字.filter(t => t === "总管理").length).toBe(有);
      expect(字.filter(t => t === "管理员").length).toBe(有);
      expect(字).toContain("市场管理");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 慢);

it.each([1024, 1280, 1366])("Windows %ipx：多个标签和超长名字不横向撑出，角色框点得中", async (w) => {
  const { page } = await open(false, w);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 角色框(page, "a").scrollIntoViewIfNeeded();
    const box = (await 角色框(page, "a").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(w);
    const 点中 = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-testid='org-member-a'] .ant-select-multiple"), [box.x + box.width / 2, box.y + box.height / 2]);
    expect(点中).toBe(true);
  } finally { await page.close(); }
});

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
