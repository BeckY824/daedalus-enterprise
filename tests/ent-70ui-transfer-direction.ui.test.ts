/**
 * 1212A-70ui 手选分配方向和客户业务线标签相反（E-1245 / 1212A-70d）：
 *   - 单个转让框（TransferBox）：客户标外贸 → 方向里内贸不能选、写「这位客户标的是外贸，内贸不能选」；标内贸反之；没标两条都能选
 *   - 批量转让框（TransferDialog）：选中的都标同一条线 → 同上；混着两条线 → 两条都不能选、写清各几位、确认键点不了
 *   - 交上去的方向就是标签那条线；1280 / 1440 / 390 不横滚、框不撑出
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
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    const root=createRoot(document.getElementById('root'));
    const 候选表={内贸:['u2'],外贸:['u3']};
    const 人们=[{value:'u2',label:'小张'},{value:'u3',label:'小李'}];
    window.__box=(标签线)=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferBox open 客户名={'某某超长贸易进出口有限公司'.repeat(4)} 候选={人们} 定向={{候选表,默认方向:{线:'内贸',来源:'区域'}}} 标签线={标签线} 要申请={false} 作废天数={7} 原因选项={[]}
        取预览={async()=>({项目数:0,项目:[]})} 做={async(o,因,向)=>{window.__做={to:o.value,向};return{ok:true}}} onClose={()=>{}}/></App></ConfigProvider>);
    window.__dlg=(分布)=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferDialog open onClose={()=>{}} 题='把 3 位客户转给' 人们={人们} 标签分布={分布} 原因选项={[]} 做={async(id,因,向)=>{window.__做={to:id,向};return{ok:true}}}
        自动={{预看:async()=>({可:3,不可:[],定向:{候选表,默认线:'内贸'}}),做:async()=>({ok:false,error:'x'})}}/></App></ConfigProvider>);
    window.__gate=()=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferDialog open onClose={()=>{}} 题='把客户转让给' 人们={人们} 原因选项={[]} 门槛={{字:10,词:5}} 自己='u1' 做={async()=>({ok:true})}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 调: string, 参: unknown) {
  const page = await browser.newPage({ viewport: { width, height: 860 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://dir.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://dir.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([f, x]) => (Reflect.get(window, f as string) as (x: unknown) => void)(x), [调, 参] as const);
  await page.getByRole("dialog").waitFor();
  return { page, errors };
}
const 方向项 = async (page: Page) => {
  // 调用方已点开一次；框刚出来时预览 / 候选还在到，下拉可能被重绘收掉：读不到就再点开，重试到读到为止（竞态，不放宽断言）
  let 结果: { 字: string; 禁: boolean }[] = [];
  const 读 = () => page.locator(".ant-select-dropdown:visible .ant-select-item-option").evaluateAll((os) => os.map((o) => ({ 字: (o.textContent ?? "").trim(), 禁: o.classList.contains("ant-select-item-option-disabled") })));
  await expect.poll(async () => {
    结果 = await 读();
    if (!结果.length) { await page.getByTestId("transfer-direction").click(); 结果 = await 读(); }
    return 结果.length;
  }, { timeout: 5000 }).toBe(2);
  return 结果;
};
const 横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const 框内 = (page: Page) => page.getByRole("dialog").evaluate((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; });

it("单个转让框：客户标外贸，方向里内贸不能选、写原因；下拉只列外贸的人；交上去方向是外贸（1280 / 1440 / 390）", async () => {
  for (const w of [1280, 1440, 390]) {
    const { page, errors } = await 开(w, "__box", "外贸");
    try {
      const 框 = page.getByRole("dialog");
      expect(await 框.getByTestId("transfer-direction-label").innerText()).toBe("这位客户标的是外贸，内贸不能选");
      await 框.getByTestId("transfer-direction").click();
      expect(await 方向项(page)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: false }]);
      await page.keyboard.press("Escape");
      await 框.getByLabel("转给谁").click();
      await expect.poll(async () => (await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts()).map((x) => x.trim())).toEqual(["小李"]);
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小李" }).click();
      expect(await 横滚(page)).toBeLessThanOrEqual(0);
      expect(await 框内(page)).toBe(true);
      await 框.getByRole("button", { name: /^转\s*让$|^转让$/ }).click();
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "__做"))).toEqual({ to: "u3", 向: "外贸" });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("单个转让框：客户标内贸，外贸不能选；没标两条都能选、不写限制", async () => {
  const 内 = await 开(1280, "__box", "内贸");
  try {
    expect(await 内.page.getByTestId("transfer-direction-label").innerText()).toBe("这位客户标的是内贸，外贸不能选");
    await 内.page.getByTestId("transfer-direction").click();
    expect(await 方向项(内.page)).toEqual([{ 字: "内贸", 禁: false }, { 字: "外贸", 禁: true }]);
  } finally { await 内.page.close(); }
  const 无 = await 开(1280, "__box", null);
  try {
    expect(await 无.page.getByTestId("transfer-direction-label").count()).toBe(0);
    await 无.page.getByTestId("transfer-direction").click();
    expect(await 方向项(无.page)).toEqual([{ 字: "内贸", 禁: false }, { 字: "外贸", 禁: false }]);
  } finally { await 无.page.close(); }
});

it("批量转让框：选中的 3 位都标外贸 → 内贸不能选，写 3 位；交上去方向外贸", async () => {
  const { page, errors } = await 开(1280, "__dlg", { 内贸: 0, 外贸: 3 });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByTestId("transfer-direction").waitFor();
    expect(await 框.getByTestId("transfer-direction-label").innerText()).toContain("选中的 3 位客户标的都是外贸，内贸不能选");
    await 框.getByTestId("transfer-direction").click();
    expect(await 方向项(page)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: false }]);
    await page.keyboard.press("Escape");
    await 框.getByLabel("转给谁").click();
    await expect.poll(async () => (await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts()).map((x) => x.trim())).toEqual(["小李"]);
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小李" }).click();
    await 框.getByRole("button", { name: /^转给/ }).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "__做"))).toEqual({ to: "u3", 向: "外贸" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量转让框：混着内贸 2 位、外贸 1 位 → 两条线都不能选、写清各几位、确认键点不了（1280 / 1440 / 390 不横滚）", async () => {
  for (const w of [1280, 1440, 390]) {
    const { page, errors } = await 开(w, "__dlg", { 内贸: 2, 外贸: 1 });
    try {
      const 框 = page.getByRole("dialog");
      await 框.getByTestId("transfer-direction").waitFor();
      expect(await 框.getByTestId("transfer-direction-label").innerText()).toContain("选中的客户里标内贸 2 位、外贸 1 位，分配方向只能选一条线，请按业务线分开转");
      await 框.getByTestId("transfer-direction").click();
      expect(await 方向项(page)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: true }]);
      await page.keyboard.press("Escape");
      expect(await 框.getByRole("button", { name: /^转/ }).last().isDisabled()).toBe(true);
      expect(await 横滚(page)).toBeLessThanOrEqual(0);
      expect(await 框内(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("批量转让框：没标线的照旧两条都能选", async () => {
  const { page } = await 开(1280, "__dlg", { 内贸: 0, 外贸: 0 });
  try {
    await page.getByTestId("transfer-direction").waitFor();
    expect(await page.getByTestId("transfer-direction-label").count()).toBe(0);
    await page.getByTestId("transfer-direction").click();
    expect(await 方向项(page)).toEqual([{ 字: "内贸", 禁: false }, { 字: "外贸", 禁: false }]);
  } finally { await page.close(); }
});

it("原因直接写开着（给了门槛）：批量转让框打开不崩", async () => {
  const { page, errors } = await 开(1280, "__gate", null);
  try {
    expect(await page.getByRole("dialog").getByLabel("转给谁").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
