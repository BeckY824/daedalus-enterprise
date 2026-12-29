/**
 * T-1490：转客户原因必填——客户页转让框、列表批量转让框，电脑和手机两种宽度。
 * 没写 / 没写够：确认钮灰，框里写着还差什么；写够：钮亮、那句消失。手机上不横向溢出、确认钮点得到。
 * 草稿目录 ../scratch/T-1490-图 在才存图（本机看图用）。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    import {我Provider} from '@/lib/me-client';
    const root=createRoot(document.getElementById('root'));
    const 人们=[{value:'u1',label:'主管甲'},{value:'u2',label:'销售乙'}];
    const 外=(子)=>root.render(<ConfigProvider locale={zhCN}><App><我Provider value={{id:'u1',name:'主管甲'}}>{子}</我Provider></App></ConfigProvider>);
    const 做=async()=>({ok:true});
    window.__单=(p)=>外(<TransferBox open 客户名='虚构样例公司' 候选={人们} 要申请={false} 作废天数={7} 原因选项={[]}
        门槛={p.门槛} 草稿键='转让:c1' 取预览={async()=>p.预览} 做={做} onClose={()=>{}}/>);
    window.__批=(p)=>外(<TransferDialog open onClose={()=>{}} 题='把 3 位客户转给' 人们={人们} 批量 位数={3} 自己='u1' 原因选项={[]} 门槛={p.门槛} 草稿键='转让:批' 取转走={async()=>p.预览} 做={做}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 图目录 = path.resolve("../scratch/T-1490-图");
const 门槛 = { 字: 4, 词: 2 };
const 直接 = { 要说明: true, 要确认: false, 项目数: 0, 项目: [], 最近跟进: null };
const 本人 = { 要说明: false, 要确认: true, 项目数: 0, 项目: [] };
const 缺话 = /请写明原因|还差 \d+ 个/;

async function 开(宽: number, 框: "单" | "批", 预览: unknown, 接手人: string) {
  const 手机 = 宽 < 500;
  const page = await browser.newPage({ viewport: { width: 宽, height: 手机 ? 844 : 860 }, isMobile: 手机, hasTouch: 手机 }); page.setDefaultTimeout(5000);
  await page.route("http://t1490.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://t1490.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([f, x]) => (Reflect.get(window, f as string) as (x: unknown) => void)(x), [`__${框}`, { 预览, 门槛 }] as const);
  await page.getByRole("combobox", { name: /转给/ }).click();
  await page.locator(".ant-select-item-option", { hasText: 接手人 }).click();
  return page;
}

/** 确认钮整个在屏内、中心点没被别的东西盖住，页面和弹窗都不横向溢出 */
async function 点得到(page: Page, 宽: number) {
  const 钮 = page.locator(".csq-foot .ant-btn-primary");
  await 钮.scrollIntoViewIfNeeded();
  await expect.poll(() => 钮.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const 顶 = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && !!顶 && (b === 顶 || b.contains(顶) || 顶.contains(b) && 顶.tagName === "SPAN");
  })).toBe(true);
  const 溢 = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".ant-modal-wrap, .ant-modal-body, .ant-modal-container, .ant-modal-content")]
    .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName));
  expect(溢).toEqual([]);
  const 框 = await page.getByRole("dialog").boundingBox();
  expect(框!.x).toBeGreaterThanOrEqual(0);
  expect(框!.x + 框!.width).toBeLessThanOrEqual(宽);
}

async function 走一遍(page: Page, 宽: number, 图: string | null) {
  const 框 = page.getByRole("dialog");
  const 钮 = page.locator(".csq-foot .ant-btn-primary");
  const 原因 = 框.getByRole("textbox", { name: /转让原因/ });
  await 原因.waitFor();
  const 灰 = async () => { await expect.poll(() => 钮.isDisabled()).toBe(true); await 框.getByText(缺话).first().waitFor(); };
  await 灰(); await 点得到(page, 宽);
  await 原因.fill("换人"); await 灰();
  await 框.getByText("还差 2 个字").first().waitFor();
  if (图 && existsSync(图目录)) await page.screenshot({ path: path.join(图目录, `${图}.png`), animations: "disabled" });
  await 原因.fill("客户换了对接区域");
  await expect.poll(() => 钮.isEnabled()).toBe(true);
  await expect.poll(() => 框.getByText(缺话).count()).toBe(0);
  await 点得到(page, 宽);
  if (宽 < 500) { await page.setViewportSize({ width: 宽, height: 480 }); await 点得到(page, 宽); } // 键盘弹起后可视高度变矮
}

describe("转客户原因必填：两种框 × 两种宽度", () => {
  for (const 宽 of [1280, 390]) {
    for (const [框, 名] of [["单", "客户页转让框"], ["批", "列表批量框"]] as const) {
      for (const [情况, 预览, 接手人, 图] of [
        ["上级直接转给同事", 直接, "销售乙", `${名}-${宽}`],
        ["上级把下属客户转给自己", 直接, "主管甲", null],
        ["转给同事、不带必填说明那条路", 本人, "销售乙", null],
      ] as const) {
        it(`${名} ${宽}：${情况}`, async () => {
          const p = await 开(宽, 框, 预览, 接手人);
          try { await 走一遍(p, 宽, 图); } finally { await p.close(); }
        });
      }
    }
  }
});
