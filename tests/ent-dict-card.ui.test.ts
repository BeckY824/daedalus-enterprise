/** 设置 → 业务配置 → 字段选项（企业选项字典，2026-10-26；E-1026 起从项目模式栏搬来）：切换种类看各自的选项、加一个、停用一个；分配方式下面勾「谁能用」再存（10-27）；窄屏不横向撑出页面。服务端动作换成内存假实现。 */
import { afterAll, beforeAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "stub-actions", setup(b) {
  b.onResolve({ filter: /\/projects\/actions$|\/ent-dict-actions$|\/nurture-hide-actions$|\/blocker-actions$|\/commission-actions$|^next\/navigation$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", contents: `
    const 空=async()=>({ok:true});
    export const 读挪动清单=async()=>({ok:false}),确认挪动潜客培育=async()=>({ok:false}),加组员角色=空, 改组员角色=空, 加项目异常类别=空, 改项目异常类别=空, 改组织规则=空, 预览超时回收=async()=>({ok:true,项目:[]}), 存卡点默认Action=空, 存卡点角色开关Action=空, 新增原因Action=空, 改原因名Action=空, 改原因状态Action=空, 删原因Action=空, 合并原因Action=空, 改提成比例=空, 改按人提成比例=空;
    export const 加企业选项=async(kind,name)=>{window.__opts[kind].push({id:'n'+name,name,active:true,用的人:0});window.__rerender();return{ok:true}};
    export const 改企业选项=async(id,patch)=>{if(window.__慢)await new Promise(r=>{window.__放=r});for(const xs of Object.values(window.__opts))for(const x of xs)if(x.id===id)Object.assign(x,patch);window.__rerender();return{ok:true}};
    export const 存分配谁能用=async(v)=>{window.__assignUse=v;return{ok:true}};
    export const useRouter=()=>({refresh(){}});` }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{App}from'antd';import C from'@/app/(app)/settings/EntDictSection';
    import{字典种类们,字典定义}from'@/lib/enterprise/dict-kinds';
    window.__opts=Object.fromEntries(字典种类们.map(k=>[k,字典定义[k].默认.map((name,i)=>({id:'dict-'+k+'-'+i,name,active:true,用的人:0}))]));
    const root=createRoot(document.getElementById('root'));
    window.__rerender=()=>root.render(<App><div style={{maxWidth:640,padding:16}}><C value={{各类:JSON.parse(JSON.stringify(window.__opts)),谁能用配置:{},挡:null}}/></div></App>);
    window.__rerender();`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120000);
afterAll(async () => { await browser?.close(); });
it("切换种类、加选项、停用；375 宽不横向撑出", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  await page.route("http://dict.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dict.test");
  await page.addScriptTag({ content: bundle });
  // E-1026：客户类型、客户属性排在类别最前，打开先看到客户类型；整块在「字段选项」标题下
  await page.getByText("企业选项 · 客户类型").waitFor();
  await page.getByText("字段选项", { exact: true }).waitFor();
  const 类别们 = await page.locator(".ant-segmented-item-label").allTextContents();
  expect(类别们.slice(0, 3)).toEqual(["客户类型", "客户属性", "分配方式"]);
  await page.getByText("分配方式", { exact: true }).first().click();
  // T-1090 U365：分配方式和「谁能用」是一张表，每种方式只出现一行
  await page.getByTestId("assign-table").waitFor();
  expect(await page.getByText("个人自持", { exact: true }).count()).toBe(1);
  // 谁能用：「公海捞取」默认销售成员没勾、其他角色勾着（10-28），勾上销售成员存，交上去的是整张表
  await page.getByText("分配方式 · 谁能用").waitFor();
  const 捞取 = page.getByRole("group", { name: "「公海捞取」谁能用" });
  expect(await 捞取.getByRole("checkbox", { name: "销售成员" }).isChecked()).toBe(false);
  expect(await 捞取.getByRole("checkbox", { name: "渠道运营" }).isChecked()).toBe(true);
  expect(await 捞取.getByRole("checkbox", { name: "市场管理" }).isChecked()).toBe(true);
  await 捞取.getByText("销售成员").click();
  await page.getByRole("button", { name: /保\s*存/ }).last().click();
  await page.waitForFunction(() => !!(window as unknown as { __assignUse?: unknown }).__assignUse);
  // 原型 g.save：成没成显示在保存键里（SaveButton ✓ 已保存），不写就地小条
  await page.getByRole("button", { name: "已保存" }).waitFor();
  const 交的 = await page.evaluate(() => (window as unknown as { __assignUse: Record<string, string[]> }).__assignUse);
  expect(交的["dict-assign-2"]).toEqual(expect.arrayContaining(["marketing_mgr", "channel_ops", "project_ops", "sales"]));
  expect(交的["dict-assign-2"]).toHaveLength(4);
  // 暂不分配：11-01 起默认谁都能用（市场 + 销售 + 其他）
  expect(交的["dict-assign-3"]).toEqual(expect.arrayContaining(["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops"]));
  expect(交的["dict-assign-3"]).toHaveLength(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByText("回收原因", { exact: true }).click();
  await page.getByText("企业选项 · 回收原因").waitFor();
  expect(await page.getByText("销售离职").count()).toBe(1);
  await page.getByLabel("新选项名").fill("客户搬迁");
  await page.getByRole("button", { name: /加\s*上/ }).last().click();
  await page.getByText("客户搬迁").waitFor();
  // 停用「其他」：按钮变成「启用」
  const 行 = page.locator("div").filter({ hasText: /^其他/ }).last();
  await 行.getByRole("button", { name: /停\s*用/ }).click();
  // 停用改成原地确认（PR9 st.dict）：按钮自己变成问句，再点问句里的「停用」（原生按钮，名字中间没有 antd 插的空格）
  await page.getByText("停用后不能再选").waitFor();
  await page.getByText("停用后不能再选").locator("..").getByRole("button", { name: "停用", exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { __opts: Record<string, { name: string; active: boolean }[]> }).__opts.recycle.find((x) => x.name === "其他")?.active === false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  await page.close();
});

it("T-1671 改名时写明老数据不跟着变；不在改名时不写", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  await page.route("http://dict.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dict.test");
  await page.addScriptTag({ content: bundle });
  await page.getByText("回收原因", { exact: true }).click();
  await page.getByText("企业选项 · 回收原因").waitFor();
  const 话 = page.getByText("已经选了旧名的不会跟着变");
  expect(await 话.count()).toBe(0);
  await page.locator(".dict-row").filter({ hasText: "其他" }).getByRole("button", { name: /改\s*名/ }).click();
  await 话.waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: /取\s*消/ }).click();
  await 话.waitFor({ state: "detached" });
  // 号码类型、客户状态改名会带到老数据上，不写这句
  for (const 类 of ["号码类型", "客户状态"]) {
    await page.getByText(类, { exact: true }).first().click();
    await page.getByText(`企业选项 · ${类}`).waitFor();
    await page.locator(".dict-row").getByRole("button", { name: /改\s*名/ }).first().click();
    await page.getByLabel(/的新名字$/).waitFor();
    expect(await 话.count(), 类).toBe(0);
  }
  await page.close();
});

it("原型 st.dict：停用一行在等回包时只灰这一行，别的行照常能停用、能加新的（不锁整页签）", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
  await page.route("http://dict.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dict.test");
  await page.addScriptTag({ content: bundle });
  await page.getByText("回收原因", { exact: true }).click();
  await page.getByText("企业选项 · 回收原因").waitFor();
  await page.evaluate(() => { (window as unknown as { __慢: boolean }).__慢 = true; });
  const 行of = (名: string) => page.locator("div").filter({ hasText: new RegExp(`^${名}`) }).last();
  await 行of("其他").getByRole("button", { name: /停\s*用/ }).click();
  await page.getByText("停用后不能再选").locator("..").getByRole("button", { name: "停用", exact: true }).click();
  // 「其他」在等：这一行的改名灰着；「销售离职」那一行照常能点，加新的照常能加
  await expect.poll(() => 行of("其他").getByRole("button", { name: /改\s*名/ }).isDisabled()).toBe(true);
  expect(await 行of("销售离职").getByRole("button", { name: /停\s*用/ }).isDisabled()).toBe(false);
  expect(await 行of("销售离职").getByRole("button", { name: /改\s*名/ }).isDisabled()).toBe(false);
  await page.getByLabel("新选项名").fill("客户搬迁");
  expect(await page.getByRole("button", { name: /加\s*上/ }).last().isDisabled()).toBe(false);
  await page.evaluate(() => { const w = window as unknown as { __慢: boolean; __放?: () => void }; w.__慢 = false; w.__放?.(); });
  await page.waitForFunction(() => (window as unknown as { __opts: Record<string, { name: string; active: boolean }[]> }).__opts.recycle.find((x) => x.name === "其他")?.active === false);
  await page.close();
});

it("T-0725：分配方式固定五项——没有「加上」输入框、没有「停用」，只有「改名」；已停用的存量项还能「启用」；别的类照旧", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
  await page.route("http://dict.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dict.test");
  await page.addScriptTag({ content: bundle });
  await page.getByText("分配方式", { exact: true }).first().click();
  await page.getByTestId("assign-table").waitFor();
  expect(await page.getByRole("button", { name: /改\s*名/ }).count()).toBe(5);
  expect(await page.getByRole("button", { name: /停\s*用/ }).count()).toBe(0);
  expect(await page.getByRole("button", { name: /启\s*用/ }).count()).toBe(0);
  expect(await page.getByLabel("新选项名").count()).toBe(0);
  expect(await page.getByRole("button", { name: /加\s*上/ }).count()).toBe(0);
  await page.getByText("不能新增、停用、删除").first().waitFor();
  // 存量里有已停用的一项：只给「启用」，仍没有「停用」
  await page.evaluate(() => { const w = window as unknown as { __opts: Record<string, { active: boolean }[]>; __rerender: () => void }; w.__opts.assign[1].active = false; w.__rerender(); });
  await page.getByText("已停用").first().waitFor();
  expect(await page.getByRole("button", { name: /启\s*用/ }).count()).toBe(1);
  expect(await page.getByRole("button", { name: /停\s*用/ }).count()).toBe(0);
  // 别的类照旧能加、能停用
  await page.getByText("回收原因", { exact: true }).click();
  await page.getByText("企业选项 · 回收原因").waitFor();
  expect(await page.getByLabel("新选项名").count()).toBe(1);
  expect(await page.getByRole("button", { name: /停\s*用/ }).count()).toBeGreaterThan(0);
  await page.close();
});

it("E-1026：地址带 #dict.<种类>（搜索跳转）打开就选中那一类；已打开时跳转事件也切过去", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
  await page.route("http://dict.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dict.test/#dict.recycle");
  await page.addScriptTag({ content: bundle });
  await page.getByText("企业选项 · 回收原因").waitFor();
  expect(await page.locator("[data-set-id='dict.recycle']").count()).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("settings:jump-item", { detail: "dict.custAttr" })));
  await page.getByText("企业选项 · 客户属性").waitFor();
  expect(await page.locator("[data-set-id='dict.custAttr']").count()).toBe(1);
  await page.close();
});

it("E-1026：390 / 768 / 1024 宽，选项类别和字典卡都不横向撑出页面（客户类型、客户属性、分配方式三类）", async () => {
  for (const w of [390, 768, 1024]) {
    const page = await browser.newPage({ viewport: { width: w, height: 800 } });
    await page.route("http://dict.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://dict.test");
    await page.addScriptTag({ content: bundle });
    for (const 名 of ["客户类型", "客户属性", "分配方式"]) {
      await page.getByText(名, { exact: true }).first().click();
      await (名 === "分配方式" ? page.getByTestId("assign-table") : page.getByText(`企业选项 · ${名}`)).waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${w} ${名}`).toBeLessThanOrEqual(w);
    }
    await page.close();
  }
});
