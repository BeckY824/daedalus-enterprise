/**
 * T-1117：从通知点过来（?focus=…）目标那一行滚到眼前闪一下。计划页、项目组邀请、重复客户处理。
 * 闪完地址里去掉 focus（别的参数留着）；找不到那一行不报错；记着「已完成 / 今天 / 我的」也看得到那一条。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "focus-flash", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/repeat-actions$/, "export const 选待办=async()=>({ok:true}),审二次新建申请=选待办;");
  stub(/project-member-actions$|customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "const f=async()=>({ok:true});export const toggleTask=f,completePlan=f,deletePlan=f,deleteTask=f,saveFollowUp=f,撤销记一笔=f,回项目邀请=f,批项目入组申请=f,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';import InviteInbox from '@/app/(app)/projects/InviteInbox';import RepeatCards from '@/app/(app)/projects/attach/RepeatCards';
    import {Card} from 'antd';import {ProjectFold} from '@/components/project/ProjectFold';import NextStepFocus from '@/app/(app)/projects/[id]/NextStepFocus';
    const 项目=(开,有)=><><div style={{height:1500}}/><ProjectFold 名="资料" 默认开={开}><Card title="资料">{有&&<div data-focus="next"><span><NextStepFocus/>下一步</span><span className="proj-next">{'约客户看样并确认报价'.repeat(6)}</span></div>}</Card></ProjectFold><div style={{height:900}}/></>;
    const 老='2020-01-01T00:00:00.000Z';
    const 计划=(id,ownerId)=>({id,subject:'回访'+id,plannedAt:老,plannedHasTime:true,method:'电话沟通',updatedAt:老,customerId:'c'+id,customerName:'客户'+id,ownerId,ownerName:ownerId});
    const 们=[...Array(30)].map((_,i)=>计划('p'+i,'me'));
    const 邀=(i)=>({id:'m'+i,projectId:'p'+i,项目:'项目'+i,负责人:'甲',邀请人:'乙',角色:null,createdAt:老});
    const 办=(i)=>({id:'t'+i,项目id:'p'+i,客户名:'客户'+i,项目名:'项目'+i,收到时间:老,到期时间:老,触发人:'丙'});
    const 审=(i)=>({id:'g'+i,申请人:'丁',号码:'号'+i,上次新建:老,提交时间:老,转来的:false});
    document.addEventListener('DOMContentLoaded',()=>{});
    new MutationObserver((ms)=>{for(const m of ms) if(m.attributeName==='data-flash'&&m.target.hasAttribute('data-flash')) (window.__闪||(window.__闪=[])).push(m.target.dataset.testid||m.target.dataset.focus||m.target.dataset.rowKey)}).observe(document.documentElement,{attributes:true,subtree:true,attributeFilter:['data-flash']});
    const 页={'/follow-ups/plans':<PlansView meId="me" 预选客户={null} 直接新建={false} plans={[...们,计划('s1','sub')]} tasks={[]} done={[]}/>,
      '/projects':<InviteInbox 邀请们={[1,2,3].map(邀)}/>,'/projects/attach':<RepeatCards 栏={{待办:[1,2].map(办),候选:[],待审:[1,2].map(审)}}/>,
      '/projects/x':项目(true,true),'/projects/shut':项目(false,true),'/projects/none':项目(true,false)}[location.pathname];
    createRoot(document.getElementById('root')).render(<App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>{页}</BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 进(址: string, 宽 = 1280, 记: Record<string, string> = {}) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 700 } }); page.setDefaultTimeout(5000);
  const 错: string[] = []; page.on("pageerror", (e) => 错.push(e.message));
  await page.addInitScript((m) => { for (const [k, v] of Object.entries(m)) sessionStorage.setItem(k, v); }, 记);
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test${址}`); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  const 闪 = async () => { await page.waitForFunction(() => (window as unknown as { __闪?: string[] }).__闪?.length); return page.evaluate(() => (window as unknown as { __闪: string[] }).__闪); };
  return { page, 错, 闪, 查: () => page.evaluate(() => location.search) };
}
const 记着 = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [`list-keep:plans:${k}`, JSON.stringify(v)]));

it.each([1280, 390])("计划页（%i 宽）：滚到那条、闪一次、去掉 focus，别的参数留着", async (宽) => {
  const { page, 错, 闪, 查 } = await 进("/follow-ups/plans?focus=plan:p29&n=50", 宽);
  try {
    expect(await 闪()).toEqual(["plan:p29"]);
    await expect.poll(() => page.locator('[data-testid="plan:p29"]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })).toBe(true);
    expect(await 查()).toBe("?n=50");
    expect(错).toEqual([]);
  } finally { await page.close(); }
});
it("计划页：记着「已完成 · 今天」照样摆出那条；下属的那条这一次按全部成员摆", async () => {
  for (const id of ["plan:p3", "plan:s1"]) {
    const { page, 错, 闪 } = await 进(`/follow-ups/plans?focus=${id}`, 1280, 记着({ view: "已完成", when: "今天", scope: "我的" }));
    try { expect(await 闪()).toEqual([id]); expect(错).toEqual([]); } finally { await page.close(); }
  }
});
it("计划已经做完、删掉了：不闪、不报错", async () => {
  const { page, 错 } = await 进("/follow-ups/plans?focus=plan:没了");
  try {
    await page.locator(".kit-row").first().waitFor(); await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __闪?: string[] }).__闪 ?? [])).toEqual([]);
    expect(错).toEqual([]);
  } finally { await page.close(); }
});
it.each([1280, 390])("邀请、重复客户处理（%i 宽）：各闪自己那一行", async (宽) => {
  for (const [址, 行] of [["/projects?focus=invite:p2", "invite:p2"], ["/projects/attach?focus=t2", "t2"], ["/projects/attach?focus=g2", "g2"]]) {
    const { page, 错, 闪, 查 } = await 进(址, 宽);
    try { expect(await 闪()).toEqual([行]); expect(await 查()).toBe(""); expect(错).toEqual([]); } finally { await page.close(); }
  }
});

const 在眼前 = (e: Element) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; };
it.each([1280, 390])("项目下一步（%i 宽）：滚到那行、闪一次、去掉 focus、不横滚", async (宽) => {
  const { page, 错, 闪, 查 } = await 进("/projects/x?focus=next&n=1", 宽);
  try {
    expect(await 闪()).toEqual(["next"]);
    await expect.poll(() => page.locator('[data-focus="next"]').evaluate(在眼前)).toBe(true);
    await page.waitForTimeout(300);
    expect(await 闪()).toEqual(["next"]);
    expect(await 查()).toBe("?n=1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(错).toEqual([]);
  } finally { await page.close(); }
});
it.each([1280, 390])("项目下一步（%i 宽）：资料块收着，先展开再闪", async (宽) => {
  const { page, 错, 闪, 查 } = await 进("/projects/shut?focus=next", 宽);
  try {
    expect(await 闪()).toEqual(["next"]);
    expect(await page.locator(".proj-fold-btn").getAttribute("aria-expanded")).toBe("true");
    await expect.poll(() => page.locator('[data-focus="next"]').evaluate(在眼前)).toBe(true);
    expect(await 查()).toBe("");
    expect(错).toEqual([]);
  } finally { await page.close(); }
});
it("项目页：没有下一步、计划已删、不带 focus —— 不闪不报错，收着的照旧收着", async () => {
  for (const [址, 开] of [["/projects/none?focus=next", "true"], ["/projects/shut?focus=plan:没了", "false"], ["/projects/shut", "false"]]) {
    const { page, 错, 查 } = await 进(址);
    try {
      await page.locator(".proj-fold-btn").waitFor(); await page.waitForTimeout(300);
      expect(await page.evaluate(() => (window as unknown as { __闪?: string[] }).__闪 ?? [])).toEqual([]);
      expect(await page.locator(".proj-fold-btn").getAttribute("aria-expanded")).toBe(开);
      expect(await 查()).toBe(new URL(址, "http://ent.test").search);
      expect(错).toEqual([]);
    } finally { await page.close(); }
  }
});
