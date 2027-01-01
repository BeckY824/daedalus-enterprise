/** T-1853：点「拒绝」没写就确认出提示、不调动作；点「附一句」写了再通过，动作收到这句；390 宽不横滚 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "reject-reason", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/customer-detail-actions$|project-edit-actions$|^\.\.?\/actions$/, "const r=(n)=>async(...a)=>{(window.__calls||(window.__calls=[])).push([n,...a]);return {ok:true}};export const 回项目邀请=r('回邀请'),批项目入组申请=r('批入组申请'),编辑项目=r('编辑'),加项目组员=r('加'),换项目组员角色=r('换'),移出项目组员=r('移'),申请入项目组=r('申请'),撤回项目入组申请=r('撤');");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import InviteInbox from '@/app/(app)/projects/InviteInbox';import {ProjectTeamCard} from '@/app/(app)/projects/[id]/ProjectTeam';
    const 时刻=new Date(1_796_000_000_000).toISOString(), 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期';
    createRoot(document.getElementById('root')).render(<App>{window.__组?<div className='proj-wrap'><ProjectTeamCard projectId='p1' 组员们={[]} 角色们={[]} 在职={[]} 能改 忙={false} 企业版 组长='组长甲' 待批={[{id:'a2',name:'教练乙'+长,createdAt:时刻}]}/></div>:<InviteInbox
      邀请们={[{id:'m1',projectId:'p1',项目:'甲项目'+长,负责人:'组长甲',邀请人:'乙',角色:'售后支撑',createdAt:时刻}]}
      申请们={[{id:'a1',projectId:'p2',项目:'乙项目'+长,申请人:'教练甲',createdAt:时刻}]}/>}</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, 组 = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  if (组) await page.addInitScript(() => { (window as unknown as Record<string, unknown>).__组 = true; });
  await page.route("http://inbox.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'><div id='root'></div>" }));
  await page.goto("http://inbox.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.getByText(组 ? "申请入组" : "待我回的项目组邀请（1）").first().waitFor();
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as { __calls?: unknown[][] }).__calls ?? []);
const 不横滚 = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const 行 = (page: Page, 字: string) => page.locator(".proj-inbox-row", { hasText: 字 });

it("点「拒绝」没写就确认：出提示，没调动作", async () => {
  const { page, errors } = await open(390);
  try {
    for (const 字 of ["甲项目", "乙项目"]) {
      await 行(page, 字).getByRole("button", { name: /^拒\s*绝$/ }).click();
      await 行(page, 字).getByRole("button", { name: "确认拒绝" }).click();
      await 行(page, 字).getByRole("alert").filter({ hasText: "请写一句驳回理由" }).waitFor();
      await 不横滚(page);
    }
    expect(await 调用(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const [字, 名] of [["甲项目", "回邀请"], ["乙项目", "批入组申请"]] as const)
  it(`点「附一句」写了再同意：动作收到这句，390 宽不横滚（${名}）`, async () => {
    const { page, errors } = await open(390);
    try {
      await 不横滚(page);
      await 行(page, 字).getByRole("button", { name: "附一句" }).click();
      await 行(page, 字).getByLabel("通过时附一句").fill("  欢迎加入 ");
      await 不横滚(page);
      await 行(page, 字).getByRole("button", { name: /^同\s*意$/ }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
      // 第三个参数是理由：通过时不带
      expect(await 调用(page)).toEqual([[名, 字 === "甲项目" ? "m1" : "a1", true, undefined, "欢迎加入"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

it("项目页待批那一行：390 宽附一句再同意，动作收到这句、不横滚", async () => {
  const { page, errors } = await open(390, true);
  try {
    await 不横滚(page);
    await page.getByRole("button", { name: "附一句" }).click();
    await page.getByLabel("通过时附一句").fill("欢迎加入");
    await 不横滚(page);
    const 框 = (await page.getByRole("button", { name: /^同\s*意$/ }).boundingBox())!;
    expect(框.x + 框.width).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: /^同\s*意$/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
    expect(await 调用(page)).toEqual([["批入组申请", "a2", true, undefined, "欢迎加入"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
