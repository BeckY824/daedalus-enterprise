/**
 * 二阶段 8.2 设置 → 团队成员：编辑弹窗里的「月上限点数」（总控定：不加列、不动其他列）。
 *   服务端下发了 月上限（点数计量开着）才摆这一项；没下发（c2 现状）不摆、成员表各列不变
 *   只有系统管理员（isAdmin）摆；停用成员不摆；空 = 不限（占位「—」）
 *   成员表头不出「月上限」，768–1199 也能在弹窗里设
 *   保存：改了数才调 设成员月上限Action（带成员 id 和数）；留空 = 清回不限；没改不调
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 人=(id,name,角色,上限)=>({id,name,email:id,title:'',role:'SALES',active:true,customerCount:12,oppCount:0,项目阶段:{线索:2,商机:1},待认领:2,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:30,...(上限===undefined?{}:{月上限:上限})});
    window.__render=({宽,有上限,管理员})=>{
      const u=(v)=>有上限?v:undefined;
      const 们=[人('boss','老板',['director','sales'],u(null)),人('u1','销售甲',['sales'],u(300)),人('u2','销售乙',['sales'],u(null)),{...人('u3','走了的丙',['sales'],u(null)),active:false}];
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin={管理员} 用邮箱登录={false} 企业版 下属可停用={[]}/>
      </div></App></ConfigProvider>);
    };
    window.__act=(名,...参)=>{ if(名==='设成员月上限Action'){ const 值=参[1]; return {ok:true,旧值:null,新值:值===''||值===null?null:Number(值),变了:true}; } return {ok:true}; };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 正文宽 = (w: number) => (w < 768 ? w - 32 : w < 1200 ? 494 : Math.min(Math.min(1040, w - 272) - 224, 766) - 10);
async function 开(w: number, 选: { 有上限?: boolean; 管理员?: boolean } = {}) {
  const r = await 开页(browser, bundle, { 宽: 正文宽(w), 有上限: 选.有上限 ?? true, 管理员: 选.管理员 ?? true }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
}
const 表头 = (page: Page) => page.locator(".member-table thead th").evaluateAll((l) => l.map((t) => (t as HTMLElement).innerText.trim()).filter(Boolean));
const 调用 = (page: Page, 名: string) => page.evaluate((n) => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).filter((c) => c[0] === n), 名);
const 框 = (page: Page) => page.getByRole("spinbutton", { name: "月上限点数" });
async function 点编辑(page: Page, 名: string) {
  await page.getByRole("button", { name: `编辑 ${名}` }).click();
  await page.getByRole("dialog").waitFor();
}

describe("月上限点数：成员表不加列", () => {
  it("下发了月上限：表头没有「月上限」，其余列和没下发时一样（各宽度）", async () => {
    for (const w of [390, 768, 1024, 1199, 1200, 1366, 1920]) {
      const 有 = await 开(w);
      const 无 = await 开(w, { 有上限: false });
      try {
        const 头有 = await 表头(有.page);
        expect(头有, `${w}`).not.toContain("月上限");
        expect(头有, `${w}`).toEqual(await 表头(无.page));
      } finally { await 有.page.close(); await 无.page.close(); }
    }
  });
});

describe("月上限点数：弹窗里出不出", () => {
  it("没下发（c2 现状）：弹窗里没有这一项", async () => {
    const { page } = await 开(1366, { 有上限: false });
    try {
      await 点编辑(page, "销售甲");
      expect(await 框(page).count()).toBe(0);
    } finally { await page.close(); }
  });
  it("下发了、系统管理员：768 / 1024 / 1366 都摆，有数显示数，不限留空（占位「—」）", async () => {
    for (const w of [768, 1024, 1366]) {
      const { page } = await 开(w);
      try {
        await 点编辑(page, "销售甲");
        expect(await 框(page).inputValue(), `${w}`).toBe("300");
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        await 点编辑(page, "销售乙");
        expect(await 框(page).inputValue(), `${w}`).toBe("");
        expect(await 框(page).getAttribute("placeholder")).toBe("—");
      } finally { await page.close(); }
    }
  });
  it("非管理员：不摆（没有编辑入口或弹窗里没有这一项）", async () => {
    const { page } = await 开(1366, { 管理员: false });
    try {
      expect(await page.getByRole("button", { name: /^编辑 / }).count()).toBe(0);
      expect(await 框(page).count()).toBe(0);
    } finally { await page.close(); }
  });
});

describe("月上限点数：保存", () => {
  it("改数点保存 → 带成员 id 和数调动作", async () => {
    const { page } = await 开(1366);
    try {
      await 点编辑(page, "销售甲");
      await 框(page).fill("500");
      await page.getByRole("button", { name: "保存" }).click();
      await page.getByText("已保存").first().waitFor();
      expect(await 调用(page, "设成员月上限Action")).toEqual([["设成员月上限Action", ["u1", 500]]]);
    } finally { await page.close(); }
  });
  it("清空保存 = 清回不限（传 null）；给不限的人设数", async () => {
    const { page } = await 开(1366);
    try {
      await 点编辑(page, "销售甲");
      await 框(page).fill("");
      await page.getByRole("button", { name: "保存" }).click();
      await page.getByText("已保存").first().waitFor();
      expect(await 调用(page, "设成员月上限Action")).toEqual([["设成员月上限Action", ["u1", null]]]);
    } finally { await page.close(); }
    const b = await 开(1366);
    try {
      await 点编辑(b.page, "销售乙");
      await 框(b.page).fill("1000000");
      await b.page.getByRole("button", { name: "保存" }).click();
      await b.page.getByText("已保存").first().waitFor();
      expect(await 调用(b.page, "设成员月上限Action")).toEqual([["设成员月上限Action", ["u2", 1000000]]]);
    } finally { await b.page.close(); }
  });
  it("没改月上限：不调月上限动作", async () => {
    const { page } = await 开(1366);
    try {
      await 点编辑(page, "销售甲");
      await page.getByRole("button", { name: "保存" }).click();
      await page.getByText("已保存").first().waitFor();
      expect(await 调用(page, "设成员月上限Action")).toEqual([]);
    } finally { await page.close(); }
  });
  it("保存成员时月上限不混进 saveUser 的参数", async () => {
    const { page } = await 开(1366);
    try {
      await 点编辑(page, "销售甲");
      await 框(page).fill("700");
      await page.getByRole("button", { name: "保存" }).click();
      await page.getByText("已保存").first().waitFor();
      const 存 = await page.evaluate(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).filter((c) => c[0] === "saveUser"));
      expect(存.length).toBe(1);
      expect(JSON.stringify(存[0][1])).not.toContain("月上限");
    } finally { await page.close(); }
  });
});
