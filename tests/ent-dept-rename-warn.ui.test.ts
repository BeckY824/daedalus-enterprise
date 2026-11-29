/**
 * 设置 → 组织架构：改部门名前的提醒（B-09）。旧名是线索分配按名兜底在用的（营销企划部、带「档口」的）：
 * 第一次点保存先出一句白话提示、不保存；再点「仍然保存」才存；改字或取消提示就收；别的部门照旧一下存。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { 补全动作桩 } from "./helpers/action-stubs";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "dept-rename-warn", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^\.\/LeadAssignCard$/, "export default function C(){return <div data-testid='lead-assign-card'/>}");
  stub(/^\.\/FeishuConnectCard$/, "export default function F(){return null}");
  stub(/^\.\/FeishuPushSwitch$/, "export default function P(){return null}");
  stub(/^\.\/org-actions$/, 补全动作桩("src/app/(app)/settings/org-actions.ts", `const f=${空跑};export const 建部门=f,改部门=async(...a)=>{(window.__改=window.__改||[]).push(a);return{ok:true}},删部门=f,设规则=f,设字段权限=f,设改权限=f,设市场部门=f,设只看某人=f,设回收站副手=f,设成员=async()=>{if(window.__慢)await new Promise(r=>{window.__放=r});return{ok:true}},
    设通讯录同步=f,立即同步通讯录=f,设职务对照=f,设通讯录凭据=f,设通讯录间隔=f,飞书表概况=async()=>({ok:false,error:'没接'}),
    通讯录概况=async()=>({ok:true,角色们:[],来源们:[{源:'feishu',名:'飞书',开:false,上次:null,角色对照:{},职务们:[],间隔分钟:60,凭据:{齐了:false,字段:[]}}]});`));
  stub(/^\.\.\/leads\/assign-actions$/, `export const 设不设配额=${空跑};export const 设扫库检测=${空跑};export const 设重复咨询自动落定=${空跑};export const 读线部门设置=async()=>({设的:{内贸:[],外贸:[]},还没勾:[],能改:true});export const 设线部门=${空跑};`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const root=createRoot(document.getElementById('root'));
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__render=({能改})=>root.render(<App><OrgTab value={{
      部门:[{id:'d1',name:'营销企划部',parentId:null,sort:0},{id:'d2',name:'内贸一组',parentId:null,sort:1}],成员:[人('a','某某超长名字的业务员'.repeat(3),'sales_mgr'),人('b','小王','sales')],能改,是老板:能改,
      规则开着:{按组织看客户:false,线索分配:true,字段权限:false,市场复核:true,超时自动转:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:[]}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(能改: boolean, width = 1366) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://org.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://org.test"); await page.addStyleTag({ path: path.resolve("src/app/globals.css") }); await page.addScriptTag({ content: bundle });
  await page.evaluate(x => (window as unknown as { __render: (x: { 能改: boolean }) => void }).__render(x), { 能改 });
  await page.getByTestId("org-rules").waitFor();
  return { page, errors };
}

it("营销企划部改名：先提示不保存，再点才存；改字、取消提示收起；普通部门直接存", async () => {
  const { page, errors } = await open(true);
  try {
    const 改们 = () => page.evaluate(() => (window as unknown as { __改?: unknown[][] }).__改 ?? []);
    const 行 = (名: string) => page.locator(".team-dept-row", { hasText: 名 });
    await 行("营销企划部").getByRole("button", { name: "改", exact: true }).click();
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
    await page.waitForFunction(() => ((window as unknown as { __改?: unknown[] }).__改 ?? []).length === 1);
    expect(await 改们()).toEqual([["d1", { name: "市场推广部二", parentId: null }]]);
    await 行("内贸一组").getByRole("button", { name: "改", exact: true }).click();
    await 框.fill("内贸二组");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await page.waitForFunction(() => ((window as unknown as { __改?: unknown[] }).__改 ?? []).length === 2);
    expect(await 提示.count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("提示出来后按 Esc / 换别的部门改：提示状态清掉，下一次编辑按钮仍是「保存」", async () => {
  const { page, errors } = await open(true);
  try {
    const 行 = (名: string) => page.locator(".team-dept-row", { hasText: 名 });
    const 框 = page.getByLabel("部门名字");
    await 行("营销企划部").getByRole("button", { name: "改", exact: true }).click();
    await 框.fill("市场推广部");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await page.getByTestId("dept-rename-warn").waitFor();
    await 框.press("Escape");
    await 行("内贸一组").getByRole("button", { name: "改", exact: true }).click();
    expect((await page.locator(".team-dept-edit .ant-btn-primary").innerText()).replace(/\s/g, "")).toBe("保存");
    // 提示出来后直接点别的部门「改」，同样清掉
    await 行("营销企划部").getByRole("button", { name: "改", exact: true }).click();
    await 框.fill("市场推广部");
    await page.locator(".team-dept-edit .ant-btn-primary").click();
    await page.getByTestId("dept-rename-warn").waitFor();
    await 行("内贸一组").getByRole("button", { name: "改", exact: true }).click();
    expect((await page.locator(".team-dept-edit .ant-btn-primary").innerText()).replace(/\s/g, "")).toBe("保存");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
