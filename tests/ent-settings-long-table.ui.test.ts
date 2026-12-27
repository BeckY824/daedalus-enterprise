/** 设置里的长表格（T-1091 丙3-1）：每页 50、默认 ≤7 列、不横滚、表头吸顶、彻底删除在菜单里。数据全是编的 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import TrashTab from '@/app/(app)/settings/TrashTab';import ImportsTab from '@/app/(app)/settings/ImportsTab';import Ledger from '@/app/(app)/settings/MergeLedgerTab';
    import {查合并台账, 导出合并台账Action} from '@/app/(app)/settings/merge-ledger-actions';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const at='2000-11-28T03:00:00.000Z', 六十=Array.from({length:60},(_,i)=>i);
    window.__act=(名)=>名==='回收站列表动作'?{ok:true,能彻底删除:true,条目:六十.map(i=>({表:'Customer',id:'t'+i,名称:'编造客户'+i,客户:null,deletedAt:at,剩几天:20}))}
      :名==='最近批次'?六十.map(i=>({id:'b'+i,fileName:'编造'+i+'.csv',userName:'成员甲',at,created:1,updated:0,recordedRows:1,revertedAt:null,能撤:true}))
      :名==='查合并台账'?{ok:true,截断:false,行们:六十.map(i=>({id:'m'+i,类型:'项目合并',at,发起人:'成员甲',客户id:'c'+i,客户:'编造客户'+i,留下id:'a'+i,留下项目:'留下'+i,被并id:'b'+i,被并项目:'被并'+i,留下负责人:'成员甲',被并负责人:'成员甲',自查人:'成员甲',自查时间:at,状态:'已合并',撤回人:'',撤回时间:null}))}:{ok:true};
    window.__render=({页})=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={DEFAULT_BUSINESS}><div className='set-box'><div className='set set-frame'><header className='set-top'/><nav className='set-nav'/><div className='set-body'>
      {页==='trash'?<TrashTab/>:页==='imports'?<ImportsTab/>:<Ledger 查={查合并台账} 导出={导出合并台账Action}/>}</div></div></div></BusinessProvider></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 行 = (page: Page) => page.locator("tbody tr.ant-table-row");
const 量 = (page: Page) => page.evaluate(() => ({
  列: [...document.querySelectorAll("thead th")].filter((e) => !e.classList.contains("ant-table-expand-icon-th") && !e.classList.contains("ant-table-row-expand-icon-cell")).length,
  小钮: [...document.querySelectorAll("tbody .ant-btn")].map((e) => e.getBoundingClientRect()).filter((r) => r.width < 40 || r.height < 40).length,
}));
/** 往下滚到表中段：筛选条和表头还露着、表头贴在筛选条下缘 */
async function 吸顶(page: Page) {
  await 行(page).nth(30).scrollIntoViewIfNeeded();
  return page.evaluate(() => {
    const 条 = document.querySelector(".lt-bar")!.getBoundingClientRect(), 头 = document.querySelector("thead th")!.getBoundingClientRect();
    return { 露着: 条.top >= -1 && 条.top < 80, 贴着: Math.abs(头.top - 条.bottom) <= 2 };
  });
}

for (const w of [1366, 1440, 1920, 390]) {
  for (const 页 of ["trash", "imports", "merges"]) {
    // 回收站手机宽是一条一张卡（UI-1226 看图修），单独一条
    if (页 === "trash" && w === 390) continue;
    it(`${页} ${w}：每页 50、≤7 列、不横滚、钮 ≥40、表头吸顶`, async () => {
      const { page, errors } = await 开页(browser, bundle, { 页 }, w);
      try {
        await page.addStyleTag({ content: "body{margin:0}" });
        await 行(page).first().waitFor();
        expect(await 行(page).count()).toBe(50);
        const 数 = await 量(page);
        expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".set-body, .ant-table, .ant-table-content")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className} ${e.scrollWidth}/${e.clientWidth}`)), "横滚").toEqual([]);
        expect(数.列).toBeLessThanOrEqual(7);
        expect(数.小钮).toBe(0);
        expect(await 吸顶(page)).toEqual({ 露着: true, 贴着: true });
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
}

it("trash 390：每页 50 张卡、不横滚、钮 ≥40、筛选条吸顶", async () => {
  const { page, errors } = await 开页(browser, bundle, { 页: "trash" }, 390);
  try {
    await page.addStyleTag({ content: "body{margin:0}" });
    const 卡 = page.locator(".dl-card");
    await 卡.first().waitFor();
    expect(await 卡.count()).toBe(50);
    expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".set-body")].filter((e) => e.scrollWidth > e.clientWidth + 1).length), "横滚").toBe(0);
    expect(await page.locator(".dl-card .ant-btn").evaluateAll((es) => es.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 40 || r.height < 40).length)).toBe(0);
    await 卡.nth(30).scrollIntoViewIfNeeded();
    const 条顶 = await page.locator(".lt-bar").evaluate((e) => e.getBoundingClientRect().top);
    expect(条顶).toBeGreaterThanOrEqual(-1);
    expect(条顶).toBeLessThan(80);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("彻底删除在菜单里：行内没有这几个字，点「⋯」才出，点了还要确认；取消不删", async () => {
  const { page } = await 开页(browser, bundle, { 页: "trash" }, 1366);
  try {
    await 行(page).first().waitFor();
    expect(await page.locator("tbody").getByText("彻底删除").count()).toBe(0);
    await 行(page).first().getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "彻底删除" }).click();
    await page.getByText("删了就找不回来了").waitFor();
    expect(await page.evaluate(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "彻底删除回收站"))).toBe(false);
  } finally { await page.close(); }
});

it("导入记录只有最近 10 批能撤：更早的键灰着写原因；翻页、搜索后仍按整份顺序算", async () => {
  const { page } = await 开页(browser, bundle, { 页: "imports" }, 1366);
  try {
    await 行(page).first().waitFor();
    const 钮 = (i: number) => 行(page).nth(i).getByRole("button", { name: /撤\s*销/ });
    expect([await 钮(9).isDisabled(), await 钮(10).isDisabled()]).toEqual([false, true]);
    expect(await 行(page).nth(10).locator(".why-off").getAttribute("aria-description")).toBe("只能撤销最近 10 批，更早的不在这里撤");
    await page.getByRole("listitem", { name: "2" }).click();
    await page.getByText("编造50.csv", { exact: true }).waitFor();
    expect(await 钮(0).isDisabled()).toBe(true);
    await page.getByRole("searchbox", { name: "按文件名、导入人搜" }).fill("编造55");
    await page.getByText("共 1 批").waitFor();
    expect(await 钮(0).isDisabled()).toBe(true);
  } finally { await page.close(); }
});

it("合并台账展开一行能看到收起的字段；回收站按名称搜的是整份清单（第 50 条之后的也搜得到）", async () => {
  const 台 = await 开页(browser, bundle, { 页: "merges" }, 390);
  try {
    await 行(台.page).first().getByRole("button", { name: "展开详情" }).click();
    for (const 名 of ["发起人", "被并项目", "撤回路径", "30 天截止"]) await 台.page.locator(".ml-detail dt").getByText(名, { exact: true }).waitFor();
  } finally { await 台.page.close(); }
  const { page } = await 开页(browser, bundle, { 页: "trash" }, 1366);
  try {
    await page.getByRole("searchbox", { name: "按名称搜回收站" }).fill("编造客户55");
    await page.getByText("共 1 条").waitFor();
    expect(await 行(page).count()).toBe(1);
  } finally { await page.close(); }
});
