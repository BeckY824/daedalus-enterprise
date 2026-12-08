/**
 * 二阶段 8.2 设置 → 团队成员：「月上限」列。
 *   服务端下发了 月上限（点数计量开着）才出列；没下发（c2 现状）不出列、其他列不变
 *   桌面 ≥1200 出列（负责客户、跟进数让到 ≥1600），768–1199 不出列；整表不横滚、合计 ≤ 正文 − 8
 *   不限显示「—」；系统管理员点一下变输入框、回车保存（带成员 id 和数）、留空 = 清回不限、Esc 取消；非管理员只读
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 人=(id,name,角色,上限,飞书)=>({id,name,email:id,title:'',role:'SALES',active:true,customerCount:12,oppCount:0,项目阶段:{线索:2,商机:1},待认领:2,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:30,...(上限===undefined?{}:{月上限:上限}),...(飞书===undefined?{}:{飞书已绑:飞书})});
    window.__render=({宽,有上限,管理员,接飞书})=>{
      const u=(v)=>有上限?v:undefined;
      const f=(v)=>接飞书?v:undefined;
      const 们=[人('boss','老板',['director','sales'],u(null),f(true)),人('u1','销售甲',['sales'],u(300),f(false)),人('u2','销售乙欧阳慕容诸葛司马上官',['sales','channel_ops','coach'],u(1000000),f(true)),{...人('u3','走了的丙',['sales'],u(null),f(false)),active:false}];
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin={管理员} 用邮箱登录={false} 企业版 下属可停用={[]}/>
      </div></App></ConfigProvider>);
    };
    window.__act=(名,...参)=>{ if(名==='设成员月上限Action'){ const 值=参[1]; return {ok:true,旧值:null,新值:值===''||值===null?null:Number(值),变了:true}; } return {ok:true}; };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 正文宽 = (w: number) => (w < 768 ? w - 32 : w < 1200 ? 494 : Math.min(Math.min(1040, w - 272) - 224, 766) - 10);
async function 开(w: number, 选: { 有上限?: boolean; 管理员?: boolean; 接飞书?: boolean } = {}) {
  const r = await 开页(browser, bundle, { 宽: 正文宽(w), 有上限: 选.有上限 ?? true, 管理员: 选.管理员 ?? true, 接飞书: 选.接飞书 ?? false }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
}
const 表头 = (page: Page) => page.locator(".member-table thead th").evaluateAll((l) => l.map((t) => (t as HTMLElement).innerText.trim()).filter(Boolean));
const 量 = (page: Page) => page.evaluate(() => {
  const 滚 = document.querySelector(".member-table .ant-table-content, .member-table .ant-table-body") as HTMLElement;
  const 列 = [...document.querySelectorAll(".member-table colgroup col")].map((c) => parseFloat((c as HTMLElement).style.width) || 0);
  const 选 = document.querySelector(".member-table thead th.ant-table-selection-column")?.getBoundingClientRect().width ?? 0;
  return { sw: 滚.scrollWidth, cw: 滚.clientWidth, 合计: 列.reduce((a, b) => a + b, 0) + (列[0] === 0 ? 选 : 0) };
});
const 伸出格子 = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".member-table tbody td:not(.ant-table-selection-column)")].flatMap((td) => {
  const g = td.getBoundingClientRect(), s = getComputedStyle(td);
  const 左 = g.left + parseFloat(s.paddingLeft), 右 = g.right - parseFloat(s.paddingRight);
  return [...td.querySelectorAll(".ant-tag, .ant-btn, .member-flag-btn, .member-cap-val")].filter((el) => { const r = el.getBoundingClientRect(); return r.right > 右 + 0.5 || r.left < 左 - 0.5; }).map((el) => (el as HTMLElement).innerText || el.className);
}));

describe("月上限列：出不出", () => {
  it("没下发月上限（c2 现状）：不出列，负责客户、跟进数照旧", async () => {
    const { page } = await 开(1366, { 有上限: false });
    try {
      const 头 = await 表头(page);
      expect(头).not.toContain("月上限");
      expect(头).toContain("负责客户");
      expect(await page.locator(".member-cap-btn, .member-cap-val").count()).toBe(0);
    } finally { await page.close(); }
  });
  it("下发了：≥1200 出列，不限「—」、有数显示数；负责客户、跟进数让到 ≥1600", async () => {
    const { page } = await 开(1366);
    try {
      const 头 = await 表头(page);
      expect(头).toContain("月上限");
      expect(头).not.toContain("负责客户");
      expect(await page.locator("[data-testid='member-cap-boss']").innerText()).toBe("—");
      expect(await page.locator("[data-testid='member-cap-u1']").innerText()).toBe("300");
    } finally { await page.close(); }
  });
  it("1536 以下收起「负责客户」、1600 以上都出", async () => {
    const { page } = await 开(1920);
    try {
      const 头 = await 表头(page);
      expect(头).toContain("月上限");
      expect(头).toContain("负责客户");
    } finally { await page.close(); }
  });
  it("768–1199 宽不出列", async () => {
    for (const w of [768, 1024, 1199]) {
      const { page } = await 开(w);
      try { expect(await 表头(page), `${w}`).not.toContain("月上限"); } finally { await page.close(); }
    }
  });
});

describe("月上限列：排版", () => {
  for (const 飞书 of [false, true]) {
    for (const w of [1200, 1240, 1280, 1366, 1440, 1536]) {
      it(`${w} 宽${飞书 ? "接了飞书" : ""}：整表不横滚、合计 ≤ 正文 − 8、格内不伸出、行等高（长姓名、7 位数）`, async () => {
        const { page, errors } = await 开(w, { 接飞书: 飞书 });
        try {
          expect(await 表头(page)).toContain("月上限");
          expect(await 伸出格子(page)).toEqual([]);
          const a = await 量(page);
          expect(a.sw, JSON.stringify(a)).toBeLessThanOrEqual(a.cw);
          expect(a.合计, JSON.stringify(a)).toBeLessThanOrEqual(a.cw - 8);
          const 高 = await page.locator(".member-table tr.ant-table-row").evaluateAll((l) => l.map((r) => r.getBoundingClientRect().height));
          expect(Math.max(...高) - Math.min(...高)).toBeLessThan(2);
          expect(errors).toEqual([]);
        } finally { await page.close(); }
      });
    }
  }
  it("390 宽：页面不横滚（表自己可横滚）", async () => {
    const { page } = await 开(390);
    try { expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); } finally { await page.close(); }
  });
});

describe("月上限列：编辑", () => {
  it("系统管理员：点数字变输入框，改数回车 → 带成员 id 和数调动作，就地提示、刷新；停用成员不能改", async () => {
    const { page } = await 开(1366);
    try {
      await page.getByRole("button", { name: /销售甲 月上限 300 点/ }).click();
      const 框 = page.getByRole("spinbutton", { name: "销售甲 月上限（点）" });
      await 框.fill("500");
      await 框.press("Enter");
      await page.getByText("销售甲 的月上限设为 500 点").waitFor();
      const 调 = await page.evaluate(() => (window as unknown as { __calls: [string, unknown[]][] }).__calls.filter((c) => c[0] === "设成员月上限Action"));
      expect(调).toEqual([["设成员月上限Action", ["u1", 500]]]);
      expect(await page.evaluate(() => (window as unknown as { __refresh?: number }).__refresh)).toBeGreaterThan(0);
      expect(await page.getByRole("button", { name: /走了的丙 月上限/ }).count()).toBe(0);
    } finally { await page.close(); }
  });
  it("留空回车 = 清回不限；Esc 取消不调动作；没改不调动作", async () => {
    const { page } = await 开(1366);
    try {
      await page.getByRole("button", { name: /销售甲 月上限/ }).click();
      const 框 = page.getByRole("spinbutton", { name: "销售甲 月上限（点）" });
      await 框.press("Escape");
      expect(await page.getByRole("spinbutton").count()).toBe(0);
      await page.getByRole("button", { name: /销售甲 月上限/ }).click();
      await page.getByRole("spinbutton", { name: "销售甲 月上限（点）" }).press("Enter");
      expect(await page.evaluate(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length)).toBe(0);
      expect(await page.getByRole("spinbutton").count()).toBe(0);
      await page.getByRole("button", { name: /销售甲 月上限/ }).click();
      await page.getByRole("spinbutton", { name: "销售甲 月上限（点）" }).fill("");
      await page.getByRole("spinbutton", { name: "销售甲 月上限（点）" }).press("Enter");
      await page.getByText("销售甲 的月上限已清除，不限").waitFor();
      const 调 = await page.evaluate(() => (window as unknown as { __calls: [string, unknown[]][] }).__calls.filter((c) => c[0] === "设成员月上限Action"));
      expect(调).toEqual([["设成员月上限Action", ["u1", null]]]);
    } finally { await page.close(); }
  });
  it("非管理员（只读）：看得到数和「—」，没有可点的按钮", async () => {
    const { page } = await 开(1366, { 管理员: false });
    try {
      expect(await page.locator("[data-testid='member-cap-u1']").innerText()).toBe("300");
      expect(await page.locator(".member-cap-btn").count()).toBe(0);
    } finally { await page.close(); }
  });
});
