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
    const 人=(id,name,角色,绑)=>({id,name,email:id,title:'',role:'SALES',active:true,customerCount:12,oppCount:0,项目阶段:{线索:2,商机:1},待认领:2,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:30,...(绑===undefined?{}:{飞书已绑:绑})});
    window.__render=({宽,接飞书,多数据})=>{
      const g=接飞书?(x)=>x:undefined;
      const 们=[人('boss','老板',['director','sales'],g?true:undefined),人('u1','销售甲',['sales'],g?false:undefined),人('u2','销售乙',['sales'],g?true:undefined),人('u3','渠道丁',['channel_ops','sales'],g?false:undefined)];
      if(多数据){们.push({...人('u4','走了的丙',['sales'],g?false:undefined),active:false},人('u5','欧阳慕容诸葛司马上官',['director','sales','channel_ops'],g?true:undefined));}
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 用邮箱登录={false} 企业版 下属可停用={[]}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 正文宽 = (w: number) => (w < 768 ? w - 32 : w < 1200 ? 494 : Math.min(Math.min(1040, w - 272) - 224, 766) - 10);
async function 开(w: number, 接飞书 = true, 多数据 = false) {
  const r = await 开页(browser, bundle, { 宽: 正文宽(w), 接飞书, 多数据 }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
}
const 表头 = (page: Page) => page.locator(".member-table thead th").evaluateAll((l) => l.map((t) => (t as HTMLElement).innerText.trim()).filter(Boolean));
/** 每一格里的标签、按钮不伸出格子的内容区（扣掉左右内边距）；同 ent-members-1024 的 伸出格子 */
const 伸出格子 = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".member-table tbody td:not(.ant-table-selection-column)")].flatMap((td) => {
  const g = td.getBoundingClientRect(), s = getComputedStyle(td);
  const 左 = g.left + parseFloat(s.paddingLeft), 右 = g.right - parseFloat(s.paddingRight);
  return [...td.querySelectorAll(".ant-tag, .ant-btn, .member-flag-btn")].filter((el) => { const r = el.getBoundingClientRect(); return r.right > 右 + 0.5 || r.left < 左 - 0.5; }).map((el) => (el as HTMLElement).innerText || el.className);
}));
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
  for (const w of [1200, 1280, 1366, 1440]) {
    it(`${w} 宽接了飞书：「编辑 / 停用 / 恢复」「已停用」标签、长姓名、多角色都不伸出格子，整表不横滚`, async () => {
      const { page, errors } = await 开(w, true, true);
      try {
        expect(await 表头(page)).toContain("飞书");
        expect(await page.getByRole("button", { name: "恢复成员 走了的丙", exact: true }).count()).toBe(1);
        expect(await 伸出格子(page)).toEqual([]);
        // 操作列声明宽 ≥ 130（图标 + 字 60×2 + 间距 2 + 内边距 4+4）：不靠表格有余量时按比例多分的那几个像素，CI Linux 字体不会伸出
        const 操作宽 = await page.evaluate(() => { const l = [...document.querySelectorAll(".member-table colgroup col")]; return parseFloat((l[l.length - 1] as HTMLElement).style.width); });
        expect(操作宽).toBeGreaterThanOrEqual(130);
        const a = await 量(page);
        expect(a.sw, JSON.stringify(a)).toBeLessThanOrEqual(a.cw);
        expect(a.合计, JSON.stringify(a)).toBeLessThanOrEqual(a.cw - 8);
        // 长姓名、多角色不把行撑高（一行 + 省略号）
        const 高 = await page.locator(".member-table tr.ant-table-row").evaluateAll((l) => l.map((r) => r.getBoundingClientRect().height));
        expect(Math.max(...高) - Math.min(...高)).toBeLessThan(2);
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
  it("1536 宽接了飞书：表头有「待认领」、没有「跟进数」（xxl 以下收起），整表不横滚", async () => {
    const { page } = await 开(1536);
    try {
      const 头 = await 表头(page);
      expect(头).toContain("待认领");
      expect(头).not.toContain("跟进数");
      const a = await 量(page);
      expect(a.sw, JSON.stringify(a)).toBeLessThanOrEqual(a.cw);
      expect(a.合计).toBeLessThanOrEqual(a.cw - 8);
    } finally { await page.close(); }
  });
  for (const w of [768, 1199, 1240]) {
    it(`${w} 宽接了飞书：整表不横滚、合计 ≤ 正文 − 8`, async () => {
      const { page } = await 开(w);
      try {
        const a = await 量(page);
        expect(a.sw, JSON.stringify(a)).toBeLessThanOrEqual(a.cw);
        expect(a.合计, JSON.stringify(a)).toBeLessThanOrEqual(a.cw - 8);
      } finally { await page.close(); }
    });
  }
  it("390 宽：页面不横滚（表自己可横滚）", async () => {
    const { page } = await 开(390);
    try {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await page.close(); }
  });
  it("1024 宽（待认领列收起）：项目数弹层里多一行「待认领 N」", async () => {
    const { page } = await 开(1024);
    try {
      expect(await 表头(page)).not.toContain("待认领");
      await page.getByRole("button", { name: "销售甲 的项目分阶段" }).click();
      expect(await page.locator("[data-testid='member-stages-u1']").innerText()).toContain("待认领 2");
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

describe("筛选与批量勾选", () => {
  it("勾甲（未绑）和丙（已绑）→ 筛成「未绑」后，批量停用只动看得见的人", async () => {
    const { page } = await 开(1366);
    try {
      await page.getByRole("checkbox", { name: /./ }).first().waitFor();
      const 勾 = async (名: string) => page.locator("tr.ant-table-row", { hasText: 名 }).locator(".ant-checkbox-input").check();
      await 勾("销售甲"); await 勾("销售乙");
      await expect.poll(() => page.getByRole("button", { name: /批量停用/ }).innerText()).toContain("（2）");
      await page.locator(".member-filter .ant-select").click();
      await page.locator(".ant-select-item-option", { hasText: "飞书：未绑" }).click();
      // 销售乙（已绑）被筛掉：勾选跟着收，按钮只数看得见的
      await expect.poll(() => page.getByRole("button", { name: /批量停用/ }).innerText()).toContain("（1）");
      const 行 = await page.locator("tr.ant-table-row .ant-checkbox-input:checked").count();
      expect(行).toBe(1);
      // 切回全部：被筛掉的不再回来
      await page.locator(".member-filter .ant-select").hover();
      await page.locator(".member-filter .ant-select-clear").click();
      expect(await page.locator("tr.ant-table-row .ant-checkbox-input:checked").count()).toBe(1);
      expect(await page.locator("tr.ant-table-row", { hasText: "销售乙" }).locator(".ant-checkbox-input").isChecked()).toBe(false);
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
