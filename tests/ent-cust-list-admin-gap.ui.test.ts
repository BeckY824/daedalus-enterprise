/** 总管理的客户列表多一个「部门」筛选：收挤到底后看不见的「重置 / 存为常用」不能单独占一行，筛选行和表头之间不空行 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import {UserPrefProvider} from '@/lib/user-pref-client';import {themeConfig} from '@/lib/theme';
    const users=[{id:'me',name:'小王',email:'s1',role:'ADMIN',active:true},{id:'u2',name:'小李',email:'s2',role:'SALES',active:true}];
    const 客=(id)=>({id,name:'客户'+id,phone:null,school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'潜在',salesOwnerId:'me',salesOwnerName:'小王',createdAt:'2020-01-01T00:00:00.000Z',updatedAt:'2020-01-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:null,extra:{},customerNo:12});
    window.__render=(p)=>{createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
      <UserPrefProvider value={{人:'me',视图中:false,值:{},存:async()=>({ok:true,值:null}),改常用:async()=>({ok:true,值:[]})}}>
        <CustomersView rows={[客('c1'),客('c2')]} total={2} page={1} requestedPage='1' pageSize={20} users={p.销售?users.slice(0,1):users} channels={[]} 客户数={2} 企业版 项目看板 能新建和领取 能导入导出 能删 能转出自己的 客户状态选项={['潜在']} 胶囊负责人={p.销售?['me']:['me','u2']}
          部门选项={p.部门?[{value:'d1',label:'内贸部'},{value:'d2',label:'外贸部'}]:[]}
          filters={{keyword:'',salesOwnerId:'',custStatus:'',dept:'',phase:'',node:'',triState:'',level:'',phone:'',sort:'',scope:p.销售?'mine':'visible',...p.筛}} 客户范围={p.销售?{值:'mine',默认:'mine',选项:['mine','joined']}:{值:'visible',默认:'visible',选项:['mine','joined','visible']}}/>
      </UserPrefProvider></我Provider></BusinessProvider></App></ConfigProvider>);};
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

for (const 部门 of [true, false]) for (const 宽 of [1440, 1366, 1280, 1024]) for (const 筛 of [{}, { custStatus: "潜在" }] as Record<string, string>[]) {
  // 1024 筛着时看得见的「存为常用」折到第二行是原有现状（不是空行），不在这里管
  if (筛.custStatus && 宽 < 1280) continue;
  it(`${宽}${部门 ? " 有部门筛选" : ""}${筛.custStatus ? " 筛着" : ""}：筛选行一行高，和表格之间不空行`, async () => {
    const { page } = await 开页(browser, 包, { 部门, 筛 }, 宽);
    try {
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.locator("tr.ant-table-row").first().waitFor();
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => ({
        条高: document.querySelector(".list-bar")!.getBoundingClientRect().height,
        格: [...document.querySelectorAll(".list-bar .ant-space-item")].map((e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.top)}:${Math.round(b.width)}:${(e.textContent || "").trim().slice(0, 8)}:${getComputedStyle(e.firstElementChild ?? e).visibility}`; }),
      }));
      if (process.env.GAP_LOG) console.log(宽, 部门, !!筛.custStatus, JSON.stringify(r));
      if (process.env.NV_SHOT && 部门) await page.screenshot({ path: `${process.env.NV_SHOT}/四-筛选行-${宽}${筛.custStatus ? "-筛着" : ""}.png`, clip: { x: 220, y: 0, width: 宽 - 220, height: 240 } });
      expect(r.条高, JSON.stringify(r.格)).toBeLessThanOrEqual(40);
    } finally { await page.close(); }
  });
}

/** T-1253：总管理和销售比，筛选行底到表头顶的距离一样（筛着、1024 折两行也一样，不重叠） */
for (const 宽 of [1440, 1366, 1280, 1024]) for (const 筛 of [{}, { custStatus: "潜在" }] as Record<string, string>[]) {
  it(`${宽}${筛.custStatus ? " 筛着" : ""}：筛选行到表头的距离总管理和销售一样`, async () => {
    const 量 = async (销售: boolean) => {
      const { page } = await 开页(browser, 包, { 部门: !销售, 销售, 筛 }, 宽);
      try {
        await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
        await page.locator("tr.ant-table-row").first().waitFor();
        await page.waitForTimeout(300);
        return await page.evaluate(() => {
          const 条 = document.querySelector(".list-bar")!.getBoundingClientRect();
          return { 距: Math.round(document.querySelector(".ant-table-thead")!.getBoundingClientRect().top - 条.bottom), 条高: Math.round(条.height) };
        });
      } finally { await page.close(); }
    };
    const 总管 = await 量(false), 销售 = await 量(true);
    console.log("T-1253", 宽, 筛.custStatus ? "筛着" : "", "总管理", JSON.stringify(总管), "销售", JSON.stringify(销售));
    expect(总管.距).toBe(销售.距);
    expect(总管.距).toBeGreaterThanOrEqual(0);
  });
}
