/**
 * T-1752 客户列表批量转让框接「业务线确认」：只列别线的、没选完不能提交；「去掉这 N 位」清单跟着变；超量说请分批；预看失败可重试、服务端拒后重看；不给预看不摆。数据全是编的。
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
    import TransferDialog from '@/app/(app)/customers/TransferDialog';
    const root=createRoot(document.getElementById('root'));
    const 人们=[{value:'u2',label:'同线人'},{value:'u3',label:'别线人'}];
    const 几=()=>window.__几??3;const ids=()=>Array.from({length:几()},(_,i)=>'c'+(i+1));
    window.__记={看:[],做:[]};
    const 位=(id,需)=>({客户id:id,客户名:'客-'+id,需确认:需,四样:{接手人线:'外贸'},对象:[{种:'客户',id,原负责人:'u1',原线:需?'内贸':'外贸',名:'客-'+id}]});
    const 预看=async(人)=>{window.__记.看.push(人);
      if(window.__坏){window.__坏=false;throw new Error('x')}
      if(window.__超)return {位们:[],能发起:false,拒:'一次最多转 200 位，请分批转'};
      if(人==='u2')return {位们:[],能发起:true,拒:null};
      const 需=window.__需??['c1','c2'];
      return {位们:ids().map((i)=>位(i,需.includes(i))),能发起:true,拒:null}};
    const 做=async(id,因,向,逐,去掉)=>{window.__记.做.push({逐:逐??null,去掉:去掉??null});
      if(window.__冷却&&!去掉)return {ok:false,error:'冷却中',挡住:window.__挡住??['c1']};
      if(window.__再拒&&window.__记.做.length===2)return {ok:false,error:'服务端不让转'};
      return window.__挡?{ok:false,error:'服务端不让转'}:{ok:true}};
    window.__show=(开=true)=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferDialog open={开} 题='批量转让' 人们={人们} 批量 位数={几()} 原因选项={[]} 跨线={window.__无预看?undefined:{客户:ids(),预看}} 做={做} onClose={()=>{}}/></App></ConfigProvider>);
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
const 记 = (p: Page) => p.evaluate(() => Reflect.get(window, "__记") as { 看: string[]; 做: { 逐: { 确认?: { id: string }[] } | null; 去掉: string[] | null }[] });
const 钮 = (p: Page) => p.locator(".ant-modal .ant-modal-footer .ant-btn-primary");
const 框字 = (p: Page) => p.locator(".ant-modal").innerText();
const 块 = (p: Page) => p.getByTestId("cross-line");
const 全选 = (p: Page) => 块(p).getByRole("button", { name: "全部转后为外贸" }).click();

it("接手人同线：不出确认块，提交不带清单", async () => {
  const p = await 开();
  await 选人(p, "同线人");
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  expect(await 块(p).count()).toBe(0);
  await 钮(p).click();
  await expect.poll(async () => (await 记(p)).做).toEqual([{ 逐: null, 去掉: null }]);
  await p.close();
});

it("别线：只列不同线的 2 位，没选完不能提交；冷却拦下后「去掉这 1 位」清单跟着变", async () => {
  const p = await 开({ __冷却: true });
  await 选人(p, "别线人");
  await 块(p).waitFor();
  expect(await p.getByTestId("cross-line-group").count()).toBe(2);
  expect(await 钮(p).isDisabled()).toBe(true);
  await expect.poll(() => p.locator(".ant-modal-footer .why-off").getAttribute("aria-description")).toContain("业务线还差 2 处没选");
  await 全选(p);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  await 钮(p).click();
  await p.getByRole("button", { name: /去掉这 1 位/ }).click();
  await expect.poll(async () => (await 记(p)).做.length).toBe(2);
  const 做 = (await 记(p)).做;
  expect(做[0].逐?.确认?.map((x) => x.id)).toEqual(["c1", "c2"]);
  expect(做[1].逐?.确认?.map((x) => x.id)).toEqual(["c2"]);
  expect((await 记(p)).看).toEqual(["u3"]);
  await p.close();
});

it("服务端拒：写原话并重看，已选清空", async () => {
  const p = await 开({ __挡: true });
  await 选人(p, "别线人"); await 全选(p);
  await 钮(p).click();
  await expect.poll(() => 框字(p)).toContain("服务端不让转");
  await expect.poll(async () => (await 记(p)).看.length).toBe(2);
  await expect.poll(() => 钮(p).isDisabled()).toBe(true);
  await p.close();
});

it("超量且有要确认的：写请分批，不能提交", async () => {
  const p = await 开({ __超: true });
  await 选人(p, "别线人");
  await expect.poll(() => 框字(p)).toContain("请分批转");
  expect(await 钮(p).isDisabled()).toBe(true);
  await p.close();
});

it("预看失败：不能提交，能重试", async () => {
  const p = await 开({ __坏: true });
  await 选人(p, "别线人");
  await expect.poll(() => 框字(p)).toContain("业务线没核对上");
  expect(await 钮(p).isDisabled()).toBe(true);
  await p.getByRole("button", { name: /重\s*试/ }).click();
  await 块(p).waitFor();
  await p.close();
});

it("不给预看（公海分配等）：不摆确认块，照常能提交", async () => {
  const p = await 开({ __无预看: true });
  await 选人(p, "别线人");
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  expect(await 块(p).count()).toBe(0);
  await p.close();
});

/** 冷却拦下 → 点「去掉这 N 位」 */
async function 拦下再去掉(设: Record<string, unknown>, n: number) {
  const p = await 开({ __冷却: true, ...设 });
  await 选人(p, "别线人"); await 全选(p);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  await 钮(p).click();
  await p.getByRole("button", { name: new RegExp(`去掉这 ${n} 位`) }).click();
  await expect.poll(async () => (await 记(p)).做.length).toBe(2);
  return p;
}
const 组数 = (p: Page) => p.getByTestId("cross-line-group").count();

it("5 位里 2 位跨线，去掉这 2 位：块收起，剩 3 位能直接转", async () => {
  const p = await 拦下再去掉({ __几: 5, __挡住: ["c1", "c2"] }, 2);
  await expect.poll(() => 块(p).count()).toBe(0);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  await 钮(p).click();
  await expect.poll(async () => (await 记(p)).做.length).toBe(3);
  expect((await 记(p)).做[2]).toEqual({ 逐: null, 去掉: ["c1", "c2"] });
  await p.close();
});

it("3 位跨线只去掉 1 位：只列剩下 2 位，已选的不丢；之后再转仍不带去掉的那位", async () => {
  const p = await 拦下再去掉({ __需: ["c1", "c2", "c3"], __再拒: false }, 1);
  await expect.poll(() => 组数(p)).toBe(2);
  expect(await 块(p).getByRole("radio", { checked: true }).count()).toBe(2);
  await expect.poll(() => 钮(p).isEnabled()).toBe(true);
  await 钮(p).click();
  await expect.poll(async () => (await 记(p)).做.length).toBe(3);
  const 末 = (await 记(p)).做[2];
  expect(末.去掉).toEqual(["c1"]);
  expect(末.逐?.确认?.map((x) => x.id)).toEqual(["c2", "c3"]);
  await p.close();
});

it("去掉后别的原因被拒：重看后仍只列剩下的，已选清空", async () => {
  const p = await 拦下再去掉({ __再拒: true }, 1);
  await expect.poll(async () => (await 记(p)).看.length).toBe(2);
  await expect.poll(() => 组数(p)).toBe(1);
  await expect.poll(() => 钮(p).isDisabled()).toBe(true);
  await p.close();
});

it("去掉后关掉重新勾上：块再列全，要重新确认", async () => {
  const p = await 拦下再去掉({ __几: 5, __挡住: ["c1", "c2"] }, 2);
  const 开关 = (v: boolean) => p.evaluate((x) => (Reflect.get(window, "__show") as (o: boolean) => void)(x), v);
  await 开关(false);
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  await 开关(true);
  await 选人(p, "别线人");
  await expect.poll(() => 组数(p)).toBe(2);
  expect(await 块(p).getByRole("radio", { checked: true }).count()).toBe(0);
  expect(await 钮(p).isDisabled()).toBe(true);
  await p.close();
});
