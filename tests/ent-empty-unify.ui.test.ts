/**
 * T-0913 空状态统一：真组件 + 真样式表，服务端动作空跑。每页量「无数据」「筛选没结果」两种，1280 / 390 不撑出；
 * 三种分清：真没有 = .empty-state，筛没了 = .list-none + 「重置筛选」；不再有 antd 灰盒插图；没权限写的人不摆「新建」
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 导出名 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser, 包: string;
/** 服务端动作一律空跑回 null；这几个要有形状页面才画得出空状态 */
const 桩值: Record<string, string> = {
  读待确认录音: "[]", 冲突列表: "({总数:0,条目:[]})",
  企业版导入概况: "({写挡话:null,批次们:[],待定冲突:0,成员们:[],全部成员名:{},合法值们:{},同步:[],快照们:[]})",
};
const 桩: Plugin = { name: "empty-unify", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,scroll,replace,...p}){return <a href={href} {...p}/>}\nexport const useLinkStatus=()=>({pending:false});");
  stub(/^next\/navigation$/, "const 去=(u)=>{window.__去=u};const r={push:去,refresh(){},replace:去,prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams(location.search);export const notFound=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return undefined;
    return { contents: 导出名(源).filter((n) => n !== "default").map((n) => `export const ${n}=async()=>${桩值[n] ?? "null"};`).join("\n"), loader: "js" };
  });
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Dupes from '@/app/(app)/customers/dupes/DupesView';import Merge from '@/app/(app)/customers/merge-requests/MergeRequestsView';
    import Lib from '@/packs/coach/ui/script-library/ScriptLibraryView';import Star from '@/packs/coach/ui/script-library/StarPending';
    import Feishu from '@/packs/feishu/ui/feishu-inbox/FeishuInboxView';import Attach from '@/app/(app)/projects/attach/AttachView';
    import Handover from '@/app/(app)/projects/handover/HandoverView';import Release from '@/app/(app)/pool/approvals/ReleaseApprovalView';
    import Obj from '@/app/(app)/objections/ObjectionsView';import Invoicing from '@/packs/finance/ui/invoicing/InvoicingView';import DataList from '@/components/DataList';
    import {复核} from '@/app/(app)/customers/import-steps';import Restricted from '@/app/(app)/customers/[id]/RestrictedCustomerDetail';
    import EntImport from '@/app/(app)/settings/EnterpriseImportTab';import AttachUsage from '@/app/(app)/settings/AttachUsageTab';
    const 受限={客户:{id:'a',name:'客户A'},卡:{客户:{name:'客户A',shortName:'A',school:null,customerType:null,customerAttr:null,地区:'',addrDetail:null,website:null},联系人:[]},
      可改联系人:[],项目区:{customerId:'a',页签们:[],锁数:0,当前:null},沟通:[],待办:{任务:[],计划:[]},号码种类:[],职务选项:[]};
    const 查占比=async()=>({ok:true,数据:{总件数:0,总字节:0,按部门:[],按类型:[],按人:[]}});
    const 清={组们:[],共:0,页:1,每页:20,管:true,公海共:0};
    const 人=(i)=>({id:'u'+i,name:'离职成员'+i,上级:null,交接中:false,单条等确认:0,客户:[{id:'c'+i,name:'客户'+i,项目数:0}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}});
    const 交=(人们)=><Handover 人们={人们} 候选={[]} 平均候选={{}} 平均冷却={{}} 项目模式 系统管理员 下属={[]}/>;
    const 库=(o)=><Lib 行们={[]} 场景们={[]} 条件={{q:'',scene:''}} 能写 默认业务线={null} 能管场景={false} {...o}/>;
    const 议=(待裁,已提=[])=><Obj 能提={[]} 已提={已提} 打开={null} 天数={7} 上限={3} 待裁={待裁} 全部={[]} 待手工={[]} 台账={[]} 月="2000-01" 月是默认 管理员 台账已查 取数页签={null} 裁定上限={3} 打开裁定={null}/>;
    const 票=(o,总=0)=><Invoicing 行={[]} 总数={总} 页={1} 每页={20} 条件={{keyword:'',status:'',createdFrom:'',createdTo:'',...o}}/>;
    const 表=(空库)=><DataList 页="empty-unify" 列={[{key:'n',title:'名称',dataIndex:'n'}]} 行={[]} 空库={空库} 空态={{title:'还没有客户',hint:'说明',demo:false}}/>;
    const 屏={重复:()=><Dupes 清单={清} 已标={null}/>,重复公海:()=><Dupes 清单={清} 已标={null} 栏="公海"/>,重复已标:()=><Dupes 清单={清} 已标={[]}/>,
      合并:()=><Merge 等我={[]} 我发起={[]} 我="u1"/>,话术:()=>库({}),话术空库:()=>库({库空:true}),话术只读:()=>库({能写:false}),话术筛:()=>库({条件:{q:'没有的词',scene:''}}),
      录音:()=><Star 场景们={[]} 视图中={false}/>,飞书:()=><Feishu 行们={[]}/>,挂靠:()=><Attach 我的={[]}/>,
      交接:()=>交([]),交接筛:()=>交(Array.from({length:8},(_,i)=>人(i))),退回:()=><Release 行们={[]} 上限={5}/>,
      异议:()=>议([]),异议筛:()=>议([{id:'o1',类别:'项目',对象:'项目甲',客户名:'客户甲',异议人:'甲',理由:'理由',转让原因:'',发起人:'乙',接手人:'丙',转让于:'2000-01-01',现裁定人:null}],[{id:'o2',类别:'项目合并',对象:'项目乙',客户名:'客户乙',异议人:'甲',理由:'理由',发起人:'乙',接手人:'丙',转让于:'2000-01-01',状态:'待裁定',裁定人:'丁',裁定角色:'销售总监'}]),
      开票:()=>票({}),开票筛:()=>票({keyword:'没有的词'}),列表:()=>表(true),列表筛:()=>表(false),
      复核:()=><复核 看={{待复核:[],挡下:[]}} 改过={{}} set改过={()=>{}} 表={[]}/>,受限:()=><Restricted 数据={受限}/>,冲突:()=><EntImport/>,附件:()=><AttachUsage 查={查占比}/>};
    window.__画=(名)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>{屏[名]()}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], loader: { ".css": "empty" }, logLevel: "error" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(名: string, w: number, 查 = "") {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://empty.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><style>body{margin:0}</style><div class='shell'><main class='main app-content' style='padding:var(--main-pad, 22px 26px)'><div id='root'></div></main></div>" }));
  await page.goto(`http://empty.test/x${查}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((n) => (window as unknown as { __画: (n: string) => void }).__画(n), 名);
  return { page, errors };
}
type 页 = Awaited<ReturnType<typeof 开>>["page"];
/** 空状态那块自己不撑出视口、不比外层宽；页面不横滚；没有 antd 灰盒 */
async function 量(page: 页, 选: string, 题: string) {
  await page.locator(选).first().waitFor();
  // antd 表格量完自己的宽才把空行收到视口里，等它停稳
  await expect.poll(() => page.evaluate((s) => ({
    横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    出: [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.offsetParent).flatMap((e) => {
      const b = e.getBoundingClientRect();
      return b.left < -1 || b.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1 ? [`${Math.round(b.left)}~${Math.round(b.right)}，内容 ${e.scrollWidth} / 框 ${e.clientWidth}`] : [];
    }),
    灰盒: document.querySelectorAll(".ant-empty").length,
  }), 选), { message: 题, timeout: 4000 }).toEqual({ 横滚: 0, 出: [], 灰盒: 0 });
}

const 无数据: [string, string, string?][] = [
  ["重复", "没有疑似重复的客户"], ["重复公海", "公海里没有同名的客户"], ["重复已标", "还没有标过「不是同一个人」的", "?tab=marked"],
  ["合并", "没有等你同意的合并申请"], ["话术", "没有你能看的话术"], ["话术空库", "还没有话术"], ["录音", "没有待确认的录音"], ["飞书", "没有待确认的飞书消息"],
  ["挂靠", "没有要处理的重复客户"], ["交接", "没有待交接的离职成员"], ["退回", "没有等你审批的退回"], ["异议", "没有能提异议的转让"],
  ["开票", "还没有已成交的订单"], ["列表", "还没有客户"],
  ["复核", "每一格都读得懂，没有要你确认的"], ["受限", "你的项目上还没有沟通记录"], ["冲突", "没有待定的冲突"],
];
for (const w of [1280, 390]) it(`无数据：${w} 宽各页同一张脸、不撑出`, async () => {
  for (const [名, 字, 查] of 无数据) {
    const { page, errors } = await 开(名, w, 查);
    if (名 === "冲突") await page.getByRole("tab", { name: "冲突" }).click();
    await 量(page, ".empty-state", `${名} ${w}`);
    expect.soft(await page.locator(".empty-state-t").first().innerText(), 名).toBe(字);
    expect.soft(await page.locator(".list-none").count(), 名).toBe(0);
    expect.soft(errors, 名).toEqual([]);
    await page.close();
  }
}, 120_000);

for (const w of [1280, 390]) it(`筛选没结果：${w} 宽一行灰字加「重置筛选」，点了清掉`, async () => {
  for (const [名, 字] of [["话术筛", "没有符合条件的话术"], ["开票筛", "没有符合条件的开票记录"], ["交接筛", "没有符合条件的离职成员"], ["异议筛", "没有符合「合并异议」的记录"], ["列表筛", "没有符合条件的，换个条件或点「重置」看全部"]]) {
    const { page, errors } = await 开(名, w, 名 === "异议筛" ? "?tab=judge" : "");
    if (名 === "交接筛") await page.getByLabel("搜索待交接").fill("zzz不存在");
    if (名 === "异议筛") await page.locator(".obj-kind").getByText("合并异议", { exact: true }).click();
    await page.getByText(字).first().waitFor();
    await 量(page, ".list-none", `${名} ${w}`);
    if (名 !== "列表筛") {
      await page.getByRole("button", { name: "重置筛选" }).click();
      if (名 === "交接筛" || 名 === "异议筛") await expect.poll(() => page.locator(".list-none").count(), { message: 名 }).toBe(0);
      else await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string }).__去), { message: 名 }).toMatch(/^\/(script-library|invoicing(\?pageSize=20)?)$/);
    }
    expect.soft(errors, 名).toEqual([]);
    await page.close();
  }
}, 120_000);

it("话术库空着：能写的给「新建话术」，不能写的不摆", async () => {
  for (const [名, 数] of [["话术", 1], ["话术空库", 1], ["话术只读", 0]] as const) {
    const { page } = await 开(名, 1280);
    await page.locator(".empty-state").waitFor();
    expect(await page.locator(".empty-state").getByRole("button", { name: "新建话术" }).count(), 名).toBe(数);
    await page.close();
  }
}, 60_000);

for (const w of [1280, 390]) it(`附件占比没有附件：${w} 宽三张表各写一句「还没有附件」，字在视口里、不撑出`, async () => {
  const { page, errors } = await 开("附件", w);
  await 量(page, ".ant-table-wrapper", `附件 ${w}`);
  // 量字本身：表格里那一格可以比视口宽（框里横滚），字得看得见
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll(".ant-table-placeholder")].map((e) => {
    const 走 = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), 字 = 走.nextNode()!, 圈 = document.createRange();
    圈.selectNodeContents(字);
    const b = 圈.getBoundingClientRect();
    return `${字.textContent}${b.left >= 0 && b.right <= innerWidth ? "" : ` 出了 ${Math.round(b.left)}~${Math.round(b.right)}`}`;
  }))).toEqual(["还没有附件", "还没有附件", "还没有附件"]);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);
