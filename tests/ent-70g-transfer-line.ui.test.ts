/**
 * 1212A-70g 转让框接上「客户标的线」（从页面侧的接线进，不只测纯函数）：
 *   - 单个（详情页 RecordView 传 标签线 = 认标签线(customer.bizLine, 企业)）：标外贸 → 内贸不能选；没标两条都能选；非企业版和原来一样
 *   - 批量（客户列表 CustomersView 用 useTransferLabelDist）：本页同线 / 混线 / 没标线；非企业版不限
 *   - 跨页全选：页外的线页面不知道 → 打开时向服务端要一次各线条数；拿不到就照旧可选（服务端拦）
 *   - 接线没丢：两个页面源码里真传了参数
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    import {useTransferLabelDist} from '@/app/(app)/customers/useTransferLine';import {认标签线} from '@/lib/enterprise/direction-label';
    const root=createRoot(document.getElementById('root'));
    const 候选表={内贸:['u2'],外贸:['u3']};
    const 人们=[{value:'u2',label:'小张'},{value:'u3',label:'小李'}];
    window.__调用=[];
    function 批({ids,行们,企业,取}){
      const 分布=useTransferLabelDist(ids,行们,企业,取);
      return <TransferDialog open onClose={()=>{}} 题='转给' 人们={人们} 标签分布={分布} 原因选项={[]} 做={async()=>({ok:true})}
        自动={{预看:async()=>({可:3,不可:[],定向:{候选表,默认线:'内贸'}}),做:async()=>({ok:false,error:'x'})}}/>;
    }
    window.__批=(p)=>{
      const 取=p.服务端==='无'?undefined:async(ids)=>{window.__调用.push(ids.length);if(p.服务端==='错')throw new Error('x');return p.服务端;};
      root.render(<ConfigProvider locale={zhCN}><App><批 ids={p.ids} 行们={p.行们} 企业={p.企业} 取={取}/></App></ConfigProvider>);
    };
    window.__单=(p)=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferBox open 客户名='某客户' 候选={人们} 定向={{候选表,默认方向:{线:'内贸',来源:'区域'}}} 标签线={认标签线(p.bizLine,p.企业)} 要申请={false} 作废天数={7} 原因选项={[]}
        取预览={async()=>({项目数:0,项目:[]})} 做={async()=>({ok:true})} onClose={()=>{}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(调: string, 参: unknown) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }); page.setDefaultTimeout(5000);
  await page.route("http://line.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://line.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([f, x]) => (Reflect.get(window, f as string) as (x: unknown) => void)(x), [调, 参] as const);
  await page.getByRole("dialog").waitFor();
  await page.getByTestId("transfer-direction").waitFor();
  return page;
}
const 方向项 = async (page: Page) => {
  let 结果: { 字: string; 禁: boolean }[] = [];
  // 框刚出来时预览 / 候选还在到，下拉可能被重绘收掉：整段（点开 + 读）重试到读到为止
  await expect.poll(async () => {
    await page.getByTestId("transfer-direction").click();
    结果 = await page.locator(".ant-select-dropdown:visible .ant-select-item-option").evaluateAll((os) => os.map((o) => ({ 字: (o.textContent ?? "").trim(), 禁: o.classList.contains("ant-select-item-option-disabled") })));
    await page.keyboard.press("Escape");
    return 结果.length;
  }, { timeout: 5000 }).toBe(2);
  return 结果;
};
const 行 = (...线: (string | null)[]) => 线.map((l, i) => ({ id: `c${i + 1}`, colBizLine: l }));
const 全可 = [{ 字: "内贸", 禁: false }, { 字: "外贸", 禁: false }];
const 调用 = (page: Page) => page.evaluate(() => Reflect.get(window, "__调用") as number[]);

it("单个：客户标外贸 → 内贸不能选；标内贸 → 外贸不能选；没标 / 暂不分配两条都能选", async () => {
  const 外 = await 开("__单", { bizLine: "外贸", 企业: true });
  try { expect(await 外.getByTestId("transfer-direction-label").innerText()).toBe("这位客户标的是外贸，内贸不能选"); expect(await 方向项(外)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: false }]); } finally { await 外.close(); }
  const 内 = await 开("__单", { bizLine: "内贸", 企业: true });
  try { expect(await 方向项(内)).toEqual([{ 字: "内贸", 禁: false }, { 字: "外贸", 禁: true }]); } finally { await 内.close(); }
  for (const b of [null, "暂不分配"]) {
    const 无 = await 开("__单", { bizLine: b, 企业: true });
    try { expect(await 无.getByTestId("transfer-direction-label").count()).toBe(0); expect(await 方向项(无)).toEqual(全可); } finally { await 无.close(); }
  }
});

it("单个：非企业版就算带着业务线，界面和原来一样（不限方向）", async () => {
  const p = await 开("__单", { bizLine: "外贸", 企业: false });
  try { expect(await p.getByTestId("transfer-direction-label").count()).toBe(0); expect(await 方向项(p)).toEqual(全可); } finally { await p.close(); }
});

it("批量同线（都在本页）：3 位都标外贸 → 内贸不能选、不问服务端", async () => {
  const p = await 开("__批", { ids: ["c1", "c2", "c3"], 行们: 行("外贸", "外贸", "外贸", "内贸"), 企业: true, 服务端: "无" });
  try {
    expect(await p.getByTestId("transfer-direction-label").innerText()).toContain("选中的 3 位客户标的都是外贸，内贸不能选");
    expect(await 方向项(p)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: false }]);
  } finally { await p.close(); }
});

it("批量混线（本页）：内贸 2、外贸 1 → 两条都不能选、写各几位、确认键点不了；服务端没被问", async () => {
  const p = await 开("__批", { ids: ["c1", "c2", "c3"], 行们: 行("内贸", "内贸", "外贸"), 企业: true, 服务端: { 内贸: 9, 外贸: 9 } });
  try {
    expect(await p.getByTestId("transfer-direction-label").innerText()).toContain("标内贸 2 位、外贸 1 位");
    expect(await 方向项(p)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: true }]);
    expect(await p.getByRole("dialog").getByRole("button", { name: /^转/ }).last().isDisabled()).toBe(true);
    expect(await 调用(p)).toEqual([]);
  } finally { await p.close(); }
});

it("批量没标线：都没标 / 暂不分配 → 两条都能选、不写限制", async () => {
  const p = await 开("__批", { ids: ["c1", "c2"], 行们: 行(null, "暂不分配"), 企业: true, 服务端: "无" });
  try { expect(await p.getByTestId("transfer-direction-label").count()).toBe(0); expect(await 方向项(p)).toEqual(全可); } finally { await p.close(); }
});

it("批量非企业版：行上有业务线也不限，和原来一样", async () => {
  const p = await 开("__批", { ids: ["c1", "c2"], 行们: 行("内贸", "外贸"), 企业: false, 服务端: { 内贸: 5, 外贸: 5 } });
  try { expect(await p.getByTestId("transfer-direction-label").count()).toBe(0); expect(await 方向项(p)).toEqual(全可); expect(await 调用(p)).toEqual([]); } finally { await p.close(); }
});

it("跨页全选：含页外 → 打开只问服务端一次，按它回的各线条数限制（全外贸 / 混线）", async () => {
  const 同 = await 开("__批", { ids: ["c1", "x1", "x2"], 行们: 行("外贸"), 企业: true, 服务端: { 内贸: 0, 外贸: 3 } });
  try {
    await expect.poll(async () => 同.getByTestId("transfer-direction-label").count()).toBe(1);
    expect(await 同.getByTestId("transfer-direction-label").innerText()).toContain("选中的 3 位客户标的都是外贸，内贸不能选");
    expect(await 调用(同)).toEqual([3]);
  } finally { await 同.close(); }
  const 混 = await 开("__批", { ids: ["c1", "x1"], 行们: 行("外贸"), 企业: true, 服务端: { 内贸: 1, 外贸: 1 } });
  try {
    await expect.poll(async () => 混.getByTestId("transfer-direction-label").count()).toBe(1);
    expect(await 方向项(混)).toEqual([{ 字: "内贸", 禁: true }, { 字: "外贸", 禁: true }]);
    expect(await 调用(混)).toEqual([2]);
  } finally { await 混.close(); }
});

it("跨页全选：服务端报错 / 没给 → 照旧两条都能选（由服务端拦），不假装都一样", async () => {
  for (const 服务端 of ["错", "无"]) {
    const p = await 开("__批", { ids: ["c1", "x1"], 行们: 行("外贸"), 企业: true, 服务端 });
    try {
      await p.waitForTimeout(300);
      expect(await p.getByTestId("transfer-direction-label").count()).toBe(0);
      expect(await 方向项(p)).toEqual(全可);
    } finally { await p.close(); }
  }
});

it("接线没丢：详情页、列表页真把标签线 / 标签分布传给转让框；服务端动作只数标签", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve("src/app/(app)/customers", f), "utf8");
  expect(读("[id]/RecordView.tsx")).toMatch(/<TransferBox[^\n]*标签线=\{认标签线\(customer\.bizLine, 企业\)\}/);
  expect(读("CustomersView.tsx")).toMatch(/标签分布=\{转让标签分布\}/);
  expect(读("page.tsx")).toMatch(/取标签线数=\{企 \? 取标签线数 : undefined\}/);
  expect(读("pick-actions.ts")).toMatch(/export async function 取标签线数/);
});
