/**
 * 1214A-ui18 设置页小修（T-0264 / 0265 / 0266 / 0267 / 0268）：真组件 + 全局样式 + settings.css + settings-1214.css。
 * 测试数据全是编的；不用日期。窄宽度 390 / 1024 / 1280 / 1440 各量一次。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 页包: string, 卡包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {查合并台账, 导出合并台账Action} from '@/app/(app)/settings/merge-ledger-actions';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><div className='shell'><main className='main app-content' style={{padding:'var(--main-pad, 22px 26px)'}}><V business={DEFAULT_BUSINESS} {...p} 合并台账={{查:查合并台账,导出:导出合并台账Action}}/></main></div></App>);`);
  卡包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/ProjectSettingsTab';
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><C 成员={[]} value={{角色们:[{id:'r1',name:'技术负责人',active:true,用的人:2}],类别们:[],组织规则:null,企业选项:null,持有:{},提成比例:null,能改提成比例:false,挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null}}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = (id: string, name: string) => ({ id, name, email: id, title: "", role: "SALES", active: true, customerCount: 0, oppCount: 0, followCount: 0, 业务角色: ["director"] });
const props = {
  users: [人("u1", "周宁")], me: { id: "u1", name: "周宁", email: "u1", role: "ADMIN", title: "" },
  isAdmin: true, 只读: false, 只个人: false, 身份: "系统管理员", 企业版: true, 我的角色: ["director"], 回收站: true,
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null, 导出记录: [],
};
const 行 = (i: number) => ({ id: `m${i}`, 类型: "项目合并", 被并客户: "", 被并编号: "", at: new Date(0).toISOString(), 发起人: "成员甲", 客户id: `c${i}`, 客户: `编造客户${i}`, 留下id: `a${i}`, 留下项目: "留下项目甲", 被并id: `b${i}`, 被并项目: "被并乙", 留下负责人: "成员甲", 被并负责人: "成员甲", 自查人: "成员甲", 自查时间: new Date(0).toISOString(), 状态: "已合并", 撤回人: "", 撤回时间: null });
const 假 = `window.__act=(n)=>n==='查合并台账'?{ok:true,截断:false,行们:[0,1,2].map(${行.toString()})}:(()=>{throw new Error('不测')})();`;

it("T-0264：搜索框占位「搜索设置项…」；「只看开关」是一行文字 + 开关，点文字或开关都能拨，窄宽度不裁", async () => {
  for (const w of [1440, 1280, 1024, 390]) {
    const { page, errors } = await 开页(browser, 页包, props, w);
    try {
      await page.addStyleTag({ content: "body{margin:0}" });
      const 框 = page.getByRole("searchbox", { name: "搜索设置" });
      expect(await 框.getAttribute("placeholder")).toBe("搜索设置项…");
      const 开关 = page.getByRole("switch", { name: "只看开关" });
      expect(await 开关.getAttribute("aria-checked")).toBe("false");
      await page.getByText("只看开关", { exact: true }).click(); // 点文字
      expect(await 开关.getAttribute("aria-checked")).toBe("true");
      await 开关.click(); // 点开关
      expect(await 开关.getAttribute("aria-checked")).toBe("false");
      // 一行：文字和开关在同一水平带内，都在视口里
      const 盒 = await page.locator(".set-only-row").evaluate((el) => { const r = el.getBoundingClientRect(); const s = el.querySelector("span")!.getBoundingClientRect(); const k = el.querySelector("[role=switch]")!.getBoundingClientRect(); return { l: r.left, r: r.right, sTop: s.top, kTop: k.top, kh: k.height, sh: s.height, vw: innerWidth }; });
      expect(盒.l).toBeGreaterThanOrEqual(0);
      expect(盒.r).toBeLessThanOrEqual(盒.vw);
      expect(Math.abs(盒.sTop + 盒.sh / 2 - (盒.kTop + 盒.kh / 2))).toBeLessThan(4);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0266：数据与记录——说明淡字完整露出（不被裁）、不铺提示条；左栏只有一处高亮（组名不再变蓝）", async () => {
  for (const w of [1440, 1280, 1024, 390]) {
    const { page, errors } = await 开页(browser, 页包, props, w, "?tab=imports");
    try {
      await page.addStyleTag({ content: "body{margin:0}" });
      await page.evaluate(假);
      // 12-26 起说明是一段淡字（不是带蓝点的提示条）
      const 说明 = page.locator(".set-body div.ant-typography-secondary").first();
      await 说明.waitFor();
      expect(await page.locator(".set-body .ant-alert").count()).toBe(0);
      const 位 = await 说明.evaluate((el) => {
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect(), 身 = el.closest(".set-body")!.getBoundingClientRect();
        const 中 = (x: number) => el.contains(document.elementFromPoint(x, r.top + 6));
        return { 左: r.left - 身.left, 右: 身.right - r.right, 视左: r.left, 视右: innerWidth - r.right, 左露: 中(r.left + 2), 裁: el.scrollWidth - el.clientWidth };
      });
      expect(位.左).toBeGreaterThanOrEqual(0);
      expect(位.右).toBeGreaterThanOrEqual(-0.5);
      expect(位.视左).toBeGreaterThanOrEqual(8);
      expect(位.视右).toBeGreaterThanOrEqual(0);
      expect(位.左露).toBe(true);
      expect(位.裁).toBeLessThanOrEqual(0);
      // 高亮：当前项有 .on；当前组名的颜色和别的组名一样（不另外变蓝）
      expect(await page.locator(".set-nav .set-nav-i.on").count()).toBe(1);
      const 色 = await page.locator(".set-nav-grp b").evaluateAll((bs) => bs.map((b) => getComputedStyle(b).color));
      expect(new Set(色).size).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0267：合并台账横滚到最右，最后一列完整露出（不裁）", async () => {
  for (const w of [1440, 1280, 1024, 390]) {
    const { page, errors } = await 开页(browser, 页包, props, w, "?tab=merges");
    try {
      await page.addStyleTag({ content: "body{margin:0}" });
      await page.evaluate(假);
      const 搜 = page.getByRole("searchbox", { name: "按客户名、项目名、确认人或原负责人搜" });
      await 搜.fill("x"); await 搜.fill("");
      await page.locator("[data-testid=合并台账] .ant-table-row").first().waitFor();
      const r = await page.evaluate(() => {
        const c = document.querySelector("[data-testid=合并台账] .ant-table-content") as HTMLElement;
        c.scrollLeft = c.scrollWidth;
        const ths = [...c.querySelectorAll("th")]; const 末 = ths[ths.length - 1].getBoundingClientRect(); const cr = c.getBoundingClientRect();
        return { 末右: 末.right, 容右: cr.right, 末宽: 末.width };
      });
      expect(r.末右).toBeLessThanOrEqual(r.容右 + 0.5);
      // T-1091 丙3-1 起「撤回路径」收进展开行，末列是「状态」（列宽 84）
      expect(r.末宽).toBeGreaterThanOrEqual(84);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("长表（T-1091）：滚动前首行不被表头盖住，滚下去后表头贴在筛选条下缘", async () => {
  for (const w of [1440, 390]) {
    const { page, errors } = await 开页(browser, 页包, props, w, "?tab=merges");
    try {
      await page.addStyleTag({ content: "body{margin:0}" });
      await page.evaluate(假.replace("[0,1,2]", "Array.from({length:40},(_,i)=>i)"));
      const 搜 = page.getByRole("searchbox", { name: "按客户名、项目名、确认人或原负责人搜" });
      await 搜.fill("x"); await 搜.fill("");
      await page.locator("[data-testid=合并台账] .ant-table-row").nth(39).waitFor();
      // 线上 antd 的样式可能排在本站样式后面（同权重时它赢）；这里挪到最后，吸顶规则要靠权重而不是靠先后
      expect(await page.evaluate(() => { const 们 = [...document.querySelectorAll("style[data-css-hash]")]; 们.forEach((e) => document.body.appendChild(e)); return 们.length; }), `${w} antd 样式`).toBeGreaterThan(0);
      const 量 = () => page.evaluate(() => {
        const 根 = document.querySelector("[data-testid=合并台账]")!;
        const th = 根.querySelector("th")!.getBoundingClientRect();
        return { 头顶: th.top, 头底: th.bottom, 首行顶: 根.querySelector(".ant-table-row")!.getBoundingClientRect().top, 条底: 根.querySelector(".lt-bar")!.getBoundingClientRect().bottom };
      });
      const 前 = await 量();
      expect(前.首行顶, `${w} 滚动前`).toBeGreaterThanOrEqual(前.头底 - 1);
      await page.locator("[data-testid=合并台账] .ant-table-row").nth(20).evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
      const 后 = await 量();
      expect(Math.abs(后.头顶 - 后.条底), `${w} 滚动后 ${JSON.stringify(后)}`).toBeLessThanOrEqual(2);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("T-0268：外观缩略图选中 = 淡蓝底、不描边（12-26 用户）", async () => {
  const { page } = await 开页(browser, 页包, props, 1280, "?tab=appearance");
  try {
    const 选中 = page.locator(".appr-opt.on");
    await 选中.waitFor();
    const 样 = await 选中.evaluate((el) => { const s = getComputedStyle(el); return { 边: s.borderTopColor, 影: s.boxShadow, 底: s.backgroundColor }; });
    expect(样.边).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(样.影).toBe("none");
    expect(样.底).toBe("rgba(37, 99, 235, 0.12)");
  } finally { await page.close(); }
});

it("T-0265：新角色输入框和「加上」分开 ≥ 8px，各自 10px 圆角", async () => {
  const { page } = await 开页(browser, 卡包, null, 1280);
  try {
    const 框 = page.getByRole("textbox", { name: "新角色名" });
    await 框.waitFor();
    const 量 = await page.evaluate(() => {
      const i = document.querySelector(".set-dict-add > .ant-input") as HTMLElement; const b = document.querySelector(".set-dict-add .ant-btn") as HTMLElement;
      return { 间: b.getBoundingClientRect().left - i.getBoundingClientRect().right, 框圆: getComputedStyle(i).borderTopLeftRadius, 钮圆: getComputedStyle(b).borderTopLeftRadius };
    });
    expect(量.间).toBeGreaterThanOrEqual(8);
    expect(量.框圆).toBe("10px");
    expect(量.钮圆).toBe("10px");
  } finally { await page.close(); }
});
