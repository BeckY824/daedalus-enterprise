/**
 * 浮条：财务名单接浮条；超时回收、按人比例存成功当场收（页面故意不刷新，值一直是开页那份）。姓名全是编的，不依赖日期
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
  import SaveBar, {浮条在} from '@/app/(app)/settings/SaveBar';
  import Fin from '@/packs/finance/ui/settings/seg/FinancePeople';
  import Timeout from '@/app/(app)/settings/seg/Timeout';
  import Rates from '@/packs/finance/ui/settings/seg/PerUserRates';
  const 挂 = (内) => createRoot(document.getElementById('root')).render(<App><浮条在.Provider value>{内}<SaveBar/></浮条在.Provider></App>);
  const 存 = async (f) => window.__fail ? {ok:false,error:'编的失败'} : f();
  const 各页 = {
    财务() {
      const ctx = { value:{成员:[{id:'u1',name:'周宁'},{id:'u2',name:'陈禾'}]}, 能改:true, 忙:()=>false, 存:(_k,f)=>存(f), 只看:null };
      挂(<Fin ctx={ctx} 数据={{名单:{财务:['u1'],生产:[],发运:[]},停用:[],财务候选:['u1','u2'],可进:['u1','u2'],财务缺角色:[],岗位账号:[],能改:true}}/>);
    },
    超时() {
      挂(<Timeout 规则={{开:false,节点天数:{},外贸节点天数:{},起算日:null}} 挡={null} 范围="全部" 忙={false} 跑={async (f) => (await 存(f)).ok}/>);
    },
    刷新() {
      let 换; const 规则 = (节点天数) => ({开:false,节点天数,外贸节点天数:{},起算日:null});
      const 页 = () => { const [天, set] = React.useState({潜客培育:7,线索验证:5}); 换 = set;
        return <Timeout 规则={规则(天)} 挡={null} 范围="全部" 忙={false} 跑={async (f) => (await 存(f)).ok}/>; };
      window.__换=(天)=>换(天);
      挂(React.createElement(页));
    },
    比例() {
      挂(<Rates 人们={[{id:'u1',name:'周宁',范围:'内贸'}]} 比例={{}} 能改 忙={false} 存={存}/>);
    },
  };
  window.__render=(名)=>各页[名]();`;

beforeAll(async () => {
  [包, browser] = await Promise.all([打包(入口), chromium.launch()]);
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 走(名: string, 做: (page: Page) => Promise<void>) {
  const { page, errors } = await 开页(browser, 包, 名);
  try {
    await 做(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}
const 条 = (page: Page) => page.getByTestId("set-savebar");
const 失败开 = (page: Page, v: boolean) => page.evaluate((x) => { (window as unknown as { __fail: boolean }).__fail = x; }, v);
const 加人 = async (page: Page) => {
  await page.getByLabel("财务名单").click();
  await page.locator(".ant-select-item-option", { hasText: "陈禾" }).click();
  await page.keyboard.press("Escape");
  await 条(page).getByText("有 1 处没保存").waitFor();
};

it("财务名单：浮条能放弃、能存；存失败留着写原因；卡上不再摆保存钮", () => 走("财务", async (page) => {
  await 加人(page);
  expect(await page.getByTestId("org-finance-people-save-财务").count()).toBe(0);
  await page.getByTestId("set-savebar-drop").click();
  await 条(page).waitFor({ state: "detached" });
  await 加人(page);
  await 失败开(page, true);
  await page.getByTestId("set-savebar-save").click();
  await 条(page).getByText("财务名单：编的失败").waitFor();
  await 失败开(page, false);
  await page.locator('[data-testid="set-savebar-save"][data-state="闲"]').click();
  await 条(page).waitFor({ state: "detached" });
  expect((await 调用们(page)).filter((c) => c[0] === "设指定人").map((c) => c[1])).toEqual([["财务", ["u1", "u2"], ["u1"]]]);
}), 60_000);

it("超时回收：存失败浮条留着；存成功当场收", () => 走("超时", async (page) => {
  await page.locator('[data-set-id="project.timeout.days"]').first().fill("5");
  const 钮 = page.locator('[data-set-id="project.act.projectsettingstab2"]');
  await 失败开(page, true);
  await 钮.click();
  await 条(page).getByText("有 1 处要在卡上单独保存").waitFor();
  await 失败开(page, false);
  await 钮.click();
  await 条(page).waitFor({ state: "detached" });
  expect(await 钮.isDisabled()).toBe(true);
}), 60_000);

it("按人比例：存失败浮条留着；存成功当场收，格里是刚存的值", () => 走("比例", async (page) => {
  const 格 = page.getByLabel("周宁 底价提成比例");
  await 格.fill("3");
  await 格.blur();
  const 钮 = page.locator(".ant-card button", { hasText: /保\s*存/ });
  await 失败开(page, true);
  await 钮.click();
  await 条(page).getByText("有 1 处要在卡上单独保存").waitFor();
  await 失败开(page, false);
  await page.locator('.ant-card button[data-state="闲"]').click();
  await 条(page).waitFor({ state: "detached" });
  expect(await 格.inputValue()).toMatch(/^3(\.00)?$/);
}), 60_000);

it("页面刷新带来别人的改动：没动过的格跟着变、不冒没保存；动过的留着，存时交的是当时看到的", () => 走("刷新", async (page) => {
  const 格 = (n: string) => page.getByLabel(`「${n}」的处理时长`, { exact: true });
  const 换 = (天: Record<string, number>) => page.evaluate((x) => (window as unknown as { __换: (d: unknown) => void }).__换(x), 天);
  await 换({ 潜客培育: 3, 线索验证: 5 });
  await expect.poll(() => 格("潜客培育").inputValue()).toBe("3");
  expect(await 条(page).count()).toBe(0);
  await 格("线索验证").fill("9");
  await 条(page).getByText("有 1 处").waitFor();
  await 换({ 潜客培育: 4, 线索验证: 6 });
  await expect.poll(() => 格("潜客培育").inputValue()).toBe("4");
  expect(await 格("线索验证").inputValue()).toBe("9");
  await page.locator('[data-set-id="project.act.projectsettingstab2"]').click();
  await 条(page).waitFor({ state: "detached" });
  const 交 = (await 调用们(page)).filter((c) => c[0] === "改组织规则").map((c) => c[1]);
  expect(交).toEqual([[{ 超时回收: { 节点天数: { 潜客培育: 4, 线索验证: 9 }, 外贸节点天数: {} } }, { 节点天数: { 潜客培育: 4, 线索验证: 5 }, 外贸节点天数: {} }]]);
}), 60_000);

it("超时回收：同一格别人刚改过被拒，点放弃回到最新值，再改就存得上（交的看到的是新值）", () => 走("刷新", async (page) => {
  const 格 = page.getByLabel("「线索验证」的处理时长", { exact: true });
  const 钮 = page.locator('[data-set-id="project.act.projectsettingstab2"]');
  const 换 = (天: Record<string, number>) => page.evaluate((x) => (window as unknown as { __换: (d: unknown) => void }).__换(x), 天);
  await 换({ 潜客培育: 3, 线索验证: 5 });
  await expect.poll(() => 格.inputValue()).toBe("5");
  await 格.fill("9");
  await 失败开(page, true);
  await 钮.click();
  await 条(page).getByText("有 1 处").waitFor();
  await 换({ 潜客培育: 3, 线索验证: 7 }); // 被拒后重取回来的
  expect(await 格.inputValue()).toBe("9");
  await 失败开(page, false);
  await page.getByTestId("seg-timeout-drop").click();
  await expect.poll(() => 格.inputValue()).toBe("7");
  await 条(page).waitFor({ state: "detached" });
  await 格.fill("8");
  await 钮.click();
  await 条(page).waitFor({ state: "detached" });
  const 末 = (await 调用们(page)).filter((c) => c[0] === "改组织规则").map((c) => c[1]).at(-1);
  expect(末).toEqual([{ 超时回收: { 节点天数: { 潜客培育: 3, 线索验证: 8 }, 外贸节点天数: {} } }, { 节点天数: { 潜客培育: 3, 线索验证: 7 }, 外贸节点天数: {} }]);
}), 60_000);
