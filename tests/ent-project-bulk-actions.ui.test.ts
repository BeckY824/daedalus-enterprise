/** 项目列表勾选批量退回 / 转让的界面两条（T-1760）：超过 10 个再确认一次；做完停在原页、勾选清空。只挂两个钩子，动作打桩 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "project-bulk", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(u){window.__跳=u},replace(u){window.__跳=u}});");
  stub(/customers\/pool-actions$/, "export const 退回原因选项=async()=>[];");
  stub(/ReasonWriteGate$/, "export const useReasonGate=()=>null,手写设定=()=>undefined;");
  stub(/^\.\/bulk-release-actions$/, "export const 批量项目退回预告=async()=>window.__断?null:{已用:0,会挂起:0,原因选项:[]},批量放回项目公海=async(ids)=>{(window.__调??=[]).push(['退',ids]);return{ok:true,退了:ids.length,挂审批:0,没成:[]}};");
  stub(/lib\/enterprise\/cross-line-preview$/, "export const 跨线预看=async(人,选)=>{(window.__看??=[]).push([人,选]);return{位们:window.__位??[],能发起:true,拒:null}};");
  stub(/^\.\/bulk-transfer-actions$/, "export const 批量转让项目=async(ids,to,看到,确认)=>{window.__确=确认;(window.__调??=[]).push(['转',ids,to,看到]);return window.__全拒?{ok:true,转了:0,没成:[{原因:'换过负责人了',个数:ids.length}]}:{ok:true,转了:ids.length,没成:[]}},取批量接手置灰=async(ids)=>{(window.__取??=[]).push(ids);if(window.__慢)return new Promise((r)=>{(window.__放??=[]).push(r)});return{暂停话们:{u3:'暂停接收'},待退回异议人:{}}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {useBulkRelease} from '@/app/(app)/projects/useBulkRelease';
    import {useBulkTransfer} from '@/app/(app)/projects/useBulkTransfer';
    const users=[{id:'u2',name:'小张',email:'a'},{id:'u3',name:'小停',email:'b'}];
    function 页({n}){const 退=useBulkRelease();const 转=useBulkTransfer(users);
      const [选,set选]=React.useState(Array.from({length:n},(_,i)=>'p'+i));
      const [页,set页]=React.useState(0);const 行=选.map((id)=>({id,ownerId:'原'+id,能退回:true,能批量转:true})).filter((_,i)=>!window.__分页||(页?i>=2:i<2));
      return <div><span id="n">{选.length}</span><button onClick={()=>set页(1)}>翻页</button>{退(选,()=>set选([]),行)}{转.钮(选,()=>set选([]),行)}{转.框}</div>}
    window.__render=(n)=>createRoot(document.getElementById('root')).render(<App><页 n={n}/></App>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(n: number, 分页 = false) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://project-bulk.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://project-bulk.test/projects?page=2"); await page.addScriptTag({ content: 包 });
  if (分页) await page.evaluate(() => Reflect.set(window, "__分页", true));
  await page.evaluate((k) => (window as unknown as { __render: (k: number) => void }).__render(k), n);
  await page.locator("#n").waitFor();
  return page;
}
const 读 = (page: import("playwright").Page, k: string) => page.evaluate((k) => Reflect.get(window, k), k);

for (const [n, 再问] of [[10, false], [11, true]] as const) {
  it(`退回 ${n} 个：${再问 ? "多一条请确认没有多选" : "没有多选提醒"}；做完停在原页、勾选清空`, async () => {
    const page = await 开(n);
    try {
      await page.getByRole("button", { name: /退回公海/ }).click();
      const 框 = page.getByRole("dialog");
      await 框.waitFor();
      expect((await 框.innerText()).includes("请确认没有多选")).toBe(再问);
      await 框.getByRole("button", { name: "退回公海" }).click();
      await expect.poll(() => page.locator("#n").innerText()).toBe("0");
      expect(await 读(page, "__刷")).toBe(1);
      expect(await 读(page, "__跳")).toBeUndefined();
      expect(page.url()).toContain("page=2");
    } finally { await page.close(); }
  });
}

it("退回：预告没取到写明原因、能重试，取到后照常退", async () => {
  const page = await 开(3);
  try {
    await page.evaluate(() => Reflect.set(window, "__断", true));
    await page.getByRole("button", { name: /退回公海/ }).click();
    const 框 = page.getByRole("dialog");
    await expect.poll(() => 框.innerText()).toContain("退回原因没取到");
    expect(await 读(page, "__调")).toBeUndefined();
    await page.evaluate(() => Reflect.set(window, "__断", false));
    await 框.getByRole("button", { name: /重\s?试/ }).click();
    await 框.getByRole("button", { name: "退回公海" }).click();
    await expect.poll(() => page.locator("#n").innerText()).toBe("0");
    expect(await 读(page, "__调")).toHaveLength(1);
  } finally { await page.close(); }
});

it("转让：暂停接收的人置灰；做完停在原页、勾选清空", async () => {
  const page = await 开(3);
  try {
    expect(await 读(page, "__取")).toBeUndefined(); // 开列表不查，点「转让」才查
    await page.getByRole("button", { name: /转让/ }).click();
    expect(await 读(page, "__取")).toEqual([["p0", "p1", "p2"]]);
    await page.getByRole("combobox", { name: "转给谁" }).click();
    const 灰 = page.locator(".ant-select-item-option-disabled");
    await expect.poll(() => 灰.innerText()).toContain("小停（暂停接收）");
    await page.locator(".ant-select-item-option", { hasText: "小张" }).click();
    await page.getByRole("button", { name: "确认转让" }).click();
    await expect.poll(() => page.locator("#n").innerText()).toBe("0");
    expect(await 读(page, "__刷")).toBe(1);
    expect(await 读(page, "__跳")).toBeUndefined();
  } finally { await page.close(); }
});

it("转让：关掉再开，先发的置灰名单晚回来不盖后一次", async () => {
  const page = await 开(3);
  const 放 = (i: number, id: string) => page.evaluate(([i, id]) => (window as unknown as { __放: ((v: unknown) => void)[] }).__放[i as number]({ 暂停话们: { [id]: "暂停接收" }, 待退回异议人: {} }), [i, id] as const);
  try {
    await page.evaluate(() => Reflect.set(window, "__慢", true));
    await page.getByRole("button", { name: /转让/ }).click();
    await page.getByRole("button", { name: /取\s?消/ }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: /^\S*\s*转让$/ }).click();
    await 放(1, "u3");
    await 放(0, "u2");
    await page.getByRole("combobox", { name: "转给谁" }).click();
    await expect.poll(() => page.locator(".ant-select-item-option-disabled").allInnerTexts()).toEqual(["小停（暂停接收）"]);
  } finally { await page.close(); }
});

it("转让：翻过页的勾选也带上各自看到的负责人", async () => {
  const page = await 开(3, true);
  try {
    await page.getByRole("button", { name: "翻页" }).click();
    await page.getByRole("button", { name: /转让/ }).click();
    await page.getByRole("combobox", { name: "转给谁" }).click();
    await page.locator(".ant-select-item-option", { hasText: "小张" }).click();
    await page.getByRole("button", { name: "确认转让" }).click();
    await expect.poll(() => page.locator("#n").innerText()).toBe("0");
    expect(await 读(page, "__调")).toEqual([["转", ["p0", "p1", "p2"], "u2", { p0: "原p0", p1: "原p1", p2: "原p2" }]]);
  } finally { await page.close(); }
});

it("转让：一个都没成也刷新列表，框不关、写明原因", async () => {
  const page = await 开(3);
  try {
    await page.evaluate(() => Reflect.set(window, "__全拒", true));
    await page.getByRole("button", { name: /转让/ }).click();
    await page.getByRole("combobox", { name: "转给谁" }).click();
    await page.locator(".ant-select-item-option", { hasText: "小张" }).click();
    await page.getByRole("button", { name: "确认转让" }).click();
    await expect.poll(() => page.getByRole("dialog").innerText()).toContain("换过负责人了");
    expect(await 读(page, "__刷")).toBe(1);
  } finally { await page.close(); }
});

it("转让：跨业务线的出确认块，没选完点不了，选完带确认提交（T-1752）", async () => {
  const page = await 开(2);
  try {
    await page.evaluate(() => Reflect.set(window, "__位", [{ 客户id: "c1", 客户名: "客甲", 需确认: true, 四样: { 接手人线: "外贸" }, 对象: [{ 种: "项目", id: "p0", 原负责人: "原p0", 原线: "内贸", 名: "项目甲" }] }]));
    await page.getByRole("button", { name: /转让/ }).click();
    await page.getByRole("combobox", { name: "转给谁" }).click();
    await page.locator(".ant-select-item-option", { hasText: "小张" }).click();
    const 块 = page.getByTestId("cross-line");
    await 块.waitFor();
    const 确认钮 = page.getByRole("button", { name: "确认转让" });
    expect(await 确认钮.isDisabled()).toBe(true);
    expect(await 读(page, "__看")).toEqual([["u2", { 项目: ["p0", "p1"], 批量: true }]]);
    await 块.getByRole("radio", { name: "外贸" }).click();
    await 确认钮.click();
    await expect.poll(() => page.locator("#n").innerText()).toBe("0");
    expect(await 读(page, "__确")).toEqual([{ 种: "项目", id: "p0", 原负责人: "原p0", 原线: "内贸", 新线: "外贸" }]);
  } finally { await page.close(); }
});
