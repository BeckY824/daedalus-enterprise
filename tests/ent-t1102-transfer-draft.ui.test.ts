/**
 * T-1102 返修：转让原因两种框（选人前那格 / 直接转那格，都必填，T-1490）共用同一份草稿，按客户＋本人账号分开。
 * 换框、关窗、出错都留着，转成后清掉，不带到别的客户、别的账号。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 失效带字话 } from "@/lib/login-expired";
import { 最近一条已发生的, 转让草稿键 } from "@/lib/enterprise/transfer-ref";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    import {我Provider} from '@/lib/me-client';
    const root=createRoot(document.getElementById('root'));
    const 人们=[{value:'u2',label:'小张'}];
    const 外=(p,子)=>root.render(<ConfigProvider locale={zhCN}><App><我Provider value={{id:p.我??'u1',name:'本人'}}>{子}</我Provider></App></ConfigProvider>);
    const 做=(p)=>async()=>{if(p.抛)throw new Error('x');if(p.挡)return {ok:false,error:'服务端不让转'};window.__做了=1;return {ok:true}};
    window.__单=(p)=>外(p,<TransferBox key={(p.键??'转让:c1')+(p.我??'u1')} open={!p.关} 客户名='某客户' 候选={人们} 要申请={false} 作废天数={7} 原因选项={p.原因选项??[]}
        门槛={p.门槛} 草稿键={p.键??'转让:c1'} 取预览={async()=>p.预览} 做={做(p)} onClose={()=>window.__单({...p,关:true})}/>);
    window.__批=(p)=>外(p,<TransferDialog open={!p.关} onClose={()=>window.__批({...p,关:true})} 题='转给' 固定人={人们[0]} 原因选项={[]} 门槛={p.门槛} 草稿键='转让:c1' 取转走={async()=>p.预览} 做={做(p)}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 调 = (page: Page, f: string, x: unknown) => page.evaluate(([f, x]) => (Reflect.get(window, f as string) as (x: unknown) => void)(x), [f, x] as const);
async function 开() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } }); page.setDefaultTimeout(5000);
  await page.route("http://t1102.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://t1102.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  return page;
}
const 选人 = async (page: Page) => {
  await page.getByRole("combobox", { name: "转给谁" }).click();
  await page.locator(".ant-select-item-option", { hasText: "小张" }).click();
  await page.locator("#transfer-why-input").waitFor();
};
const 关 = async (page: Page) => {
  await page.getByRole("button", { name: /取\s*消/ }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
};
const 转 = (page: Page) => page.locator(".csq-foot .ant-btn-primary").click();
const 草 = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("转让:")).length);
const 必填 = (page: Page) => page.locator("#transfer-why-input");
const 选人前 = (page: Page) => page.getByRole("textbox", { name: /转让原因（必填）/ });
const 直接 = { 要说明: true, 项目数: 0, 项目: [], 最近跟进: null };
const 字 = "客户换了对接区域";
const 门槛 = { 字: 4, 词: 1 };

describe("转让原因草稿：两种框共用一份", () => {
  for (const g of [门槛, undefined]) {
    it(`直接转必填原因（${g ? "原因填写开着" : "没开"}）：关窗再开还在；转成后清掉`, async () => {
      const p = await 开(); const 参 = { 预览: 直接, 门槛: g };
      try {
        await 调(p, "__单", 参); await 选人(p); await 必填(p).fill(字); await 关(p);
        await 调(p, "__单", 参); await 选人(p);
        await expect.poll(() => 必填(p).inputValue()).toBe(字);
        await 转(p); await p.getByRole("dialog").waitFor({ state: "hidden" });
        await expect.poll(() => 草(p)).toBe(0);
      } finally { await p.close(); }
    });
  }

  it("先写原因再选人：换框字还在；改过后转成，旧句子不留", async () => {
    const p = await 开(); const 参 = { 预览: 直接, 门槛 };
    try {
      await 调(p, "__单", 参); await 选人前(p).fill(字); await 选人(p);
      await expect.poll(() => 必填(p).inputValue()).toBe(字);
      await 必填(p).fill("另写一句原因"); await 转(p); await p.getByRole("dialog").waitFor({ state: "hidden" });
      await expect.poll(() => 草(p)).toBe(0);
      await 调(p, "__单", 参);
      expect(await 选人前(p).inputValue()).toBe("");
    } finally { await p.close(); }
  });

  it("出错：字还在，关窗再开也在", async () => {
    const p = await 开(); const 参 = { 预览: 直接, 门槛, 挡: true };
    try {
      await 调(p, "__单", 参); await 选人(p); await 必填(p).fill(字); await 转(p);
      await p.getByRole("alert").filter({ hasText: "服务端不让转" }).waitFor();
      expect(await 必填(p).inputValue()).toBe(字);
      await 关(p); await 调(p, "__单", 参);
      await expect.poll(() => 选人前(p).inputValue()).toBe(字);
    } finally { await p.close(); }
  });

  it("不带到别的客户、别的账号", async () => {
    const p = await 开(); const 参 = { 预览: 直接, 门槛 };
    try {
      await 调(p, "__单", 参); await 选人(p); await 必填(p).fill(字); await 关(p);
      for (const 别 of [{ 键: "转让:c2" }, { 我: "u9" }]) {
        await 调(p, "__单", { ...参, ...别 }); await 选人(p);
        expect(await 必填(p).inputValue()).toBe("");
        await 关(p);
      }
      await 调(p, "__单", 参); await 选人(p);
      await expect.poll(() => 必填(p).inputValue()).toBe(字);
    } finally { await p.close(); }
  });

  it("列表页单个转让和详情页是同一份", async () => {
    const p = await 开(); const 参 = { 预览: 直接, 门槛 };
    try {
      await 调(p, "__批", 参); await 必填(p).fill(字); await 关(p);
      await 调(p, "__批", 参);
      await expect.poll(() => 必填(p).inputValue()).toBe(字);
      await 关(p); await 调(p, "__单", 参); await 选人(p);
      await expect.poll(() => 必填(p).inputValue()).toBe(字);
      await 关(p); await 调(p, "__批", 参);
      await expect.poll(() => 必填(p).inputValue()).toBe(字);
      await p.getByRole("dialog").getByRole("button", { name: "转给小张" }).click();
      await expect.poll(() => 草(p)).toBe(0);
    } finally { await p.close(); }
  });
});

describe("参考行和批量草稿键", () => {
  it("时间填在以后的沟通不当「最近跟进」；都在以后 = 不出", () => {
    const 现在 = 1_000_000_000_000; // 固定的「现在」，当参数传进去
    const 早 = { occurredAt: new Date(现在 - 86_400_000).toISOString() }, 晚 = { occurredAt: new Date(现在 + 86_400_000).toISOString() };
    expect(最近一条已发生的([晚, 早], 现在)).toBe(早);
    expect(最近一条已发生的([晚], 现在)).toBeNull();
  });
  it("一位和详情页同键；前面客户相同的两批不共用", () => {
    expect(转让草稿键(["c1"])).toBe("转让:c1");
    const 批 = Array.from({ length: 30 }, (_, i) => `cust-${100 + i}`);
    expect(转让草稿键(批)).not.toBe(转让草稿键([...批.slice(0, 29), "cust-999"]));
    expect(转让草稿键([...批].reverse())).toBe(转让草稿键(批));
  });

  it("登录过期时点转让：框里摆「先复制」的话和复制钮，写的字留着", async () => {
    const p = await 开();
    try {
      await p.route("**/api/page-version", (r) => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
      await 调(p, "__单", { 预览: 直接, 门槛, 抛: true }); await 选人(p); await 必填(p).fill(字); await 转(p);
      await p.getByRole("alert").getByText(失效带字话).waitFor();
      await p.getByTestId("login-expired-copy").waitFor();
      expect(await 必填(p).inputValue()).toBe(字);
    } finally { await p.close(); }
  });
});
