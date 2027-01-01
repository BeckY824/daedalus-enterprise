/**
 * T-1627 客户页「项目」视图那张表：带小标（待认领 / 重复咨询 / 待补沟通）的行，项目名照样靠左对齐、剩得下几个字；
 * 金额独占一行、右边对齐、不被「待核」挤成省略号；「明天回公海（日期）」看得全。1280 / 1366 / 1920 都量。
 */
import { 北京日 } from "./helpers/beijing-date";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "proj-table-tags", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "", 好));
  stub(/project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${好};export const 编辑项目=f,改项目画像Action=f,勾项目交付=f,补填项目底价=f;`);
  stub(/assign-actions$/, `const f=${好};export const 分配线索=f,自动分配线索=async()=>({ok:true,toUserId:'u1',接手人:'王1',已分:1,配额:null,为什么:'按顺序',还原:{原:'u1',待分配:null,公海:null}}),撤销自动分配=f,批量自动分配=f,分配候选人=async()=>({月:'2026-11',人:[]}),我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});`);
  stub(/blocker-actions$/, `const f=${好};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>null;");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),再看项目页一列=async()=>({ok:true,行:[],总:0}),项目标签筛选项=async()=>[];");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 壳 = "<div class='has-ai-fab'><main class='app-content'><div id='root'></div></main></div>";
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Projects from '@/app/(app)/projects/ProjectsView';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {dayjs} from '@/lib/utils';
    const 墙 = dayjs().add(3,'day').format('YYYY-MM-DD')+' 09:30';
    const row=(i,o={})=>({id:'p'+i,name:'编造公司'+i+'号智能装备 | 首批样机',customerId:'c'+i,customerName:'编造公司'+i+'号智能装备有限公司',ownerId:'u0',ownerName:'编造员',phase:'商机',node:'潜客培育',result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:0,currency:'CNY',updatedAt:dayjs().toISOString(),下一步时间:dayjs().add(3,'day').toISOString(),下一步墙钟:墙,能改下一步:true,回收日:dayjs().add(9,'day').toISOString(),即将回收:null,createdAt:'2001-02-03T00:00:00Z',...o});
    const 行=[row(1,{待认领:true}),row(2,{重复咨询:true,amount:5000000,amountPending:true}),row(3,{待认领:true,重复咨询:true,amount:1300000,amountPending:true}),row(4,{amount:740000}),row(5,{历史待补:true,phase:'订单',node:'生产备货',amount:88000,currency:'USD'}),row(6,{amountPending:true,amount:0}),row(7,{amount:12345678,amountPending:true,别币:[{币种:'USD',数:1200}]}),row(8,{待认领:true,历史待补:true,即将回收:dayjs().add(1,'day').toISOString()}),row(9)];
    if(window.__墙钟)行[3].下一步墙钟=window.__墙钟;
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>
      <Projects 行={行} 列={[]} 总数={9} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'}]}
        filters={{keyword:'',ownerId:'',pool:'',phase:''}} 阶段="" 项目视图 企业版 存下一步={async()=>({ok:true})} 能新建/>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("带小标的行：项目名左边对齐、看得见四个字以上；金额不被截、右边对齐；待核在金额下面一行；回公海日看得全；不横滚", async () => {
  for (const w of [1280, 1366, 1920]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(8000);
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.route("http://t1627.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><html><style>body{margin:0}</style>${壳}</html>` }));
      await page.goto("http://t1627.test/customers");
      await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ content: ".app-content{display:block;margin-left:220px;padding:22px 26px}" });
      await page.addScriptTag({ content: 包 });
      await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
      await page.locator("tr.ant-table-row").first().waitFor();
      await page.evaluate(() => { for (const el of [...document.querySelectorAll("style[data-rc-order], style[data-css-hash]")]) document.head.append(el); });
      const 量 = () => page.evaluate(() => {
        const 字盒 = (e: Element) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
        const 框 = document.querySelector(".ant-table-content, .ant-table-body") as HTMLElement;
        return {
          横滚: 框.scrollWidth - 框.clientWidth,
          行: [...document.querySelectorAll("tr.ant-table-row")].map((tr) => {
            const 名 = tr.querySelector("td.dl-col-name .fulltext") as HTMLElement, 钱 = tr.querySelector(".proj-amt") as HTMLElement, 核 = tr.querySelector("[data-testid=amount-pending-badge]"), 回 = tr.querySelector("td.dl-col-recycleAt") as HTMLElement;
            const 格 = 钱.closest("td")!.getBoundingClientRect(), 钱盒 = 字盒(钱);
            return { 名左: Math.round(名.getBoundingClientRect().left), 名宽: 名.clientWidth, 钱右: Math.round(钱盒.right), 钱溢: 钱盒.left < 格.left, 核在下: 核 ? 核.getBoundingClientRect().top >= 钱盒.bottom - 4 : null, 回溢: 字盒(回).right > 回.getBoundingClientRect().right };
          }),
        };
      });
      await expect.poll(async () => (await 量()).横滚, { message: `宽 ${w} 不横滚` }).toBeLessThanOrEqual(1);
      const r = await 量();
      expect(r.行).toHaveLength(9);
      expect(new Set(r.行.map((x) => x.名左)).size, `宽 ${w} 名字左边对齐`).toBe(1);
      expect(Math.min(...r.行.map((x) => x.名宽)), `宽 ${w} 两枚小标时名字还看得见四个字`).toBeGreaterThanOrEqual(56);
      expect(new Set(r.行.map((x) => x.钱右)).size, `宽 ${w} 金额右边对齐`).toBe(1);
      expect(r.行.some((x) => x.钱溢), `宽 ${w} 金额不出格`).toBe(false);
      expect(r.行.filter((x) => x.核在下 !== null).map((x) => x.核在下)).toEqual([true, true, true, true]);
      expect(r.行.some((x) => x.回溢), `宽 ${w} 回公海日看得全`).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("有一条下一步到明年：放不下就折成两行，年月日看得全、表格不横滚（T-1860）", async () => {
  const 此刻 = 1_796_000_000_000, 天 = 86_400_000; // 注入的固定时钟：年底前一个月
  const 开 = async (w: number, 差几天: number) => {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date(此刻));
    await page.route("http://t1627.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><html><style>body{margin:0}</style>${壳}</html>` }));
    await page.goto("http://t1627.test/customers");
    await page.addStyleTag({ content: 读全局样式() + ".app-content{display:block;margin-left:220px;padding:22px 26px}" });
    await page.evaluate((v) => { (window as unknown as { __墙钟: string }).__墙钟 = v; }, `${北京日(new Date(此刻 + 差几天 * 天))} 09:30`);
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    await page.locator("tr.ant-table-row").first().waitFor();
    await page.evaluate(() => { for (const el of [...document.querySelectorAll("style[data-rc-order], style[data-css-hash]")]) document.head.append(el); });
    return page;
  };
  const 量 = (page: Awaited<ReturnType<typeof 开>>) => page.evaluate(() => {
    const 框 = document.querySelector(".ant-table-content, .ant-table-body") as HTMLElement;
    const 格 = document.querySelectorAll("tr.ant-table-row")[3].querySelector("td.dl-col-nextStepAt") as HTMLElement;
    const 截 = [...格.querySelectorAll<HTMLElement>(".nst-btn, .nst-btn > span")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth > 0);
    return { 横滚: 框.scrollWidth - 框.clientWidth, 字: 格.innerText, 宽: Math.round(格.getBoundingClientRect().width), 截: 截.map((e) => `${e.className} ${e.scrollWidth}>${e.clientWidth}`) };
  });
  for (const w of [1280, 1366, 1920]) {
    const 明年 = await 开(w, 390), 去年 = await 开(w, -365);
    await expect.poll(async () => (await 量(明年)).横滚, { message: `宽 ${w} 不横滚` }).toBeLessThanOrEqual(1);
    const a = await 量(明年), b = await 量(去年);
    expect(a.字).toMatch(/年 12 月 \d+ 日/);
    expect(a.截, `宽 ${w}：${JSON.stringify(a)}`).toEqual([]);
    expect(b.字).toContain("逾期");
    expect(a.宽, `宽 ${w}`).toBe(b.宽);
    await 明年.close(); await 去年.close();
  }
}, 60_000);
