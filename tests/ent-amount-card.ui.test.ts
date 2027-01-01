import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
import { 关着可开票格of } from "@/packs/finance/lib/invoice-closed";
/* 项目金额总览卡（1217A-179）：各角色看到哪几格、哪几格能改、关着不变、回款%、手机 390 宽。数据都是编的，不涉日期时钟 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "project-detail-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  // 教练主题（11-17）的动作：服务端那串（prisma、通知）进不了浏览器包
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
  for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新&&window.__刷新()},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", `export const 填项目结算=async(...a)=>{(window.__填结算||=[]).push(a);if(window.__填结算抛)throw new Error('断网');return window.__填结算回??{ok:true,变了:true,状态:'待确认'}};export const 确认项目结算=async(...a)=>{(window.__确认结算||=[]).push(a);await new Promise(r=>setTimeout(r,60));if(window.__确认结算抛)throw new Error('断网');return window.__确认结算回??{ok:true,变了:true,状态:'已确认',固定了提成:true}};export const 撤销项目结算确认=async(...a)=>{(window.__撤销结算||=[]).push(a);if(window.__撤销结算抛)throw new Error('断网');return window.__撤销结算回??{ok:true,变了:true,状态:'待确认',退回提成:1}};export const 改项目已开票金额=async(...a)=>{(window.__改开票||=[]).push(a);return window.__改开票回??{ok:true,变了:true,状态:'已确认'}};`));
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `const f=${空跑};export const 改项目节点=async(...a)=>{(window.__改节点||=[]).push(a);return window.__改节点回??{ok:true}},记完成节点被拦=async(...a)=>{(window.__被拦||=[]).push(a)},终止项目进程=async(...a)=>{(window.__终止||=[]).push(a);return{ok:true}},勾项目交付=f,勾项目已开票=async(...a)=>{(window.__开票||=[]).push(a);return window.__开票回??{ok:true,变了:true}},删除项目=f,放回项目公海=f,领取项目=f,记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return window.__记沟通回??{ok:true,followUpId:'fx'}},判MQLAction=f,线索初判Action=f,市场复核Action=f,销售终验Action=f,总管理终判Action=f,销售认领Action=f,撤回验证Action=f,编辑项目=async(...a)=>{(window.__编辑||=[]).push(a);return window.__编辑回||{ok:true}},改项目画像Action=async(...a)=>{(window.__画像存||=[]).push(a);return window.__画像回||{ok:true}},改项目沟通=async(...a)=>{(window.__改沟通||=[]).push(a);return window.__改沟通回??{ok:true}},删项目沟通=async(...a)=>{(window.__删沟通||=[]).push(a);return{ok:true}},加项目组员=f,换项目组员角色=f,移出项目组员=f;`));
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=async(...a)=>{(window.__存底价||=[]).push(a);if(window.__存底价抛)throw new Error('断网');return window.__存底价回??{ok:true,变了:true}},存提成分配=f,更正实际提成=f;`);
  // 定时分配（11-17）改 / 取消 / 现在分：服务端那串（prisma、通知）进不了浏览器包
  stub(/schedule-actions$|(^|\/)schedule-actions$/, 补全动作桩("src/actions/schedule-actions.ts", `const f=${空跑};export const 改定时分配=f,取消定时分配=f,定时分配现在分=f;`));
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=async(...a)=>{(window.__记回款||=[]).push(a);return window.__记回款回??{ok:true}},删回款=async(...a)=>{(window.__删回款||=[]).push(a);return window.__删回款回??{ok:true}}; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/actions/project-readonly-card-actions.ts", "export const 打开客户只读卡Action=async(...a)=>{(window.__开卡||=[]).push(a);return window.__卡结果??{ok:false,error:'打不开'}};"));
  stub(/contract-actions$/, 补全动作桩("src/actions/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
  stub(/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/follow-draft-actions$/, `export const parseFollowUpDraft=async()=>({ok:false,error:"未启用"});`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=async(...a)=>{(window.__身份存||=[]).push(a);return{ok:true}},解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=async(...a)=>{(window.__角色存||=[]).push(a);return{ok:true}},解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/favorite-actions$|^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {合并桥} from '@/components/customer/merge-bridge';    import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import ProjectRoster from '@/components/ProjectRoster';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {项目画像项,字典定义} from '@/lib/biz-core/dict-kinds';
    const root=createRoot(document.getElementById('root'));
    const 长='超长项目名字'.repeat(8), 串='X'.repeat(90);
    /* 11-01 权限只认业务角色：「项目转让」按 能转让 给（总管理 / 上级），fixture 里看的人能转让 */
    const 基={id:'p1',name:长,remark:null,amount:1234567.89,currency:'CNY',customer:{id:'c1',name:'超长客户名'+串,school:'某某超长公司名有限公司'.repeat(4)},contact:{id:'k1',name:'张三',position:'采购总监兼华东大区负责人'},
      来源线索:{name:'线索'+串,convertedAt:'2000-10-01'},原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'组长甲',creatorName:'组长甲',createdAt:'2000-10-01T00:00:00.000Z',historyOwners:['乙','丙'],
      phase:'订单',node:'生产备货',result:null,exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:false,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],
      nextStepAt:'2000-11-01',回收日:null,expectedDealAt:'2000-12-01',要下一步:true,必填:null,不给推:null,能改节点:true,能转让:true,
      balanceSettled:false,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:false,acceptancePassedBy:null,acceptancePassedAt:null,
      logs:[{id:'l1',at:'2000-10-02T00:00:00.000Z',who:'组长甲',from:{phase:'商机',node:'首款支付'},to:{phase:'订单',node:'生产备货'},reason:'原因'+串,category:null,kind:'node',transfer:null}],
      followUps:[{id:'f1',type:'PHONE',content:'沟通内容'+串,occurredAt:'2000-10-03T00:00:00.000Z',who:'组长甲',node:'生产备货',code:'FUL0001',提醒:null}],
      members:[{id:'m1',userId:'u2',name:'组员'+串,roleId:null,inviteStatus:'JOINED'}],删前清点:{留痕:1,组员:1,沟通:1}};
    const 提成={币种:'CNY',成交金额:1234567.89,项目底价:1000000,比例:{底价比例:2,溢价比例:30},范围:'外贸',预估:{成交金额:1234567.89,项目底价:1000000,项目溢价:234567.89,底价提成:20000,溢价提成:70370.37,合计:90370.37},实际:null,
      每人:[{userId:'qa',比例:60,金额:54222.22,组长:true,name:'组长甲'},{userId:'u2',比例:40,金额:36148.15,组长:false,name:'组员'+串}],能改:true,能填底价:true,能更正:false,组员:[{userId:'u2',name:'组员'+串}],分配:{u2:40}};
    const 详情=(企业)=><ProjectDetail p={{...基,企业版:企业,能记沟通:企业,提成:企业?提成:null,...(企业?{项目来源:{name:'渠道'+串,跟客户:true},channelId:null,已立项天数:28,渠道们:[],aiEnabled:true,level:'A',所在地:{addrCountry:'中国',addrProvince:'广东省',addrCity:'深圳市'+'市'.repeat(30),addrDistrict:'南山区',location:'科技园'+串}}:{})}} 能改={true} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={企业?{们:[],能发:true,默认:{默认类型:'中度卡点',默认影响:'短期不影响'},原因们:['价格']}:null}/>;
    const 包=(x)=><ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>{x}</BusinessProvider></App></ConfigProvider>;
    window.__render=(企业)=>root.render(包(详情(企业)));
    /* 同步画完再返回：不然 摆 之后立刻读到的还是上一份数据的页面 */
    window.__over=(x,能改=true)=>flushSync(()=>root.render(包(<ProjectDetail p={{...详情(true).props.p,...x}} 能改={能改} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={{们:[],能发:true,默认:{默认类型:'中度卡点',默认影响:'短期不影响'},原因们:['价格']}}/>)));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
const 抄本: Record<string, string[]> = {};
afterAll(async () => {
  await browser?.close();
  // 对拍用：AMT_DUMP=路径 时把各角色 × 开关的格表写出来，在旧代码和新代码上各跑一次再 diff
  if (process.env.AMT_DUMP) (await import("node:fs")).writeFileSync(process.env.AMT_DUMP, JSON.stringify(抄本, null, 1));
});
async function open(宽 = 1366) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://proj.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() });
  /* 真页面 projects/[id]/page.tsx 引的几份，同它的顺序（时间线样式是 T-0727 拆出来的，不载手机上会被撑宽） */
  for (const f of ["../../components/customer/detail-1210", "projects/[id]/contract-card", "projects/[id]/timeline", "projects/[id]/proof-card", "projects/[id]/fee-card"]) await page.addStyleTag({ content: 读样式文件(`(app)/${f}.css`) });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: (x: boolean) => void }).__render(true));
  await page.getByText("进程变更").first().waitFor();
  return { page, errors };
}
type 页 = import("playwright").Page;
const 摆 = (page: 页, x: object, 能改 = true) => page.evaluate(([v, g]) => (window as unknown as { __over: (x: object, g: boolean) => void }).__over(v as object, g as boolean), [{ 项目来源: null, ...x }, 能改]);

/* ---------- 各角色的服务端数据（和 load.ts 按身份给的一致：创建人只读 / 市场管理遮金额 = 钱不给，不给 结算 / 提成 / 回款们 / 已开票） ---------- */
const 成交钱 = { contractAmount: 80000, contractCurrency: "CNY", depositAmount: 5000, depositCurrency: "CNY", dealDemand: null, brokerFee: 1000, otherFee: null };
const 回款们 = [{ id: "r1", paidAt: "2000-01-02", currency: "CNY", amount: 30000, createdAt: "2000-01-02T00:00:00.000Z", userName: "财务甲" }, { id: "r2", paidAt: "2000-01-03", currency: "CNY", amount: 20000, createdAt: "2000-01-03T00:00:00.000Z", userName: "财务甲" }];
const 结算基 = { 订单: true, 金额: 100000, 币种: "CNY", 状态: "待确认", 确认人: null, 确认于: null, 已开票金额: 40000, 已开票币种: "CNY", 可开票金额: 79000, 开票比: 50.6, 底价: { 值: 50000, 币种: "CNY", 已固定: false }, 能填: false, 能撤销: false };
const 已开票基 = { 勾了: false, 谁: null, 何时: null, 能勾: false, 取消不给: null };
const 提成基 = { 币种: "CNY", 成交金额: 100000, 项目底价: 50000, 比例: { 底价比例: 2, 溢价比例: 30 }, 范围: "外贸", 预估: { 成交金额: 100000, 项目底价: 50000, 项目溢价: 50000, 底价提成: 1000, 溢价提成: 15000, 合计: 16000 }, 实际: null, 每人: [{ userId: "qa", 比例: 100, 金额: 16000, 组长: true, name: "组长甲" }], 能改: false, 能填底价: false, 能更正: false, 组员: [], 分配: {} };
const 钱数据 = { 成交钱, 回款们, 已开票: 已开票基 };
/** 各角色：能改 = 页面能就地改；其余是服务端按身份给的 */
const 角色们: Record<string, { 能改: boolean; 数据: object }> = {
  负责人销售: { 能改: true, 数据: { ...钱数据, 提成: { ...提成基, 能填底价: true }, 结算: { ...结算基 } } },
  销售管理: { 能改: true, 数据: { ...钱数据, 提成: { ...提成基, 能改: true, 能填底价: true }, 结算: { ...结算基 }, 已开票: { ...已开票基, 能勾: true } } },
  总管理: { 能改: true, 数据: { ...钱数据, 提成: { ...提成基, 能改: true, 能更正: true }, 结算: { ...结算基, 能填: true, 能撤销: true }, 已开票: { ...已开票基, 能勾: true } } },
  财务名单: { 能改: true, 数据: { ...钱数据, 提成: { ...提成基 }, 结算: { ...结算基, 能填: true }, 已开票: { ...已开票基, 能勾: true } } },
  只读管理员: { 能改: false, 数据: { ...钱数据, 提成: { ...提成基 }, 结算: { ...结算基 } } },
  创建人只读: { 能改: false, 数据: { 钱不给: true, amount: 0, 成交钱, 提成: null } },
  市场管理: { 能改: false, 数据: { 钱不给: true, amount: 0, 成交钱, 提成: null } },
};
const 去结算 = (d: object) => { const { 结算: _x, ...余 } = d as Record<string, unknown>; void _x; return 余; };

/** 页面上金额相关行的「键 | 能不能改 | 行内按钮」，按页面顺序（只认金额那几个键，别的行不管） */
const 抄格 = (page: 页) => page.evaluate(() => {
  const 键们 = ["提成总额", "预计成交金额", "金额", "结算金额", "结算币种", "结算底价", "项目底价", "结算状态", "定金金额", "合同金额", "居间费", "其他费用", "可开票金额", "已开票金额", "开票%", "已开票", "当前回款", "合同与财务"];
  const 出: string[] = [];
  for (const r of Array.from(document.querySelectorAll(".proj-side .proj-info-row"))) {
    const k = r.querySelector(".proj-info-k")?.textContent?.trim() ?? "";
    const 钮们 = Array.from(r.querySelectorAll("button")).map((b) => b.getAttribute("data-testid") || b.getAttribute("aria-label") || (b.textContent ?? "").trim()).filter((t) => !/^改/.test(t) || t.startsWith("改已开票")).filter((t) => t !== "proj-commission-jump" && t !== "proj-pay-jump");
    const 勾 = r.querySelector("input[type=checkbox]") as HTMLInputElement | null;
    if (!k && r.getAttribute("data-testid") === "proj-settle-actions") { 出.push(`操作|${钮们.join(",")}`); continue; }
    if (!键们.includes(k)) continue;
    出.push(`${k}|${r.querySelector(".proj-inline-pen") ? "可改" : "只读"}|${钮们.join(",")}${勾 ? (勾.disabled ? "|勾禁" : "|勾可") : ""}`);
  }
  return 出;
});
const 去新增 = (行们: string[]) => 行们.filter((x) => !x.startsWith("提成总额|"));
const 表 = (行们: string[]) => [...行们].sort();

describe("项目金额总览卡", () => {
  it("抄表（只记录不断言，对拍旧代码用）：各角色 × 开关的金额格", async () => {
    const { page } = await open();
    try {
      for (const [名, 角] of Object.entries(角色们)) {
        await 摆(page, 去结算(角.数据), 角.能改); await page.locator(".proj-side").waitFor(); 抄本[`${名}｜关`] = await 抄格(page);
        await 摆(page, 角.数据, 角.能改); await page.locator(".proj-side").waitFor(); 抄本[`${名}｜开`] = await 抄格(page);
      }
    } finally { await page.close(); }
  }, 120_000);

  it("关着（没有结算）：没有这张卡，各行回到原位，每个角色的金额格和改之前一样", async () => {
    const { page, errors } = await open();
    try {
      for (const [名, 角] of Object.entries(角色们)) {
        await 摆(page, 去结算(角.数据), 角.能改);
        await page.locator(".proj-side").waitFor();
        expect(await page.getByTestId("proj-amount-card").count(), 名).toBe(0);
        const 行们 = await 抄格(page);
        expect(行们.some((x) => x.startsWith("提成总额")), 名).toBe(false);
        expect(行们.some((x) => x.startsWith("结算")), 名).toBe(false);
        if (角.数据 && (角.数据 as { 钱不给?: boolean }).钱不给) expect(行们, 名).toEqual([]);
        else {
          expect(行们.map((x) => x.split("|")[0]), 名).toEqual(["金额", "定金金额", "合同金额", "居间费", "其他费用", "可开票金额", "当前回款", "已开票"]);
          const 改 = 行们.filter((x) => x.includes("|可改|")).map((x) => x.split("|")[0]);
          expect(改, 名).toEqual(角.能改 ? ["金额", "定金金额", "合同金额", "居间费", "其他费用"] : []);
        }
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("开着：固定顺序、每个格只出现一次；各角色看到哪几格、哪几格能改，和关着那一格的判断逐格一致", async () => {
    const { page, errors } = await open();
    try {
      const 全顺序 = ["提成总额", "预计成交金额", "结算金额", "结算币种", "结算底价", "结算状态", "定金金额", "合同金额", "居间费", "其他费用", "可开票金额", "已开票金额", "开票%", "操作", "已开票", "当前回款"];
      const 期望: Record<string, string[]> = {
        // 键|能不能改|按钮
        负责人销售: ["提成总额|只读|", "预计成交金额|只读|", "结算金额|只读|", "结算币种|只读|", "结算底价|只读|", "结算状态|只读|", "定金金额|可改|", "合同金额|可改|", "居间费|可改|", "其他费用|可改|", "可开票金额|只读|", "已开票金额|只读|", "开票%|只读|", "已开票|只读||勾禁", "当前回款|只读|"],
        销售管理: ["提成总额|只读|", "预计成交金额|只读|", "结算金额|只读|", "结算币种|只读|", "结算底价|只读|", "结算状态|只读|", "定金金额|可改|", "合同金额|可改|", "居间费|可改|", "其他费用|可改|", "可开票金额|只读|", "已开票金额|只读|", "开票%|只读|", "已开票|只读||勾可", "当前回款|只读|"],
        总管理: ["提成总额|只读|", "预计成交金额|只读|", "结算金额|只读|", "结算币种|只读|", "结算底价|只读|", "结算状态|只读|", "定金金额|可改|", "合同金额|可改|", "居间费|可改|", "其他费用|可改|", "可开票金额|只读|", "已开票金额|只读|", "开票%|只读|", "操作|proj-settle-fill,proj-settle-confirm", "已开票|只读||勾可", "当前回款|只读|"],
        财务名单: ["提成总额|只读|", "预计成交金额|只读|", "结算金额|只读|", "结算币种|只读|", "结算底价|只读|", "结算状态|只读|", "定金金额|可改|", "合同金额|可改|", "居间费|可改|", "其他费用|可改|", "可开票金额|只读|", "已开票金额|只读|", "开票%|只读|", "操作|proj-settle-fill,proj-settle-confirm", "已开票|只读||勾可", "当前回款|只读|"],
        只读管理员: ["提成总额|只读|", "预计成交金额|只读|", "结算金额|只读|", "结算币种|只读|", "结算底价|只读|", "结算状态|只读|", "定金金额|只读|", "合同金额|只读|", "居间费|只读|", "其他费用|只读|", "可开票金额|只读|", "已开票金额|只读|", "开票%|只读|", "已开票|只读||勾禁", "当前回款|只读|"],
        创建人只读: [],
        市场管理: [],
      };
      for (const [名, 角] of Object.entries(角色们)) {
        await 摆(page, 角.数据, 角.能改);
        await page.locator(".proj-side").waitFor();
        const 行们 = await 抄格(page);
        if (期望[名].length) expect(await page.getByTestId("proj-amount-card").count(), 名).toBe(1);
        else expect(await page.getByTestId("proj-amount-card").count(), 名).toBe(0);
        // 操作行的按钮和键
        expect(行们.map((x) => x.replace(/\|.*$/, "")), 名).toEqual(期望[名].map((x) => x.replace(/\|.*$/, "")));
        expect(行们, 名).toEqual(期望[名]);
        // 每格只出现一次、顺序固定
        expect(new Set(行们.map((x) => x.split("|")[0])).size, 名).toBe(行们.length);
        const 序 = 行们.map((x) => 全顺序.indexOf(x.split("|")[0]));
        expect(序, 名).toEqual([...序].sort((a, b) => a - b));
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("开着 vs 关着：同一角色同一份数据，卡里没有多出也没有少掉旧的格（只多提成总额、结算那几行）、能改的一样", async () => {
    const { page, errors } = await open();
    try {
      for (const [名, 角] of Object.entries(角色们)) {
        if ((角.数据 as { 钱不给?: boolean }).钱不给) continue;
        await 摆(page, 去结算(角.数据), 角.能改);
        await page.locator(".proj-side").waitFor();
        const 关 = 去新增(await 抄格(page)).filter((x) => !x.startsWith("操作"));
        await 摆(page, 角.数据, 角.能改);
        await page.getByTestId("proj-amount-card").waitFor();
        const 开 = 去新增(await 抄格(page)).filter((x) => !x.startsWith("操作") && !/^(结算|已开票金额|开票%)/.test(x));
        // 「金额」在开着时叫「预计成交金额」且订单阶段只读
        const 关改 = 关.map((x) => x.replace(/^金额\|可改/, "预计成交金额|只读").replace(/^金额\|/, "预计成交金额|"));
        expect(表(开), 名).toEqual(表(关改));
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("提成总额：只读，能看提成的人才有（财务也有，T-0723）；没有提成卡的没有；固定了用实际；点「提成卡」跳过去", async () => {
    const { page, errors } = await open();
    try {
      await 摆(page, 角色们.总管理.数据);
      const 行 = page.getByTestId("proj-amount-commission");
      expect(await 行.innerText()).toMatch(/提成总额\s*¥\s*16,000/);
      expect(await 行.locator(".proj-inline-pen").count()).toBe(0);
      await 摆(page, { ...角色们.总管理.数据, 提成: { ...提成基, 实际: { ...提成基.预估, 合计: 12345, 比例: 提成基.比例, 固定于: "2000-01-04T00:00:00.000Z" } } });
      expect(await page.getByTestId("proj-amount-commission").innerText()).toMatch(/¥\s*12,345/);
      await 摆(page, { ...角色们.总管理.数据, 提成: { ...提成基, 预估: null } });
      expect(await page.getByTestId("proj-amount-commission").innerText()).toMatch(/提成总额\s*—/);
      await 摆(page, 角色们.财务名单.数据);
      expect(await page.getByTestId("proj-amount-commission").innerText()).toMatch(/提成总额\s*¥\s*16,000/);
      await 摆(page, { ...角色们.财务名单.数据, 提成: null });
      expect(await page.getByTestId("proj-amount-commission").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it.each([1024, 1280, 1440, 390])("当前回款带「已退」：%i 宽窄栏里整段换行，段内不断字、不重叠", async (宽) => {
    const { page, errors } = await open(宽);
    try {
      await 摆(page, { ...角色们.总管理.数据, 回款已退: [{ paymentId: "r1", currency: "CNY", amount: 20000 }] });
      const 行 = page.locator(".proj-info-row", { has: page.getByTestId("proj-pay-refunded") });
      await 行.waitFor();
      const 坏 = await 行.evaluate((r) => {
        const 出: string[] = [];
        for (const w of [300, 260, 230, 200]) {
          (r as HTMLElement).style.width = `${w}px`;
          const 段 = [...r.children].filter((c) => !c.classList.contains("proj-info-k"));
          const 框 = 段.map((c) => c.getBoundingClientRect());
          段.forEach((c, i) => { if (c.tagName !== "BUTTON" && 框[i].height > 40) 出.push(`${w}:断字:${c.textContent}`); });
          框.forEach((a, i) => 框.slice(i + 1).forEach((b) => { if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) 出.push(`${w}:重叠:${段[i].textContent}`); }));
        }
        return 出;
      });
      expect(坏).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it.each([1024, 1440])("三种币的当前回款又带「已退」：%i 宽窄栏里金额换行，不伸出卡片", async (宽) => {
    const { page, errors } = await open(宽);
    try {
      const 回款们三 = ([["USD", 12345678.9], ["CNY", 23456789], ["EUR", 9999999.5]] as const).map(([c, n], i) => ({ id: `r${i}`, paidAt: "2000-01-02", currency: c, amount: n, createdAt: "2000-01-02T00:00:00.000Z", userName: "财务甲" }));
      await 摆(page, { ...角色们.总管理.数据, 回款们: 回款们三, 回款已退: [{ paymentId: "r1", currency: "CNY", amount: 20000 }] });
      const 行 = page.locator(".proj-info-row", { has: page.getByTestId("proj-pay-refunded") });
      await 行.waitFor();
      for (const w of [300, 260, 230]) {
        const 出 = await 行.evaluate((r, w) => {
          (r as HTMLElement).style.width = `${w}px`;
          const 右 = r.getBoundingClientRect().right;
          return [...r.querySelectorAll("*")].filter((c) => c.getBoundingClientRect().right > 右 + 1).map((c) => `${w}:${c.textContent}`);
        }, w);
        expect(出).toEqual([]);
        if (process.env.SHOT_DIR) await 行.screenshot({ path: `${process.env.SHOT_DIR}/1229-财务小件-${宽}-${w}.png` });
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it.each([1440, 1024, 390])("三种币到账加三种币退款：%i 宽「已退」的字不伸出卡片内容区、每段数字不拆", async (宽) => {
    const { page, errors } = await open(宽);
    try {
      const 币 = [["CNY", 100000], ["USD", 15000], ["EUR", 12000]] as const;
      const 回款们 = 币.map(([c, n], i) => ({ id: `r${i}`, paidAt: "2000-01-02", currency: c, amount: n * 8, createdAt: "2000-01-02T00:00:00.000Z", userName: "财务甲" }));
      await 摆(page, { ...角色们.总管理.数据, 回款们, 回款已退: 币.map(([c, n], i) => ({ paymentId: `r${i}`, currency: c, amount: n })) });
      const 退 = page.getByTestId("proj-pay-refunded");
      await 退.waitFor();
      const 量 = await 退.evaluate((e) => {
        const 体 = e.closest(".ant-card-body") as HTMLElement;
        const 内右 = 体.getBoundingClientRect().right - parseFloat(getComputedStyle(体).paddingRight);
        const 范 = document.createRange();
        范.selectNodeContents(e);
        return {
          超: Math.max(...[...范.getClientRects()].map((r) => r.right)) - 内右,
          段行数: [...e.querySelectorAll(".proj-money-seg")].map((x) => x.getClientRects().length + (x.getBoundingClientRect().height > 40 ? 1 : 0)),
        };
      });
      expect(量.超).toBeLessThanOrEqual(0.5);
      expect(量.段行数).toEqual([1, 1, 1]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("回款%：同币种照算（超过 100% 照实写）、不同币种写「—」、没分母写「—」、分母先用已确认的结算金额再用合同金额", async () => {
    const { page, errors } = await open();
    try {
      const 百分 = async (x: object) => { await 摆(page, { ...角色们.总管理.数据, ...x }); return (await page.getByTestId("proj-pay-pct").innerText()).trim(); };
      const 确 = { ...结算基, 状态: "已确认" };
      // 回款合计 50000；结算金额待确认不当分母 → 用合同金额 80000 → 62.5%
      expect(await 百分({})).toBe("62.5%");
      // 已确认的结算金额 100000 → 50%
      expect(await 百分({ 结算: 确 })).toBe("50%");
      // 结算金额没有，用合同金额 80000 → 62.5%
      expect(await 百分({ 结算: { ...确, 金额: null } })).toBe("62.5%");
      // 超过 100%
      expect(await 百分({ 结算: { ...确, 金额: 25000 } })).toBe("200%");
      // 币种不同：结算美元，回款人民币
      expect(await 百分({ 结算: { ...确, 币种: "USD" } })).toBe("—");
      expect(await page.getByTestId("proj-pay-pct").getAttribute("data-tip")).toBe("币种不同，不计算百分比");
      // 回款里混了两种币
      expect(await 百分({ 回款们: [...回款们, { id: "r3", paidAt: "2000-01-04", currency: "USD", amount: 10, createdAt: "2000-01-04T00:00:00.000Z", userName: "财务甲" }] })).toBe("—");
      // 没分母：结算金额、合同金额都没填
      expect(await 百分({ 结算: { ...确, 金额: null }, 成交钱: { ...成交钱, contractAmount: null } })).toBe("—");
      expect(await page.getByTestId("proj-pay-pct").getAttribute("data-tip")).toBe("结算金额和合同金额都没填，不算回款%");
      // 已确认结算的币种没填：照实写，不说「都没填」
      expect(await 百分({ 结算: { ...确, 币种: null } })).toBe("—");
      expect(await page.getByTestId("proj-pay-pct").getAttribute("data-tip")).toBe("结算币种没填，不算回款%");
      // 不在订单阶段：库里留着的已确认结算不当分母（用合同金额 → 62.5%）
      expect(await 百分({ phase: "商机", 结算: { ...确, 订单: false } })).toBe("62.5%");
      // 没有回款：不摆百分比、也不摆「回款卡」跳转，当前回款写「—」
      await 摆(page, { ...角色们.总管理.数据, 回款们: [] });
      expect(await page.getByTestId("proj-pay-pct").count()).toBe(0);
      expect(await page.getByTestId("proj-pay-jump").count()).toBe(0);
      await 摆(page, { ...角色们.总管理.数据 });
      expect(await page.getByTestId("proj-pay-jump").count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("回款%：多份生效合同币种多于 1 种、又没有已确认的结算 = 「—」＋悬停「币种不同」；有已确认结算不受影响", async () => {
    const { page, errors } = await open();
    try {
      const 卡 = (合计: { 币种: string; 数: number }[]) => ({ projectId: "p1", 合同们: [], 合计, 能写: false, 结算已确认: false, 项目格: { 数: null, 币: null } });
      const 两币 = 卡([{ 币种: "CNY", 数: 80000 }, { 币种: "USD", 数: 10000 }]);
      const 读 = async (x: object) => { await 摆(page, { ...角色们.总管理.数据, ...x }); const g = page.getByTestId("proj-pay-pct"); return [(await g.innerText()).trim(), await g.getAttribute("data-tip")]; };
      // 回款 50000，合同主币种 80000：改前会写 62.5%（美元那份一分没回）
      expect(await 读({ 合同卡: 两币 })).toEqual(["—", "币种不同，不计算百分比"]);
      expect((await 读({ 合同卡: 卡([{ 币种: "CNY", 数: 80000 }]) }))[0]).toBe("62.5%");
      expect((await 读({ 合同卡: 两币, 结算: { ...结算基, 状态: "已确认" } }))[0]).toBe("50%");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("回款%那格不收缩、不省略：1280、1440 宽 + 十位数美元，格内 scrollWidth ≤ clientWidth；三种币并列时「—」看得见；390 宽不横滚", async () => {
    const 币们 = [["USD", 1234567890.12], ["CNY", 234567.89], ["EUR", 99999.5]] as const;
    const 大回款 = [{ id: "r1", paidAt: "2000-01-02", currency: "USD", amount: 1234567890.12, createdAt: "2000-01-02T00:00:00.000Z", userName: "财务甲" }];
    const 三币回款 = 币们.map(([c, n], i) => ({ id: `r${i}`, paidAt: "2000-01-02", currency: c, amount: n, createdAt: "2000-01-02T00:00:00.000Z", userName: "财务甲" }));
    const 美元数据 = { ...角色们.总管理.数据, 成交钱: { ...成交钱, contractAmount: 1234567890.12, contractCurrency: "USD" }, 结算: { ...结算基, 状态: "已确认", 金额: 1234567890.12, 币种: "USD" }, 回款们: 大回款 };
    for (const 宽 of [1280, 1440, 390]) {
      const { page, errors } = await open(宽);
      try {
        for (const [数据, 期望] of [[美元数据, "100%"], [{ ...美元数据, 回款们: 三币回款 }, "—"]] as const) {
          await 摆(page, 数据);
          const 格 = page.getByTestId("proj-pay-pct");
          await 格.waitFor();
          expect((await 格.innerText()).trim()).toBe(期望);
          expect(await 格.evaluate((e) => ({ 溢出: e.scrollWidth > e.clientWidth, 缩: e.getBoundingClientRect().width < 10 }))).toEqual({ 溢出: false, 缩: false });
          // 格内文字完整可见（没被省略号截断）
          expect(await 格.evaluate((e) => getComputedStyle(e).textOverflow)).not.toBe("ellipsis");
        }
        const 窗 = await page.evaluate(() => ({ 文档: document.documentElement.scrollWidth, 窗: window.innerWidth }));
        expect(窗.文档).toBeLessThanOrEqual(窗.窗);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 120_000);

  it("金额核实那行紧跟预计成交金额（开着：在卡里预计成交下面；关着：位置不变，也在预计成交下面），可见可改不变", async () => {
    const { page, errors } = await open();
    try {
      const 序 = () => page.locator(".proj-info-k, [data-testid=proj-amount-pending] > span:first-child").evaluateAll((es) => es.map((e) => (e.textContent ?? "").trim()).filter((t) => t === "预计成交金额" || t === "金额" || t === "金额核实"));
      const 核 = { 待核: true, 能切: true };
      await 摆(page, { ...角色们.总管理.数据, 金额待核: 核 });
      expect(await 序()).toEqual(["预计成交金额", "金额核实"]);
      // 紧挨着：预计成交金额行的下一行就是金额核实
      expect(await page.getByTestId("proj-amount-pending").evaluate((e) => (e.previousElementSibling?.textContent ?? "").startsWith("预计成交金额"))).toBe(true);
      expect(await page.getByTestId("proj-amount-pending-toggle").innerText()).toContain("取消待核");
      await 摆(page, { ...角色们.总管理.数据, 金额待核: { 待核: false, 能切: false } });
      expect(await page.getByTestId("proj-amount-pending").count()).toBe(0);
      // 关着（没有结算）
      await 摆(page, { ...去结算(角色们.总管理.数据), 金额待核: 核 });
      expect(await 序()).toEqual(["金额", "金额核实"]);
      expect(await page.getByTestId("proj-amount-pending").evaluate((e) => (e.previousElementSibling?.textContent ?? "").startsWith("金额"))).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("非订单阶段（结算只带开关）：没有结算那几行，其余格照摆、顺序不乱", async () => {
    const { page, errors } = await open();
    try {
      await 摆(page, { ...角色们.总管理.数据, phase: "商机", node: "方案报价", 结算: { ...结算基, 订单: false } });
      await page.getByTestId("proj-amount-card").waitFor();
      expect((await 抄格(page)).map((x) => x.split("|")[0])).toEqual(["提成总额", "预计成交金额", "定金金额", "合同金额", "居间费", "其他费用", "可开票金额", "已开票", "当前回款"]);
      // 订单之前预计成交金额还能改
      expect((await 抄格(page)).find((x) => x.startsWith("预计成交金额"))).toContain("|可改|");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("手机 390 宽：一列排、不横滚，卡里的格能点到改", async () => {
    const { page, errors } = await open(390);
    try {
      await 摆(page, { ...角色们.总管理.数据, 项目来源: null });
      await page.getByTestId("proj-amount-card").waitFor();
      const 宽 = await page.evaluate(() => ({ 文档: document.documentElement.scrollWidth, 窗: window.innerWidth}));
      expect(宽.文档).toBeLessThanOrEqual(宽.窗);
      expect(await page.locator('[data-testid="proj-amount-card"] .proj-info-row').evaluateAll((rs) => rs.filter((r) => r.scrollWidth > r.clientWidth + 1).length)).toBe(0);
      const 行框们 = await page.locator('[data-testid="proj-amount-card"] .proj-info-row').evaluateAll((rs) => rs.map((r) => r.getBoundingClientRect()).filter((b) => b.width > 0 /* 没填的收着，不算 */).map((b) => ({ 左: Math.round(b.left), 右: Math.round(b.right) })));
      expect(new Set(行框们.map((b) => b.左)).size).toBe(1); // 一列
      expect(Math.max(...行框们.map((b) => b.右))).toBeLessThanOrEqual(宽.窗);
      // 点得到：定金金额的笔点开出框
      await page.locator('[data-testid="proj-amount-card"]').getByRole("button", { name: "改定金金额" }).click();
      await page.locator('[data-testid="proj-amount-card"]').getByLabel("定金金额").first().waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);
});

/* E-1601 第 4 条：总览是「项目资料」下面单独一张卡，不夹在资料里；没填的收起 */
describe("总览单独成卡（E-1601）", () => {
  const 题 = (page: 页) => page.locator(".proj-side > .proj-fold > .ant-card > .ant-card-head .ant-card-head-title").allInnerTexts();
  const 空钱 = { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null, brokerFee: null, otherFee: null };
  it("紧跟在项目卡后面、自己能收起；金额格只在新卡里，合同状态和预计成交日期留在项目卡；关着没有这张卡", async () => {
    const { page, errors } = await open();
    try {
      const 新字段 = { 项目新字段: { contractStatus: null, painPoints: null } };
      await 摆(page, { ...角色们.总管理.数据, ...新字段 });
      const 卡 = page.getByTestId("proj-amount-card");
      await 卡.waitFor();
      expect((await 题(page)).slice(0, 2)).toEqual(["项目", "项目金额总览"]);
      const 键们 = (c: import("playwright").Locator) => c.locator(".proj-info-k").allTextContents();
      const 项目卡 = page.locator(".proj-side > .proj-fold").first();
      const 资料 = await 键们(项目卡), 总览 = await 键们(卡);
      for (const k of ["合同状态", "预计成交日期", "需求描述"]) { expect(资料, k).toContain(k); expect(总览, k).not.toContain(k); }
      for (const k of ["提成总额", "预计成交金额", "定金金额", "合同金额", "签约日期", "可开票金额", "已开票", "当前回款"]) { expect(总览, k).toContain(k); expect(资料, k).not.toContain(k); }
      await page.getByRole("button", { name: "收起项目金额总览" }).click();
      await page.getByRole("button", { name: "展开项目金额总览" }).waitFor();
      await 摆(page, { ...去结算(角色们.总管理.数据), ...新字段 });
      expect(await 题(page)).not.toContain("项目金额总览");
      await 摆(page, 角色们.创建人只读.数据, false);
      expect(await 题(page)).not.toContain("项目金额总览");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);
  it.each([[1440, "鼠标"], [1280, "回车"], [390, "鼠标"]] as const)("卡收着时点头部「没填底价」（%ipx，%s）：卡先展开，关掉填结算框后结算块就在眼前", async (宽, 法) => {
    const { page, errors } = await open(宽);
    try {
      await 摆(page, { ...角色们.总管理.数据, 结算: { ...结算基, 能填: true, 底价: { 值: null, 币种: null, 已固定: false } }, 底价提示: { 能填: true } });
      await page.getByRole("button", { name: "收起项目金额总览" }).click();
      const 块 = page.locator("#proj-settle");
      await 块.waitFor({ state: "hidden" });
      const 钮 = page.locator(".proj-head").getByRole("button", { name: "没填结算底价", exact: true });
      if (法 === "回车") await 钮.press("Enter"); else await 钮.click();
      const 框 = page.locator(".proj-settle-modal");
      await 框.getByText("改结算", { exact: true }).waitFor();
      await 块.waitFor({ state: "visible" });
      await 框.getByRole("button", { name: /取\s*消/ }).click();
      await page.getByRole("button", { name: "收起项目金额总览" }).waitFor();
      await expect.poll(() => 块.evaluate((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.top < innerHeight; }), { timeout: 3000 }).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
  it("空值收进「展开没填的 N 项」，没有「合同与财务」折叠行；提成没算出来不摆「提成卡」；展开后写「—」、能改", async () => {
    const { page, errors } = await open();
    try {
      await 摆(page, { ...角色们.总管理.数据, amount: 0, phase: "商机", node: "方案报价", 成交钱: 空钱, 回款们: [], 提成: { ...提成基, 预估: null }, 结算: { ...结算基, 订单: false, 可开票金额: null } });
      const 卡 = page.getByTestId("proj-amount-card");
      const 更多 = page.getByTestId("proj-amount-more");
      await 更多.waitFor();
      expect(await page.getByTestId("proj-money-fold").count()).toBe(0);
      expect(await page.getByTestId("proj-commission-jump").count()).toBe(0);
      const 定金 = 卡.locator('[data-empty="定金金额"]');
      expect(await 定金.isVisible()).toBe(false);
      expect(await 卡.locator('[data-empty="提成总额"]').isVisible()).toBe(false);
      await 更多.click();
      expect((await 定金.innerText()).trim()).toBe("—");
      expect(await 卡.locator('[data-empty="提成总额"]').isVisible()).toBe(true);
      await 卡.getByRole("button", { name: "改定金金额" }).click();
      await 卡.getByLabel("定金金额").first().waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);
  it("「预计成交金额」「预计成交日期」两个名字在 1366、390 宽都摆全，不截成「预计成交…」", async () => {
    for (const 宽 of [1366, 390]) {
      const { page, errors } = await open(宽);
      try {
        await 摆(page, 角色们.总管理.数据);
        await page.getByTestId("proj-amount-card").waitFor();
        const 量 = await page.locator(".proj-side .proj-info-k").evaluateAll((es) => es.filter((e) => /^预计成交/.test(e.textContent ?? "")).map((e) => ({ 字: e.textContent, 截: e.scrollWidth > e.clientWidth })));
        expect(量, String(宽)).toEqual(expect.arrayContaining([{ 字: "预计成交金额", 截: false }, { 字: "预计成交日期", 截: false }]));
        expect(量.length).toBe(2);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 120_000);
});

/* 1217A-211：「财务管理」关着，可开票金额由服务端算好给（成交钱.关着可开票），界面只摆；金额、币种、悬停文字和 196 之前页面自己算的那份一字不差 */
const 底子 = { contractAmount: 80000 as number | null, contractCurrency: "CNY", currency: "CNY", brokerFee: 1000, otherFee: null as number | null, invoiceAmountOverride: null as number | null };
const 关着数据 = (x: Partial<typeof 底子>) => { const 行 = { ...底子, ...x }; return { ...去结算(角色们.财务名单.数据), 可开票手改: 行.invoiceAmountOverride, 成交钱: { ...成交钱, contractAmount: 行.contractAmount, brokerFee: 行.brokerFee, otherFee: 行.otherFee, 关着可开票: 关着可开票格of(行, undefined) } }; };
const 抄可开票 = async (page: 页) => { const 行 = page.locator(".proj-side .proj-info-row", { has: page.locator(".proj-info-k", { hasText: /^可开票金额$/ }) }); return [((await 行.innerText()).replace(/\s+/g, " ")).trim(), await 行.locator("[data-tip]").first().getAttribute("data-tip").catch(() => null)]; };
const 钱组和主干 = (page: 页) => page.evaluate(() => Array.from(document.querySelectorAll(".proj-side .proj-info-row")).map((r) => `${(r.querySelector(".proj-info-k")?.textContent ?? "").trim()}｜${(r as HTMLElement).innerText.replace(/\s+/g, " ").trim()}｜${Array.from(r.querySelectorAll("[data-tip]")).map((e) => e.getAttribute("data-tip")).join("；")}`));

const 串 = "X".repeat(90);
/* 关着、没有结算时整张详情「钱组和主干」逐行的文字和悬停：除可开票那行（服务端给）外，行行和 196 之前一样（红的那次在 HEAD 上抄出，逐行核过） */
const GOLDEN: string[] = [
  `客户｜客户 超长客户名${串} ${"某某超长公司名有限公司".repeat(4)}｜`,
  `来源线索｜来源线索 线索${串}（2000-10-01 转入）｜`,
  "联系人｜联系人 张三 · 采购总监兼华东大区负责人｜",
  "级别｜级别 A 重点｜",
  "金额｜金额 ¥ 1,234,567.89｜",
  "定金金额｜定金金额 ¥ 5,000｜",
  "合同金额｜合同金额 ¥ 80,000｜",
  "签约日期｜签约日期｜", // 日期框，空着没有文字
  "居间费｜居间费 ¥ 1,000｜",
  "其他费用｜其他费用 —｜",
  "可开票金额｜可开票金额 ¥ 79,000｜合同金额 − 居间费 − 其他费用",
  "当前回款｜当前回款 ¥ 50,000｜",
  "需求描述｜需求描述 —｜",
  "已开票｜已开票 未开票｜未开票",
  "预计成交日期｜预计成交日期 2000-12-01｜",
  "已立项｜已立项 28 天｜",
  "项目来源｜项目来源 —｜",
  `区域｜区域 深圳市${"市".repeat(30)} · 广东省 南山区 科技园${串}｜`,
  "历史｜历史 乙、丙｜",
  "下一步｜下一步 2000-11-01｜",
  "备注｜备注 —｜",
  "｜组长甲 项目负责人｜",
  `｜组员${串} 选角色 移出｜`,
];
describe("财务管理关着：可开票金额由服务端给（1217A-211）", () => {
  it("普通 / 手改 / 负数 / 合同金额没填：金额和悬停文字和旧样一字不差", async () => {
    const { page, errors } = await open();
    try {
      // 80000 − 1000 − 0；悬停是算式
      await 摆(page, 关着数据({}));
      expect(await 抄可开票(page)).toEqual(["可开票金额 ¥ 79,000", "合同金额 − 居间费 − 其他费用"]);
      // 财务手改：以手改值为准，标「已手改」，悬停是手改说明
      await 摆(page, 关着数据({ invoiceAmountOverride: 70000 }));
      expect(await 抄可开票(page)).toEqual(["可开票金额 ¥ 70,000（已手改）", "财务手改过，以手改值为准"]);
      // 费用超过合同金额：照实写负数，悬停提醒核对
      await 摆(page, 关着数据({ contractAmount: 500, brokerFee: 800, otherFee: 100 }));
      expect(await 抄可开票(page)).toEqual(["可开票金额 -¥ 400", "费用超过合同金额，请核对"]);
      expect(await page.locator(".proj-side .inv-neg").count()).toBe(1);
      // 合同金额没填：算不出，写待填
      await 摆(page, 关着数据({ contractAmount: null }));
      expect((await 抄可开票(page))[0]).not.toMatch(/¥/);
      expect(await page.locator(".proj-side .inv-neg").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);

  it("关着时整张详情的钱组和主干渲染逐字固定（只有可开票那一行是服务端给的）", async () => {
    const { page, errors } = await open();
    try {
      await 摆(page, 关着数据({}));
      await page.locator(".proj-side").waitFor();
      expect(await 钱组和主干(page)).toEqual(GOLDEN);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 120_000);
});
