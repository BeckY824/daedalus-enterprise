/** 看图修（12-26 总管理成品看图）设置页：教练选人框、字段权限表、回收天数句子、附件占比、回收站手机卡。真组件 + 全局样式，量元素。 */
import { afterAll, beforeAll, expect, it } from "vitest";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    import RecycleTab from '@/app/(app)/settings/RecycleTab';
    import AttachUsageTab from '@/app/(app)/settings/AttachUsageTab';
    import TrashTab from '@/app/(app)/settings/TrashTab';
    const 行=(名)=>({key:名,名,件数:2,字节:40960});
    const 件=(x)=>{
      if(x.件==='附件') return <AttachUsageTab 查={async()=>({ok:true,数据:{总件数:2,总字节:40960,按部门:[行('内贸销售部')],按类型:[行('音频')],按人:[]}})}/>;
      if(x.件==='回收站'){window.__act=(n)=>n==='回收站列表动作'?{ok:true,能彻底删除:true,条目:[{表:'Customer',id:'t1',名称:'演示客户华东区域贸易有限公司',deletedAt:x.时,剩几天:30}]}:{ok:true};return <TrashTab/>;}
      if(x.件==='回收天数') return <RecycleTab 部分="回收" value={{三态:{开:false,内贸:{沉睡:90,待回收:180,进公海:30},外贸:{沉睡:90,待回收:180,进公海:30},冷项目:{}},挡:null}}/>;
      return <OrgTab value={{部门:[],成员:[{id:'c1',name:'教练甲',deptId:null,bizRole:'coach',line:null,managerId:null,dottedManagerId:null},{id:'s1',name:'销售乙乙乙',deptId:null,bizRole:'sales',line:null,managerId:null,dottedManagerId:null}],
        新建限角色待拦ids:null,能改:true,是老板:true,线索不设配额:null,
        功能开关:{market_judge:false,scan_detect:true,repeat_sleep_assign:false,pending_claim_remind:false,pool_by_line:false,create_roles:false,coach_scope:true,paste_direct_write:false,paste_confirm_first:false,paste_autofill:true,paste_autoadvance:true,feishu_inbound:false},
        教练范围名单:{c1:x.名单??[]},教练范围停用们:[],
        规则开着:{按组织看客户:false,线索分配:false,字段权限:true,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/>;
    };
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><div className="set set-frame" style={{display:'block'}}><div className="set-body" style={{width:x.宽,padding:0}}>{件(x)}</div></div></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 视口 宽；正文宽：1440 时设置右栏 710，390 时 342 */
async function 开(件: string, 视口: number, 更多: Record<string, unknown> = {}) {
  const r = await 开页(browser, 包, { 件, 宽: 视口 > 1000 ? 710 : 342, ...更多 }, 视口);
  await r.page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); // 页面里由 (app)/layout 引
  return r;
}
const 框 = (page: Page, s: string) => page.locator(s).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; });

for (const 视口 of [1440, 390]) {
  it(`${视口}：教练「带」的选人框够宽，选中的名字看得全`, async () => {
    const { page, errors } = await 开("组织", 视口, { 名单: ["s1"] });
    try {
      await page.getByTestId("coach-scope-row-c1").waitFor();
      const 选 = await 框(page, '[data-testid="coach-scope-row-c1"] .ant-select');
      const 行 = await 框(page, '[data-testid="coach-scope-row-c1"]');
      expect(选.w).toBeGreaterThanOrEqual(200);
      if (视口 === 390) expect(选.w).toBeCloseTo(行.w, 0);
      expect(await page.getByTestId("coach-scope-row-c1").locator(".ant-select-selection-item-content").evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().width > 60)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("1440：字段权限表 8 个角色全放得下，不用拖、没有渐隐", async () => {
  const { page } = await 开("组织", 1440);
  try {
    const 表 = page.getByTestId("org-field-perm");
    await 表.waitFor();
    const r = await 表.evaluate((t) => { const 外 = t.parentElement!; return { 表: t.getBoundingClientRect().width, 外: 外.clientWidth, 类: 外.className, 切: [...t.querySelectorAll(".ant-select-content")].some((e) => e.scrollWidth > e.clientWidth + 1) }; });
    expect(r.表).toBeLessThanOrEqual(r.外);
    expect(r.类).not.toContain("fade-r");
    expect(r.切).toBe(false);
  } finally { await page.close(); }
});

it("390：字段权限表放不下时首列固定、右缘渐隐；滑到头不再渐隐", async () => {
  const { page } = await 开("组织", 390);
  try {
    const 外 = page.locator(".org-field-perm-wrap.is-over.fade-r");
    await 外.waitFor();
    expect(await 外.evaluate((e) => getComputedStyle(e).maskImage)).toContain("linear-gradient");
    const 首 = ".org-field-perm tbody th";
    const 前 = await 框(page, 首);
    await 外.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    await page.locator(".org-field-perm-wrap:not(.fade-r)").waitFor();
    expect((await 框(page, 首)).x).toBeCloseTo(前.x, 0);
    expect(await page.locator(首).first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(255, 255, 255)");
  } finally { await page.close(); }
});

it("390：回收天数每句前半单占一行，输入框和后半句同一行", async () => {
  const { page } = await 开("回收天数", 390);
  try {
    await page.locator(".tri-set-row").first().waitFor();
    const 行们 = await page.locator(".tri-set-row").evaluateAll((es) => es.map((e) => [...e.children].map((c) => { const r = c.getBoundingClientRect(); return { mid: r.y + r.height / 2, bottom: r.bottom, y: r.y }; })));
    expect(行们.length).toBe(6);
    for (const [前, 框框, 后] of 行们) {
      expect(框框.y).toBeGreaterThanOrEqual(前.bottom);
      expect(Math.abs(框框.mid - 后.mid)).toBeLessThan(4);
    }
  } finally { await page.close(); }
});

it("390：附件占比 100.0% 不折行", async () => {
  const { page } = await 开("附件", 390);
  try {
    const 格 = page.locator("td", { hasText: "100.0%" }).first();
    await 格.waitFor();
    expect(await 格.evaluate((td) => { const g = document.createRange(); g.selectNodeContents(td); return g.getClientRects().length; })).toBe(1);
    expect(await 格.evaluate((td) => td.scrollWidth <= td.clientWidth)).toBe(true);
  } finally { await page.close(); }
});

it("390：回收站一条一张卡，名字占一整行写全，恢复和更多同一行", async () => {
  const { page, errors } = await 开("回收站", 390, { 时: "2000-01-01T00:00:00.000Z" });
  try {
    await page.locator(".dl-card").waitFor();
    const 卡 = await 框(page, ".dl-card"), 名 = await 框(page, ".dl-card-name");
    expect(名.w).toBeGreaterThan(卡.w - 30);
    expect(await page.locator(".dl-card-name > *").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    const 恢 = await 框(page, '.dl-card [data-set-id="trash.act.trashtab2"]'), 更 = await 框(page, '.dl-card [data-set-id="trash.act.trashtab3"]');
    expect(Math.abs(恢.y + 恢.h / 2 - 更.y - 更.h / 2)).toBeLessThan(4);
    expect(恢.h).toBeGreaterThanOrEqual(44);
    expect(await page.locator(".ant-table").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1440：回收站照旧是表格", async () => {
  const { page } = await 开("回收站", 1440, { 时: "2000-01-01T00:00:00.000Z" });
  try {
    await page.locator(".set-trash-table tbody tr.ant-table-row").waitFor();
    expect(await page.locator(".dl-card").count()).toBe(0);
  } finally { await page.close(); }
});
