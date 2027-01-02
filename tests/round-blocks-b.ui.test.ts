// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：跟进计划清单不套框，不再有白卡（仍查带框 / 蓝框 / 横滚）。
/**
 * T-0919 乙包：开票、冷项目、放回审批、合并申请、疑似重复、跟进计划、联系人、转让与合并异议、飞书消息、重复客户处理、离职交接、无权限页、找不到页
 *   模块＝白玻璃（12-26 用户：全站一样）。
 *   每屏量：最外层块是 1px --glass-line 细边、圆角 --r-card、--glass 底、--glass-shadow；块与块之间 10（--shell-card-gap）；块里没有第二层带边的框、没有蓝框；电脑宽按钮和筛选控件 32 高；
 *   390 / 1024 / 1280 / 1440、深色、左栏收窄、AI 面板开着都不横滚。开票页的计算公式说明、「标为已开票」两处蓝边由 T-0901 全站去，这里不算。
 * 看样子：ROUND_SHOT=<目录> 时每屏存一张。数据全是编造的，时钟固定
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 导出名 } from "./helpers/action-stubs";
import { 读全局样式, 读样式文件 } from "./css-read";

const 区 = path.resolve("src/app/(app)");
const 样式们 = ["../../packs/finance/ui/invoicing/invoicing-page.css", "../../components/customer/merge.css", "customers/dupes/dupes.css", "projects/handover/handover.css", "../../packs/feishu/ui/feishu-inbox/feishu-inbox.css", "../../components/customer/detail-1210.css", "tri-state-ui.css"];
let browser: Browser, 包: string;

const 桩: Plugin = { name: "round-blocks-b", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,scroll,replace,...p}){return <a href={href} {...p}/>}export const useLinkStatus=()=>({pending:false});");
  stub(/^next\/navigation$/, "const r={push(){},refresh(){},replace(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);export const useParams=()=>({});export const notFound=()=>{throw new Error('404')};");
  stub(/^next\/server$/, "export const connection=async()=>{};");
  stub(/^@\/lib\/auth$/, "export const getSessionUser=async()=>null;");
  stub(/^@\/lib\/business$/, "export const getBusiness=async()=>({customer:'客户'});");
  // 顶层 404 是服务端组件，只为取标题产品名引了 brand → license（node 模块）。夹具直接调它画页面，这里换掉；产品里它只在服务端打包，没有客户端文件引它
  stub(/^@\/lib\/enterprise\/brand$/, "export const 标题产品名=()=>null;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  // "use server" 的文件一律空跑
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return undefined;
    return { contents: 导出名(源).filter((n) => n !== "default").map((n) => `export const ${n}=async()=>null;`).join("\n"), loader: "js" };
  });
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import InvoicingView from '@/packs/finance/ui/invoicing/InvoicingView';import ReconImport from '@/packs/finance/ui/invoicing/ReconImport';
    import ColdListView from '@/app/(app)/projects/cold/ColdListView';import ReleaseApprovalView from '@/app/(app)/pool/approvals/ReleaseApprovalView';import {LegacyTransferList} from '@/app/(app)/projects/LegacyTransfer';
    import MergeRequestsView from '@/app/(app)/customers/merge-requests/MergeRequestsView';import ProjectMergeRequests from '@/app/(app)/customers/merge-requests/ProjectMergeRequests';
    import DupesView from '@/app/(app)/customers/dupes/DupesView';import PlansView from '@/app/(app)/follow-ups/plans/PlansView';import ContactsView from '@/app/(app)/contacts/ContactsView';
    import ObjectionsView from '@/app/(app)/objections/ObjectionsView';import FeishuInboxView from '@/packs/feishu/ui/feishu-inbox/FeishuInboxView';
    import AttachView from '@/app/(app)/projects/attach/AttachView';import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    import NoAccessPage from '@/components/NoAccessPage';import NotFoundIn from '@/app/(app)/not-found';import NotFoundTop from '@/app/not-found';
    const 长='编造的超长名字智能装备系统集成有限公司华东区域项目';
    const 时=(d,h=9)=>'2000-01-'+String(d).padStart(2,'0')+'T'+String(h).padStart(2,'0')+':00:00.000Z';
    const 列=(n,f)=>Array.from({length:n},(_,i)=>f(i));
    const 态=['none','partial','full','currency'];
    const 票=(i)=>({id:'i'+i,客户Id:'c'+i,客户:i?'客户'+i:长,订单号:i?'订单'+i:长,可开票金额:i===2?-1200:98765432.1,已手改:i===1,合同金额:98765432.1,居间费:1000,其他费用:null,币种:'CNY',已开票:i===3,取消不给:null,开票态:态[i],开票:{已开票金额:1234567,已开票币种:'CNY',开票比:0.25}});
    const 开票=(n,p={})=><InvoicingView 行={列(n,票)} 总数={n} 页={1} 每页={20} 能勾 有开票金额列 条件={{keyword:'',status:'',createdFrom:'',createdTo:''}} {...p}/>;
    const 批=(状态,i)=>({id:'b'+i,时刻:'01-0'+(i+1)+' 09:00',谁:'编造财务',状态,总步:20,写成步:12,没写步:i,在动:false,不能撤:null});
    const 冷=(i)=>({id:'p'+i,客户:i?'客户'+i:长,项目:i?'项目'+i:长,负责人:'编造甲',天:200-i,节点:'潜客培育',到三选一:i<2,能选:i===0,能继续跟:true,还差:12,已停用:false});
    const 放=(i)=>({id:'r'+i,userId:'u'+i,申请人:'编造'+i,kind:i?'project':'customer',targetId:'t'+i,名称:i?'项目'+i:长,reason:i?null:'客户说'+长,createdAt:时(3),day:'2000-01-03'});
    const 划转=<LegacyTransferList 行们={[{id:'l1',projectId:'p1',项目名:长,从:'历史留存',到:'商机 · 方案报价',签约日期:null,签约提示:null,申请人:'编造甲',申请时间:时(3),理由:'客户重新联系'}]}/>;
    const 人=(userId,名,状态,补={})=>({userId,名,凭:[],项目:[],状态,一句:null,处理:null,...补});
    const 并=(i,状态='待同意')=>({id:'w'+i,状态,原因:null,留下:{id:'A'+i,名:'示例客户'+i},并掉:{id:'B'+i,名:长},发起人:'编造乙',发起:时(3),到期:时(9),结束:null,mergeId:null,同意人:[人('u1','我','待同意',{凭:['被并客户负责人'],项目:[{id:'p1',name:'示例项目',customerId:'B'+i}]}),人('c','编造丙','待同意')]});
    const 跨=(i)=>({id:'x'+i,状态:'待确认',原因:null,客户:'示例客户'+i,留下:{id:'a',名:'示例项目'+i,节点:'潜客培育',负责人:'编造甲',沟通:3},并掉:{id:'b',名:长,节点:'线索验证',负责人:'编造乙',沟通:1},发起人:'编造甲',发起人id:'u1',发起:时(3),到期:时(9),结束:null,mergeId:null,确认人:[{userId:'u1',名:'编造主管',层级:'上级'}]});
    const 合并=(n)=><MergeRequestsView 等我={列(n,i=>并(i))} 我发起={列(n,i=>并(i+5))} 我="u1" 只读原因={null} 项目区={<ProjectMergeRequests 等我={列(n,跨)} 我发起={列(n?1:0,i=>跨(i+5))} 可作废={列(n?1:0,i=>跨(i+8))} 只读原因={null}/>}/>;
    const 员=(id,p={})=>({id,名:长,编号:'C-'+id,负责人:'编造甲',在公海:false,我的:true,建档:946800000000,项目数:2,要申请:false,...p});
    const 组=(i)=>({键:'k'+i,组名:长,家数:2,们:[员('a'+i),员('b'+i,i===1?{在公海:true,我的:false,负责人:null}:{})],留下:'a'+i,并掉:'b'+i,对们:['a__b'],太多:i===3,公海组:false,先领:i===1?['b1']:[],能并:i!==1});
    const 疑=(n,p={})=><DupesView 清单={{组们:列(n,组),共:n?46:0,页:1,每页:20,管:true,公海共:3}} 已标={null} {...p}/>;
    const 计划=(i,d)=>({id:'pl'+i,subject:i?'计划'+i:'联系'+长,plannedAt:时(d),plannedHasTime:true,method:'PHONE',updatedAt:时(1),customerId:'c'+i,customerName:i?'客户'+i:长,ownerId:'u1',ownerName:'编造甲',客户负责人id:'u1',客户在公海:false});
    const 计=(n)=><PlansView plans={n?[计划(0,2),计划(1,3),计划(2,5)]:[]} tasks={n?[{id:'t1',title:'寄样品',dueAt:时(2),dueHasTime:true,updatedAt:时(1),customerId:'c9',customerName:'客户9',ownerId:'u1',ownerName:'编造甲',客户负责人id:'u1'}]:[]} 项目下一步={n?[{key:'n1',id:'p1',项目名:长,下一步:'确认报价',时间:时(2),ownerId:'u1',ownerName:'编造甲'}]:[]} done={n?[{key:'d1',kind:'plan',标题:'做完的',计划时间:时(1),完成时间:时(2),customerId:'c1',customerName:'客户1',ownerId:'u1',ownerName:'编造甲'}]:[]} meId="u1" 预选客户={null} 直接新建={false} 负责人={[{id:'u1',name:'编造甲'},{id:'u2',name:'编造乙'}]}/>;
    const 联=(i)=>({id:'c'+i,name:i?'编造联系人'+i:长,position:'采购',phone:'000-0000-000'+i,email:null,wechat:'wx'+i,isPrimary:!i,fromCustomerId:null,wasPrimary:null,remark:null,updatedAt:时(1),未归属:i===2,原来:i===2?'原来的客户':null,customerId:'k'+i,customerName:长,school:null,ownerName:'编造甲',ownerId:'u'+(i%2),ownerEmail:'e'+i,也挂在:[]});
    const 联系=(n)=><ContactsView rows={列(n,联)} 总数={n} keyword="" 学员们={[]} 有客户={!!n} users={[{id:'u1',name:'编造甲'},{id:'u2',name:'编造乙'}]}/>;
    const 异=(i,p={})=>({id:'o'+i,类别:i?'项目合并':'客户',对象:长,状态:'待裁定',操作人:'编造乙',新负责人:'编造丙',转让于:时(1),截止:时(9),剩几天:20,过期:i===2,理由:'一直是我在跟'+长,裁定人:'编造主管',裁定角色:'上级',...p});
    const 裁=(i,p={})=>({id:'j'+i,类别:i?'项目合并':'项目',对象:长,客户名:'示例客户',异议人:'编造甲',理由:'一直是我在跟'+长,转让原因:'区域调整',发起人:'编造乙',接手人:'编造丙',转让于:时(1),提于:时(2),状态:'待裁定',能自动退:true,退回说明:'',能裁:true,现裁定人:'编造主管',...p});
    const 异议=(签,n=3)=>history.replaceState(null,'','?tab='+签)||<ObjectionsView 能提={列(n,异)} 已提={列(n?2:0,异)} 打开={null} 天数={30} 上限={200} 待裁={列(n,裁)} 全部={列(n,裁)} 待手工={列(n,i=>裁(i,{裁定说明:'退回',裁定人:'编造主管'}))} 台账={列(n,i=>({id:'s'+i,裁定于:'2000-01-03',客户名:长,客户编号:'C-1',项目:'项目',类别:'项目',类型:'本人发起',发起人:'编造甲',接手人:'编造乙',裁定人:'编造甲',异议人:'编造丙',异议理由:'理由',结果:'维持',裁定说明:'说明'}))} 台账已查 月="2000-01" 月是默认 管理员 裁定上限={200} 打开裁定={null}/>;
    const 信=(i)=>({id:'f'+i,发送人:'编造'+i,时间:时(3),摘要:'聊了'+长,客户:i===1?{id:'c1',name:长}:null,项目:null,状态:i===1?'confirmed':'draft',原因:'',候选:[],能挑:i===0,能再总结:i===1,跟进id:null,附件数:i,附名们:列(i,k=>'附件'+k),昵称:'',总结首行:'',文字条数:2,上次选的:null,剩毫秒:null});
    const 补=(i)=>({键:'q'+i,状态:i?'已关闭':'待补建',类:'x',客户编号:'C-00'+i,渠道:'编造渠道',对接人:'编造人',沟通方式:'电话',沟通时间:时(2),沟通内容:长,没建原因:'负责人暂停接收',通知了:'编造主管',交的人:'编造市场',交的时间:时(2),结果:i?{话:'不补建：问价',谁:'编造主管',时间:时(3)}:null});
    const 挂=<AttachView 重复咨询={{待办:列(2,i=>({id:'z'+i,项目id:'p',客户名:长,项目名:'项目'+i,收到时间:时(2),到期时间:时(3),触发人:'编造乙'})),候选:[{id:'u2',name:'编造乙'}],待审:[{id:'g1',申请人:'编造丙',号码:'000-0000-0001',上次新建:时(1),提交时间:时(2),转来的:true}]}} 我的={列(2,i=>({id:'m'+i,客户名:长,撞的:'客户名相同',状态:i?'待审批':'已批准',申请时间:时(2),处理时间:null}))} 待补建={{管:列(2,补),我交的:列(1,补)}}/>;
    const 离=(k,p={})=>({id:'e'+k,name:'编造离职'+k,上级:'编造主管',交接中:false,单条等确认:0,客户:列(2,i=>({id:'c'+k+i,name:长,项目数:2,级别:'A',国家:'甲国',省:'乙省',待交接日:'2000-01-01',挂起天数:3,挂起工作日:2,沉默天数:i?120:5})),项目:[{id:'p'+k,name:长,客户:'客户'}],其余:{线索:1,渠道:0,主渠道:0,待办:2},...p});
    const 等={id:'h1',起日:'2000-01-01',接手人:'编造丁',接手人id:'u4',挂起天数:4,挂起工作日:2,超期:false,我能撤回:true};
    const 交接=(n,p={})=><HandoverView 人们={列(n,k=>离(k,k===1?{交接中:true,整包:等}:{}))} 候选={[{id:'u2',name:'编造乙'},{id:'u3',name:'编造丙'}]} 平均候选={{e0:[{id:'u2',name:'编造乙'}]}} 项目模式 系统管理员={false} 下属={n?[{id:'u9',name:'编造下属'}]:[]} 三态开={!!n} 定位id="e0" {...p}/>;
    const 屏={
      开票:()=>开票(4), 开票财务:()=>开票(4,{去勾选:true,能导核对表:true,导入核对表:<ReconImport 批次们={[批('没写完',0),批('写完了',1)]} 还有更早/>}), 开票空:()=>开票(0),
      冷项目:()=><ColdListView 行们={列(3,冷)} 总数={120} 当前页={1} 每页={50}/>, 冷项目空:()=><ColdListView 行们={[]} 总数={0} 当前页={1} 每页={50}/>,
      放回审批:()=><ReleaseApprovalView 行们={列(3,放)} 上限={20} 记录={列(3,i=>({day:'2000-01-0'+(i+1),userId:'u'+i,姓名:'编造'+i,条数:3,客户:2,项目:1}))} 划转={划转}/>, 放回审批空:()=><ReleaseApprovalView 行们={[]} 上限={0}/>,
      合并申请:()=>合并(2), 合并申请空:()=>合并(0),
      疑似重复:()=>疑(4), 疑似重复空:()=>疑(0), 疑似重复已标:()=>疑(0,{已标:列(3,i=>({id:'m'+i,两家:[员('a'),员('b')],谁标:'编造甲',标于:946800000000}))}),
      跟进计划:()=>计(1), 跟进计划空:()=>计(0),
      联系人:()=>联系(4), 联系人空:()=>联系(0),
      异议我的:()=>异议('mine'), 异议待裁:()=>异议('judge'), 异议手工:()=>异议('hand'), 异议台账:()=>异议('special'), 异议空:()=>异议('mine',0),
      飞书消息:()=><FeishuInboxView 行们={列(3,信)}/>, 飞书消息空:()=><FeishuInboxView 行们={[]}/>,
      重复客户处理:()=>挂, 重复客户处理空:()=><AttachView 我的={[]}/>,
      离职交接:()=>交接(4), 离职交接人多:()=>交接(12), 离职交接空:()=>交接(0),
      无权限:()=><NoAccessPage 类型="无权限" 找谁="系统管理员"/>, 未打开:()=><NoAccessPage 类型="未打开"/>, 找不到记录:()=>NotFoundIn(), 找不到页:()=>NotFoundTop(),
    };
    window.__画=async(名)=>{const 里=await 屏[名]();createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}><我Provider value={{id:'u1',name:'编造甲'}}>{里}</我Provider></BusinessProvider></App></ConfigProvider>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [桩], loader: { ".css": "empty" }, logLevel: "error" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

/** 注入的固定时钟：编造数据都在 2000 年 1 月头几天，「今天」取第 3 天北京中午 */
const 编造的今天 = 946_684_800_000 + 2 * 86_400_000 + 4 * 3_600_000;
const 说明页 = new Set(["无权限", "未打开", "找不到记录", "找不到页"]);
type 样 = { 窄栏?: boolean; 面板?: boolean; 深?: boolean };
async function 开(名: string, w: number, o: 样 = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 1000 }, ...(w < 768 ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(6000);
  // 固定时钟会把进场动效也停住：无权限、找不到这几屏不看时间，用真的
  if (!说明页.has(名)) await page.clock.setFixedTime(编造的今天);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  // 壳同 AppShell：.shell > .rail + .main.app-content（+ .dock）；顶层找不到页在壳外面
  const 壳 = 名 === "找不到页" ? '<div id="root"></div>' : `<div class="shell has-ai-fab${o.窄栏 ? " rail-mini" : ""}${o.面板 ? " shell-dock-open" : ""}"><aside class="rail 桌"></aside><main class="main app-content"><div id="root"></div></main>${o.面板 ? '<aside class="dock"></aside>' : ""}</div>`;
  await page.route("http://round.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${o.深 ? ' data-mode="dark"' : ""}><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style>${壳}</html>` }));
  await page.goto("http://round.test/page");
  await page.addStyleTag({ content: 读全局样式() });
  for (const f of ["dark.css", "antd-dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  await page.addStyleTag({ content: 样式们.map((f) => fs.readFileSync(path.join(区, f), "utf8")).join("\n") });
  await page.addStyleTag({ content: w >= 768 ? ".app-content{padding:22px 26px}" : ".rail{display:none!important}" });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (window as unknown as { __画: (x: string) => Promise<void> }).__画(x), 名);
  await page.locator("#root *").first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(350);
  // 机器忙时淡入动画会晚一点走完：等有头有尾的动画都停了再量（一直转的加载动画不等）
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
  return { page, errors };
}
const 存图 = async (page: Page, 名: string, 整页 = true) => { if (process.env.ROUND_SHOT) await page.screenshot({ path: `${process.env.ROUND_SHOT}/${名}.png`, fullPage: 整页 }); };

/** 一屏里不该有的东西：不是白玻璃样子的模块、套在模块里的带边大框（输入、按钮、下拉除外）、蓝边、不是 10 的块间距、不是 32 高的按钮和筛选控件 */
const 量 = (page: Page, 电脑: boolean) => page.evaluate((电脑) => {
  const 看得见 = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const 名 = (e: Element) => `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className).trim().split(/\s+/).join(".")}`;
  const 主 = document.querySelector(".main")!;
  const 全 = [...主.querySelectorAll<HTMLElement>("*")].filter(看得见);
  const 白 = (() => { const d = document.createElement("i"); d.style.background = "var(--shell-card-bg)"; 主.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; })();
  const 块们 = 全.filter((e) => e.matches(".wmod"));
  const 变 = (k: string, v: string) => { const d = document.createElement("i"); d.style.setProperty(k, v); 主.append(d); const r = getComputedStyle(d).getPropertyValue(k); d.remove(); return r; };
  const 玻璃 = [["border-top-width", "1px", "1px"], ["border-top-style", "solid", "solid"], ["border-top-color", "var(--glass-line)"], ["border-top-left-radius", "var(--r-card)"], ["box-shadow", "var(--glass-shadow)"], ["background-image", "var(--glass)"]].map(([k, v, 定]) => [k!, 定 ?? 变(k!, v!)] as const);
  const 间隔 = parseFloat(变("width", "var(--shell-card-gap)"));
  const 控件 = "input, textarea, button, .ant-btn, .ant-input-affix-wrapper, .ant-select, .ant-picker, .ant-tag, .ant-pagination *, .ant-checkbox *, .ant-input-number";
  const 最外 = (e: Element) => e.matches(".wmod") && !e.parentElement!.closest(".wmod");
  // 最外层模块四条边一样；套在里面的不画边、不带影。交接页定位到的那张卡换浅蓝底，别的照旧
  const 坏块 = 块们.flatMap((e) => {
    const c = getComputedStyle(e);
    if (!最外(e)) return parseFloat(c.borderTopWidth) || parseFloat(c.borderLeftWidth) || c.boxShadow !== "none" ? [`里层 ${名(e)} ${c.borderTopWidth} ${c.boxShadow}`] : [];
    const 差 = 玻璃.filter(([k, v]) => !(k === "background-image" && e.matches(".ls-ho-card-focus")) && c.getPropertyValue(k) !== v).map(([k]) => `${k}=${c.getPropertyValue(k)}`);
    if (["Right", "Bottom", "Left"].some((s) => c.getPropertyValue(`border-${s.toLowerCase()}-width`) !== "1px")) 差.push("四边不齐");
    return 差.length ? [`${名(e)} ${差.join(" ")}`] : [];
  });
  const 带框 = 全.filter((e) => { if (最外(e) || e.matches(控件) || e.matches(".dl-card") || e.closest(".ant-select, .ant-btn, .ant-segmented")) return false; const c = getComputedStyle(e), r = e.getBoundingClientRect(); return ["Top", "Right", "Bottom", "Left"].every((s) => parseFloat(c.getPropertyValue(`border-${s.toLowerCase()}-width`)) >= 1 && !/rgba\(.*, 0\)|transparent/.test(c.getPropertyValue(`border-${s.toLowerCase()}-color`))) && r.width > 100 && r.height > 30; }).map(名);
  // 手机列表卡（12-26 用户：不框套框）：在模块里的不画边和底、条间一条细线；不在模块里的照旧白底细边框
  const 卡样 = [变("border-top-color", "var(--line-soft)"), 变("background-color", "var(--panel)"), 变("border-top-left-radius", "var(--r-mod)")];
  const 坏卡 = 全.filter((e) => e.matches(".dl-card")).flatMap((e) => {
    const c = getComputedStyle(e), 宽 = ["Top", "Right", "Bottom", "Left"].map((s) => c.getPropertyValue(`border-${s.toLowerCase()}-width`)).join(" ");
    const 好 = e.closest(".wmod, .set-sec")
      ? c.backgroundColor === "rgba(0, 0, 0, 0)" && (e.previousElementSibling ? 宽 === "1px 0px 0px 0px" && c.borderTopColor === 卡样[0] : 宽 === "0px 0px 0px 0px")
      : 宽 === "1px 1px 1px 1px" && c.borderTopColor === 卡样[0] && c.backgroundColor === 卡样[1] && c.borderTopLeftRadius === 卡样[2];
    return 好 ? [] : [`${名(e)} ${宽} ${c.borderTopColor} ${c.backgroundColor}`];
  });
  const 蓝 = ["--brand-line", "--brand"].map((v) => { const d = document.createElement("i"); d.style.color = `var(${v})`; 主.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const 蓝框 = 全.filter((e) => { const c = getComputedStyle(e); return !e.matches(".ant-btn-primary, .ant-checkbox-inner, .ant-checkbox, .ant-pagination-item-active, .ant-tabs-ink-bar, .inv-formula-pill, .inv-mark, .cust-level") && ((parseFloat(c.borderTopWidth) > 0 && parseFloat(c.borderLeftWidth) > 0 && 蓝.includes(c.borderTopColor)) || 蓝.some((x) => c.boxShadow.includes(x))); }).map(名);
  // 上下相邻、左右有重叠的两个最外层块：中间没有别的字（页头、页签、说明胶囊）时，空是 --shell-card-gap
  const 外块 = 块们.filter((e) => !块们.some((o) => o !== e && o.contains(e)));
  const 间距 = 外块.flatMap((a) => {
    const r = a.getBoundingClientRect();
    const 下 = 外块.map((b) => [b, b.getBoundingClientRect()] as const).filter(([b, q]) => b !== a && q.top >= r.bottom - 1 && q.left < r.right - 1 && q.right > r.left + 1).sort((x, y) => x[1].top - y[1].top)[0];
    if (!下) return [];
    const 空 = Math.round(下[1].top - r.bottom);
    const 夹 = 全.some((e) => !块们.some((o) => o.contains(e) || e.contains(o)) && e.getBoundingClientRect().top >= r.bottom - 1 && e.getBoundingClientRect().bottom <= 下[1].top + 1 && (e.textContent ?? "").trim());
    return 空 === 间隔 || 夹 || 空 > 60 ? [] : [`${名(a)} → ${名(下[0])} = ${空}`];
  });
  const 高 = 电脑 ? 全.filter((e) => e.matches(".ant-segmented, .wmod-bar .ant-select, .list-bar .ant-select, .list-bar .ant-btn, .ant-btn:not(.ant-btn-text, .ant-btn-link, .ant-btn-icon-only)") && !e.closest(".ant-select .ant-select")).filter((e) => Math.round(e.getBoundingClientRect().height) !== 32).map((e) => `${名(e)} ${e.getBoundingClientRect().height}`) : [];
  return { 间隔, 横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth, 底: getComputedStyle(document.querySelector(".shell")!).backgroundColor, 主底: getComputedStyle(主).backgroundColor, 白, 块数: 外块.length, 坏块, 带框: [...new Set(带框)], 坏卡: [...new Set(坏卡)], 蓝框: [...new Set(蓝框)], 间距: [...new Set(间距)], 高: [...new Set(高)] };
}, 电脑);

async function 查一屏(page: Page, w: number, 名: string) {
  const r = await 量(page, w >= 768);
  expect.soft(r, 名).toMatchObject({ 间隔: 10, 坏块: [], 带框: [], 坏卡: [], 蓝框: [], 间距: [], 高: [] });
  expect.soft(r.主底, `${名} 正文底：整页是一张纸（说明页也铺成一张纸）`).toBe(r.白);
  // 整页只有说明文字的页：这段话自己是一个模块（样子上面量过），标题黑字，里面不再另起一块
  if (说明页.has(名.split("-")[0]!)) expect.soft(await page.locator(".main .empty-state").evaluate((e) => {
    const i = e.appendChild(document.createElement("i")); i.style.color = "var(--ink)"; const 黑 = getComputedStyle(i).color; i.remove();
    return { 是模块: e.matches(".wmod"), 里层块: e.querySelectorAll(".wmod, .ant-card").length, 标题黑: getComputedStyle(e.querySelector(".empty-state-t")!).color === 黑 };
  }), `${名} 说明是一个模块`).toEqual({ 是模块: true, 里层块: 0, 标题黑: true });
  expect.soft(r.横滚, `${名} 页面不横滚`).toBeLessThanOrEqual(0);
  expect.soft(r.底, `${名} 页底和纸色不同`).not.toBe(r.白);
  if (!名.startsWith("跟进计划")) expect.soft(r.块数, `${名} 有白块`).toBeGreaterThan(0); // 跟进计划清单铺开、不套框
}

const 主屏 = ["开票财务", "冷项目", "放回审批", "合并申请", "疑似重复", "跟进计划", "联系人", "异议我的", "飞书消息", "重复客户处理", "离职交接", "无权限"];
const 屏们 = [...主屏, "开票", "开票空", "冷项目空", "放回审批空", "合并申请空", "疑似重复空", "疑似重复已标", "跟进计划空", "联系人空", "异议待裁", "异议手工", "异议台账", "异议空", "飞书消息空", "重复客户处理空", "离职交接空", "离职交接人多", "未打开", "找不到记录"];
for (const 名 of 屏们) it(`${名}：白玻璃模块、不框套框、间距 10、不横滚`, async () => {
  const 场: [number, 样][] = [390, 1024, 1280, 1440].map((w) => [w, {}]);
  if (主屏.includes(名)) 场.push([1440, { 深: true }], [390, { 深: true }], [1280, { 窄栏: true }], [1440, { 面板: true }]);
  for (const [w, o] of 场) {
    const { page, errors } = await 开(名, w, o);
    try {
      const 题 = `${名}-${w}${Object.keys(o).map((k) => `-${k}`).join("")}`;
      await 存图(page, 题);
      await 查一屏(page, w, 题);
      if (说明页.has(名)) expect.soft(await page.locator(".empty-state-t").evaluate((e) => getComputedStyle(e).opacity), `${题} 字看得见`).toBe("1");
      expect.soft(errors, 题).toEqual([]);
    } finally { await page.close(); }
  }
}, 120_000);

for (const w of [390, 1440]) it(`壳外的找不到页 ${w}：整页灰底、说明自己是一个白玻璃模块`, async () => {
  const { page, errors } = await 开("找不到页", w);
  try {
    await 存图(page, `找不到页-${w}`);
    const r = await page.evaluate(() => {
      const 块 = document.querySelector<HTMLElement>(".empty-state.wmod")!, c = getComputedStyle(块);
      const 变 = (k: string, v: string) => { const d = document.body.appendChild(document.createElement("i")); d.style.setProperty(k, v); const r = getComputedStyle(d).getPropertyValue(k); d.remove(); return r; };
      const 灰 = getComputedStyle(document.querySelector("#root .state-full")!);
      // --shell-gap-bg 是渐变带底色，要按 background 整写才认
      const 底样 = document.body.appendChild(document.createElement("i")); 底样.style.background = "var(--shell-gap-bg)"; const 整页底 = getComputedStyle(底样).backgroundImage; 底样.remove();
      return {
        量得: [c.borderTopWidth, c.borderTopColor, c.borderTopLeftRadius, c.boxShadow, c.backgroundImage, 灰.backgroundImage],
        应为: ["1px", 变("border-top-color", "var(--glass-line)"), 变("border-top-left-radius", "var(--r-card)"), 变("box-shadow", "var(--glass-shadow)"), 变("background-image", "var(--glass)"), 整页底],
        横滚: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(r.量得).toEqual(r.应为);
    expect(r.横滚).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 弹窗里的内容框也不画边：点开、存图、量弹窗正文里有没有带边的大框 */
const 弹们: [string, string, (p: Page) => Promise<unknown>][] = [
  ["开票财务", "改可开票金额", (p) => p.locator(".inv-edit").first().click()],
  ["开票财务", "导入核对表", (p) => p.getByRole("button", { name: "核对表没做完" }).click()],
  ["放回审批", "驳回退回", (p) => p.locator(".ls-release-main").getByRole("button", { name: "驳回" }).first().click()],
  ["合并申请", "同意合并", (p) => p.locator('[data-testid="merge-request-agree"]:visible').first().click()],
  ["异议待裁", "裁定异议", (p) => p.getByRole("button", { name: "维持" }).first().click()],
];
for (const [屏, 名, 点] of 弹们) for (const w of [390, 1280]) it(`弹窗「${名}」${w}：里面没有带边的框、不横滚`, async () => {
  const { page } = await 开(屏, w);
  try {
    await 点(page);
    await page.locator(".ant-modal-body").first().waitFor();
    await page.waitForTimeout(400);
    await 存图(page, `弹窗-${名}-${w}`, false);
    const r = await page.locator(".ant-modal-body").first().evaluate((b) => ({
      带框: [...b.querySelectorAll<HTMLElement>("div, ul, li, section")].filter((e) => { const c = getComputedStyle(e), q = e.getBoundingClientRect(); return !e.closest(".ant-input-number, .ant-select, .ant-alert, .ant-upload, .ant-btn") && ["top", "right", "bottom", "left"].every((s) => parseFloat(c.getPropertyValue(`border-${s}-width`)) >= 1) && q.width > 100 && q.height > 30; }).map((e) => e.className),
      横滚: b.scrollWidth > b.clientWidth,
    }));
    expect(r).toEqual({ 带框: [], 横滚: false });
  } finally { await page.close(); }
});
