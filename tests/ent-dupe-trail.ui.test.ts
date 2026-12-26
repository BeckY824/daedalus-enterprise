/**
 * 客户详情「查重留痕」只读卡（二阶段 4.4）真浏览器用例：真 DupeTrailCard + 真 globals.css + dupe-trail.css，摆在客户名下那一行的 flex 容器里。
 * 钉的是：卡片折叠 / 展开、最近 20 条与总条数提示、长「谁查的 / 入口」一行省略号、空值「—」、
 * 390 / 768 / 1280 / 1536 宽不横向撑出；开关关 / 没权限时页面不传卡（page.tsx 的判断写法守住），所以不渲染。
 * 「谁能看」口径待 Even 定：下面按当前实现（系统管理员 / 负责人 / 负责人直属上级）断言，口径改了这里一起改。
 * 时间：固定注入的时钟（基准毫秒数 + 分钟差），不写死日历日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { beijingWallIso } from "@/lib/business-clock";

let browser: Browser, bundle: string;
/** 注入的时钟：固定毫秒基准，第 i 条 = 基准往前 i 分钟 */
const 基准 = 4_000_000_000_000;
const 时刻 = (i: number) => 基准 - i * 60_000;
const 时间话 = (i: number) => beijingWallIso(new Date(时刻(i))).slice(0, 16).replace("T", " ");
const 长名 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司业务员";
const 长入口 = "建档向导里的某个特别特别长的入口名称".repeat(9);

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import DupeTrailCard from '@/app/(app)/customers/[id]/DupeTrailCard';
    const 行=(i,x={})=>({id:'h'+i,时间:new Date(${基准}-i*60000),谁:'同事'+i,键类型:'手机号',入口:'建档向导',结果:'拦截',重复咨询:null,同组:false,预警档:0,...x});
    window.__render=({条数,总数,特殊})=>{
      const 近=Array.from({length:条数},(_,i)=>行(i));
      if(特殊){近[0]=行(0,{谁:${JSON.stringify(长名)},入口:${JSON.stringify(长入口)},结果:'写进现有项目（渠道：'+${JSON.stringify(长入口)}+'）',重复咨询:'确认重复咨询',预警档:2});近[1]=行(1,{谁:'',入口:'',结果:'',键类型:''});}
      createRoot(document.getElementById('root')).render(
        <div className="h-page"><div data-testid="row" className="h-row">
          <span>客户甲</span><button>历史变更</button>{条数>=0&&<DupeTrailCard 数据={{总数,近}}/>}
        </div></div>);
    };`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "var process=globalThis.process??{env:{}};" }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, props: { 条数: number; 总数: number; 特殊?: boolean }): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 860 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://dupetrail.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dupetrail.test/customers/a");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/[id]/dupe-trail.css") });
  // 客户名下那一行的壳：只为摆位（左右内边距 16、flex 折行），样式走样式表不写行内
  await page.addStyleTag({ content: ".h-page{padding:0 16px}.h-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}" });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((p) => (window as unknown as { __render: (x: unknown) => void }).__render(p), props);
  return { page, errors };
}
const 横撑 = (page: Page) => page.evaluate(() => {
  const 右 = document.querySelector('[data-testid="dupe-trail-card"]')!.getBoundingClientRect().right;
  return { 文档: document.documentElement.scrollWidth - window.innerWidth, 卡右: Math.round(右), 窗: window.innerWidth,
    伸出: [...document.querySelectorAll(".dt-row > *")].filter((el) => el.getBoundingClientRect().right > 右 + 0.5).length };
});

it("折叠 / 展开：默认折叠只见「查重留痕 + 总条数」，点开见列表，再点收起", async () => {
  const { page, errors } = await 开(1280, { 条数: 3, 总数: 3 });
  try {
    const 卡 = page.getByTestId("dupe-trail-card");
    expect(await 卡.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
    expect((await 卡.locator("summary").innerText()).replace(/\s+/g, "")).toBe("查重留痕3");
    expect(await page.locator(".dt-body").isVisible()).toBe(false);
    await 卡.locator("summary").click();
    expect(await page.locator(".dt-row").count()).toBe(3);
    expect(await page.locator(".dt-body").isVisible()).toBe(true);
    // 每条：时间（注入时钟）、谁、按键类型撞上、结果、入口；只读、没有按钮
    const 首 = page.locator(".dt-row").first();
    expect(await 首.locator(".dt-t").innerText()).toBe(时间话(0));
    expect(await 首.locator(".dt-who").innerText()).toBe("同事0");
    expect(await 首.locator(".dt-k").innerText()).toBe("按手机号撞上");
    expect(await 首.locator(".dt-r").innerText()).toBe("拦截");
    expect(await 首.locator(".dt-e").innerText()).toBe("建档向导");
    expect(await page.locator(".dt-body button, .dt-body a, .dt-body input").count()).toBe(0);
    expect(await page.locator(".dt-more").count()).toBe(0);
    await 卡.locator("summary").click();
    expect(await page.locator(".dt-body").isVisible()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("最近 20 条、总条数：总数 57 只列 20 条，底下写「只显示最近 20 条，共 57 条」；时间从新到旧", async () => {
  const { page, errors } = await 开(1280, { 条数: 20, 总数: 57 });
  try {
    await page.getByTestId("dupe-trail-card").locator("summary").click();
    expect(await page.locator(".dt-row").count()).toBe(20);
    expect((await page.locator(".dt-sum").innerText()).replace(/\s+/g, "")).toBe("查重留痕57");
    expect(await page.locator(".dt-more").innerText()).toBe("只显示最近 20 条，共 57 条");
    const ts = await page.locator(".dt-t").allInnerTexts();
    expect(ts[0]).toBe(时间话(0));
    expect(ts[19]).toBe(时间话(19));
    expect([...ts].sort().reverse()).toEqual(ts);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有记录：展开写「暂无记录」，总数 0", async () => {
  const { page } = await 开(390, { 条数: 0, 总数: 0 });
  try {
    await page.getByTestId("dupe-trail-card").locator("summary").click();
    expect(await page.locator(".dt-empty").innerText()).toBe("暂无记录");
    expect((await page.locator(".dt-sum").innerText()).replace(/\s+/g, "")).toBe("查重留痕0");
  } finally { await page.close(); }
});

for (const w of [390, 768, 1280, 1536]) {
  it(`${w} 宽：长「谁查的 / 入口 / 结果」一行省略号（全文由 TruncTip 悬停显示）、空值「—」、页面不横向撑出`, async () => {
    const { page, errors } = await 开(w, { 条数: 20, 总数: 20, 特殊: true });
    try {
      await page.getByTestId("dupe-trail-card").locator("summary").click();
      const 长行 = page.locator(".dt-row").nth(0);
      for (const [类, 全] of [[".dt-who", 长名], [".dt-e", 长入口]] as const) {
        const m = await 长行.locator(类).evaluate((el) => ({ 溢: el.scrollWidth > el.clientWidth, 高: el.getBoundingClientRect().height, ws: getComputedStyle(el).whiteSpace, to: getComputedStyle(el).textOverflow, 全文: el.textContent }));
        expect(m.ws).toBe("nowrap"); expect(m.to).toBe("ellipsis"); expect(m.溢, 类).toBe(true); expect(m.高).toBeLessThan(30); expect(m.全文).toBe(全); // 截断的悬停全文由全局 TruncTip 兜，不挂原生 title（scheme-c-guard）
      }
      expect(await 长行.locator(".dt-r").evaluate((el) => el.textContent)).toContain("写进现有项目");
      expect(await 长行.locator(".dt-x").allInnerTexts()).toEqual(["确认重复咨询", "已触发预警"]);
      // 空值：谁 / 键类型 / 结果 / 入口 都是「—」
      const 空行 = page.locator(".dt-row").nth(1);
      expect(await 空行.locator(".dt-who").innerText()).toBe("—");
      expect(await 空行.locator(".dt-k").innerText()).toBe("—");
      expect(await 空行.locator(".dt-r").innerText()).toBe("—");
      expect(await 空行.locator(".dt-e").innerText()).toBe("—");
      expect(await 空行.locator(".dt-x").count()).toBe(0);
      const a = await 横撑(page);
      expect(a.文档, JSON.stringify(a)).toBeLessThanOrEqual(0);
      expect(a.卡右, JSON.stringify(a)).toBeLessThanOrEqual(a.窗);
      expect(a.伸出, JSON.stringify(a)).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("开关关 / 没权限时不渲染：页面只在「开关开着且能看」才读台账、才传卡；数据为空就不摆（口径待 Even 定，当前＝系统管理员 / 负责人 / 直属上级）", () => {
  const 页 = readFileSync(path.resolve("src/app/(app)/customers/[id]/page.tsx"), "utf8");
  expect(页).toContain("企 && 查重留痕卡开着() && 能看留痕卡(me, 组织, customer) ? await 计(\"查重留痕\", 读留痕卡(customer.id)) : null");
  expect(页).toContain("查重留痕={留痕卡 ? <DupeTrailCard 数据={留痕卡} /> : null}");
});

it("没传卡（开关关）时那一行里没有留痕卡", async () => {
  const { page } = await 开(1280, { 条数: -1, 总数: 0 });
  try {
    expect(await page.getByTestId("dupe-trail-card").count()).toBe(0);
    expect(await page.getByTestId("row").count()).toBe(1);
  } finally { await page.close(); }
});
