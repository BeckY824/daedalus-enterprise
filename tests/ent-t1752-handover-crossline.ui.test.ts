/**
 * T-1752 离职交接单条的业务线确认框：不用确认的不弹；没选齐不能发；整批两个钮；换人留住还适用的；拒 / 没发成写原因；390 点区够大。数据全是编的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string, 样: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {ConfigProvider, theme} from 'antd';
    import Box, {交前看} from '@/app/(app)/projects/handover/HandoverCrossLine';
    const w=window; w.__发=[]; w.__回=[]; w.__关=0;
    const 名={u2:'接手甲',u3:'接手乙',u4:'接手丙'};
    w.__前=(看)=>交前看(看===undefined?undefined:async()=>{ if(看===null) throw new Error('x'); return 看 }, 'u1','u2',{客户:'a'}).then((x)=>({弹:!!x.弹,确认:x.确认??null}));
    w.__show=(表)=>{ const 预看=async(f,to)=>表[to];
      const 单={对象:{客户:'a'},to:'u2',看:表.u2,人们:[],发:async(给,确认)=>{w.__发.push([给,确认??null]);return w.__回.shift()??{ok:true}},选:()=>{}};
      createRoot(document.getElementById('root')).render(<ConfigProvider theme={{algorithm: document.documentElement.dataset.mode==='dark'?theme.darkAlgorithm:theme.defaultAlgorithm}}>
        <Box 单={单} fromId="u1" 预看={预看} 名={(i)=>名[i]} 问留={async()=>null} 关={()=>{w.__关++}}
          选人={(值,on)=><select aria-label="换接手人" value={值} onChange={(e)=>on(e.target.value)}>{Object.keys(表).map((i)=><option key={i} value={i}>{名[i]}</option>)}</select>}/></ConfigProvider>); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  包 = r.outputFiles[0].text;
  样 = 读全局样式() + fs.readFileSync("src/app/(app)/projects/handover/handover.css", "utf8");
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 对象 = [种: "客户" | "项目", id: string, 原线: string | null];
const 看 = (接手人线: string | null, 对象们: 对象[], 拒: string | null = null, 需确认 = true) => ({
  能发起: !拒, 拒,
  位们: [{ 客户id: "a", 客户名: "编造贸易公司", 需确认, 四样: { 接手人线 }, 对象: 对象们.map(([种, id, 原线]) => ({ 种, id, 原负责人: "u1", 原线, 名: 种 === "客户" ? "编造贸易公司" : `样机项目${id}` })) }],
});
const 三处: 对象[] = [["客户", "a", "内贸"], ["项目", "p1", "内贸"], ["项目", "p2", null]];
const 条 = (种: string, id: string, 原线: string | null, 新线: string) => ({ 种, id, 原负责人: "u1", 原线, 新线 });

async function 开(表?: unknown, width = 1280, mode = "light") {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://cl.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<html data-mode='${mode}'><meta charset='utf-8'><div id='root'></div></html>` }));
  await page.goto("http://cl.test"); await page.addStyleTag({ content: 样 }); await page.addScriptTag({ content: 包 });
  if (表) await page.evaluate((x) => (Reflect.get(window, "__show") as (x: unknown) => void)(x), 表);
  return { page, errors };
}
const 取 = (page: Page, k: string) => page.evaluate((x) => Reflect.get(window, x), k);
const 主 = (page: Page) => page.locator(".ant-modal-footer .ant-btn-primary");
const 点 = (page: Page, 第: number, 线: string) => page.getByTestId("cross-line-row").nth(第).getByRole("radio", { name: 线 }).click();
const 选中 = (page: Page) => page.locator('[data-testid="cross-line-row"]').evaluateAll((es) => es.map((e) => e.querySelector('[aria-checked="true"]')?.textContent ?? null));

it("点交这行：没开预看 / 问不到 / 不用确认 = 不弹；要选或回拒 = 弹；处处同线按原线带上", async () => {
  const { page } = await 开();
  const 前 = (x: unknown) => page.evaluate((v) => (Reflect.get(window, "__前") as (v: unknown) => unknown)(v === "无" ? undefined : v), x ?? null);
  expect(await page.evaluate(() => (Reflect.get(window, "__前") as () => unknown)())).toEqual({ 弹: false, 确认: null });
  expect(await 前(null)).toEqual({ 弹: false, 确认: null });
  expect(await 前(看("内贸", [["客户", "a", "内贸"]], null, false))).toEqual({ 弹: false, 确认: null });
  expect(await 前(看("内贸", [["客户", "a", "内贸"]]))).toEqual({ 弹: false, 确认: [条("客户", "a", "内贸", "内贸")] });
  expect(await 前(看("外贸", [["客户", "a", "内贸"]]))).toEqual({ 弹: true, 确认: null });
  expect(await 前(看("内贸", [["客户", "a", "内贸"]], "请上级来发起"))).toEqual({ 弹: true, 确认: null });
  await page.close();
});

it("没选齐灰着并说差几处；整批两个钮、选完能改；发出的清单对，成了才关", async () => {
  const { page, errors } = await 开({ u2: 看(null, 三处) });
  await page.getByText("业务线还差 3 处没选").waitFor();
  expect(await 主(page).isDisabled()).toBe(true);
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await page.getByRole("button", { name: "整批选外贸" }).click();
  await 点(page, 2, "内贸");
  await 主(page).click();
  await expect.poll(() => 取(page, "__关")).toBe(1);
  expect(await 取(page, "__发")).toEqual([["u2", [条("客户", "a", "内贸", "外贸"), 条("项目", "p1", "内贸", "外贸"), 条("项目", "p2", null, "内贸")]]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("换接手人：还适用的留着、不适用的清掉；回拒写原因、不能确认", async () => {
  const { page } = await 开({ u2: 看(null, 三处), u3: 看("内贸", 三处), u4: 看(null, 三处, "请上级来发起") });
  await page.getByRole("button", { name: "整批选外贸" }).click();
  await page.getByLabel("换接手人").selectOption("u3"); // 内贸接手：原来内贸的两处不用选了
  await expect.poll(() => 选中(page)).toEqual(["外贸"]);
  await page.getByLabel("换接手人").selectOption("u2"); // 换回来：那两处清掉了，没标的那处还在
  await expect.poll(() => 选中(page)).toEqual([null, null, "外贸"]);
  await page.getByText("业务线还差 2 处没选").waitFor();
  await page.getByLabel("换接手人").selectOption("u4");
  await page.getByText("请上级来发起").waitFor();
  expect(await 主(page).isDisabled()).toBe(true);
  await page.close();
});

it("没发成：框不关、写服务端的话，已选的还在，能再发", async () => {
  const { page } = await 开({ u2: 看("外贸", 三处) });
  await page.evaluate(() => { (Reflect.get(window, "__回") as unknown[]).push({ ok: false, error: "接手甲暂停接收" }); });
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await 主(page).click();
  await page.getByRole("alert").filter({ hasText: "接手甲暂停接收" }).waitFor();
  expect(await 取(page, "__关")).toBe(0);
  expect(await 选中(page)).toEqual(["内贸", "内贸", "内贸"]);
  await 主(page).click();
  await expect.poll(() => 取(page, "__关")).toBe(1);
  await page.close();
});

it.each([[1280, "light"], [1280, "dark"], [390, "light"]] as const)("%i %s：不横滚，按钮不盖住最后一行", async (w, mode) => {
  const { page, errors } = await 开({ u2: 看(null, [...三处, ["项目", "p3", "外贸"], ["项目", "p4", "外贸"]]) }, w, mode);
  await 点(page, 4, "内贸");
  await page.waitForTimeout(400); // 等弹框动画完
  const 尺 = await page.evaluate(() => {
    const 底 = document.querySelector(".ant-modal-footer")!.getBoundingClientRect().top;
    const 身 = document.querySelector(".ho-xl-body")!.getBoundingClientRect().bottom;
    const 小 = [...document.querySelectorAll(".ho-xl .csq-chip, .ho-xl .ant-modal-footer .ant-btn")].map((e) => (e as HTMLElement).offsetHeight);
    const 截 = [...document.querySelectorAll(".ho-xl .csq-chip")].filter((e) => e.scrollWidth > e.clientWidth).length;
    return { 截, 横: document.documentElement.scrollWidth - window.innerWidth, 盖: 身 - 底, 最小: Math.min(...小) };
  });
  expect(尺.横).toBeLessThanOrEqual(0);
  expect(尺.盖).toBeLessThanOrEqual(1);
  expect(尺.截).toBe(0);
  if (w === 390) expect(尺.最小).toBeGreaterThanOrEqual(44);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/T-1752-单条-${w}-${mode}.png` });
  expect(errors).toEqual([]);
  await page.close();
});
