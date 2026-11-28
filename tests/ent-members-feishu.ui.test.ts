/**
 * Z8 设置 → 团队成员：「飞书」列（已绑 / 未绑）+ 筛选。用途：上线前系统管理员催齐没绑飞书的人（没绑收不到飞书通知）。
 *   接了飞书（服务端下发了 飞书已绑 布尔）才出列和筛选；没接的部署两样都不出
 *   1200 以下列收起（和跟进数同一规矩），筛选照出；1024 / 1280 / 1366 整表不横滚
 *   服务端只下发布尔，不下发 open_id
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 人=(id,name,角色,绑)=>({id,name,email:id,title:'',role:'SALES',active:true,customerCount:12,oppCount:0,项目阶段:{线索:2,商机:1},业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:30,...(绑===undefined?{}:{飞书已绑:绑})});
    window.__render=({宽,接飞书})=>{
      const g=接飞书?(x)=>x:undefined;
      const 们=[人('boss','老板',['director','sales'],g?true:undefined),人('u1','销售甲',['sales'],g?false:undefined),人('u2','销售乙',['sales'],g?true:undefined),人('u3','渠道丁',['channel_ops','sales'],g?false:undefined)];
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 用邮箱登录={false} 企业版 下属可停用={[]}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 正文宽 = (w: number) => (w < 768 ? w - 32 : w < 1200 ? 494 : Math.min(Math.min(1040, w - 272) - 224, 766) - 10);
async function 开(w: number, 接飞书 = true) {
  const r = await 开页(browser, bundle, { 宽: 正文宽(w), 接飞书 }, w);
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

describe("飞书列", () => {
  for (const w of [1200, 1280, 1366, 1440]) {
    it(`${w} 宽：列出已绑 / 未绑，整表不横滚，合计 ≤ 正文 − 8`, async () => {
      const { page, errors } = await 开(w);
      try {
        expect(await 表头(page)).toContain("飞书");
        expect(await page.locator(".member-fs-col").allInnerTexts()).toEqual(["已绑", "未绑", "已绑", "未绑"]);
        expect(await page.locator(".member-fs-off").count()).toBe(2);
        const a = await 量(page);
        expect(a.sw, JSON.stringify(a)).toBeLessThanOrEqual(a.cw);
        expect(a.合计, JSON.stringify(a)).toBeLessThanOrEqual(a.cw - 8);
        // 一行 + 省略号
        const 样 = await page.locator(".member-fs-col").first().evaluate((el) => { const s = getComputedStyle(el); return [s.whiteSpace, s.textOverflow]; });
        expect(样).toEqual(["nowrap", "ellipsis"]);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
  it("1024 宽：列收起（和跟进数同一规矩）、整表不横滚，筛选照出", async () => {
    const { page } = await 开(1024);
    try {
      expect(await 表头(page)).not.toContain("飞书");
      const a = await 量(page);
      expect(a.sw, JSON.stringify(a)).toBeLessThanOrEqual(a.cw);
      expect(a.合计).toBeLessThanOrEqual(a.cw - 8);
      expect(await page.getByLabel("飞书绑定筛选").first().isVisible()).toBe(true);
    } finally { await page.close(); }
  });
  it("没接飞书的部署：不出列、不出筛选", async () => {
    const { page } = await 开(1366, false);
    try {
      expect(await 表头(page)).not.toContain("飞书");
      expect(await page.locator(".member-fs-col, .member-filter").count()).toBe(0);
    } finally { await page.close(); }
  });
});

describe("飞书筛选", () => {
  const 选 = async (page: Page, 字: string) => {
    await page.locator(".member-filter .ant-select").click();
    await page.locator(".ant-select-item-option", { hasText: 字 }).click();
  };
  const 名字们 = (page: Page) => page.locator(".member-table tr.ant-table-row").evaluateAll((l) => l.map((r) => (r as HTMLElement).innerText));
  it("选「未绑」只剩未绑的人，选「已绑」只剩已绑的，清掉恢复全部；刷新后筛的还在", async () => {
    const { page } = await 开(1366);
    try {
      expect(await 名字们(page)).toHaveLength(4);
      await 选(page, "飞书：未绑");
      let 行 = await 名字们(page);
      expect(行).toHaveLength(2);
      expect(行.every((t) => t.includes("未绑") && !t.includes("已绑"))).toBe(true);
      expect(行.some((t) => t.includes("销售甲"))).toBe(true);
      await 选(page, "飞书：已绑");
      行 = await 名字们(page);
      expect(行).toHaveLength(2);
      expect(行.every((t) => t.includes("已绑"))).toBe(true);
      expect(行.some((t) => t.includes("销售乙"))).toBe(true);
      await page.locator(".member-filter .ant-select").hover();
      await page.locator(".member-filter .ant-select-clear").click();
      expect(await 名字们(page)).toHaveLength(4);
      await 选(page, "飞书：未绑");
      expect(await page.evaluate(() => Object.entries(sessionStorage).filter(([k]) => k.includes("list-keep:members:feishu")).map(([, v]) => v))).toEqual(['"未绑"']);
    } finally { await page.close(); }
  });
});

describe("数据下发", () => {
  it("SettingsBody 只下发 飞书已绑 布尔，不把 feishuOpenId 或别的飞书标识送到浏览器", () => {
    const src = readFileSync("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    const 用到 = src.split("\n").filter((l) => /feishu/i.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l) && !/^import /.test(l));
    expect(用到.length).toBeGreaterThan(0);
    for (const l of 用到) expect(l, l).toMatch(/!!u\.feishuOpenId|\.feishuOpenId\)\)|飞书登录凭据|飞书开着/);
    const 代码 = src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/.*$/, "")).join("\n");
    expect(代码).not.toMatch(/feishuOpenId\s*[:,]|openId|open_id|飞书标识/);
    expect(src).toMatch(/飞书已绑: !!u\.feishuOpenId/);
    // 成员 Row 类型里也只有布尔
    const tab = readFileSync("src/app/(app)/settings/MembersTab.tsx", "utf8");
    expect(tab).toMatch(/飞书已绑\?: boolean;/);
    expect(tab).not.toMatch(/feishuOpenId|open_id|openId/);
  });
});
