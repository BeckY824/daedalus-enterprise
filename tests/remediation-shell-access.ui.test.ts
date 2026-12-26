import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "shell-boundaries", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, a => ({ path: a.path, namespace: "fixture" }));
  b.onResolve({ filter: /(^|\/)(UpdateRow|WhatsNew|AiTasks|AiDock|FeedbackButton|AiCost|RailResizer|RecordView|ProjectDetail|NoticeBell|AuditProfileUndo|MobileNoteSheet)$/ }, a => ({ path: a.path, namespace: "empty-child" }));
  b.onLoad({ filter: /.*/, namespace: "empty-child" }, () => ({ contents: "export default function Empty(){return null} export function AiMeterBar(){return null}" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ resolveDir: process.cwd(), contents: a.path === "next/link"
    ? `import React from 'react';export default function Link({href,onClick,prefetch,children,...p}){return React.createElement('a',{...p,href,onClick:e=>{onClick?.(e);if(!e.defaultPrevented){e.preventDefault();window.__route=href}}},children)}`
    : `export const useRouter=()=>({push:p=>window.__route=p,refresh:()=>window.__refresh++});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);` }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import Shell from '@/components/AppShell';import Audit from '@/app/(app)/settings/AuditTab';import AuthSide from '@/app/login/AuthSide';
    const root=createRoot(document.getElementById('root'));window.__route='';window.__refresh=0;window.__labels=[];window.desktopNav={onGo:()=>()=>{},setCustomerLabel:async(name)=>{window.__labels.push(name);return true}};
    const logs=['Opportunity','Contact','FollowUp','Task','FollowPlan','TradeOrder','Supplier','Customer'].map((entity,i)=>({id:String(i),at:'2026-10-08T08:00:00Z',userName:'QA',action:i===7?'import':'create',entity,summary:'记录'+i,detail:null}));
    window.__render=(ai=false)=>root.render(<BusinessProvider value={{...DEFAULT_BUSINESS,customer:window.__customer||DEFAULT_BUSINESS.customer}}>{location.pathname==='/auth'?<AuthSide 门="托管版"/>:<Shell user={{id:'qa',name:'QA',email:'qa@example.test',role:'ADMIN',title:'管理员'}} workspace={{name:'QA工作区'}} desktop={location.search.includes('desktop')} 反馈去向="github" pane={null} ai={ai?{models:[]}:null} 要跟={{逾期:1,今天:2}}><Audit logs={logs}/></Shell>}</BusinessProvider>);
    window.__render();`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(url = "/channels", width = 1200): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 850 } }); page.setDefaultTimeout(5000);
  await page.route("http://shell.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://shell.test" + url); await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: "QA，账号菜单" }).waitFor(); return page;
}
it("H-100 手机账号菜单可退出并POST注销、刷新会话，设置入口（手机导航菜单）可操作", async () => {
  const page = await open("/channels", 390); const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.getByRole("button", { name: "QA，账号菜单" }).click();
  expect(await page.getByRole("menu").innerText()).toContain("当前工作区：QA工作区");
  // 12-07：设置入口挪出账号菜单（左栏账号行上方 / 手机导航菜单里各一个），账号菜单里不再有
  expect(await page.getByRole("menuitem", { name: /设置$/ }).count()).toBe(0);
  await page.screenshot({ path: path.resolve("../测试证据-2026-10-08/整改-手机账号菜单.png"), animations: "disabled" });
  // 12-26 起手机不摆横滚表格，一条一张卡：卡都在视口里、页面不横滚
  expect(await page.locator(".ant-table-content").count()).toBe(0);
  const 卡 = await page.locator(".dl-card").evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth; }));
  expect(卡).toEqual(Array(8).fill(true));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape"); await page.getByRole("button", { name: "打开导航菜单" }).click();
  await page.getByRole("menuitem", { name: /设置$/ }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__route"))).toBe("/settings");
  let method = ""; await page.route("**/api/auth/logout", r => { method = r.request().method(); return r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' }); });
  await page.getByRole("button", { name: "QA，账号菜单" }).click(); await page.getByRole("menuitem", { name: "退出登录" }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__route"))).toBe("/login");
  expect(method).toBe("POST"); expect(await page.evaluate(() => Reflect.get(window, "__refresh"))).toBe(1); expect(errors).toEqual([]); await page.close();
});
it("手机账号菜单不摆切换工作区；「更多」里的项高亮正确，设置名称一致", async () => {
  const page = await open("/channels", 390);
  await page.getByRole("button", { name: "QA，账号菜单" }).click(); expect(await page.getByRole("menuitem", { name: "切换工作区" }).count()).toBe(0);
  await page.keyboard.press("Escape"); await page.getByRole("button", { name: "打开导航菜单" }).click();
  const nav = page.getByRole("menu").filter({ hasText: "渠道" });
  expect(await nav.getByRole("menuitem", { name: "渠道" }).getAttribute("class")).toContain("selected");
  expect(await nav.getByRole("menuitem", { name: /设置$/ }).count()).toBe(1);
  expect(await nav.getByRole("menuitem", { name: "开通订阅" }).count()).toBe(0);
  await page.getByRole("menuitem", { name: "渠道" }).click(); await expect.poll(() => page.evaluate(() => Reflect.get(window, "__route"))).toBe("/channels"); await page.close(); // 退掉记号之后才跳（T-1119）
});
it("H-098/J-210 桌面宽度「更多」里的入口被选中，首页不误亮；没有开通订阅入口", async () => {
  const page = await open(); const ch = page.getByRole("link", { name: "渠道", exact: true });
  expect(await ch.getAttribute("class")).toContain(" on"); expect(await page.getByRole("link", { name: "首页", exact: true }).getAttribute("class")).not.toContain(" on");
  expect(await page.getByRole("link", { name: "开通订阅", exact: true }).count()).toBe(0);
  await ch.click(); expect(await page.evaluate(() => Reflect.get(window, "__route"))).toBe("/channels"); await page.close();
});
it("J-209 没接AI回车保留问题不跳页；接入后同一句可交给首页", async () => {
  const page = await open("/customers"); await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog"); const input = dialog.locator("input"); const question = "哪个同事有最多的逾期任务？";
  await input.fill(question); await input.press("Enter");
  expect(await input.inputValue()).toBe(question); expect(await dialog.isVisible()).toBe(true);
  expect(await page.evaluate(() => Reflect.get(window, "__route"))).toBe(""); expect(await dialog.innerText()).toContain("问题保留在输入框中");
  expect(await dialog.innerText()).not.toContain("首页和数据页");
  await page.evaluate(() => Reflect.get(window, "__render")(true));
  await page.getByRole("button", { name: /问一句/ }).waitFor(); await input.press("Enter");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__route"))).toBe("/dashboard?q=" + encodeURIComponent(question)); await page.close();
});
it("J-181 操作日志真实表格显示全部业务对象中文，导入不再显示import", async () => {
  const page = await open(); const table = page.getByRole("table"); const text = (await table.innerText()) + " " + (await table.locator(".audit-act").evaluateAll((e) => e.map((x) => x.getAttribute("title")).join(" "))); // 对象类型 11-29 起放在动作标签的悬停提示里
  for (const name of ["商机", "联系人", "沟通记录", "待办", "跟进计划", "订单", "供应商", "客户", "导入"]) expect(text).toContain(name);
  expect(text).not.toMatch(/Opportunity|Contact|FollowUp|FollowPlan|TradeOrder|Supplier|import/); expect(await page.locator("body").innerText()).not.toContain("所有人都能查看和修改全部"); await page.close();
});
it.each([false, true])("H-097 跟进角标说明符合desktop=%s", async desktop => {
  const page = await open("/follow-ups/plans" + (desktop ? "?desktop" : ""));
  const title = await page.getByRole("link", { name: "跟进，要跟 3 条（逾期 1）" }).locator(".rail-count").getAttribute("aria-description");
  expect(title).toContain(desktop ? "应用图标提示" : "跟进计划"); if (!desktop) expect(title).not.toContain("图标"); await page.close();
});
it("H-095 托管登录说明：这里只是账号和云端服务，CRM 请下载桌面端（2026-10-14 口径，不再提网页版）", async () => {
  const page = await browser.newPage(); await page.route("http://shell.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://shell.test/auth"); await page.addScriptTag({ content: bundle }); await page.locator(".auth-fine").waitFor();
  const text = await page.locator(".auth-fine").innerText(); expect(text).toContain("账号和云端服务"); expect(text).toContain("下载桌面端"); expect(text).not.toContain("网页版"); expect(text).not.toContain("工作区"); expect(text).not.toContain("团队共用的试用工作区"); await page.close();
});

it("真实Shell挂载和业务称谓切换向桌面菜单传递配置名，旧壳无此桥仍可使用",async()=>{
 const page=await open("/dashboard?desktop");try{
 await expect.poll(()=>page.evaluate(()=>Reflect.get(window,"__labels"))).toEqual(["客户"]);
 await page.evaluate(()=>{Reflect.set(window,"__customer","伙伴");Reflect.get(window,"__render")()});
 await expect.poll(()=>page.evaluate(()=>Reflect.get(window,"__labels"))).toEqual(["客户","伙伴"]);
 await page.evaluate(()=>{Reflect.set(window,"desktopNav",{onGo:()=>()=>{}});Reflect.set(window,"__customer","学员");Reflect.get(window,"__render")()});
 await expect.poll(()=>page.locator(".rail").innerText()).toContain("学员");
 }finally{await page.close()}
});

it("T-1095 手机主菜单是左边的全高抽屉：每项 44 高、当前页高亮，Esc 和关闭钮收起后焦点回到菜单钮", async () => {
  const page = await open("/channels", 390); const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.addStyleTag({ content: 读全局样式() });
  const 钮 = page.getByRole("button", { name: "打开导航菜单" });
  const 壳 = page.locator(".m-nav .ant-drawer-content-wrapper");
  const 焦点在钮 = () => 钮.evaluate(e => e === document.activeElement);
  for (const 收 of [() => page.keyboard.press("Escape"), () => page.locator(".m-nav .ant-drawer-close").click()]) {
    await 钮.click();
    await page.getByRole("menuitem", { name: "渠道" }).waitFor();
    await expect.poll(() => 壳.evaluate(e => Math.round(e.getBoundingClientRect().left))).toBe(0);
    expect(await 壳.evaluate(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), Math.round(r.width)]; })).toEqual([0, 850, 280]);
    const 高 = await page.locator(".m-nav .ant-menu-item").evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    expect(高.length).toBeGreaterThan(1); expect(new Set(高)).toEqual(new Set([44]));
    expect(await page.locator(".m-nav .ant-menu-item-selected").innerText()).toContain("渠道");
    await 收();
    await expect.poll(焦点在钮).toBe(true);
    await expect.poll(() => page.locator(".m-nav .ant-drawer-content-wrapper").isVisible()).toBe(false);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]); await page.close();
});

it("T-1119 手机主菜单开着按返回只关菜单、不退页；用别的办法关掉或点了项，不留多余的一步", async () => {
  const page = await open("/channels", 390); const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.evaluate(() => { history.pushState(null, "", "/prev"); history.pushState({ 原: 1 }, "", "/channels"); Reflect.set(window, "__pops", 0); window.addEventListener("popstate", () => Reflect.set(window, "__pops", Number(Reflect.get(window, "__pops")) + 1)); });
  const 钮 = page.getByRole("button", { name: "打开导航菜单" });
  const 抽屉 = page.locator(".m-nav .ant-drawer-content-wrapper");
  const 现 = () => page.evaluate(() => [location.pathname, JSON.stringify(history.state)]);
  const 开菜单 = async () => { await 钮.click(); await page.getByRole("menuitem", { name: "渠道" }).waitFor(); };
  await 开菜单();
  await page.evaluate(() => history.back());
  await expect.poll(() => 抽屉.isVisible()).toBe(false);
  expect(await 现()).toEqual(["/channels", '{"原":1}']);
  expect(await page.evaluate(() => Reflect.get(window, "__pops"))).toBe(0); // 路由和列表记忆收不到这一下
  await 开菜单(); await page.keyboard.press("Escape");
  await expect.poll(现).toEqual(["/channels", '{"原":1}']);
  await expect.poll(() => 抽屉.isVisible()).toBe(false);
  await 开菜单(); await page.getByRole("menuitem", { name: /设置$/ }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__route"))).toBe("/settings");
  expect(await 现()).toEqual(["/channels", '{"原":1}']);
  await page.evaluate(() => history.back());
  await expect.poll(() => page.evaluate(() => location.pathname)).toBe("/prev"); // 菜单关着时照常退页
  expect(errors).toEqual([]); await page.close();
});
