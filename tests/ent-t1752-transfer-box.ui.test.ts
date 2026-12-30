/**
 * T-1752 客户页转让框接「业务线确认」：同线照旧；别线要选齐才能提交；换接手人 / 改随转清空且只重取一次；预看失败可重试；服务端拒后重看。数据全是编的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';
    const root=createRoot(document.getElementById('root'));
    const 人们=[{value:'u2',label:'同线人'},{value:'u3',label:'别线人'}];
    window.__记={看:[],取:[],做:[]};
    const 位=(接,项)=>({客户id:'c1',客户名:'某客户',需确认:true,四样:{接手人线:接},对象:[{种:'客户',id:'c1',原负责人:'u1',原线:'内贸',名:'某客户'},...项.map((id)=>({种:'项目',id,原负责人:'u9',原线:'内贸',名:'项-'+id}))]});
    const 预看=async(人,选)=>{window.__记.看.push([人,选.随转]);
      if(window.__坏){window.__坏=false;throw new Error('x')}
      if(人==='u2')return {位们:[],能发起:true,拒:null};
      if(window.__无可选)return {位们:[{...位('内贸',[])}],能发起:true,拒:null};
      return {位们:[位('外贸',选.随转)],能发起:true,拒:null}};
    const 预览={项目数:0,项目:[],要说明:true,同事在推:[{id:'p1',项目:'项目甲',负责人:'同事',阶段:'报价'}]};
    window.__show=()=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferBox open 客户名='某客户' 候选={人们} 要申请={false} 作废天数={7} 原因选项={[]} 跨线={{客户:'c1',预看}}
        取预览={async(人,换)=>{window.__记.取.push([人,换??null]);return 预览}}
        做={async(o,因,方向,逐)=>{window.__记.做.push(逐);return window.__挡?{ok:false,error:'服务端不让转'}:{ok:true}}} onClose={()=>{window.__关=true}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(设: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://xl.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://xl.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => { Object.assign(window, x); (Reflect.get(window, "__show") as () => void)(); }, 设);
  await page.getByRole("dialog").waitFor();
  return page;
}
const 选人 = async (p: Page, 名: string) => {
  await p.getByRole("combobox", { name: "转给谁" }).click();
  await p.locator(".ant-select-item-option", { hasText: 名 }).click();
};
const 记 = (p: Page) => p.evaluate(() => Reflect.get(window, "__记") as { 看: [string, string[]][]; 取: unknown[]; 做: Record<string, unknown>[] });
const 钮 = (p: Page) => p.locator(".ant-modal .ant-btn-primary");
const 写原因 = (p: Page) => p.locator(".ant-modal textarea").first().fill("客户换了对接的方向");
const 块 = (p: Page) => p.getByTestId("cross-line");
const 全选 = (p: Page) => p.getByTestId("cross-line-row").getByRole("radio", { name: "外贸" }).first().click();

it("接手人同线：不出确认块，能提交，不带确认", async () => {
  const p = await 开();
  await 选人(p, "同线人"); await 写原因(p);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  expect(await 块(p).count()).toBe(0);
  await 钮(p).click();
  await expect.poll(async () => (await 记(p)).做.length).toBe(1);
  expect((await 记(p)).做[0]).not.toHaveProperty("确认");
  await p.close();
});

it("别线：没选完钮灰、写还差几处；选完带清单，按换线重取一次，不来回打；服务端拒写原话并重看", async () => {
  const p = await 开({ __挡: true });
  await 选人(p, "别线人"); await 写原因(p);
  await 块(p).waitFor();
  expect(await 钮(p).isDisabled()).toBe(true);
  await expect.poll(() => p.locator(".ant-modal-footer .why-off").getAttribute("aria-description")).toContain("业务线还差 1 处没选");
  await 全选(p);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  await expect.poll(async () => (await 记(p)).取).toEqual([["u3", null], ["u3", { 确认: true, 随转: [] }]]);
  await p.waitForLoadState("networkidle");
  expect((await 记(p)).看).toEqual([["u3", []]]);
  await 钮(p).click();
  await expect.poll(() => p.locator(".ant-modal").innerText()).toContain("服务端不让转");
  expect((await 记(p)).做[0].确认).toEqual([{ 种: "客户", id: "c1", 原负责人: "u1", 原线: "内贸", 新线: "外贸" }]);
  await expect.poll(async () => (await 记(p)).看.length).toBe(2);
  await expect.poll(() => 钮(p).isDisabled()).toBe(true);
  await p.close();
});

it("改随转、换接手人：清空已选，各只重取一次", async () => {
  const p = await 开();
  await 选人(p, "别线人"); await 全选(p);
  await p.getByRole("radio", { name: "随客户转", exact: true }).click();
  await expect.poll(() => p.getByTestId("cross-line-row").count()).toBe(2);
  expect(await 块(p).locator('[aria-checked="true"]').count()).toBe(0);
  expect((await 记(p)).看).toEqual([["u3", []], ["u3", ["p1"]]]);
  await 选人(p, "同线人");
  await expect.poll(() => 块(p).count()).toBe(0);
  expect((await 记(p)).看.slice(2)).toEqual([["u2", []]]);
  await p.close();
});

it("预看失败：不能提交，能重试", async () => {
  const p = await 开({ __坏: true });
  await 选人(p, "别线人"); await 写原因(p);
  await expect.poll(() => p.locator(".ant-modal").innerText()).toContain("业务线没核对上");
  expect(await 钮(p).isDisabled()).toBe(true);
  await p.getByRole("button", { name: /重\s*试/ }).click();
  await 块(p).waitFor();
  await p.close();
});

it("需确认但没有要人选的：块不显示，能提交，清单带上", async () => {
  const p = await 开({ __无可选: true });
  await 选人(p, "别线人"); await 写原因(p);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  expect(await 块(p).count()).toBe(0);
  await 钮(p).click();
  await expect.poll(async () => (await 记(p)).做[0]?.确认).toEqual([{ 种: "客户", id: "c1", 原负责人: "u1", 原线: "内贸", 新线: "内贸" }]);
  await p.close();
});
