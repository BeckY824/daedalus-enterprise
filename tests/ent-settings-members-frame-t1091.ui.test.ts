/**
 * T-1091：成员与部门装进设置页外框后，1366 / 1440 / 1920 / 390 四档不横滚、白底到窗口右边；390 树和表的点击区不小于 40。
 */
import { expect, it } from "vitest";
import { chromium } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

it("四档：不横滚、白底到右边；390 点击区不小于 40", async () => {
  const 包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__act=()=>({ok:false,error:'不测'});
    const 行=(id,name,角色,在职=true)=>({id,name,email:'login-'+id,title:'销售',role:'SALES',active:在职,customerCount:7,oppCount:0,项目阶段:{线索:1,商机:2,订单:0},待认领:4,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:3,飞书已绑:id==='u1'});
    const 人=(id,name,deptId,bizRole,managerId=null)=>({id,name,deptId,bizRole,line:null,managerId,dottedManagerId:null});
    const 们=[行('boss','编造总',['director']),行('u1','编造甲',['sales_mgr','marketing_mgr','channel_ops']),行('u2','编造乙',['sales']),行('u3','编造很长名字的丙丙丙',['sales','sales_coach']),行('u4','编造丁',['sales'],false)];
    const 组织架构={部门:[{id:'d1',name:'内贸',parentId:null,sort:0},{id:'d2',name:'外贸',parentId:null,sort:1},{id:'d3',name:'外贸一组',parentId:'d2',sort:0}],
      成员:[人('boss','编造总','d1','director'),人('u1','编造甲','d1','sales_mgr,marketing_mgr,channel_ops','boss'),人('u2','编造乙','d3','sales'),人('u3','编造很长名字的丙丙丙','d3','sales,sales_coach','u1')],
      能改:true,是老板:true,线索不设配额:false,线索分配:null,字段权限:{},字段权限挡:null,改权限:{},
      规则开着:{按组织看客户:true,线索分配:false,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},
      功能开关:{market_judge:true,scan_detect:true,auto_assign:true,finance_mgmt:false,feishu_inbound:false,paste_direct_write:false,paste_autofill:false}};
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><main className="main app-content" style={window.innerWidth<768?{padding:'12px'}:{padding:'var(--main-pad, 22px 26px)'}}>
      <V business={DEFAULT_BUSINESS} users={们} me={{id:'boss',name:'编造总',email:'boss',role:'SALES',title:''}} isAdmin 身份="系统管理员" 企业版 我的角色={['director']} 组织架构={组织架构}
        logs={[]} llm={{source:null,baseUrl:'',model:'',keyMasked:null,options:[]}} aiUsage={[]} 机器={null}/></main></App></ConfigProvider>);`);
  const browser = await chromium.launch();
  try {
    for (const 宽 of [1366, 1440, 1920, 390]) {
      const { page, errors } = await 开页(browser, 包, {}, 宽, "?tab=members");
      await page.locator(".member-table tr.ant-table-row").first().waitFor();
      await page.waitForTimeout(600);
      const 量 = () => page.evaluate(() => {
        const 框 = (s: string) => document.querySelector(s)?.getBoundingClientRect();
        const 正 = 框(".set-body"), b = document.querySelector(".set-body")!, m = document.querySelector(".member-table .ant-table-content, .member-table .ant-table-body") as HTMLElement | null;
        const 小: string[] = [];
        document.querySelectorAll<HTMLElement>(".member-bar :is(.ant-btn,.ant-select,.ant-input-affix-wrapper), .member-tree-sel :is(.ant-select,.ant-btn), .member-table tr.ant-table-row, .member-tree-item, [data-set-id='org.dept.more'], [data-set-id='org.dept.new'], .member-batch :is(.ant-btn,.ant-select)").forEach((e) => {
          const h = Math.round(e.getBoundingClientRect().height);
          if (h > 0 && h < 40) 小.push(`${e.dataset.setId ?? e.className.split(" ")[0]}=${h}`);
        });
        return { 右缝: 正 ? Math.round(innerWidth - 正.right) : null, 正文宽: 正 && Math.round(正.width), 页横滚: document.documentElement.scrollWidth - innerWidth, 正文横滚: b.scrollWidth - b.clientWidth, 表横滚: m ? m.scrollWidth - m.clientWidth : null, 行高: Math.round(框(".member-table tr.ant-table-row")!.height), 低于40: [...new Set(小)].join(",") };
      });
      const 查 = async (名: string) => {
        const 数 = await 量();
        console.log(`[量] ${名} ${JSON.stringify(数)}`);
        expect(数.页横滚, `${名} 页横滚`).toBeLessThanOrEqual(0);
        expect(数.正文横滚, `${名} 正文横滚`).toBeLessThanOrEqual(0);
        expect(数.右缝, `${名} 右缝`).toBeGreaterThanOrEqual(0);
        expect(数.右缝, `${名} 右缝`).toBeLessThanOrEqual(12);
        if (宽 < 768) expect(数.低于40, `${名} 点击区`).toBe("");
      };
      await 查(`${宽}`);
      if (宽 < 768) {
        await page.locator('[data-set-id="member.tree_manage"]').click();
        await page.waitForTimeout(400);
        await 查(`${宽}树开`);
      }
      expect(errors).toEqual([]);
      await page.close();
    }
    // 1280 宽、左栏拉到最宽（正文只剩 920）：表头字收在格子里、表不横滚
    const { page } = await 开页(browser, 包, {}, 1280, "?tab=members");
    await page.locator(".member-table tr.ant-table-row").first().waitFor();
    await page.locator("main").evaluate((e: HTMLElement) => { e.style.marginLeft = "360px"; e.style.width = "920px"; });
    await page.waitForTimeout(600);
    const 窄 = await page.evaluate(() => {
      const 字 = document.querySelector<HTMLElement>("[data-set-id='member.col.role']")!;
      const 表 = document.querySelector<HTMLElement>(".member-table .ant-table-content")!;
      return { 伸出: Math.round(字.getBoundingClientRect().right - 字.closest("th")!.getBoundingClientRect().right), 横滚: 表.scrollWidth - 表.clientWidth };
    });
    console.log(`[量] 1280 左栏最宽 ${JSON.stringify(窄)}`);
    expect(窄.伸出, "业务角色表头伸出").toBeLessThanOrEqual(0);
    expect(窄.横滚, "表横滚").toBeLessThanOrEqual(0);
    await page.close();
  } finally { await browser.close(); }
}, 120_000);
