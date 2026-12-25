/**
 * T-1106：设置页外框随窗口伸缩、左右各滚各的；左栏 7 组带图标；「功能开关」页收齐开关和组织规则开关。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";
import { 项段, 组们 } from "@/lib/enterprise/settings-groups";
import { 开关分段 } from "@/app/(app)/settings/seg/SwitchPage";
import { 功能开关键们 } from "@/app/(app)/settings/seg/FeatureSwitches";
import { 规则名们 } from "@/lib/enterprise/rules-table";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__act=()=>({ok:false,error:'不测'});
    const 组织架构={部门:[],成员:[],能改:true,是老板:true,线索不设配额:false,线索分配:null,字段权限:{},字段权限挡:null,改权限:{},
      规则开着:{按组织看客户:true,线索分配:false,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},
      功能开关:{market_judge:true,scan_detect:true,auto_assign:true,finance_mgmt:false,feishu_inbound:false,paste_direct_write:false,paste_autofill:false}};
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><main className="main app-content" style={{padding:'var(--main-pad, 22px 26px)'}}>
      <V business={DEFAULT_BUSINESS} users={[]} me={{id:'u1',name:'编造甲',email:'u1',role:'SALES',title:''}} isAdmin 身份="系统管理员" 企业版 我的角色={['director']} 组织架构={组织架构}
        logs={[]} llm={{source:null,baseUrl:'',model:'',keyMasked:null,options:[]}} aiUsage={[]} 机器={null}/></main></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 框 = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

it("开关分段收齐每个开关和规则，各一次", () => {
  const 开 = 开关分段.flatMap((g) => g.开关), 规 = 开关分段.flatMap((g) => g.规则);
  expect([...开].sort()).toEqual([...功能开关键们].sort());
  expect([...规].sort()).toEqual([...规则名们].sort());
  expect(组们.map((g) => g.名)).toEqual(["成员与部门", "功能开关", "线索分配", "项目与公海", "业务与 AI", "数据与记录", "我的"]);
  expect(项段("org", "org.switch.feishu_inbound")).toBe("switches");
  expect(项段("org", "org.rule.block_meaningless")).toBe("switches");
  expect(项段("org", "org.rule.reply_overdue")).toBe("lead");
  expect(项段("org", "org.rule.field_perm")).toBe("visibility");
});

it("外框：1366 / 1440 / 1920 右侧白底到窗口右边、页面不横滚、左右各滚各的；390 可用", async () => {
  for (const 宽 of [1366, 1440, 1920]) {
    const { page, errors } = await 开页(browser, 包, {}, 宽, "?tab=switches");
    try {
      await page.getByTestId("switch-page").waitFor();
      const 正 = await 框(page, ".set-body"), 顶 = await 框(page, ".set-top"), 左 = await 框(page, ".set-nav");
      const 右缝 = 宽 - (正.x + 正.width);
      console.log(`[量] ${宽}: 正文宽 ${Math.round(正.width)} 右缝 ${Math.round(右缝)} 横滚 ${await 不横滚(page)}`);
      expect(右缝).toBeGreaterThanOrEqual(0);
      expect(右缝).toBeLessThanOrEqual(12);
      expect(顶.width).toBeGreaterThan(左.width + 正.width - 2);
      expect(await 不横滚(page)).toBeLessThanOrEqual(0);
      expect((await 框(page, ".org-rules")).width).toBeLessThanOrEqual(1000);
      await page.locator(".set-body").evaluate((e) => { e.scrollTop = 500; });
      expect(await page.locator(".set-body").evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
      expect((await 框(page, ".set-nav")).y).toBeCloseTo(左.y, 0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  const { page } = await 开页(browser, 包, {}, 390, "?tab=switches");
  try {
    await page.getByTestId("switch-page").waitFor();
    console.log(`[量] 390: 横滚 ${await 不横滚(page)}`);
    expect(await 不横滚(page)).toBeLessThanOrEqual(0);
    const 片 = await 框(page, ".sw-chip");
    expect(片.height).toBeGreaterThanOrEqual(40);
    // 开关本身 22 高，上下外扩后的点击区 ≥40：中线上下各 19px 仍点得到它
    const 够 = await page.locator(".sw-page button.ant-switch").first().evaluate((el) => {
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [y - 19, y + 19].every((py) => el.contains(document.elementFromPoint(x, py)));
    });
    expect(够).toBe(true);
  } finally { await page.close(); }
});

it("功能开关页：左栏 7 组有图标无灰字，四枚筛选带数，一行一个，细则点开才看全，父关子灰", async () => {
  const { page, errors } = await 开页(browser, 包, {}, 1440);
  try {
    // 有后台权限的人默认落「成员与部门」
    await page.locator('[data-set-group="people"] .set-nav-grp[aria-current="true"]').waitFor();
    expect(await page.locator(".set-nav-grp .anticon").count()).toBe(await page.locator(".set-nav-grp").count());
    expect(await page.locator(".set-nav [role=tab] span").count()).toBe(0);
    await page.locator('[data-set-group="switches"] .set-nav-grp').click();
    await page.getByTestId("switch-page").waitFor();
    expect(await page.locator(".sw-group > h3").allInnerTexts()).toEqual(开关分段.map((g) => g.名));
    const 总 = await page.locator(".sw-page .ant-switch").count();
    const 开着 = await page.locator('.sw-page .ant-switch[aria-checked="true"]').count();
    const 片 = await page.locator(".sw-chip").allInnerTexts();
    expect(片.slice(0, 3)).toEqual([`全部 ${总}`, `开着 ${开着}`, `关着 ${总 - 开着}`]);
    const 不同 = Number(片[3].replace("和默认不同 ", ""));
    await page.getByRole("button", { name: /^关着/ }).click();
    expect(await page.locator('.sw-page .ant-switch[aria-checked="true"]').count()).toBe(0);
    expect(await page.locator(".sw-page .ant-switch").count()).toBe(总 - 开着);
    await page.getByRole("button", { name: /^和默认不同/ }).click();
    expect(await page.locator(".sw-page .ant-switch").count()).toBe(不同);
    await page.getByRole("button", { name: /^全部/ }).click();
    // 一行：名字和开关同一行，说明最多一行，点细则看全、字不变
    const 行 = page.locator('.sw-page [data-set-id="org.rule.org_scope"].org-rule');
    const 说 = 行.locator(".org-rule-desc > p");
    const 原文 = await 说.textContent();
    const 前 = (await 说.boundingBox())!.height;
    expect(前).toBeLessThan(26);
    await 行.getByRole("button", { name: "细则" }).click();
    expect(await 说.textContent()).toBe(原文);
    expect((await 说.boundingBox())!.height).toBeGreaterThanOrEqual(前);
    const 名框 = (await 行.locator(".org-rule-name").boundingBox())!, 关框 = (await 行.locator(".ant-switch").boundingBox())!;
    expect(关框.x).toBeGreaterThan(名框.x + 名框.width);
    // 线索分配关着：子项灰
    expect(await page.locator(".sw-page .org-rule-off > .org-rule-name").first().evaluate((e) => getComputedStyle(e).opacity)).toBe("0.45");
    // 左段名右内容
    const 题 = (await page.locator(".sw-group > h3").first().boundingBox())!, 列 = (await page.locator(".sw-rows").first().boundingBox())!;
    expect(列.x).toBeGreaterThan(题.x + 100);
    // 带明细的在原段也有同一颗，明细不在开关页上
    expect(await page.locator('.sw-page [data-testid="coach-scope-list"]').count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("旧地址和锚点落对地方：搬走的到开关页，带明细的留在原段", async () => {
  for (const [查, 段] of [["#org.rule.block_meaningless", "switches"], ["#org.rule.reply_overdue", "lead"], ["?tab=switches", "switches"], ["?tab=org", "members"]] as const) {
    const { page } = await 开页(browser, 包, {}, 1366, 查);
    try { await page.locator(`section[data-set-sec="${段}"]:not([hidden])`).waitFor(); } finally { await page.close(); }
  }
});
