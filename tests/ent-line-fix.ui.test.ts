/** T-0435 分错业务线：转让框、状态条、确认页（造数全是编的） */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
/** 要看图时本地放一个不入库的 tests/.lfx-shots（内容是存图目录） */
const 图夹 = existsSync("tests/.lfx-shots") ? readFileSync("tests/.lfx-shots", "utf8").trim() : "";
const 桩: Plugin = { name: "lfx", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},replace(){},refresh(){},prefetch(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams();");
  stub(/(^|\/)line-fix-actions$/, "export const 提交分错线Action=async(id,理由)=>{window.__交=(window.__交||[]).concat([id,理由].join());return window.__回};export const 能报分错线Action=async()=>window.__口;export const 同意分错线Action=async()=>window.__回;export const 退回分错线Action=async()=>window.__回;export const 撤回分错线Action=async()=>window.__回;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import LineFixLine from '@/components/LineFixLine';import TransferDialog from '@/app/(app)/customers/TransferDialog';import LineFixesView from '@/app/(app)/line-fixes/LineFixesView';
    const root=createRoot(document.getElementById('root'));const 画=(el)=>root.render(<ConfigProvider locale={zhCN}><App>{el}</App></ConfigProvider>);
    window.__框=(参)=>画(<TransferBox open 客户名='示例贸易公司' 候选={参.无人?[]:[{value:'u2',label:'小张'}]} 无候选话={参.无人?'没有能转的同事':null} 要申请 作废天数={7} 原因选项={[]} 取预览={async()=>({项目数:0,项目:[]})} 做={async()=>({ok:true})} onClose={()=>{window.__关=1}}
      分错线={参.口?{...参.口,提交:async(理由)=>{window.__交=(window.__交||[]).concat(理由);await new Promise(r=>setTimeout(r,300));return window.__回}}:null}/>);
    const 条={id:'r1',状态:'待确认',现线:'内贸',去线:'外贸',提交人:'小王',理由:'客户主要做出口',能撤回:false,能处理:false};
    window.__条=(参)=>画(<div style={{padding:16}}><LineFixLine 待={{...条,能撤回:true}}/><LineFixLine 待={{...条,能处理:true}}/></div>);
    window.__列=(参)=>{window.__口=参.口;画(<TransferDialog open 题="把 1 位客户转给" 人们={[{value:"u2",label:"小张"}]} 原因选项={[]} 分错客户={参.id} 做={async()=>undefined} onClose={(成)=>{window.__关=成}}/>)};
    window.__页=(能处理)=>画(<LineFixesView 行们={[1,2].map(i=>({...条,id:'r'+i,customerId:'c'+i,客户名:'示例客户'+i,编号:100+i,提交时刻:new Date(1900000000000+i*3600000),能打开:true,能处理}))}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "var process=globalThis.process??{env:{}};" }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(调: string, 参: unknown, 回: unknown = { ok: true, 话: "已提交" }, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 图夹 ? 2 : 1 }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(1900000000000 + 86400000);
  await page.route("http://lfx.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://lfx.test/x"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([f, x, y]) => { Reflect.set(window, "__回", y); (Reflect.get(window, f as string) as (x: unknown) => void)(x); }, [调, 参, 回] as const);
  return page;
}
const 口 = { 能: true, 现线: "内贸", 去线: "外贸", 会补: true };
const 选分错 = async (p: Page) => { await p.getByRole("radio", { name: "分错业务线" }).click(); await p.getByLabel("分错业务线的理由").fill("客户主要做出口"); };
const 提交钮 = (p: Page) => p.getByRole("button", { name: /提交确认|提交中/ });
/** 弹窗缩放动画停了再量、再截 */
const 停稳 = (p: Page) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
const 横滚 = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

it("不能报：灰掉并写原因；没原因：框照旧没有两选一", async () => {
  const a = await 开("__框", { 口: { 能: false, 原因: "这条不能报" } });
  expect(await a.getByRole("radio", { name: "分错业务线" }).isDisabled()).toBe(true);
  expect(await a.getByTestId("line-fix-why").innerText()).toBe("这条不能报");
  await a.close();
  const b = await 开("__框", { 口: { 能: false } });
  await b.getByRole("dialog").waitFor();
  expect(await b.getByRole("radio").count()).toBe(0);
  await b.close();
});

it("连点只交一次；失败框不关、理由还在；切来切去理由还在；方向键能选；Esc 关框", async () => {
  const p = await 开("__框", { 口 }, { ok: false, error: "这条现在不能报" });
  await p.getByRole("radio", { name: "转给同事" }).focus();
  await p.keyboard.press("ArrowRight");
  expect(await p.getByRole("radio", { name: "分错业务线" }).getAttribute("aria-checked")).toBe("true");
  await 选分错(p);
  await p.getByRole("radio", { name: "转给同事" }).click();
  await p.getByRole("radio", { name: "分错业务线" }).click();
  expect(await p.getByLabel("分错业务线的理由").inputValue()).toBe("客户主要做出口");
  await 提交钮(p).evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await expect.poll(() => 提交钮(p).innerText()).toContain("提交中");
  await expect.poll(() => p.getByRole("alert").innerText()).toBe("这条现在不能报");
  expect(await p.evaluate(() => (Reflect.get(window, "__交") as string[]).length)).toBe(1);
  expect(await p.getByLabel("分错业务线的理由").inputValue()).toBe("客户主要做出口");
  await p.keyboard.press("Escape");
  await expect.poll(() => p.evaluate(() => Reflect.get(window, "__关"))).toBe(1);
  await p.close();
});

it("没有能转的同事但能报：写原因、能提交；会补是 false 不写补名额", async () => {
  const p = await 开("__框", { 无人: true, 口: { ...口, 会补: false } });
  expect(await p.getByTestId("transfer-no-candidate").innerText()).toBe("没有能转的同事");
  await 选分错(p);
  expect(await p.getByRole("dialog").innerText()).not.toContain("补 1 条名额");
  await 提交钮(p).click();
  await expect.poll(() => p.getByRole("status").innerText()).toBe("已提交");
  await p.close();
});

it("列表转让框：选一位才有这一项；切过去换成理由框；提交后说清、关框当成功；没选一位、不能报又没原因都和原来一样", async () => {
  const p = await 开("__列", { id: "c1", 口 });
  await 选分错(p);
  expect(await p.getByRole("dialog").getByRole("combobox").count()).toBe(0);
  await 提交钮(p).click();
  await p.getByText("已提交").waitFor();
  expect(await p.evaluate(() => Reflect.get(window, "__交"))).toEqual(["c1,客户主要做出口"]);
  await p.getByRole("button", { name: "知道了" }).click();
  expect(await p.evaluate(() => Reflect.get(window, "__关"))).toBe(true);
  await p.close();
  for (const 参 of [{ id: null, 口 }, { id: "c1", 口: { 能: false } }]) {
    const q = await 开("__列", 参);
    await q.getByRole("dialog").getByRole("combobox").first().waitFor();
    expect(await q.getByRole("radio", { name: "分错业务线" }).count()).toBe(0);
    await q.close();
  }
});

it("确认页：已处理过那一行收掉；没人能接显示原话、行留着；不能处理没有按钮", async () => {
  for (const [error, 剩] of [["这条已经处理过了，请刷新看看", 1], ["外贸线现在没人能接", 2]] as const) {
    const p = await 开("__页", true, { ok: false, error });
    await p.locator('[data-req="r1"]').getByRole("button", { name: /同\s*意/ }).click();
    await p.getByRole("dialog").getByRole("button", { name: /同\s*意/ }).click();
    await p.getByText(error).waitFor();
    await expect.poll(() => p.locator("[data-req]").count()).toBe(剩);
    await p.close();
  }
  const q = await 开("__页", false);
  await q.locator('[data-req="r1"]').waitFor();
  expect(await q.locator("[data-req] button").count()).toBe(0);
  await q.close();
});

it("1440 / 1024 / 390 不横滚；390 按钮至少 44 高", async () => {
  for (const w of [1440, 1024, 390]) for (const [调, 参] of [["__框", { 口 }], ["__条", 0], ["__页", true]] as const) {
    const p = await 开(调, 参, undefined, w);
    await p.locator(调 === "__框" ? ".lfx-kinds" : 调 === "__条" ? ".lfx-line" : ".lfx-row").first().waitFor();
    if (调 === "__框") await 选分错(p);
    await 停稳(p);
    expect(await 横滚(p)).toBeLessThanOrEqual(0);
    if (w === 390) for (const s of [".lfx-chip", ".lfx-line .ant-btn", ".lfx-row .ant-btn"]) for (const el of await p.locator(s).all()) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (w === 1440 && 图夹) await p.screenshot({ path: `${图夹}/${{ __框: "1-转让框", __条: "2-状态条", __页: "3-确认页" }[调]}.png` });
    await p.close();
  }
}, 90_000);
