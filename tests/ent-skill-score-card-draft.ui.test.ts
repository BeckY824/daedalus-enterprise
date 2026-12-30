/**
 * 设置 → 能力打分卡：草稿要配「草稿产生那一刻」的基准（1213A）。
 * 参与方草稿记下当时的参与基准、公司 / 个人权重草稿记下当时的版本号，保存交这份，不取最新概况；
 * 被拒后草稿和旧基准都留着、再点仍被拒；保存成功才清。
 * 页面里的假服务端按真规矩比对：交来的基准 / 版本不是库里现在的就拒。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/packs/coach/ui/settings/SkillScoreCard';
    const 均={cognition:20,expertise:20,relationship:20,negotiation:20,execution:20};
    const st={标:0,版本:1,开:true,上级评:true,自评:false,按人:{}};
    window.__st=st;
    const 概况=()=>({能改:true,开:st.开,开过:true,存档:{版本:st.版本,公司:均,按人:st.按人},
      参与方:{上级评:st.上级评,自评:st.自评,上级比例:50},比例:{上级:50,自评:50},现月:'x',待权重:null,待比例:null,候选:[{id:'u1',名:'小甲',单独一套:!!st.按人.u1}],参与基准:{参与方:{上级评:st.上级评,自评:st.自评,上级比例:50},比例待:null,标:st.标}});
    // 真规矩：切总开关不涨权重版本、存公司权重不动参与基准；公司 / 个人权重共用一个版本号，按版本比对
    window.__act=(n,...a)=>{
      if(n==='读打分设置')return 概况();
      if(n==='设打分开关'){return {ok:true,概况:概况()};}
      if(n==='设打分公司权重'){if(a[1]!==st.版本)return {ok:false,error:'别人刚改过'};st.版本++;return {ok:true,概况:概况()};}
      if(n==='设打分个人权重'){if(a[2]!==st.版本)return {ok:false,error:'别人刚改过'};if(a[1]===null)delete st.按人[a[0]];else st.按人[a[0]]=a[1];st.版本++;return {ok:true,概况:概况()};}
      if(n==='设打分参与方'){if(window.__rej>0){window.__rej--;return {ok:false,error:'被拒'};}if(a[1].标!==st.标)return {ok:false,error:'别人刚改过'};Object.assign(st,a[0]);st.标++;return {ok:true,概况:概况()};}
      return {ok:true};};
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><C/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 调用 = [string, unknown[]];
const 取 = async (page: Page, 名: string) => (await 调用们(page)).filter(([n]) => n === 名) as 调用[];
const 点存 = async (page: Page, id: string, 名: string, 次: number) => {
  await expect.poll(async () => { if ((await 取(page, 名)).length < 次) await page.getByTestId(id).click({ timeout: 500 }).catch(() => {}); return (await 取(page, 名)).length; }, { timeout: 8000 }).toBe(次);
};
const 改权重 = async (page: Page, 一: number, 二: number) => {
  await page.getByRole("spinbutton", { name: "公司认知力权重" }).fill(String(一));
  await page.getByRole("spinbutton", { name: "公司专业力权重" }).fill(String(二));
  await page.getByRole("spinbutton", { name: "公司专业力权重" }).blur();
};
const 库 = (page: Page) => page.evaluate(() => { const x = (window as unknown as { __st: { 版本: number; 标: number } }).__st; return { 版本: x.版本, 标: x.标 }; });
const 别人改 = (page: Page, 键: "版本" | "标") => page.evaluate((k) => { (window as unknown as { __st: Record<string, number> }).__st[k]++; }, 键);
const 选人 = async (page: Page) => { await page.getByRole("combobox", { name: "选一个人" }).click(); await page.getByText("小甲", { exact: true }).click(); };
const 改个人 = async (page: Page, 一: number, 二: number) => {
  await page.getByRole("spinbutton", { name: "个人认知力权重" }).fill(String(一));
  await page.getByRole("spinbutton", { name: "个人专业力权重" }).fill(String(二));
  await page.getByRole("spinbutton", { name: "个人专业力权重" }).blur();
};
const 两处草稿 = async (page: Page) => { await 选人(page); await 改个人(page, 30, 10); await 改权重(page, 25, 15); };
const 开 = async () => { const r = await 开页(browser, 包, {}); await r.page.getByTestId("skill-score-card").waitFor(); return r; };

it("① 有参与方草稿，存公司权重成功、概况换新后再存参与方：交出去的仍是旧基准", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByRole("switch", { name: "本人自评" }).click();
    await 改权重(page, 30, 10);
    await 点存(page, "skill-score-save-company", "设打分公司权重", 1);
    await expect.poll(async () => (await page.getByRole("spinbutton", { name: "公司认知力权重" }).inputValue())).toBe("20");
    await 点存(page, "skill-score-save-parties", "设打分参与方", 1);
    expect(((await 取(page, "设打分参与方"))[0][1][1] as { 标: number }).标).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("② 被拒后切总开关再存：草稿还在、仍交旧基准", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByRole("switch", { name: "本人自评" }).click();
    await page.evaluate(() => { (window as unknown as { __rej?: number }).__rej = 1; });
    await 点存(page, "skill-score-save-parties", "设打分参与方", 1);
    await page.getByRole("switch", { name: "能力打分开关" }).click();
    await expect.poll(async () => (await 取(page, "设打分开关")).length).toBe(1);
    expect(await page.getByRole("switch", { name: "本人自评" }).isChecked()).toBe(true);
    await 点存(page, "skill-score-save-parties", "设打分参与方", 2);
    const 调 = await 取(page, "设打分参与方");
    expect((调[1][1][1] as { 标: number }).标).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("③ 公司权重草稿：交的是草稿产生时的版本号，别处改过后仍被拒", async () => {
  const { page, errors } = await 开();
  try {
    await 改权重(page, 30, 10);
    await page.getByRole("switch", { name: "能力打分开关" }).click();
    await expect.poll(async () => (await 取(page, "设打分开关")).length).toBe(1);
    await 点存(page, "skill-score-save-company", "设打分公司权重", 1);
    expect((await 取(page, "设打分公司权重"))[0][1][1]).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("④ 单人连着存两次（权重、参与方各两次）：都不被误拒", async () => {
  const { page, errors } = await 开();
  try {
    await 改权重(page, 30, 10);
    await 点存(page, "skill-score-save-company", "设打分公司权重", 1);
    await expect.poll(async () => (await page.getByRole("spinbutton", { name: "公司认知力权重" }).inputValue())).toBe("20");
    await 改权重(page, 25, 15);
    await 点存(page, "skill-score-save-company", "设打分公司权重", 2);
    expect((await 取(page, "设打分公司权重")).map((c) => c[1][1])).toEqual([1, 2]);
    await page.getByRole("switch", { name: "本人自评" }).click();
    await 点存(page, "skill-score-save-parties", "设打分参与方", 1);
    await page.getByRole("switch", { name: "本人自评" }).waitFor();
    await expect.poll(async () => page.getByRole("switch", { name: "本人自评" }).isChecked()).toBe(true);
    await page.getByRole("switch", { name: "上级评" }).click();
    await 点存(page, "skill-score-save-parties", "设打分参与方", 2);
    const 标们 = (await 取(page, "设打分参与方")).map((c) => (c[1][1] as { 标: number }).标);
    expect(标们[1]).toBe(标们[0] + 1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("⑤ 两处都有草稿，先存公司权重再存个人：个人那份跟着推到新版本、存得上", async () => {
  const { page, errors } = await 开();
  try {
    await 两处草稿(page);
    await 点存(page, "skill-score-save-company", "设打分公司权重", 1);
    await 点存(page, "skill-score-save-person", "设打分个人权重", 1);
    expect((await 取(page, "设打分公司权重"))[0][1][1]).toBe(1);
    expect((await 取(page, "设打分个人权重"))[0][1][2]).toBe(2);
    expect((await 库(page)).版本).toBe(3);
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("⑥ 两处都有草稿，先存个人再存公司权重：公司那份跟着推到新版本、存得上", async () => {
  const { page, errors } = await 开();
  try {
    await 两处草稿(page);
    await 点存(page, "skill-score-save-person", "设打分个人权重", 1);
    await 点存(page, "skill-score-save-company", "设打分公司权重", 1);
    expect((await 取(page, "设打分个人权重"))[0][1][2]).toBe(1);
    expect((await 取(page, "设打分公司权重"))[0][1][1]).toBe(2);
    expect((await 库(page)).版本).toBe(3);
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("⑦ 中间真有别人改过：两处都仍被拒、草稿还在、库里没被改；自己存成后别人再改，另一处也被拒", async () => {
  const { page, errors } = await 开();
  try {
    await 两处草稿(page);
    await 别人改(page, "版本");
    await 点存(page, "skill-score-save-company", "设打分公司权重", 1);
    await page.getByText("别人刚改过").first().waitFor();
    expect(await page.getByRole("spinbutton", { name: "公司认知力权重" }).inputValue()).toBe("25");
    await 点存(page, "skill-score-save-person", "设打分个人权重", 1);
    expect(await page.getByRole("spinbutton", { name: "个人认知力权重" }).inputValue()).toBe("30");
    expect((await 库(page)).版本).toBe(2);
    expect((await 取(page, "设打分个人权重"))[0][1][2]).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 二 = await 开();
  try {
    await 两处草稿(二.page);
    await 点存(二.page, "skill-score-save-company", "设打分公司权重", 1);
    await 别人改(二.page, "版本");
    await 点存(二.page, "skill-score-save-person", "设打分个人权重", 1);
    await 二.page.getByText("别人刚改过").first().waitFor();
    expect(await 二.page.getByRole("spinbutton", { name: "个人认知力权重" }).inputValue()).toBe("30");
    expect((await 库(二.page)).版本).toBe(3);
    expect(二.errors).toEqual([]);
  } finally { await 二.page.close(); }
});

it("⑧ 参与方被拒后放弃再改能存上（交的是重读后的新基准）；个人权重也能放弃", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByRole("switch", { name: "本人自评" }).click();
    await 别人改(page, "标");
    await 点存(page, "skill-score-save-parties", "设打分参与方", 1);
    await page.getByText("别人刚改过").first().waitFor();
    await page.getByRole("button", { name: "放弃修改" }).last().click();
    await expect.poll(async () => page.getByRole("switch", { name: "本人自评" }).isChecked()).toBe(false);
    await page.getByRole("switch", { name: "本人自评" }).click();
    await 点存(page, "skill-score-save-parties", "设打分参与方", 2);
    expect(((await 取(page, "设打分参与方"))[1][1][1] as { 标: number }).标).toBe(1);
    expect((await 库(page)).标).toBe(2);
    await 选人(page);
    await 改个人(page, 30, 10);
    await 别人改(page, "版本");
    await page.getByRole("button", { name: "放弃修改" }).nth(1).click();
    await expect.poll(async () => page.getByRole("spinbutton", { name: "个人认知力权重" }).inputValue()).toBe("20");
    await 改个人(page, 30, 10);
    await 点存(page, "skill-score-save-person", "设打分个人权重", 1);
    expect((await 取(page, "设打分个人权重"))[0][1][2]).toBe(2);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("⑨ T-0749 上级占比：填错原样留着、说原因、不让存，不悄悄改数；改对了交原数", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByRole("switch", { name: "本人自评" }).click();
    const 格 = page.getByLabel("上级占比"), 存 = page.getByTestId("skill-score-save-parties");
    expect(await 格.inputValue()).toBe("50");
    for (const [字, 话] of [["-5", "要在 0% 到 100% 之间"], ["101", "要在 0% 到 100% 之间"], ["五", "要填一个数"], ["12.345", "要填整数"], ["12.5", "要填整数"], ["", "要填一个数"]]) {
      await 格.fill(字); await 格.blur();
      expect(await 格.inputValue(), "框里的字").toBe(字);
      expect(await 存.isDisabled(), `「${字}」不让存`).toBe(true);
      expect(await page.getByTestId("skill-score-card").innerText()).toContain(话);
    }
    await 格.fill("６０"); await 格.blur();
    expect(await 格.inputValue()).toBe("60");
    expect(await page.getByTestId("skill-score-card").innerText()).toContain("自评占 40%");
    await 点存(page, "skill-score-save-parties", "设打分参与方", 1);
    expect((await 取(page, "设打分参与方"))[0][1][0]).toEqual({ 上级评: true, 自评: true, 上级比例: 60 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("⑩ T-0749 占比填错后关掉一方：那格收起来了，不挡保存，交的是原来的占比", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByRole("switch", { name: "本人自评" }).click();
    await page.getByLabel("上级占比").fill("101");
    await page.getByRole("switch", { name: "上级评" }).click();
    expect(await page.getByLabel("上级占比").count()).toBe(0);
    await 点存(page, "skill-score-save-parties", "设打分参与方", 1);
    expect((await 取(page, "设打分参与方"))[0][1][0]).toEqual({ 上级评: false, 自评: true, 上级比例: 50 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
