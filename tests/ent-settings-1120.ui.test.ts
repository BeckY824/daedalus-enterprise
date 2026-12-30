/** T-1120：本版不渲染的设置项搜不到；搜到收着的接收日历项自动展开；390 只看星标空表不能左右拖。数据全是编的 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";
import { 读全局样式 } from "./css-read";
import { 搜设置, 本版不渲染项 } from "@/lib/enterprise/settings-registry";

let browser: Browser, 日历包: string, 表包: string;
beforeAll(async () => {
  const 今 = "2000-05-15"; // 固定的一个周一，组件按传进来的今天画
  日历包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';
    import C from '@/app/(app)/settings/ReceiveCalendar';
    window.__act=()=>({ok:true,历:{今天:'${今}',设置:{夜间:false,周末:false,节假日:false,请假:false},夜里:null,请假段们:[],天们:[{日:'${今}',周:1,类:'工作日',接收:true,请假:false}]}});
    window.__render=()=>createRoot(document.getElementById('root')).render(<C 今天="${今}"/>);`);
  表包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataList from '@/components/DataList';
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><div className='cu-morph-wrap cu-star-empty'>
      <DataList 页="m-star-empty" 列={[1,2,3,4,5,6].map(i=>({title:'列'+i,key:'c'+i,dataIndex:'c'+i,width:220}))} 行={[]} 空库={false} 空态={{title:'空'}} 没对上={<div className='list-none'>还没有点过星标的客户</div>} 手机卡={{名:'c1'}}/></div></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 段 = new Set(["profile", "ai", "business"]);
const 搜到 = (词: string, 不渲染?: Set<string>) => 搜设置(词, 段, { 企业版: true, 不渲染 }).map((h) => h.项.id);

it("本版不渲染的 3 项搜不到；渲染得出时照常搜得到", () => {
  const 三项 = [["周末、节假日也接收", "profile.receive_weekend"], ["导入 AI 清洗", "ai.import_clean"], ["项目模式", "business.project_mode"]] as const;
  const 滤 = new Set(本版不渲染项({ 企业版: true, 停表开: true, 接收日历开: true, 认列可用: false }));
  for (const [词, id] of 三项) { expect(搜到(词), id).toContain(id); expect(搜到(词, 滤), id).not.toContain(id); }
  expect(搜到("夜间也接收", 滤)).toContain("profile.receive_night");
  expect(本版不渲染项({ 企业版: false, 停表开: false, 接收日历开: false, 认列可用: true })).not.toContain("profile.receive_weekend");
  expect(本版不渲染项({ 企业版: true, 停表开: true, 接收日历开: false, 认列可用: true })).toContain("profile.receive_night");
});

it("搜到收着的接收日历项：跳到项事件 / 地址 # 都把它展开；别的项不展开", async () => {
  for (const 走法 of ["事件", "地址"] as const) {
    const { page, errors } = await 开页(browser, 日历包, {}, 390, 走法 === "地址" ? "#profile.receive_holiday" : "");
    try {
      await page.getByTestId("receive-cal-gear").waitFor();
      if (走法 === "事件") {
        await page.getByRole("gridcell").first().waitFor();
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("settings:jump-item", { detail: "profile.name" })));
        expect(await page.getByTestId("receive-cal-set").count()).toBe(0);
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("settings:jump-item", { detail: "profile.receive_night" })));
      }
      await page.locator('[data-set-id="profile.receive_night"]').waitFor({ timeout: 3000 });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("接收日历不再登记请假：展开后只剩三个时段开关，下面那句指向「接收新线索」", async () => {
  const { page, errors } = await 开页(browser, 日历包, {}, 390, "#profile.receive_night");
  try {
    await page.getByTestId("receive-cal-set").waitFor({ timeout: 3000 });
    expect(await page.getByTestId("receive-cal-set").getByRole("switch").count()).toBe(3);
    expect(await page.locator('[data-testid^="receive-leave"], [data-testid="receive-sw-请假"]').count()).toBe(0);
    expect(await page.locator(".receive-cal-legend").textContent()).toContain("请假或工作日不想接收，关掉「接收新线索」；回来记得打开");
    expect(搜到("请假开始日期")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("390：只看星标空表不能左右拖，提示还在", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  try {
    await page.route("http://t1120.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root' style='padding:0 12px'></div>" }));
    await page.goto("http://t1120.test/");
    await page.addStyleTag({ content: 读全局样式() + readFileSync("src/app/(app)/customers/cust-default-cols.css", "utf8") });
    await page.addScriptTag({ content: 表包 });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    await page.getByText("还没有点过星标的客户").waitFor();
    const 量 = await page.evaluate(() => {
      const 框 = document.querySelector<HTMLElement>(".ant-table-content, .ant-table-body")!;
      框.scrollLeft = 500;
      const 字 = document.querySelector(".list-none")!.getBoundingClientRect();
      return { 能拖: 框.scrollLeft, 表宽: 框.querySelector("table")!.getBoundingClientRect().width, 页: document.documentElement.scrollWidth - 390, 左: 字.left, 右: 字.right };
    });
    console.log(JSON.stringify(量));
    expect(量.能拖).toBe(0);
    expect(量.表宽).toBeLessThanOrEqual(390);
    expect(量.页).toBeLessThanOrEqual(0);
    expect(量.左 >= 0 && 量.右 <= 390).toBe(true);
  } finally { await page.close(); }
}, 60_000);
