import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
import { 关着可开票格of } from "@/packs/finance/lib/invoice-closed";
/* T-1482「财务办理」：四种人看到几件、开不开、参考底价在哪、从链接跳过来收着也滚得到。壳同 ent-amount-card.ui；数据都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "project-detail-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  for (const n of ["accept-day", "contract-change", "contract-extra", "invoice-ask", "pay-part", "platform", "price", "refund", "shipment", "stage", "surplus"])
    stub(new RegExp(`(^|/)${n}-actions$`), 补全动作桩(`src/packs/finance/ui/projects/id/finance/${n}-actions.ts`, ""));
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
    window.__嵌=(x)=>{const 嵌=true;flushSync(()=>root.render(包(<ProjectDetail p={{...详情(true).props.p,...x}} 能改={true} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={null} 嵌入={{页签行:null,全部沟通:null,全部沟通数:'0',待办:null,客户页:'/customers/c1'}}/>)))};
    window.__over=(x,能改=true)=>flushSync(()=>root.render(包(<ProjectDetail p={{...详情(true).props.p,...x}} 能改={能改} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={{们:[],能发:true,默认:{默认类型:'中度卡点',默认影响:'短期不影响'},原因们:['价格']}}/>)));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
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

const 价 = { 能看: true, 能填: true, 缺财务: false, 价: null, 成交: { amount: 80000, currency: "CNY" }, 汇率: {}, 赢单汇率: {}, 提示: null, 办法: "无", 记录: [] };
const 平台 = (能确认取消: boolean) => ({ 平台单: true, 本人: false, 金额: { amount: 1000, currency: "CNY" }, 默认币: "CNY", 批: { 结清: false }, 退货: null, 取消: null, 能标: false, 能填: false, 能取消: false, 能填退货: false, 能确认退货: false, 能确认取消, 能改留下: false });
const 补充 = (能确认: boolean) => ({ 版: "v", 无定金: false, 能设无定金: false, 订单: { 金额: 1000, 币: "CNY", 已确认: !能确认 }, 件们: [], 能确认, 展开: true, 能退回: false, 能请重传: false, 重传版: "" });
const 结算 = { 订单: true, 金额: 100000, 币种: "CNY", 状态: "待确认", 确认人: null, 确认于: null, 已开票金额: 0, 已开票币种: "CNY", 可开票金额: 79000, 开票比: 0, 底价: null };
const 财 = (忙: boolean) => ({ 能改: true, p: { 结算, 回款们: [], 财务板块: { 在财务名单: true, 卡: { 建议成交价: 价, 平台单: 平台(忙) } } } });
const 责 = (忙: boolean) => ({ 能改: true, p: { 结算, 回款们: [], 财务板块: { 卡: { 建议成交价: 价, 合同补充: 补充(忙) } } } });
async function 摆好(page: 页, v: { 能改: boolean; p: object }) {
  await page.evaluate(([x, g]) => (window as unknown as { __over: (x: object, g: boolean) => void }).__over(x as object, g as boolean), [{ 项目来源: null, ...v.p }, v.能改]);
  await page.locator(".proj-side").waitFor();
}
const 办理 = (page: 页) => page.getByTestId("finance-block");

describe.each([1280, 390])("财务办理（T-1482）宽 %i", (宽) => {
  it.each([["财务有待办", 财(true), "1 件待办"], ["负责人有待办", 责(true), "1 件待办"], ["财务没待办", 财(false), ""], ["负责人没待办", 责(false), ""]] as const)("%s", async (名, 数, 件) => {
    const { page, errors } = await open(宽);
    try {
      await 摆好(page, 数);
      // 参考底价夹在总览卡里，落点只有一个
      await page.locator('[data-testid="proj-amount-card"] #project-price').waitFor();
      expect(await page.locator("#project-price").count()).toBe(1);
      const 块 = page.locator("#project-finance");
      await 块.waitFor();
      if (件) {
        expect(await page.getByTestId("finance-block-n").textContent()).toBe(件);
        await 办理(page).locator(".ant-card").first().waitFor();
      } else expect(await page.getByTestId("finance-block-n").count()).toBe(0);
      // 标题一行
      const 高 = await 块.locator(".ant-card-head-title, .proj-fold-btn").first().evaluate((e) => e.getBoundingClientRect().height);
      expect(高).toBeLessThan(60);
      // 顺序：总览卡在上、办理在下
      expect(await page.evaluate(() => !!(document.querySelector('[data-testid="proj-amount-card"]')!.compareDocumentPosition(document.getElementById("project-finance")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      if (名 !== "负责人没待办") await page.locator(".proj-side").screenshot({ path: `${process.env.T1482_SHOT ?? "test-results/t1482"}/${宽}-${名}.png` });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
});

// T-1677：合同作废后多收的钱还没登记退，收着谁也看不到；已有等确认的退款单就照上次收展
it.each([["没登记", [], undefined, true], ["按合同付足", [], { CNY: { 额: 40, 还多: false } }, false], ["付足了还多", [], { CNY: { 额: 40, 还多: true } }, true], ["有等确认的", [{ id: "r1", kind: "退多付", amount: 40, currency: "CNY", reason: "", status: "待确认", returnReason: null, 到账日: null, 能确认: false, 能作废: false, 能退回: false, 能撤回: false, 能撤销: false }], undefined, false]] as const)("多收的钱没人登记退就直接展开：%s", async (_名, 退款们, 合同付足, 开) => {
  const { page, errors } = await open();
  try {
    const 退款 = { 退款们, 能登记: true, 可退: [{ paymentId: "k1", 到账日: "2000-10-01", 到账额: 40, 付款方: null, currency: "CNY", max: 40, 转抵: false }], 缺: null, 变更们: [], 取消: null, 合同付足 };
    await 摆好(page, { 能改: true, p: { 结算, 回款们: [], 财务板块: { 卡: { 退款 } } } });
    await page.locator("#project-finance").waitFor();
    const 钮 = page.getByTestId("refund-card").getByRole("button", { name: "登记退款" });
    if (开) await 钮.waitFor();
    expect(await page.locator("#project-finance > .proj-fold-btn").getAttribute("aria-expanded")).toBe(String(开));
    expect(await page.getByTestId("finance-block-n").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("纯教练、创建人只读：没有卡就不画「财务办理」；总览卡不摆时参考底价单独一块", async () => {
  const { page, errors } = await open();
  try {
    await 摆好(page, { 能改: false, p: { 钱不给: true, amount: 0, 提成: null, 财务板块: { 卡: {} } } });
    expect(await page.locator("#project-finance").count()).toBe(0);
    await 摆好(page, { 能改: false, p: { 财务板块: { 卡: { 建议成交价: 价 } } } });
    await page.locator("#project-price").waitFor();
    expect(await page.locator("#project-price").count()).toBe(1);
    expect(await page.locator("#project-finance").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

describe.each([["独立项目页", "/projects/p1", "?"], ["嵌客户页", "/customers/c1?project=p1", "&"]] as const)("%s", (_在, 址, 接) => {
it.each([1280, 390])("待办链接、「请财务填」跳过来：总览卡收着也展开滚到参考底价（宽 %i）", async (宽) => {
  const { page } = await open(宽);
  try {
    await 摆好(page, 财(false));
    await page.evaluate((u) => history.replaceState(null, "", u), 址); // 监听只认当前页面当前项目的链接
    const 价行 = page.locator("#project-price");
    await 价行.waitFor();
    const 头 = page.getByRole("button", { name: /收起.*项目金额总览/ });
    for (const 到 of [`${址}${接}card=project-price`, `${址}#project-price`]) {
      await 头.click();
      await 价行.waitFor({ state: "hidden" });
      await page.evaluate((d) => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: d })), 到);
      await 价行.waitFor({ state: "visible" });
      await expect.poll(() => 价行.evaluate((e) => e.hasAttribute("data-flash") || !!e.querySelector("[data-flash]"))).toBe(true);
    }
  } finally { await page.close(); }
}, 60_000);
});

const 嵌 = (page: 页, x: object) => page.evaluate((v) => (window as unknown as { __嵌: (x: object) => void }).__嵌(v as object), { 项目来源: null, ...x });
const 序 = (page: 页) => page.locator(".cd-side .proj-fold-btn").evaluateAll((e) => e.map((b) => (b.getAttribute("aria-label") ?? "").replace(/^(收起|展开)/, "")));
describe.each([1280, 390])("真传嵌入（嵌客户页）%i", (宽) => {
  it("财务：单据提前；负责人：不提前；没丢没重", async () => {
    const { page, errors } = await open(宽);
    try {
      await 嵌(page, 财(true).p); await page.locator("#project-finance").waitFor();
      const 财序 = await 序(page); await 嵌(page, 责(true).p); await page.waitForTimeout(300); const 责序 = await 序(page);
      expect(财序.indexOf("财务办理")).toBe(财序.indexOf("项目金额总览") + 1);
      expect([...财序].sort()).toEqual([...责序].sort()); expect(new Set(财序).size).toBe(财序.length);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
  it.each([["project-price", "项目金额总览"], ["project-platform", "财务办理"]])("%s 收着跳得到", async (落, 壳) => {
    const { page } = await open(宽);
    try {
      await page.evaluate(() => history.replaceState(null, "", "/customers/c1?project=p1"));
      await 嵌(page, 财(false).p); const 块 = page.locator("#" + 落); await 块.waitFor({ state: "attached" });
      const 收 = page.getByRole("button", { name: "收起" + 壳 }); if (await 收.count()) await 收.click();
      await 块.waitFor({ state: "hidden" });
      await page.evaluate((c) => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: "/customers/c1?project=p1&card=" + c })), 落);
      await 块.waitFor({ state: "visible" }); await page.waitForTimeout(2000);
      const y = await 块.evaluate((e) => e.getBoundingClientRect().top);
      expect(y).toBeGreaterThan(-5); expect(y).toBeLessThan(850);
    } finally { await page.close(); }
  }, 60_000);
});
it("件数：财务、名单外系统管理员", async () => {
  const { 办理件数 } = await import("@/packs/finance/ui/projects/id/finance/todo-count");
  const 卡 = { 退款: { 退款们: [{ 能确认: true }, { 能确认: false }], 取消: { 能确认: true } }, 合同变更: { 变更们: [{ 能审: true }, { 能审: false }] }, 开票申请: { 能退: true, 申请们: [{ status: "待开", createdAt: "a" }] }, 发货: { 能: { 放行: true }, 单们: [], 当前: null } } as never;
  expect(办理件数({ 卡, 在财务名单: true })).toBe(5); expect(办理件数({ 卡 })).toBe(0);
});

/* 到账等确认（T-1482 第五趟） */
const 回款 = (id: string, 财务看过: boolean) => ({ id, paidAt: "2000-10-05T00:00:00.000Z", amount: 100, currency: "CNY", fxRate: null, 财务看过 });
const 到账数据 = (笔: number, 身份: "财务" | "负责人" | "创建人只读", 卡: object = {}) => ({
  结算, 回款们: [...Array.from({ length: 笔 }, (_, i) => 回款(`w${i}`, false)), 回款("done", true)],
  凭证卡: { 回款: { 各笔: { done: { 凭证数: 0, 已确认: true } }, 能确认: 身份 === "财务", 能撤销: false, 能传: 身份 !== "创建人只读", 能管回款: 身份 !== "创建人只读", 我: { id: "u", 系统管理员: false } }, 发票卡: { 发票们: [], 能录: false, 能作废: false } },
  财务板块: { ...(身份 === "财务" ? { 在财务名单: true } : {}), 卡 },
});
describe.each([1280, 390])("到账等确认 宽 %i", (宽) => {
  it.each([["独立项目页", false], ["嵌客户页", true]] as const)("财务（%s）：有到账就写件数、展开，「去确认」滚到第一笔", async (名, 嵌的) => {
    const { page, errors } = await open(宽);
    try {
      if (嵌的) await page.evaluate(() => history.replaceState(null, "", "/customers/c1?project=p1"));
      for (const 笔 of [1, 3]) {
        if (嵌的) await 嵌(page, 到账数据(笔, "财务")); else await 摆(page, 到账数据(笔, "财务"));
        await expect.poll(() => page.getByTestId("finance-block-n").textContent()).toBe(`${笔} 件待办`);
        await page.getByTestId("finance-block-pay").getByText(`有 ${笔} 笔到账等确认`).waitFor();
      }
      expect(await 办理(page).getByTestId("pay-confirm").count()).toBe(0); // 不另放一份确认钮
      expect(await page.locator("#project-pay-wait").count()).toBe(1);
      await page.locator(嵌的 ? ".cd-side" : ".proj-side").screenshot({ path: `${process.env.T1482_SHOT ?? "test-results/t1482"}/${宽}-到账-${名}.png` });
      await page.getByRole("button", { name: "去确认" }).click();
      const 行 = page.locator("#project-pay-wait");
      await expect.poll(() => 行.evaluate((e) => e.hasAttribute("data-flash"))).toBe(true);
      await expect.poll(() => 行.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top > -5 && r.bottom <= innerHeight + 5; })).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
  it("财务没到账、负责人、只读创建人：没有这一行，件数不加", async () => {
    const { page, errors } = await open(宽);
    try {
      for (const [笔, 身份] of [[0, "财务"], [3, "负责人"], [3, "创建人只读"]] as const) {
        await 摆(page, 到账数据(笔, 身份, { 建议成交价: 价, 平台单: 平台(false) }), 身份 !== "创建人只读");
        await 办理(page).waitFor({ state: "attached" });
        expect(await page.getByTestId("finance-block-pay").count()).toBe(0);
        expect(await page.getByTestId("finance-block-n").count()).toBe(0);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
});
