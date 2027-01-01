/**
 * T-1102 转让与客户详情几处补齐：
 *   U388 转让框带出最近一次跟进和重复咨询次数（只作参考，原因框仍空着）
 *   U385 没有转让权限的：钮置灰、写原因（原因用现成判定，不改谁能转）
 *   U403 复盘待办「待跟进」那一列的点是蓝的
 *   草稿：转成了才删，被服务端挡回来的原因还在
 */
import { 读全局样式 } from "./css-read";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 建组织 } from "@/lib/project-core/org-core";
import { 非上级不能转让话, 虚线上级只读转让话 } from "@/lib/enterprise/permissions";
import { 转让置灰话 } from "@/lib/enterprise/transfer-why-off";

const 最近 = { occurredAt: "2020-03-05T02:00:00.000Z", ownerName: "小王", title: "电话", content: "客户说下周给预算\n第二行不带" };

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    const root=createRoot(document.getElementById('root'));
    const 人们=[{value:'u2',label:'小张'}];
    window.__单=(p)=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferBox open 客户名='某客户' 候选={人们} 要申请={p.要申请} 作废天数={7} 原因选项={[]} 最近={p.最近}
        取预览={async()=>p.预览} 做={async()=>({ok:true})} onClose={()=>{}}/></App></ConfigProvider>);
    window.__批=(p)=>root.render(<ConfigProvider locale={zhCN}><App>
      <TransferDialog open onClose={()=>{}} 题='转给' 固定人={人们[0]} 原因选项={[]} 门槛={{字:4,词:1}} 草稿键='t1102'
        做={async()=>(p.挡?{ok:false,error:'服务端不让转'}:undefined)}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(调: string, 参: unknown, 宽 = 1366) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 860 } }); page.setDefaultTimeout(5000);
  const 错: string[] = []; page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://t1102.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://t1102.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([f, x]) => (Reflect.get(window, f as string) as (x: unknown) => void)(x), [调, 参] as const);
  await page.getByRole("dialog").waitFor().catch((e) => { throw new Error(错.join("；") || String(e)); });
  return page;
}
const 选人 = async (page: Page) => {
  await page.getByRole("combobox", { name: "转给谁" }).click();
  await page.locator(".ant-select-item-option", { hasText: "小张" }).click();
};
const 预览 = { 项目数: 0, 项目: [], 重复咨询: 2 };

describe("转让框的参考行", () => {
  for (const 宽 of [1366, 390]) {
    it(`${宽}：打开就带最近一次跟进，选了人带重复咨询次数；原因框仍空着；不横滚`, async () => {
      const p = await 开("__单", { 要申请: true, 最近, 预览 }, 宽);
      try {
        const 参 = p.getByTestId("transfer-ref");
        await expect.poll(() => 参.innerText()).toContain("小王：客户说下周给预算");
        expect(await 参.innerText()).not.toContain("第二行不带");
        await 选人(p);
        await expect.poll(() => 参.innerText()).toContain("重复咨询 2 次");
        expect(await p.locator("textarea").evaluateAll((es) => es.every((e) => !(e as HTMLTextAreaElement).value))).toBe(true);
        expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        const 行高 = await 参.locator("li").evaluateAll((ls) => ls.map((l) => Math.round(l.getBoundingClientRect().height)));
        expect(Math.max(...行高)).toBeLessThanOrEqual(24);
      } finally { await p.close(); }
    });
  }

  it("看不到任何沟通（没给最近一条）：跟进那一行不出；直接转时不重复摆两份", async () => {
    const p = await 开("__单", { 要申请: false, 最近: null, 预览 });
    try {
      expect(await p.getByTestId("transfer-ref").count()).toBe(0);
      await 选人(p);
      await expect.poll(() => p.getByTestId("transfer-ref").innerText()).toBe("参考\n重复咨询 2 次");
    } finally { await p.close(); }
    const q = await 开("__单", { 要申请: false, 最近, 预览: { ...预览, 要说明: true, 最近跟进: 最近.occurredAt } });
    try {
      await 选人(q);
      await q.getByTestId("transfer-why").waitFor();
      expect(await q.getByRole("dialog").innerText()).not.toContain("自动带上");
    } finally { await q.close(); }
  });
});

describe("转让原因草稿", () => {
  const 草稿 = (p: Page) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(":t1102")).length);
  for (const 挡 of [true, false]) {
    it(挡 ? "服务端挡回来：写好的原因还在、草稿还在" : "转成了：草稿删掉", async () => {
      const p = await 开("__批", { 挡 });
      try {
        await p.getByRole("textbox").fill("客户换了对接区域");
        await expect.poll(() => 草稿(p)).toBe(1);
        await p.getByRole("dialog").getByRole("button", { name: "转给小张" }).click();
        if (挡) {
          await p.getByRole("alert").waitFor();
          expect(await p.getByRole("textbox").inputValue()).toBe("客户换了对接区域");
          expect(await 草稿(p)).toBe(1);
        } else await expect.poll(() => 草稿(p)).toBe(0);
      } finally { await p.close(); }
    });
  }
});

describe("置灰原因（现成判定）", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const o = 建组织(
    ["销管", "销甲", "销乙", "组员", "虚上"].map((id) => ({ id, role: "SALES", active: true })),
    ([["销管", "sales_mgr"], ["销甲", "sales", "销管"], ["销乙", "sales"], ["组员", "member"], ["虚上", "sales_mgr"]] as const).map(([userId, bizRole, managerId]) => ({ userId, deptId: null, bizRole, line: null, managerId: managerId ?? null, dottedManagerId: userId === "销乙" ? "虚上" : null, noSettings: false })),
    [],
  );
  const 话 = (me: string, owner: string) => { vi.stubEnv("CRM_ENTERPRISE", "1"); return 转让置灰话({ id: me, role: "SALES" }, owner, o); };

  it("能转的不给话；同事给「只能看」那句；虚线上级给虚线那句；自己名下但角色不能转的也写原因", () => {
    expect(话("销管", "销甲")).toBeNull();
    expect(话("销甲", "销甲")).toBeNull();
    expect(话("销乙", "销甲")).toBe(非上级不能转让话);
    expect(话("虚上", "销乙")).toBe(虚线上级只读转让话);
    expect(话("组员", "组员")).toBe("你现在的业务角色不能转让客户，请找直属上级或系统管理员");
  });
});

describe("接线和颜色", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve("src/app/(app)/customers/[id]", f), "utf8");
  it("详情页：参考行用页面上那份看得到的沟通；置灰话不看能不能管公海，切视角时不出；两处转让钮同一个开关", () => {
    expect(读("RecordView.tsx")).toContain("最近={最近一条已发生的(followUps)}");
    expect(读("page.tsx")).toContain("转让不给话={企 && !customer.pool && !me.视图由 ? 转让置灰话(me, customer.salesOwnerId, 组织) : null}");
    expect(读("RecordView.tsx")).toContain('...(摆转让 ? [{ key: "cust-transfer"');
    expect(读("RecordView.tsx")).toContain("{摆转让 && <WhyOff why={转让灰}>");
  });

  it("复盘待办「待跟进」那一列的点是蓝（和品牌蓝同色），不是绿", async () => {
    const p = await browser.newPage();
    try {
      await p.setContent("<div class='btodo-col btodo-col-later'><span class='btodo-col-dot' id='d'></span></div><i id='b' style='background:var(--brand)'></i>");
      await p.addStyleTag({ content: 读全局样式() });
      const 色 = (s: string) => p.locator(s).evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(await 色("#d")).toBe(await 色("#b"));
    } finally { await p.close(); }
  });
});
