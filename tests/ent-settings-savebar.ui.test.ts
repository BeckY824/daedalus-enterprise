/**
 * U362：设置页「有 N 处没保存」浮条代替卡上的保存钮。真浏览器里点；姓名全是编的，不依赖日期
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 两卡包: string, 页包: string, 单独包: string;
beforeAll(async () => {
  单独包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import SaveBar, {浮条在, DirtyMark} from '@/app/(app)/settings/SaveBar';
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><浮条在.Provider value>
      <div style={{height:3000}}/><div data-own-save="编的卡">要确认的卡</div><div style={{height:3000}}/>
      <DirtyMark k="编的卡" n={2} 动作="单独"/><SaveBar/>
    </浮条在.Provider></App>);
  `);
  两卡包 = await 打包(`
    import React, {useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import SaveBar, {浮条在} from '@/app/(app)/settings/SaveBar';
    import {业务角色} from '@/lib/sync/dept-policy';import A from '@/app/(app)/settings/seg/BlockerRoles';import B from '@/app/(app)/settings/seg/BlockerDefaults';
    window.__act=(n,a)=>{window.__args=a;return {ok:true}};
    function H(){
      const [开关,set开关]=useState({启用:Object.fromEntries(业务角色.map((r)=>[r,false])),范围:{}});const [默认,set默认]=useState({默认类型:'甲',默认影响:'乙'});
      const 存=(写)=>async(f)=>{if(window.__fail===写.名)return {ok:false,error:'编的失败'};const r=await f();const a=window.__args;写(Array.isArray(a)?a[0]:a);return r};
      const 写开关=(v)=>set开关(v);写开关.名='roles';const 写默认=(v)=>set默认(v);写默认.名='defaults';
      return <浮条在.Provider value><A 开关={开关} 挡={null} 忙={false} 存={存(写开关)}/><B 默认={默认} 挡={null} 忙={false} 存={存(写默认)}/><SaveBar/></浮条在.Provider>;
    }
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><H/></App>);
  `);
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__calls=[];window.__act=(n)=>{window.__calls.push(n);return {ok:true}};
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><V business={DEFAULT_BUSINESS} {...p}/></App>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 改两处(page: import("playwright").Page) {
  await page.getByRole("switch").first().click();
  await page.locator('[data-set-id="project.block_impact"]').click();
  await page.locator(".ant-select-item-option").first().click();
}

for (const 宽 of [1366, 390]) it(`改两处显示 2；卡上没有保存钮；一处没存上仍计 1；再存归零（${宽}）`, async () => {
  const { page, errors } = await 开页(browser, 两卡包, {}, 宽);
  try {
    await page.getByRole("switch").first().waitFor();
    expect(await page.getByTestId("set-savebar").count()).toBe(0);
    await 改两处(page);
    const 条 = page.getByTestId("set-savebar");
    await 条.getByText("有 2 处没保存").waitFor();
    expect(await page.locator(".ant-card button.save-btn").count()).toBe(0);
    for (const b of await 条.locator("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    const r = (await 条.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(宽);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(宽);
    await page.evaluate(() => { (window as unknown as { __fail: string }).__fail = "defaults"; });
    await page.getByTestId("set-savebar-save").click();
    await 条.getByText("有 1 处没保存").waitFor();
    await page.getByText("编的失败").first().waitFor();
    await page.evaluate(() => { (window as unknown as { __fail: string }).__fail = ""; });
    await page.locator('[data-testid="set-savebar-save"][data-state="闲"]').click();
    await 条.waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const 宽 of [1366, 390]) it(`浮条和右下角 AI 浮标两个框不相交（${宽}）`, async () => {
  const { page, errors } = await 开页(browser, 两卡包, {}, 宽);
  try {
    await page.getByRole("switch").first().waitFor();
    await page.evaluate(() => {
      document.getElementById("root")!.classList.add("has-ai-fab");
      const 浮标 = document.createElement("button");
      浮标.className = "ai-fab";
      document.getElementById("root")!.append(浮标);
    });
    await 改两处(page);
    const a = (await page.getByTestId("set-savebar").boundingBox())!;
    const b = (await page.locator(".ai-fab").boundingBox())!;
    expect(b.width).toBe(40);
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("放弃：两张卡的草稿都退回现值，浮条收起", async () => {
  const { page, errors } = await 开页(browser, 两卡包, {});
  try {
    await page.getByRole("switch").first().waitFor();
    await 改两处(page);
    await page.getByTestId("set-savebar-drop").click();
    await page.getByTestId("set-savebar").waitFor({ state: "detached" });
    expect(await page.getByRole("switch").first().getAttribute("aria-checked")).toBe("false");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("整页接上了浮条：个人资料改名字，卡上没有保存钮，点浮条保存真调到动作", async () => {
  const 我 = { id: "u1", name: "周宁", email: "u1", role: "SALES", title: "" };
  const { page, errors } = await 开页(browser, 页包, { users: [], me: 我, isAdmin: false, 只读: false, 只个人: true, 身份: "成员", 企业版: true, 我的角色: ["sales_mgr"], logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null }, 1280, "?tab=profile");
  try {
    const 名 = page.locator('[data-set-id="profile.name"]');
    await 名.waitFor();
    await 名.fill("周宁改");
    await page.getByTestId("set-savebar").getByText("有 1 处没保存").waitFor();
    // 同一页还摆着「登录与密码」：改密码是当场提交、不是草稿，它的键留着；别的卡上都没有保存钮
    expect(await page.locator(".set-sec button.save-btn").count()).toBe(1);
    expect(await page.locator('.set-sec:has([data-set-id="password.new"]) button.save-btn').count()).toBe(1);
    await page.getByTestId("set-savebar-save").click();
    await page.waitForFunction(() => (window as unknown as { __calls: string[] }).__calls.includes("改我的资料"));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const 宽 of [1366, 390]) it(`要弹确认的卡只计数：浮条不给保存钮，点了滚到那张卡（${宽}）`, async () => {
  const { page, errors } = await 开页(browser, 单独包, {}, 宽);
  try {
    const 去 = page.getByTestId("set-savebar-own");
    await 去.getByText("有 2 处要在卡上单独保存").waitFor();
    expect(await page.getByTestId("set-savebar-save").count()).toBe(0);
    expect((await 去.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(宽);
    await 去.click();
    await page.waitForFunction(() => window.scrollY > 1000);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
