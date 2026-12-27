/**
 * 日期范围弹层在手机上整块在屏幕里（UI-1226）：客户 / 项目 / 公海 / 开票筛选、复盘、渠道用的几个范围框，390 宽逐个打开量左右边。
 * 电脑宽度仍是两个月并排。真浏览器里点；不依赖日期（只量位置）
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
  import Created from '@/components/CreatedRangeFilter';import Follow from '@/components/FollowRangeFilter';
  import Custom from '@/components/CustomRangePicker';import Picker from '@/components/BusinessDatePicker';
  const 空=()=>{};
  const 各框={
    创建时间:<Created from="" to="" 改={空}/>,
    跟进时间:<Follow from="" to="" 改={空}/>,
    自定义段:<Custom 段={{from:'2000-03-02',to:'2000-03-09'}} 改={空}/>,
    单日期:<Picker aria-label="单日期"/>,
    回复时间:<Picker aria-label="回复时间" showTime={{format:'HH:mm',minuteStep:5}} format="YYYY-MM-DD HH:mm"/>,
    让出按钮:<Picker aria-label="让出按钮" popupAlign={{offset:[0,56]}}/>,
    带预设:<Picker.RangePicker presets={[{label:'甲段',value:[null,null]},{label:'乙段',value:[null,null]}]}/>,
  };
  window.__render=([名,靠右,顶=120])=>createRoot(document.getElementById('root')).render(<App><div style={{display:'flex',justifyContent:靠右==='中'?'center':靠右?'flex-end':'flex-start',padding:顶+'px 16px 120px'}}>{各框[名]}</div></App>);`;

beforeAll(async () => {
  [包, browser] = await Promise.all([打包(入口), chromium.launch()]);
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 量(名: string, 靠右: boolean | "中", 宽: number, 顶?: number) {
  const { page, errors } = await 开页(browser, 包, [名, 靠右, 顶], 宽);
  try {
    if (顶 !== undefined) await page.setViewportSize({ width: 宽, height: 844 });
    await page.locator(".ant-picker input").first().click();
    const 层 = page.locator(".ant-picker-dropdown .ant-picker-panel-container");
    await 层.waitFor();
    // 弹层有进场缩放和对位，等它停稳再量
    await page.waitForTimeout(600);
    const 结果 = await 层.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const [a, b] = Array.from(el.querySelectorAll(".ant-picker-panel"), (x) => x.getBoundingClientRect());
      return { 左: Math.round(r.left), 右: Math.round(r.right), 上: Math.round(r.top), 下: Math.round(r.bottom), 并排: !!b && Math.abs(a.top - b.top) < 2, 页横滚: document.documentElement.scrollWidth > window.innerWidth };
    });
    expect(errors).toEqual([]);
    return 结果;
  } finally { await page.close(); }
}
const 名们 = ["创建时间", "跟进时间", "自定义段", "带预设"];

it("390：每个范围框靠左、靠右打开，弹层左右上下都在屏幕里", async () => {
  const 出屏: string[] = [];
  for (const 名 of 名们) for (const 靠右 of [false, true]) {
    const r = await 量(名, 靠右, 390);
    console.log(`390 ${名} ${靠右 ? "靠右" : "靠左"}`, JSON.stringify(r));
    if (r.左 < 0 || r.右 > 390 || r.上 < 0 || r.下 > 860 || r.页横滚) 出屏.push(`${名}${靠右 ? "靠右" : "靠左"} ${JSON.stringify(r)}`);
  }
  expect(出屏).toEqual([]);
}, 90_000);

it("390、375、360：单个日期框摆在左、中、右打开，面板都整块在屏幕里（签约日期自带往下让位的也一样）", async () => {
  const 出屏: string[] = [];
  for (const 名 of ["单日期", "让出按钮"]) for (const 宽 of [390, 375, 360]) for (const 位 of [false, "中", true] as const) {
    const r = await 量(名, 位, 宽);
    if (r.左 < 0 || r.右 > 宽 || r.上 < 0 || r.下 > 860 || r.页横滚) 出屏.push(`${名} ${宽} ${位} ${JSON.stringify(r)}`);
  }
  expect(出屏).toEqual([]);
}, 90_000);

it("390x844：带时刻的回复时间框在屏顶、屏中、屏底打开，面板上沿下沿都不出屏（T-1298）", async () => {
  const 出屏: string[] = [];
  for (const 顶 of [0, 300, 420, 500, 790]) {
    const r = await 量("回复时间", false, 390, 顶);
    console.log(`回复时间 顶 ${顶}`, JSON.stringify(r));
    if (r.上 < 0 || r.下 > 844 || r.左 < 0 || r.右 > 390) 出屏.push(`顶 ${顶} ${JSON.stringify(r)}`);
  }
  expect(出屏).toEqual([]);
}, 90_000);

it("1440：没有预设的范围框两个月仍并排", async () => {
  for (const 名 of ["创建时间", "跟进时间", "自定义段"]) expect((await 量(名, false, 1440)).并排, 名).toBe(true);
}, 60_000);

it("1024：带预设的范围框两个月上下叠、整块在屏幕里", async () => {
  const r = await 量("带预设", true, 1024);
  expect([r.并排, r.左 >= 0, r.右 <= 1024], JSON.stringify(r)).toEqual([false, true, true]);
}, 60_000);

it("1280：日期面板和框之间留 4px，不贴住", async () => {
  for (const 名 of ["回复时间"]) { // 跟进时间是范围框，看下一条
    const { page } = await 开页(browser, 包, [名, false, 120], 1280);
    try {
      await page.locator(".ant-picker input").first().click();
      await page.locator(".ant-picker-panel-container").first().waitFor();
      // 真页面里组件自己的样式插在我们后面，会把 padding 归零
      await page.addStyleTag({ content: ":where(.x-late).ant-picker-dropdown, .ant-picker-dropdown { padding: 0 }" });
      await expect.poll(async () => page.evaluate(() => {
        const 框 = document.querySelector(".ant-picker")!.getBoundingClientRect(), 板 = document.querySelector(".ant-picker-panel-container")!.getBoundingClientRect();
        return Math.round(板.top - 框.bottom);
      }), { timeout: 10_000, message: 名 }).toBe(4);
    } finally { await page.close(); }
  }
}, 60_000);

it("1280：范围框的面板留着小三角的位置，不被那 4px 压窄", async () => {
  const { page } = await 开页(browser, 包, ["带预设", true, 120], 1280);
  try {
    await page.locator(".ant-picker input").first().click();
    await page.locator(".ant-picker-panel-container").first().waitFor();
    expect(await page.locator(".ant-picker-dropdown-range").first().evaluate((e) => parseFloat(getComputedStyle(e).paddingTop))).toBeGreaterThan(8);
  } finally { await page.close(); }
}, 60_000);
