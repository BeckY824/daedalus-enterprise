import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { 带录音话 } from "@/lib/biz-core/follow-contact-gate-words";
import { 记为进程钮 } from "@/lib/project-core/process-note-words";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
/* T-0519 单 3：「新建沟通」AI 录入里现场录 / 传录音 / 贴纪要 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "after-sale-next-visit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
  for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/follow-contact-actions$/, "export const 读联系人闸=async()=>null;");
  stub(/(^|\/)project-process-actions$/, 补全动作桩("src/actions/project-process-actions.ts", "export const 记项目进程Action=async(...a)=>{(window.__记进程||=[]).push(a);return{ok:true}};"));
  stub(/^next\/navigation$/, // 照 Next：push 换参数不重挂；replaceState 原样传带 __NA 的 state 就不同步 useSearchParams，传 null 才同步
    `import {useMemo,useSyncExternalStore} from 'react';let 查=location.search;const 听=new Set();const 报=()=>{查=location.search;听.forEach(f=>f())};
    const 原换=history.replaceState.bind(history);原换({__NA:true},'');history.replaceState=(s,t,u)=>{原换(s?.__NA?s:{__NA:true},t,u);if(!s?.__NA)报()};
    window.__去=(u)=>{history.pushState({__NA:true},'',u);报()};
    export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(){},prefetch(){}});export const usePathname=()=>location.pathname;
    export const useSearchParams=()=>{const s=useSyncExternalStore(f=>{听.add(f);return()=>听.delete(f)},()=>查);return useMemo(()=>new URLSearchParams(s),[s])};`);
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return window.__记沟通回??{ok:true,followUpId:'fx'}};`));
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=f,存提成分配=f,更正实际提成=f;`);
  stub(/schedule-actions$|(^|\/)schedule-actions$/, 补全动作桩("src/actions/schedule-actions.ts", ""));
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/actions/project-readonly-card-actions.ts", ""));
  stub(/contract-actions$/, 补全动作桩("src/actions/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
  stub(/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/follow-draft-actions$/, `export const parseFollowUpDraft=async()=>({ok:false,error:"未启用"});`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=f,解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=f,解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/favorite-actions$|^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  stub(/^\.\.\/\.\.\/projects\/actions$/, `export const 项目沟通须知=async()=>window.__须知,记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);await window.__放行;return{ok:true,followUpId:'fk'}};`);
  // 两处都写 ./actions：客户页的和 projects/sign-date-prompt.tsx 的，按谁引的分开
  b.onResolve({ filter: /customer-detail-actions$|^\.\/actions$/ }, a => { const 客 = a.importer.includes("/customers/"); return { path: 客 ? "客户动作" : "项目动作", namespace: "fixture", pluginData: 补全动作桩(客 ? "src/actions/customer-detail-actions.ts" : "src/actions/project-actions.ts", 客 ? "export const saveFollowUp=async()=>{await window.__放行;return{ok:true,id:'fs'}};" : "") }; });
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {AiMeterProvider} from '@/components/AiCost';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {FollowRecBox} from '@/components/FollowRec/FollowRecBox';import {建浏览器片存储} from '@/components/CoachRecorder/chunk-store';window.__库=建浏览器片存储();
    import {现在忙} from '@/lib/swap-guard';window.__忙=现在忙;
    import {useFollowRec} from '@/components/FollowRec/use-follow-rec';import FollowUpForm from '@/app/(app)/customers/[id]/FollowUpForm';
    const Box=(x)=>{const [们,改]=React.useState([]);const 录=useFollowRec(x.projectId,{入口:x.入口??'甲表',附件:{们,改}});return <><FollowRecBox 项目名='甲' 选录音={()=>{}} 内容='' 填={()=>{}} 纪要={录.纪要} {...x}/><div data-testid='挂着'>{们.map(f=>f.name).join()}</div></>};
    window.__box=(x)=>root.render(<App><Box {...x}/></App>);
    window.__客户表=(开,多)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><FollowUpForm open={开} onClose={()=>{}} onSaved={()=>{}} customerId='c1' aiEnabled record={null} contacts={[]} opportunities={[]} projects={[{id:'p1',name:'甲项目'},{id:'p2',name:'乙项目'}]} {...多}/></BusinessProvider></App></ConfigProvider>);
    const root=createRoot(document.getElementById('root'));
    const 基={id:'p1',name:'交付项目甲',remark:null,amount:100000,currency:'CNY',customer:{id:'c1',name:'客户甲',school:''},contact:{id:'k1',name:'联系人甲'},
      来源线索:null,原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'组长甲',creatorName:'组长甲',createdAt:'2000-01-01T00:00:00.000Z',historyOwners:[],
      phase:'线索验证',node:'建联',result:null,exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:false,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],
      nextStepAt:null,回收日:null,expectedDealAt:null,要下一步:false,必填:null,不给推:null,能改节点:false,能转让:false,
      balanceSettled:true,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:true,acceptancePassedBy:null,acceptancePassedAt:null,
      logs:[],followUps:[],members:[],删前清点:{留痕:0,组员:0,沟通:0},企业版:true,能记沟通:true,能记售后回访:false,组员记沟通:false,aiEnabled:true};
    window.__render=(x)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><AiMeterProvider 初值={window.__次数??{计次:false,还剩:null,上限:null}}>
      <ProjectDetail p={{...基,...x}} 能改={false} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={null}/></AiMeterProvider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


const 条 = (x: object) => ({ 用途: "沟通", id: "r1", status: "待确认", sourceKind: "网页录", 文件名: null, 总字节: null, 已收字节: 0, 已收片: [], 格式: null, 开始于: "", 更新于: "", 能听: true, 时长毫秒: 60000, 段数: 1, 打断们: [], 能补: false, 错: null, ...x });
const 开口 = (x: object = {}) => ({ 账号: "qa", 不能: null, 录音不能: null, 草稿们: [], ...x });
async function open(口: object | null, o: { box?: object; 查?: string; 话?: string | null; 宽?: number; 只手动?: boolean; 用完?: boolean; 项目?: object } = {}) {
  const page = await browser.newPage({ viewport: { width: o.宽 ?? 1280, height: 860 } }); page.setDefaultTimeout(5000);
  const 请求: { url: string; 体: string | null; 查?: string }[] = [];
  await page.route("http://proj.test/**", (r) => {
    const u = new URL(r.request().url());
    if (!u.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    if (u.pathname === "/api/ai/meter") return r.fulfill({ json: { 计次: !!o.用完, 还剩: o.用完 ? 0 : null, 上限: null } });
    请求.push({ url: u.pathname, 体: r.request().postData(), 查: `${r.request().method()} ${decodeURIComponent(u.search)}` });
    if (r.request().method() === "POST") return r.fulfill({ json: { ok: true, 纪要: "谈了什么：报价\n下一步：周五发报价单", 原文名: "会议纪要原文.txt" } });
    return r.fulfill({ json: u.searchParams.has("frec") ? { 话: o.话 ?? null } : { 口 } });
  });
  await page.goto(`http://proj.test/projects/p1${o.查 ?? ""}`);
  if (!o.只手动) await page.evaluate(() => localStorage.setItem("daedalus.follow.mode", "AI"));
  if (o.用完) await page.evaluate(() => Reflect.set(window, "__次数", { 计次: true, 还剩: 0, 上限: 30 }));
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([b, p]) => { const w = window as unknown as Record<string, (x: object) => void>; if (b) w.__box(b); else w.__render(p ?? {}); }, [o.box ?? null, o.项目 ?? null] as const);
  return { page, 请求 };
}
const 钮 = (page: import("playwright").Page, 名: string) => page.getByTestId("follow-rec").getByRole("button", { name: new RegExp(`^${[...名].join("\\s*")}$`) }); // antd 给两个字的键中间加空格
const 开弹窗 = async (page: import("playwright").Page) => { await page.getByRole("button", { name: "新增沟通" }).first().click(); await page.locator(".follow-modal .ant-modal").waitFor(); };

it("开关关着：弹窗里没有录音那一块", async () => {
  const { page, 请求 } = await open(null);
  try { await 开弹窗(page); await expect.poll(() => 请求.length).toBeGreaterThan(0); expect(await page.getByTestId("follow-rec").count()).toBe(0); expect(await page.getByLabel("沟通原话").count()).toBe(1); } finally { await page.close(); }
}, 30_000);
it("开关关着但留着草稿：只能看见和删掉，不能录、不能填", async () => {
  const { page, 请求 } = await open(开口({ 已关: true, 草稿们: [条({ status: "待确认", 确认: { 主题: "", 要点: "编造要点", 转写: null } })] }), { box: { projectId: "p1" } });
  try {
    await page.getByTestId("follow-rec-draft").waitFor();
    for (const 名 of ["现场录", "传录音", "贴纪要", "填进下面"]) expect(await 钮(page, 名).count()).toBe(0);
    await 钮(page, "删掉").click(); await page.locator(".inlc-ask").getByRole("button", { name: /删\s*掉/ }).click();
    await expect.poll(() => 请求.some((x) => x.url === "/api/coach-rec/r1/abandon")).toBe(true);
  } finally { await page.close(); }
}, 30_000);
it("开关关着、有草稿：照常写 7 天后自动删除；停用清理开着不写（清理一条不删）", async () => {
  for (const 留旧 of [false, true]) {
    const { page } = await open(开口({ 已关: true, 草稿们: [条({})], ...(留旧 ? { 留旧 } : {}) }), { box: { projectId: "p1" } });
    try {
      await page.getByTestId("follow-rec-draft").waitFor();
      const 字 = await page.getByTestId("follow-rec").innerText();
      expect(字).toContain("之前没保存的录音可以删掉");
      expect(字.includes("自动删除")).toBe(!留旧);
    } finally { await page.close(); }
  }
}, 30_000);
it("没选项目：三种都灰，写原因", async () => {
  const { page } = await open(开口({ 不能: "先选好项目" }), { box: { projectId: null } });
  try { for (const 名 of ["现场录", "传录音", "贴纪要"]) expect(await 钮(page, 名).isDisabled()).toBe(true); expect(await page.getByTestId("follow-rec-why").innerText()).toBe("先选好项目"); } finally { await page.close(); }
}, 30_000);
it("空间满了只灰录音两项", async () => {
  const { page } = await open(开口({ 录音不能: "空间满了" }), { box: { projectId: "p1" } });
  try { expect(await 钮(page, "现场录").isDisabled()).toBe(true); expect(await 钮(page, "传录音").isDisabled()).toBe(true); expect(await 钮(page, "贴纪要").isDisabled()).toBe(false); expect(await page.getByTestId("follow-rec-why").innerText()).toContain("空间满了"); } finally { await page.close(); }
}, 30_000);
it("转写失败：能重试，也能自己写", async () => {
  const { page, 请求 } = await open(开口({ 草稿们: [条({ status: "整理失败", 错: "没转成", 确认: { 主题: "", 要点: "", 转写: null } })] }), { box: { projectId: "p1" } });
  try { await 钮(page, "看着文字自己写").waitFor(); await 钮(page, "重试").click(); await expect.poll(() => 请求.some((x) => x.url === "/api/coach-rec/r1/retry")).toBe(true); } finally { await page.close(); }
}, 30_000);
it.each([390, 1280])("%ipx：贴纪要填进内容和下一步，原文进附件；连点保存只存一次", async (宽) => {
  const { page } = await open(开口(), { 宽 });
  try {
    await 开弹窗(page); await 钮(page, "贴纪要").click(); await page.getByLabel("会议纪要").fill("原文"); await 钮(page, "整理并填进下面").click();
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toContain("谈了什么：报价");
    expect(await page.getByLabel("下一步计划").inputValue()).toBe("周五发报价单"); expect(await page.locator(".follow-modal").innerText()).toContain("会议纪要原文.txt");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __记沟通?: unknown[] }).__记沟通?.length)).toBe(1);
  } finally { await page.close(); }
}, 30_000);
it("贴纪要保存后：原文真的发到附件接口（带专门分类），员工自己挂的 txt 不发、说不收", async () => {
  const { page, 请求 } = await open(开口());
  try {
    await 开弹窗(page); await 钮(page, "贴纪要").click(); await page.getByLabel("会议纪要").fill("甲的原文"); await 钮(page, "整理并填进下面").click();
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toContain("谈了什么：报价");
    await page.locator(".follow-modal input[type=file]").last().setInputFiles({ name: "随手记.txt", mimeType: "text/plain", buffer: Buffer.from("别的") });
    await page.locator(".follow-modal").getByText("随手记.txt").first().waitFor();
    await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").click();
    await page.getByText(/「随手记.txt」不是图片或录音/).first().waitFor();
    const 传的 = 请求.filter((x) => x.url === "/api/attachments");
    expect(传的.map((x) => [x.查, x.体])).toEqual([["POST ?followUpId=fx&name=会议纪要原文.txt&tag=会议纪要原文", "甲的原文"]]);
  } finally { await page.close(); }
}, 30_000);
const 保存键 = (page: Page) => page.locator(".follow-modal .ant-modal-footer .ant-btn-primary");
const 留着关 = async (page: Page) => { await page.keyboard.press("Escape"); await page.getByRole("button", { name: /^留着草稿/ }).click(); await page.locator(".follow-modal .ant-modal").waitFor({ state: "hidden" }); };
const 记的 = (page: Page) => page.evaluate(() => ((window as unknown as { __记沟通?: { 录音id?: string; content: string }[][] }).__记沟通 ?? []).map((x) => ({ 录音id: x[1].录音id, content: x[1].content })));
const 本机 = (page: Page, 含: string) => page.evaluate((k) => Object.keys(localStorage).filter((x) => x.includes(k)).map((x) => localStorage.getItem(x)).join(), 含);
const 贴整理 = async (page: Page) => {
  await 开弹窗(page); await 钮(page, "贴纪要").click(); await page.getByLabel("会议纪要").fill("甲的原文"); await 钮(page, "整理并填进下面").click();
  await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toContain("谈了什么：报价");
};
/** 附件接口：POST 按 成 回，GET 回 已有；记下每次请求 */
const 接附件 = async (page: Page, 况: { 成: boolean; 已有: object[] }) => {
  const 记: [string, string | null][] = [];
  await page.route("**/api/attachments?*", (r) => {
    const m = r.request().method(); 记.push([m, r.request().postData()]);
    return m === "GET" ? r.fulfill({ json: { 附件: 况.已有 } }) : 况.成 ? r.fulfill({ json: { ok: true } }) : r.fulfill({ status: 500, json: { error: "盘满了" } });
  });
  return 记;
};
it("沟通存上、原文没存上：说真话、原文还在本机；点再传一次只补原文，不多记一条", async () => {
  const { page } = await open(开口());
  try {
    const 况 = { 成: false, 已有: [] }, 记 = await 接附件(page, 况);
    await 贴整理(page); expect(await 本机(page, "沟通纪要原文")).toContain("甲的原文"); await 保存键(page).click();
    await page.getByText(/会议纪要原文没存上：盘满了/).waitFor(); expect(await 本机(page, "沟通纪要待传")).toContain("甲的原文");
    况.成 = true; await page.getByRole("button", { name: "再传一次" }).click();
    await expect.poll(() => 本机(page, "沟通纪要")).toBe("");
    expect(记).toEqual([["POST", "甲的原文"], ["GET", null], ["POST", "甲的原文"]]); expect(await 记的(page)).toHaveLength(1);
  } finally { await page.close(); }
}, 30_000);
it("弹窗开着时开关被关：附件接口拒了，说功能已关、不给再传，原文还在本机", async () => {
  const { page } = await open(开口());
  try {
    await page.route("**/api/attachments?*", (r) => r.fulfill({ status: 409, json: { error: "原文没存：功能已关" } }));
    await 贴整理(page); await 保存键(page).click();
    await page.locator(".ant-modal-confirm-title").getByText("原文没存：功能已关").waitFor();
    expect(await page.getByRole("button", { name: "再传一次" }).count()).toBe(0); expect(await 本机(page, "沟通纪要待传")).toContain("甲的原文");
  } finally { await page.close(); }
}, 30_000);
it("原文先不传：再开新建沟通还能补传，那条其实已经有了就不重复传；不混进下一条", async () => {
  const { page } = await open(开口());
  try {
    const 况 = { 成: false, 已有: [] as object[] }, 记 = await 接附件(page, 况);
    await 贴整理(page); await 保存键(page).click(); await page.getByRole("button", { name: "先不传" }).click(); await page.locator(".ant-modal-confirm").waitFor({ state: "hidden" });
    await 开弹窗(page); await page.getByTestId("follow-rec-unsent").waitFor(); expect(await page.locator(".follow-modal").innerText()).not.toContain("会议纪要原文.txt");
    况.已有 = [{ id: "a1" }]; await page.getByTestId("follow-rec-unsent").getByRole("button", { name: "再传一次" }).click();
    await page.getByText("原文已补存到上次那条沟通").waitFor();
    expect(记.map(([m]) => m)).toEqual(["POST", "GET"]); expect(await 本机(page, "沟通纪要待传")).toBe("");
  } finally { await page.close(); }
}, 30_000);
it("贴纪要整理后关掉再开、直接保存：原文照样发到附件接口", async () => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] });
    await 贴整理(page); await 留着关(page); await 开弹窗(page); await page.locator(".follow-modal").getByText("会议纪要原文.txt").first().waitFor();
    await 保存键(page).click(); await expect.poll(() => 记).toEqual([["POST", "甲的原文"]]); await expect.poll(() => 本机(page, "沟通纪要")).toBe("");
  } finally { await page.close(); }
}, 30_000);
it("填过、改了字，拿掉录音再填：不再接一份原纪要；清空了再填才重新填（T-1610）", async () => {
  const 要点 = "谈了什么：交期和包装\n下一步：周五发样品";
  const { page } = await open(开口({ 草稿们: [条({ 确认: { 主题: "", 要点, 转写: "你好" } })] }));
  const 内容 = page.getByLabel("沟通内容", { exact: true });
  try {
    await 开弹窗(page); await 钮(page, "填进下面").click(); await expect.poll(() => 内容.inputValue()).toBe(要点);
    const 改过 = "谈了什么：交期和包装\n下一步：下周一发样品";
    await 内容.fill(改过); await 钮(page, "不带这条录音").click(); await 钮(page, "填进下面").click();
    await page.getByText("会随这条沟通一起保存").waitFor(); expect(await 内容.inputValue()).toBe(改过);
    await 钮(page, "不带这条录音").click(); await 内容.fill(""); await 钮(page, "填进下面").click();
    await expect.poll(() => 内容.inputValue()).toBe(要点);
  } finally { await page.close(); }
}, 30_000);
it("传录音选到已经传过的同一个文件：说一句，照样能传；别的文件不说（T-1610）", async () => {
  const { page } = await open(开口({ 草稿们: [条({ sourceKind: "上传", 文件名: "编造录音.m4a", 总字节: 5, 确认: { 主题: "", 要点: "谈了什么：交期", 转写: null } })] }));
  try {
    await 开弹窗(page); await 钮(page, "传录音").click();
    const 选 = (name: string) => page.getByLabel("选录音文件").setInputFiles({ name, mimeType: "audio/mp4", buffer: Buffer.from("12345") });
    await 选("编造录音.m4a"); await page.getByTestId("crec-same-file").waitFor(); expect(await page.getByTestId("crec-start").isDisabled()).toBe(false);
    await 选("另一段.m4a"); await expect.poll(() => page.getByTestId("crec-same-file").count()).toBe(0);
  } finally { await page.close(); }
}, 30_000);
it("上一份还待提交就再选同一文件：说点「转文字并整理」就行；本机记号还指着它的、还在上传中的、别的文件不说（T-1610）", async () => {
  const 上传 = (x: object) => 条({ sourceKind: "上传", 文件名: "编造录音.m4a", 总字节: 5, ...x });
  const { page } = await open(开口({ 草稿们: [上传({ status: "待提交" })] }));
  try {
    await 开弹窗(page); await 钮(page, "传录音").click();
    const 选 = (name: string) => page.getByLabel("选录音文件").setInputFiles({ name, mimeType: "audio/mp4", buffer: Buffer.from("12345") });
    const 话 = page.getByTestId("crec-same-file");
    await 选("编造录音.m4a"); await 话.waitFor();
    expect(await 话.innerText()).toBe("这个文件上一份已经传好了，点上面那条的「转文字并整理」就行；再传会多出一条");
    expect(await page.getByTestId("crec-start").isDisabled()).toBe(false);
    await 选("另一段.m4a"); await expect.poll(() => 话.count()).toBe(0);
    // 回话断在路上：本机记号还在，点开始会直接接上，不说「会多一条」
    await page.evaluate(() => { const f = (document.querySelector('[data-testid="crec-file"]') as HTMLInputElement); f.addEventListener("change", () => { const x = f.files![0]; localStorage.setItem("crec-upload:p1:沟通", JSON.stringify({ [`${x.name}|${x.size}|${x.lastModified}`]: "r1" })); }, { once: true, capture: true }); });
    await 选("编造录音.m4a"); await page.getByTestId("crec-file-info").getByText("编造录音.m4a").waitFor(); expect(await 话.count()).toBe(0);
  } finally { await page.close(); }
  const 二 = await open(开口({ 草稿们: [上传({ status: "上传中", 能听: false })] }));
  try {
    await 开弹窗(二.page); await 钮(二.page, "传录音").click();
    await 二.page.getByLabel("选录音文件").setInputFiles({ name: "编造录音.m4a", mimeType: "audio/mp4", buffer: Buffer.from("12345") });
    await 二.page.getByTestId("crec-file-info").waitFor(); expect(await 二.page.getByTestId("crec-same-file").count()).toBe(0);
  } finally { await 二.page.close(); }
}, 40_000);
it.each(["还在", "没了", "换人"] as const)("选了录音、改了字，关掉再开直接保存，录音%s", async (况) => {
  const 口 = 开口({ 草稿们: [条({ 确认: { 主题: "", 要点: "谈了什么：交期", 转写: "你好" } })] });
  const { page } = await open(口);
  const 内容 = page.getByLabel("沟通内容", { exact: true });
  try {
    await 开弹窗(page); await 钮(page, "填进下面").click(); await expect.poll(() => 内容.inputValue()).toBe("谈了什么：交期");
    await 内容.fill("我改过的话"); await page.getByLabel("下一步计划").fill("回电"); await 留着关(page);
    if (况 === "没了") 口.草稿们 = [];
    if (况 === "换人") await page.evaluate(() => { for (const k of Object.keys(localStorage).filter((x) => x.includes("项目沟通:p1"))) { localStorage.setItem(k.replace("草稿:-:", "草稿:别人:"), localStorage.getItem(k)!); localStorage.removeItem(k); } });
    await 开弹窗(page);
    if (况 === "换人") { await 钮(page, "填进下面").waitFor(); expect(await 内容.inputValue()).toBe(""); expect(await page.getByText("会随这条沟通一起保存").count()).toBe(0); return; }
    if (况 === "没了") await page.getByTestId("follow-rec-gone").waitFor(); else await page.getByText("会随这条沟通一起保存").waitFor();
    await 保存键(page).click(); await expect.poll(async () => (await 记的(page)).length).toBe(1);
    expect((await 记的(page))[0]).toEqual({ 录音id: 况 === "还在" ? "r1" : undefined, content: "我改过的话" });
  } finally { await page.close(); }
}, 30_000);
it("通知点开：直接到填好的弹窗，保存带录音编号；打不开的说一句", async () => {
  const { page } = await open(开口({ 草稿们: [条({ 确认: { 主题: "", 要点: "谈了什么：交期", 转写: "你好" } })] }), { 查: "?frec=r1", 只手动: true });
  try {
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("谈了什么：交期"); expect(page.url()).not.toContain("frec");
    await page.getByLabel("下一步计划").fill("回电"); await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __记沟通?: { 录音id?: string }[][] }).__记沟通?.[0][1].录音id)).toBe("r1");
  } finally { await page.close(); }
  const 二 = await open(开口(), { 查: "?frec=r9", 话: "这条录音已经放弃了" });
  try { await 二.page.getByText("这条录音已经放弃了").waitFor(); expect(await 二.page.locator(".follow-modal").count()).toBe(0); } finally { await 二.page.close(); }
}, 40_000);
it("已经停在这个项目页时点通知：弹窗照样开；关掉再点同一条还开", async () => {
  const { page } = await open(开口({ 草稿们: [条({ 确认: { 主题: "", 要点: "谈了什么：交期", 转写: "你好" } })] }), { 只手动: true });
  const 点通知 = () => page.evaluate(() => (window as unknown as { __去: (u: string) => void }).__去("/projects/p1?frec=r1"));
  try {
    await page.getByRole("button", { name: "新增沟通" }).first().waitFor();
    for (let i = 0; i < 2; i++) {
      await 点通知();
      await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("谈了什么：交期");
      expect(page.url()).not.toContain("frec");
      await page.locator(".follow-modal .ant-modal-close").click();
      await page.getByRole("button", { name: /^放\s*弃$/ }).click();
      await page.locator(".follow-modal .ant-modal").waitFor({ state: "detached" });
    }
  } finally { await page.close(); }
}, 40_000);
it("AI 次数用完：录音、传录音、贴纪要照常能用，只灰「AI 解析填表」并写明原因", async () => {
  const { page } = await open(开口(), { 只手动: true, 用完: true });
  try {
    await 开弹窗(page); await page.locator(".follow-mode").getByText("AI 录入").click();
    for (const 名 of ["现场录", "传录音", "贴纪要"]) expect(await 钮(page, 名).isEnabled()).toBe(true);
    expect(await page.getByRole("button", { name: /AI 解析填表/ }).isDisabled()).toBe(true);
    expect(await page.locator(".follow-ai").innerText()).toContain("AI 次数已用完");
  } finally { await page.close(); }
}, 30_000);
it("填进下面后切手动改了字再切回来：不重复填、不盖掉；手动时也看得到会带哪条录音", async () => {
  const { page } = await open(开口({ 草稿们: [条({ 确认: { 主题: "", 要点: "谈了什么：交期", 转写: null } })] }));
  try {
    await 开弹窗(page); await 钮(page, "填进下面").click();
    const 内容 = page.getByLabel("沟通内容", { exact: true });
    await expect.poll(() => 内容.inputValue()).toBe("谈了什么：交期");
    await page.locator(".follow-mode").getByText("手动录入").click(); await 内容.fill("人改过的字");
    expect(await page.getByText("会随这条沟通一起保存").isVisible()).toBe(true);
    await page.locator(".follow-mode").getByText("AI 录入").click(); await page.getByLabel("沟通原话").waitFor();
    await page.waitForTimeout(500); // 重挂的话这时已重新读到草稿
    expect(await 内容.inputValue()).toBe("人改过的字");
  } finally { await page.close(); }
}, 30_000);
it("没选录音时切到手动：录音那一块收起来", async () => {
  const { page } = await open(开口());
  try { await 开弹窗(page); await 钮(page, "现场录").waitFor(); await page.locator(".follow-mode").getByText("手动录入").click(); await expect.poll(() => page.getByTestId("follow-rec").isVisible()).toBe(false); } finally { await page.close(); }
}, 30_000);

// ---------- 贴的原文留草稿：跟着项目走；存好、放弃、清空就删，只是关掉的留着 ----------
/** 本机存着的、还没存成沟通的原文（每条沟通一份） */
const 纪要稿 = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes(":沟通纪要原文:")).map((k) => (JSON.parse(localStorage.getItem(k)!) as { v: { 原文?: string } }).v.原文).join("｜") || null);
const 换项目 = (page: Page, projectId: string) => page.evaluate((x) => (window as unknown as { __box: (x: object) => void }).__box(x), { projectId });
const 纪要格 = (page: Page) => page.getByLabel("会议纪要", { exact: true });
/** 甲项目贴好原文 */
async function 甲贴好() {
  const { page } = await open(开口(), { box: { projectId: "p1" } });
  await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文"); await expect.poll(() => 纪要稿(page)).toBe("甲的原文");
  return page;
}
it("同一条沟通换项目：原文跟着这一条走，不清空、不多存一份；点「清空」就没了", async () => {
  const page = await 甲贴好();
  try {
    await 换项目(page, "p2"); await 钮(page, "贴纪要").waitFor(); expect(await 纪要格(page).inputValue()).toBe("甲的原文");
    await 纪要格(page).fill("甲的原文改过"); expect(await 纪要稿(page)).toBe("甲的原文改过");
    await 换项目(page, "p1"); await 钮(page, "贴纪要").waitFor(); expect(await 纪要格(page).inputValue()).toBe("甲的原文改过");
    await 纪要格(page).fill(""); expect(await 本机(page, "沟通纪要")).toBe("");
  } finally { await page.close(); }
}, 30_000);
it.each([1280, 390])("%ipx：原文没能存进本机就在原文框旁说一句，存得进时不出", async (宽) => {
  const { page } = await open(开口(), { 宽 });
  const 话 = page.getByTestId("follow-orig-unsaved");
  try {
    await 开弹窗(page); await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文");
    await expect.poll(() => 纪要稿(page)).toBe("甲的原文"); expect(await 话.count()).toBe(0);
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("满了", "QuotaExceededError"); }; });
    await 纪要格(page).fill("甲的原文又贴了一段"); await 话.waitFor();
    expect(await 话.innerText()).toBe("这段原文没能存在这台设备上，关掉窗口会丢");
    const [框, 句] = [await 纪要格(page).boundingBox(), await 话.boundingBox()];
    expect(句!.y).toBeGreaterThanOrEqual(框!.y + 框!.height - 1);
    expect(句!.x + 句!.width).toBeLessThanOrEqual(宽);
    await 纪要格(page).fill(""); await expect.poll(() => 话.count()).toBe(0);
  } finally { await page.close(); }
}, 30_000);
it("整理后改原文，挂着的附件跟着换；点原文框的「清空」，附件一起拿掉", async () => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] });
    await 贴整理(page); await 留着关(page); await 开弹窗(page);
    await 纪要格(page).fill("甲的原文改过"); await 保存键(page).click(); await expect.poll(() => 记).toEqual([["POST", "甲的原文改过"]]);
    await page.locator(".follow-modal .ant-modal").waitFor({ state: "hidden" });
    await 贴整理(page); await 留着关(page); await 开弹窗(page); await page.locator(".follow-modal").getByText("会议纪要原文.txt").first().waitFor();
    await page.getByTestId("follow-rec").locator(".draft-hint-clear").click();
    await expect.poll(() => page.locator(".follow-modal").getByText("会议纪要原文.txt").count()).toBe(0); expect(await 纪要稿(page)).toBeNull();
  } finally { await page.close(); }
}, 30_000);

// ---------- 原文跟着这一条沟通走（审甲3 必改 1、2、3） ----------
const 客户表 = async (page: Page, 开 = true) => { await page.evaluate((x) => (window as unknown as { __客户表: (x: boolean) => void }).__客户表(x), 开); if (开) await page.locator(".ant-modal-footer .save-btn").waitFor(); else await page.locator(".ant-modal-footer").waitFor({ state: "hidden" }); };
const 选项目 = async (page: Page, 名: string) => { await 选到(page, page.locator(".ant-form-item").filter({ hasText: "关联项目" }).locator(".ant-select"), 名); const 键 = page.getByRole("button", { name: /更多：/ }); await 键.waitFor(); if ((await 键.getAttribute("aria-expanded")) !== "true") await 键.click(); await 钮(page, "贴纪要").waitFor(); };
const 下一步格 = (page: Page) => page.locator(".ant-form-item").filter({ hasText: "下一步计划" }).locator("input").first();
const 设须知 = (page: Page) => page.evaluate(() => Reflect.set(window, "__须知", { ok: true, 能记: true, phase: "线索", 要下一步: false, 回收预演: null, contactId: null, 卡点默认: null, 卡点原因们: [] }));
it("客户页：在甲整理好、改选乙保存，原文随乙那条存上；再给甲记一条不带旧原文", async () => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] }); await 设须知(page);
    await 客户表(page); await 选项目(page, "甲项目");
    await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文"); await 钮(page, "整理并填进下面").click();
    await expect.poll(() => page.locator("#content").inputValue()).toContain("谈了什么：报价");
    await 选项目(page, "乙项目"); expect(await 下一步格(page).inputValue()).toBe("周五发报价单"); // 换项目不丢已填的下一步
    await page.locator(".ant-modal-footer .save-btn").click();
    await expect.poll(() => 记).toEqual([["POST", "甲的原文"]]); await expect.poll(() => 本机(page, "沟通纪要")).toBe("");
    await page.waitForTimeout(600); await 客户表(page, false); await 客户表(page); await page.waitForTimeout(600); await 选项目(page, "甲项目");
    expect(await page.locator(".ant-modal").innerText()).not.toContain("会议纪要原文.txt");
  } finally { await page.close(); }
}, 60_000);
it("项目弹窗、客户页给同一项目各开一条：原文不串，项目弹窗那条再开还在", async () => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] }); await 设须知(page);
    await 贴整理(page); await 留着关(page);
    await 客户表(page); await 选项目(page, "甲项目"); await page.waitForTimeout(600);
    expect(await page.locator(".ant-modal").last().innerText()).not.toContain("会议纪要原文.txt");
    await page.locator("#content").fill("另一条沟通"); await page.locator(".ant-form-item").filter({ hasText: "下一步计划" }).locator("input").first().fill("回电");
    await page.locator(".ant-modal-footer .save-btn").click(); await expect.poll(async () => (await 记的(page)).length).toBe(1);
    await page.waitForTimeout(600); expect(记).toEqual([]);
    await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({}));
    await 开弹窗(page); await page.locator(".follow-modal").getByText("会议纪要原文.txt").first().waitFor();
    await 保存键(page).click(); await expect.poll(() => 记).toEqual([["POST", "甲的原文"]]);
  } finally { await page.close(); }
}, 60_000);
it("整理后切到手动、关掉再开：停在手动直接保存，原文照样挂上，本机不留", async () => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] });
    await 贴整理(page); await page.locator(".follow-mode").getByText("手动录入").click(); await 留着关(page);
    await 开弹窗(page); await page.locator(".follow-modal").getByText("会议纪要原文.txt").first().waitFor();
    await 保存键(page).click(); await expect.poll(() => 记).toEqual([["POST", "甲的原文"]]); await expect.poll(() => 本机(page, "沟通纪要")).toBe("");
  } finally { await page.close(); }
}, 30_000);
it("原文先不传、弹窗停在手动：待补的看得到、能补，补完那句话还在", async () => {
  const { page } = await open(开口());
  try {
    const 况 = { 成: false, 已有: [] as object[] }; await 接附件(page, 况);
    await 贴整理(page); await page.locator(".follow-mode").getByText("手动录入").click();
    await 保存键(page).click(); await page.getByRole("button", { name: "先不传" }).click(); await page.locator(".ant-modal-confirm").waitFor({ state: "hidden" });
    await 开弹窗(page); 况.成 = true; await page.getByTestId("follow-rec-unsent").getByRole("button", { name: "再传一次" }).click();
    await page.getByText("原文已补存到上次那条沟通").waitFor(); expect(await 本机(page, "沟通纪要")).toBe("");
  } finally { await page.close(); }
}, 30_000);
it.each(["保存", "放弃", "清空", "留着"] as const)("项目页贴了原文没整理、手写了内容，%s：只有留着的还在", async (怎么) => {
  const { page } = await open(开口());
  const 关 = async (名: RegExp) => { await page.locator(".follow-modal .ant-modal-close").click(); await page.getByRole("button", { name: 名 }).click(); await page.locator(".follow-modal .ant-modal").waitFor({ state: "detached" }); };
  try {
    await 开弹窗(page); await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文");
    await page.getByLabel("沟通内容", { exact: true }).fill("手写的"); await page.getByLabel("下一步计划").fill("回电"); await expect.poll(() => 纪要稿(page)).toBe("甲的原文");
    if (怎么 === "保存") { await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").click(); await page.waitForFunction(() => Reflect.get(window, "__记沟通")); }
    else if (怎么 === "放弃") await 关(/^放\s*弃$/);
    else await 关(/^留着草稿/);
    if (怎么 === "清空") {
      await 开弹窗(page); await expect.poll(async () => (await 纪要格(page).count()) ? 纪要格(page).inputValue() : null).toBe("甲的原文");
      await page.locator(".draft-hint-clear").first().click(); await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("");
      await expect.poll(() => 纪要格(page).count()).toBe(0);
    }
    if (怎么 === "留着") { await page.waitForTimeout(300); expect(await 纪要稿(page)).toBe("甲的原文"); }
    else await expect.poll(() => 纪要稿(page)).toBeNull();
  } finally { await page.close(); }
}, 40_000);

it.each(["保存", "放弃", "清空"] as const)("纪要框这次没露出来，%s别的沟通：存着的原文还在，下次打开照样带回", async (怎么) => {
  const { page } = await open(开口());
  const 弹窗 = page.locator(".follow-modal .ant-modal");
  const 关 = async () => { await page.locator(".follow-modal .ant-modal-close").click(); };
  const 手写 = async () => { await page.getByLabel("沟通内容", { exact: true }).fill("别的电话"); await page.getByLabel("下一步计划").fill("回电"); };
  try {
    await 开弹窗(page); await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文"); await expect.poll(() => 纪要稿(page)).toBe("甲的原文");
    await 关(); await 弹窗.waitFor({ state: "detached" });
    await page.evaluate(() => localStorage.removeItem("daedalus.follow.mode")); // 回到默认的手动录入：纪要框不摆
    await 开弹窗(page); await 手写(); expect(await 纪要格(page).count()).toBe(0);
    if (怎么 === "保存") { await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").click(); await page.waitForFunction(() => Reflect.get(window, "__记沟通")); }
    else if (怎么 === "放弃") { await 关(); await page.getByRole("button", { name: /^放\s*弃$/ }).click(); await 弹窗.waitFor({ state: "detached" }); }
    else {
      await 关(); await page.getByRole("button", { name: /^留着草稿/ }).click(); await 弹窗.waitFor({ state: "detached" });
      await 开弹窗(page); await page.locator(".draft-hint-clear").first().click(); await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("");
    }
    await page.waitForTimeout(300); expect(await 纪要稿(page)).toBe("甲的原文");
    await page.evaluate(() => localStorage.setItem("daedalus.follow.mode", "AI"));
    await page.reload(); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle }); await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({}));
    await 开弹窗(page); await expect.poll(async () => (await 纪要格(page).count()) ? 纪要格(page).inputValue() : null).toBe("甲的原文");
  } finally { await page.close(); }
}, 40_000);

// ---------- 「保存已传的」：不结束别的标签正在录的，本机没传完的先传上去 ----------
type 传片 = "ok" | "拒" | "断网";
const 没传完 = (x: object = {}) => 条({ status: "上传中", 能听: false, 段数: 0, 已收片: [{ 段: 1, 片: 0 }], 令牌: "t1", ...x });
/** https 页面：用真的 Web Locks 和 IndexedDB；同一个 ctx 里开两页 = 同一个浏览器两个标签 */
async function 开草稿(ctx: BrowserContext, 环: { chunk: 传片; 请求: string[] }, 草稿 = 没传完()) {
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  await page.route("https://proj.test/**", (r) => {
    const u = new URL(r.request().url()), m = r.request().method();
    if (!u.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    if (u.pathname === "/api/coach-rec/follow") return r.fulfill({ json: { 口: 开口({ 草稿们: [草稿] }) } });
    环.请求.push(`${m} ${u.pathname.replace("/api/coach-rec/r1/", "")}`);
    if (u.pathname.includes("/chunk/") && 环.chunk === "断网") return r.abort();
    if (u.pathname.includes("/chunk/") && 环.chunk === "拒") return r.fulfill({ status: 403, json: { error: "这会儿不让传" } });
    return r.fulfill({ json: { ok: true, 录音: 草稿 } });
  });
  await page.goto("https://proj.test/"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __box: (x: object) => void }).__box({ projectId: "p1" }));
  await 钮(page, "保存已传的").waitFor();
  return page;
}
const 种 = (page: Page, 片们: number[]) => page.evaluate(async (们) => {
  const 库 = (window as unknown as { __库: { 存: (k: object, d: Blob) => Promise<void> } }).__库;
  for (const 片 of 们) await 库.存({ 账号: "qa", 录音: "r1", 段: 1, 片, 项目: "p1", 存入于: 1 }, new Blob([new Uint8Array(40)]));
}, 片们);
/** 锁放开是异步的：等这一页也看不到它了再点 */
const 等放手 = (page: Page) => expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held?.some((l) => l.name === "crec-rec:r1")), { timeout: 8000 }).toBe(false);
const 剩 = (page: Page) => page.evaluate(async () => (await (window as unknown as { __库: { 列: (a: string) => Promise<unknown[]> } }).__库.列("qa")).length);

it("保存已传的：另一个标签正在录，不结束、不动它的片", async () => {
  const ctx = await browser.newContext(), 环 = { chunk: "ok" as 传片, 请求: [] as string[] };
  try {
    const 甲 = await 开草稿(ctx, 环), 乙 = await 开草稿(ctx, 环); await 种(甲, [1]);
    await 甲.evaluate(() => new Promise<void>((ok) => { void navigator.locks.request("crec-rec:r1", () => { ok(); return new Promise<void>((放) => { (window as unknown as { __放: () => void }).__放 = 放; }); }); }));
    await 钮(乙, "保存已传的").click(); await 乙.getByText("另一个标签正在录").waitFor();
    expect(环.请求).toEqual([]); expect(await 剩(乙)).toBe(1);
    await 甲.evaluate(() => (window as unknown as { __放: () => void }).__放()); // 甲录完放手，乙再点就能传完、保存
    await 等放手(乙); // 按字找键：刚转过圈的键，antd 的转圈图标有时收不掉，键名变成「loading 保存已传的」，按名字找不到
    await 乙.getByTestId("follow-rec").getByRole("button").filter({ hasText: "保存已传的" }).click(); await expect.poll(() => 环.请求, { timeout: 8000 }).toEqual(["PUT chunk/1/1", "POST finish"]);
  } finally { await ctx.close(); }
}, 40_000);
it("删掉上传中的：另一个标签正在录就不删，说同一句；它录完放手后能删", async () => {
  const ctx = await browser.newContext(), 环 = { chunk: "ok" as 传片, 请求: [] as string[] };
  try {
    const 甲 = await 开草稿(ctx, 环), 乙 = await 开草稿(ctx, 环);
    await 甲.evaluate(() => new Promise<void>((ok) => { void navigator.locks.request("crec-rec:r1", () => { ok(); return new Promise<void>((放) => { (window as unknown as { __放: () => void }).__放 = 放; }); }); }));
    const 删 = async () => { await 钮(乙, "删掉").click(); await 乙.locator(".inlc-yes").click(); };
    await 删(); await 乙.getByText("另一个标签正在录").waitFor(); expect(环.请求).toEqual([]);
    await 甲.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await 等放手(乙);
    await 乙.locator(".inlc-ask").waitFor({ state: "hidden" });
    await 删(); await expect.poll(() => 环.请求, { timeout: 8000 }).toEqual(["POST abandon"]);
  } finally { await ctx.close(); }
}, 40_000);
it("保存已传的：本机剩 2 片，先按顺序传上去再结束", async () => {
  const ctx = await browser.newContext(), 环 = { chunk: "ok" as 传片, 请求: [] as string[] };
  try {
    const page = await 开草稿(ctx, 环); await 种(page, [1, 2]); await 钮(page, "保存已传的").click();
    await expect.poll(() => 环.请求).toEqual(["PUT chunk/1/1", "PUT chunk/1/2", "POST finish"]); await expect.poll(() => 剩(page)).toBe(0);
  } finally { await ctx.close(); }
}, 40_000);
it.each(["拒", "断网"] as const)("保存已传的：续传不成（%s）不结束，写明少多少；再试能传完，也能就用已传的", async (坏) => {
  for (const 选 of ["再试", "就用已传的"]) {
    const ctx = await browser.newContext(), 环 = { chunk: 坏 as 传片, 请求: [] as string[] };
    try {
      const page = await 开草稿(ctx, 环); await 种(page, [1, 2]); await 钮(page, "保存已传的").click();
      const 问 = page.getByTestId("follow-rec-ask"); await 问.waitFor({ timeout: 30_000 });
      expect(await 问.innerText()).toContain("还有 2 小段没传上去（最多约 30 秒）"); expect(环.请求).not.toContain("POST finish"); expect(await 剩(page)).toBe(2);
      环.chunk = "ok"; 环.请求.length = 0; await 钮(page, 选).click();
      await expect.poll(() => 环.请求).toEqual(选 === "再试" ? ["PUT chunk/1/1", "PUT chunk/1/2", "POST finish"] : ["POST finish"]); await expect.poll(() => 剩(page)).toBe(0);
    } finally { await ctx.close(); }
  }
}, 90_000);
it("保存已传的：别的电脑打开（本机没片），先说清那边没传完的不会带上，确认了才结束", async () => {
  const ctx = await browser.newContext(), 环 = { chunk: "ok" as 传片, 请求: [] as string[] };
  try {
    const page = await 开草稿(ctx, 环); await 钮(page, "保存已传的").click();
    const 问 = page.getByTestId("follow-rec-ask"); await 问.waitFor(); expect(await 问.innerText()).toContain("别的设备"); expect(环.请求).toEqual([]);
    await 钮(page, "先不保存").click(); expect(await 问.count()).toBe(0); expect(环.请求).toEqual([]);
    await 钮(page, "保存已传的").click(); await 钮(page, "就用已传的").click(); await expect.poll(() => 环.请求).toEqual(["POST finish"]);
  } finally { await ctx.close(); }
}, 40_000);
it("保存已传的：接着录的那段一片没传上去，退回前面录好的；一片都没有就不发请求", async () => {
  for (const [段数, 请求] of [[1, ["POST drop"]], [0, []]] as const) {
    const ctx = await browser.newContext(), 环 = { chunk: "ok" as 传片, 请求: [] as string[] };
    try {
      const page = await 开草稿(ctx, 环, 没传完({ 段数, 已收片: [] })); await 钮(page, "保存已传的").click();
      if (段数) await 钮(page, "就用已传的").click(); else await page.getByText("没有可保存的").waitFor();
      await expect.poll(() => 环.请求).toEqual(请求);
    } finally { await ctx.close(); }
  }
}, 40_000);

// ---------- 整理没回来就走开、原文带不回、补传后刷新 ----------
const 附件名 = "会议纪要原文.txt";
/** 整理先压住，放() 才回 */
const 压住整理 = async (page: Page, 坏 = false) => {
  let 放: () => void = () => {}; const 等 = new Promise<void>((r) => { 放 = r; });
  await page.route("**/api/coach-rec/follow", async (r) => { if (r.request().method() !== "POST") return r.fallback(); await 等; return 坏 ? r.fulfill({ status: 400, json: { error: "没整理成" } }) : r.fallback(); });
  return async () => { const 回 = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/coach-rec/follow")); 放(); await 回; await page.waitForTimeout(300); };
};
it.each(["放弃", "保存", "留着草稿"] as const)("客户页整理还没回来就%s：回来的结果不填，再开的那条只带自己的原文", async (怎么) => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] }); await 设须知(page); const 放 = await 压住整理(page);
    await 客户表(page); await 选项目(page, "甲项目"); await page.waitForTimeout(600);
    await page.locator("#content").fill("手写的"); await 下一步格(page).fill("回电");
    await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文"); await 钮(page, "整理并填进下面").click();
    if (怎么 === "保存") {
      // 点过整理的原文属于这条沟通：没等结果就保存，原文照样跟着存上
      await page.locator(".ant-modal-footer .save-btn").click(); await expect.poll(() => 记).toEqual([["POST", "甲的原文"]]);
      expect((await 记的(page)).map((x) => x.content)).toEqual(["手写的"]); await page.waitForTimeout(2000);
    } else { await page.keyboard.press("Escape"); await page.getByRole("button", { name: 怎么 === "放弃" ? /^放\s*弃$/ : /^留着草稿/ }).click(); }
    await 客户表(page, false); await 放();
    await 客户表(page); await page.waitForTimeout(600); await 选项目(page, "乙项目");
    const 框 = page.locator(".ant-modal").last();
    expect(await page.locator("#content").inputValue()).toBe(怎么 === "留着草稿" ? "手写的" : "");
    expect((await 框.innerText()).includes(附件名)).toBe(怎么 === "留着草稿");
    const 前 = 记.length;
    if (怎么 !== "留着草稿") { await page.locator("#content").fill("另一条沟通"); await 下一步格(page).fill("回电"); }
    await page.locator(".ant-modal-footer .save-btn").click(); await expect.poll(async () => (await 记的(page)).length).toBe(怎么 === "保存" ? 2 : 1);
    await page.waitForTimeout(500); expect(记.slice(前)).toEqual(怎么 === "留着草稿" ? [["POST", "甲的原文"]] : []); expect(await 本机(page, "沟通纪要")).toBe("");
  } finally { await page.close(); }
}, 60_000);
it("客户页整理还没回来就换项目：结果不填进去；没整理成的，原文不留在附件里", async () => {
  const { page } = await open(开口());
  try {
    await 设须知(page); const 放 = await 压住整理(page);
    await 客户表(page); await 选项目(page, "甲项目"); await page.waitForTimeout(600);
    await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文"); await 钮(page, "整理并填进下面").click();
    await 选项目(page, "乙项目"); await 放(); expect(await page.locator("#content").inputValue()).toBe("");
    await page.unroute("**/api/coach-rec/follow"); const 再放 = await 压住整理(page, true);
    await page.locator(".ant-modal").last().getByRole("button", { name: `不传 ${附件名}` }).click();
    await 钮(page, "整理并填进下面").click(); await 再放(); await page.getByText("没整理成").waitFor();
    expect(await page.locator(".ant-modal").last().innerText()).not.toContain(附件名);
  } finally { await page.close(); }
}, 60_000);
it("原文没存上、后来补上了：页面刷新一次，那条沟通上马上看得到附件", async () => {
  const { page } = await open(开口());
  const 刷 = () => page.evaluate(() => (Reflect.get(window, "__刷") as number | undefined) ?? 0);
  try {
    const 况 = { 成: false, 已有: [] as object[] }; await 接附件(page, 况);
    // 当场那个框里再传
    await 贴整理(page); await 保存键(page).click(); await page.getByText(/会议纪要原文没存上：盘满了/).waitFor(); let 前 = await 刷();
    况.成 = true; await page.getByRole("button", { name: "再传一次" }).click(); await expect.poll(刷).toBeGreaterThan(前); await page.locator(".ant-modal-confirm").waitFor({ state: "hidden" });
    // 下次打开从待传里补
    况.成 = false; await 贴整理(page); await 保存键(page).click(); await page.getByRole("button", { name: "先不传" }).click(); await page.locator(".ant-modal-confirm").waitFor({ state: "hidden" });
    await 开弹窗(page); 况.成 = true; 前 = await 刷();
    await page.getByTestId("follow-rec-unsent").getByRole("button", { name: "再传一次" }).click(); await page.getByText("原文已补存到上次那条沟通").waitFor(); await expect.poll(刷).toBe(前 + 1);
  } finally { await page.close(); }
}, 40_000);
it("原文放过 3 天、表单草稿还在：再开说一句原文用不了，本机的过期原文、待传都删掉", async () => {
  const { page } = await open(开口());
  try {
    await 贴整理(page); await 留着关(page);
    await page.evaluate(() => {
      const 旧 = Object.keys(localStorage).filter((k) => k.includes("沟通纪要"));
      for (const k of 旧) { const v = JSON.parse(localStorage.getItem(k)!) as { at: number }; v.at -= 4 * 86400_000; localStorage.setItem(k, JSON.stringify(v)); if (k.includes("沟通纪要原文:")) localStorage.setItem(k.replace(/沟通纪要原文:.*/, "沟通纪要待传:p1:f0"), JSON.stringify(v)); }
    });
    await 开弹窗(page); await page.getByTestId("follow-orig-gone").waitFor();
    expect(await page.getByLabel("沟通内容", { exact: true }).inputValue()).toContain("谈了什么：报价");
    expect(await page.locator(".follow-modal").innerText()).not.toContain(附件名); expect(await 本机(page, "沟通纪要")).toBe("");
  } finally { await page.close(); }
}, 40_000);
it.each(["等一下", "马上存"] as const)("留草稿后录音开关关了，再开（%s）：旧原文不挂、不发", async (怎么) => {
  const { page } = await open(开口());
  try {
    const 记 = await 接附件(page, { 成: true, 已有: [] }); await 贴整理(page); await 留着关(page);
    await page.route("**/api/coach-rec/follow?*", async (r) => { if (怎么 === "马上存") await new Promise((f) => setTimeout(f, 1000)); return r.fulfill({ json: { 口: null } }); });
    await 开弹窗(page);
    if (怎么 === "等一下") { await page.getByTestId("follow-orig-gone").waitFor(); expect(await page.locator(".follow-modal").innerText()).not.toContain(附件名); }
    await 保存键(page).click(); await expect.poll(async () => (await 记的(page)).length).toBe(1); await page.waitForTimeout(1500); expect(记).toEqual([]);
    await page.locator(".ant-modal-confirm-title").getByText("原文没存：功能已关").waitFor(); expect(await 纪要稿(page)).toBe("甲的原文");
  } finally { await page.close(); }
}, 40_000);
const 只有原文话 = "会议纪要原文只作附件留存";
it("项目弹窗：内容删空、只剩纪要原文附件，保存不放行、说清要补什么（T-0519）", async () => {
  const { page } = await open(开口());
  try {
    await 贴整理(page); await page.getByLabel("沟通内容", { exact: true }).fill(""); await 保存键(page).click();
    await page.locator(".follow-modal").getByText(只有原文话).first().waitFor(); expect(await 记的(page)).toEqual([]);
  } finally { await page.close(); }
}, 30_000);
it("客户页：内容删空、只剩纪要原文附件，保存不放行、说清要补什么（T-0519）", async () => {
  const { page } = await open(开口());
  try {
    await 设须知(page); await 客户表(page); await 选项目(page, "甲项目");
    await 钮(page, "贴纪要").click(); await 纪要格(page).fill("甲的原文"); await 钮(page, "整理并填进下面").click();
    await expect.poll(() => page.locator("#content").inputValue()).toContain("谈了什么：报价");
    await page.locator("#content").fill(""); await page.locator(".ant-modal-footer .save-btn").click();
    await page.locator(".ant-form-item-explain-error").getByText(只有原文话).first().waitFor(); expect(await 记的(page)).toEqual([]);
  } finally { await page.close(); }
}, 40_000);

// 总闸（T-0727）和录音并在一起：没选联系人时照样能录、能贴纪要；带着录音的记不成项目进程
const 进程数 = (page: Page) => page.evaluate(() => (window as unknown as { __记进程?: unknown[] }).__记进程?.length ?? 0);
const 有录音 = () => 开口({ 草稿们: [条({ 确认: { 主题: "", 要点: "谈了什么：交期", 转写: "你好" } })] });
it("没选联系人：AI 录入照样摆、能贴纪要；没带录音照旧记成项目进程", async () => {
  const { page } = await open(开口(), { 只手动: true, 项目: { contact: null } });
  try {
    await page.getByRole("button", { name: "新增沟通" }).first().click(); await page.locator(".follow-modal .ant-modal").waitFor();
    await page.locator(".follow-modal").getByText("AI 录入").click();
    await 钮(page, "贴纪要").waitFor(); expect(await 钮(page, "现场录").isVisible()).toBe(true);
    await page.getByLabel("做了什么、结论是什么").fill("内部过了一遍交期"); await 保存键(page).click();
    await expect.poll(() => 进程数(page)).toBe(1); expect(await 记的(page)).toEqual([]);
  } finally { await page.close(); }
}, 40_000);
it("只负责项目、看不到客户：框里说选不了、请系统管理员设，不指去客户页加", async () => {
  const { page } = await open(开口(), { 只手动: true, 项目: { contact: null, 客户入口: "只读卡" } });
  try {
    await page.getByRole("button", { name: "新增沟通" }).first().click(); const 格 = page.locator('.follow-modal [data-fk="对接联系人"]');
    await expect.poll(() => 格.innerText()).toContain("你选不了这位客户的联系人。要记成沟通，请系统管理员在项目上设一位主联系人");
    expect(await 格.innerText()).not.toContain("还没有联系人"); expect(await 格.getByRole("link").count()).toBe(0);
  } finally { await page.close(); }
}, 40_000);
it("只负责项目、看不到客户，管理员设了主联系人：框里默认带上他，记成沟通", async () => {
  const { page } = await open(开口(), { 只手动: true, 项目: { contact: null, 客户入口: "只读卡", 记沟通联系人: { id: "c9", name: "李二", position: null } } });
  try {
    await page.getByRole("button", { name: "新增沟通" }).first().click(); const 格 = page.locator('.follow-modal [data-fk="对接联系人"]');
    await expect.poll(() => 格.innerText()).toContain("李二"); expect(await 格.innerText()).not.toContain("你选不了");
    expect(await page.getByLabel("沟通内容", { exact: true }).isVisible()).toBe(true);
  } finally { await page.close(); }
}, 40_000);
it("没选联系人、带着录音：从通知点进来看得到录音，保存拦下说要先选联系人", async () => {
  const { page } = await open(有录音(), { 查: "?frec=r1", 只手动: true, 项目: { contact: null } });
  try {
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("谈了什么：交期");
    expect(await page.getByTestId("follow-rec").isVisible()).toBe(true);
    await page.getByLabel("下一步计划").fill("回电");
    await 保存键(page).click(); await page.locator(".follow-modal").getByText(带录音话).waitFor();
    expect(await 进程数(page)).toBe(0); expect(await 记的(page)).toEqual([]);
  } finally { await page.close(); }
}, 40_000);
it("没选联系人、带着录音：弹窗直接就是沟通样式，选联系人、下一步都在", async () => {
  const { page } = await open(有录音(), { 查: "?frec=r1", 只手动: true, 项目: { contact: null } });
  try {
    await expect.poll(() => page.locator(".follow-modal .ant-modal-title").innerText()).toBe("新建沟通");
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("谈了什么：交期");
    expect(await page.getByTestId("follow-clock-hint").count()).toBe(1);
    expect(await page.locator('.follow-modal [data-fk="对接联系人"] .ant-select').count()).toBe(1);
    expect(await page.getByLabel("下一步计划").isVisible()).toBe(true);
    expect(await page.locator(".follow-modal").getByRole("button", { name: 记为进程钮 }).count()).toBe(0);
  } finally { await page.close(); }
}, 40_000);
it("服务端回缺联系人、带着录音：点「记为项目进程」只说要先选联系人，不记进程", async () => {
  const { page } = await open(有录音(), { 查: "?frec=r1", 只手动: true });
  try {
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("谈了什么：交期");
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: false, error: "请选联系人", 缺联系人: { 联系人们: [], 项目们: [{ id: "p1", name: "交付项目甲" }] } }));
    await page.getByLabel("下一步计划").fill("回电"); await 保存键(page).click();
    await page.getByTestId("follow-contact-ask").getByRole("button", { name: 记为进程钮 }).click();
    await page.getByTestId("follow-contact-ask").getByText(带录音话).waitFor(); expect(await 进程数(page)).toBe(0);
  } finally { await page.close(); }
}, 40_000);

// ---------- T-1262：沟通存上后传截图那一刻断网 ----------
it.each([["项目页", 1280], ["项目页", 390], ["客户页", 1280], ["客户页", 390]] as const)("%s %ipx：存上后断网 → 提示、不刷新、截图留着 → 联网再传一次成功，沟通只记一条", async (哪, 宽) => {
  const { page } = await open(开口(), { 宽, 只手动: true });
  try {
    let 断 = false; const 传了: string[] = []; const 页错: string[] = []; page.on("pageerror", (e) => 页错.push(e.message));
    await page.route("http://proj.test/api/attachments?**", (r) => { if (断) return r.abort("internetdisconnected"); 传了.push(new URL(r.request().url()).searchParams.get("name")!); return r.fulfill({ json: { ok: true } }); });
    // 沟通的回话扣着，断了网再放：存上了、轮到传截图时已经没网
    await page.evaluate((项) => { const w = window as unknown as Record<string, unknown>; const 等 = new Promise((ok) => { w.__放 = ok; }); if (项) w.__记沟通回 = 等.then(() => ({ ok: true, followUpId: "fx" })); else w.__放行 = 等; }, 哪 === "项目页");
    const 框 = page.locator(".ant-modal:visible");
    if (哪 === "项目页") { await 开弹窗(page); await page.getByLabel("沟通内容", { exact: true }).fill("聊了报价"); }
    else { await 设须知(page); await 客户表(page); await 选项目(page, "甲项目"); await page.locator("#content").fill("聊了报价"); }
    await (哪 === "项目页" ? page.getByLabel("下一步计划") : 下一步格(page)).fill("发报价单");
    await 框.locator('input[type=file][accept*="image"]').first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
    await (哪 === "项目页" ? 保存键(page) : page.locator(".ant-modal-footer .save-btn")).click();
    await expect.poll(() => 记沟通数(page)).toBe(1);
    断 = true; await page.context().setOffline(true);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    const 提示 = page.locator(".ant-notification-notice");
    await 提示.getByText("沟通存上了，1 张截图没传上").waitFor();
    const 刷数 = () => page.evaluate(() => (window as unknown as { __刷?: number }).__刷 ?? 0);
    expect(await 刷数()).toBe(0);
    // 提示还在 = 这一页算「忙」，后台换新不刷它
    expect(await 提示.locator("[data-swap-busy]").count()).toBe(1);
    if (哪 === "项目页") { await 框.waitFor({ state: "hidden" }); expect(await 忙(page)).toBe(true); } // 客户页的台架不关框，框本身就算忙
    const 再传 = 提示.getByRole("button", { name: "再传一次" });
    await 再传.click(); await 提示.getByText(/没连上网/).waitFor(); await expect.poll(() => 再传.getAttribute("class")).not.toContain("loading");
    expect(传了).toEqual([]); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    断 = false; await page.context().setOffline(false);
    await 再传.click(); await 提示.waitFor({ state: "detached" });
    expect(传了).toHaveLength(1); expect(await 刷数()).toBeGreaterThan(0); expect(await 记沟通数(page)).toBe(1);
    if (哪 === "项目页") await expect.poll(() => 忙(page)).toBe(false); expect(页错).toEqual([]);
  } finally { await page.close(); }
}, 40_000);
const 记沟通数 = (page: Page) => page.evaluate(() => (window as unknown as { __记沟通?: unknown[] }).__记沟通?.length ?? 0);
const 忙 = (page: Page) => page.evaluate(() => (window as unknown as { __忙: () => boolean }).__忙());
const 刷过 = (page: Page) => page.evaluate(() => (window as unknown as { __刷?: number }).__刷 ?? 0);

it("只贴了纪要原文、存上后断网：不刷新，框留着；联网再传一次才刷新", async () => {
  const { page } = await open(开口());
  try {
    let 断 = false;
    await page.route("http://proj.test/api/attachments**", (r) => (断 ? r.abort("internetdisconnected") : r.fulfill({ json: { ok: true, attachments: [] } })));
    await 贴整理(page);
    await page.evaluate(() => { Reflect.set(window, "__记沟通回", new Promise((ok) => { Reflect.set(window, "__放", () => ok({ ok: true, followUpId: "fx" })); })); });
    await 保存键(page).click(); await expect.poll(() => 记沟通数(page)).toBe(1);
    断 = true; await page.context().setOffline(true);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await page.getByText(/会议纪要原文没存上：/).waitFor(); await page.waitForTimeout(500); expect(await 刷过(page)).toBe(0);
    断 = false; await page.context().setOffline(false);
    await page.getByRole("button", { name: "再传一次" }).click(); await expect.poll(() => 刷过(page)).toBeGreaterThan(0);
  } finally { await page.close(); }
}, 40_000);

it("客户页售后回访顺手完成到期计划、存上后断网：叫记录页先别刷新", async () => {
  const { page } = await open(开口(), { 只手动: true });
  try {
    await page.route("http://proj.test/api/attachments?**", (r) => r.abort("internetdisconnected"));
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown> & { __客户表: (开: boolean, 多: object) => void };
      w.__须知 = { ok: true, 能记: true, 售后回访: true, phase: "交付", 要下一步: false, 回收预演: null, contactId: null, 卡点默认: null, 卡点原因们: [] };
      w.__放行 = new Promise((ok) => { w.__放 = ok; });
      w.__客户表(true, { 只记售后: true, projects: [], 售后项目: [{ id: "p3", name: "丙项目" }], 待收口计划: { id: "pl", subject: "回访", plannedAt: "2000-01-01", method: "电话沟通" }, 完成了计划: (...a: unknown[]) => { w.__收口 = a.slice(1); } });
    });
    await page.getByTestId("after-sale-lock").or(page.locator(".as-note")).first().waitFor();
    await page.locator("#content").fill("回访了一次");
    await page.locator('.ant-modal:visible input[type=file][accept*="image"]').first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgo=", "base64") });
    await page.locator(".ant-modal-footer .save-btn").click();
    await page.context().setOffline(true);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await page.locator(".ant-notification-notice").getByText("沟通存上了，1 张截图没传上").waitFor();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "__收口") as unknown), { timeout: 5000 }).toEqual([true, true]); // 对勾放完才收尾
    expect(await 刷过(page)).toBe(0);
  } finally { await page.close(); }
}, 40_000);

// T-1426 项目页记沟通：提交号＝基号-内容指纹，回包丢了再点认回那一条
const 号们 = (page: Page) => page.evaluate(() => ((window as unknown as { __记沟通?: { 提交号?: string }[][] }).__记沟通 ?? []).map((x) => x[1].提交号 ?? ""));
const 断网 = (page: Page, 断: boolean) => page.evaluate((x) => Reflect.set(window, "__记沟通回", x ? { then: (_: unknown, 拒: (e: Error) => void) => 拒(new TypeError("Failed to fetch")) } : undefined), 断);
const 交一次 = async (page: Page, 第几次: number) => { await 保存键(page).click(); await expect.poll(async () => (await 号们(page)).length).toBe(第几次); await expect.poll(async () => (await 保存键(page).count()) === 0 || !(await 保存键(page).getAttribute("class"))!.includes("loading")).toBe(true); };
const 填两格 = async (page: Page, 内容: string) => { await page.getByLabel("沟通内容", { exact: true }).fill(内容); await page.getByLabel("下一步计划").fill("发报价单"); };

it("记沟通交了断网再点：号一样；改了字号不一样；记成后再记同样的字也是新号", async () => {
  const { page } = await open(开口());
  try {
    await 开弹窗(page); await 填两格(page, "聊了交期"); await 断网(page, true);
    await 交一次(page, 1); await 交一次(page, 2);
    await 填两格(page, "聊了交期和价格"); await 交一次(page, 3);
    await 断网(page, false); await 交一次(page, 4);
    await page.locator(".follow-modal .ant-modal").waitFor({ state: "hidden" });
    await 开弹窗(page); await 填两格(page, "聊了交期和价格"); await 交一次(page, 5);
    const [一, 二, 三, 四, 五] = await 号们(page);
    expect(一).toBeTruthy(); expect(二).toBe(一); expect(三).not.toBe(一); expect(四).toBe(三);
    expect(五).toBeTruthy(); expect(五.split("-").slice(0, -1)).not.toEqual(四.split("-").slice(0, -1));
  } finally { await page.close(); }
}, 45_000);
it("记沟通断网后刷新、草稿带回再点：号还是原来的（过了几分钟也一样）", async () => {
  const { page } = await open(开口());
  try {
    await 开弹窗(page); await 填两格(page, "聊了交期"); await 断网(page, true); await 交一次(page, 1);
    const [一] = await 号们(page);
    await page.waitForTimeout(1200); // 等草稿落到本机
    await page.reload(); await page.clock.setFixedTime(new Date(Date.now() + 5 * 60_000));
    await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({}));
    await 开弹窗(page);
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("聊了交期");
    await 交一次(page, 1);
    expect(一).toBeTruthy(); expect(await 号们(page)).toEqual([一]);
  } finally { await page.close(); }
}, 45_000);

// T-1426 选着的那条识别失败后点重试：认好了能填进来，不盖人写的字
const 败 = () => 条({ status: "整理失败", 错: "没转成", 确认: { 主题: "", 要点: "", 转写: null } });
const 成 = () => 条({ status: "待确认", 确认: { 主题: "", 要点: "谈了什么：交期", 转写: "说话人1：交期多久" } });
async function 开失败的() {
  const { page } = await open(开口({ 草稿们: [败()] }));
  const 况 = { 草: 败(), 重试: 0, 存: [] as string[] };
  await page.route(/\/api\/coach-rec\//, async (r) => {
    const u = r.request().url();
    if (u.includes("/draft")) { 况.存.push(r.request().postData() ?? ""); return r.fulfill({ json: { ok: true } }); }
    if (u.includes("/retry")) { 况.重试++; 况.草 = 条({ status: "转写中" }); return r.fulfill({ json: { ok: true } }); }
    if (u.includes("/follow") && r.request().method() === "GET") return r.fulfill({ json: { 口: 开口({ 草稿们: [况.草] }) } });
    return r.fallback();
  });
  await 开弹窗(page); await 钮(page, "看着文字自己写").click();
  return { page, 况, 内容: page.getByLabel("沟通内容", { exact: true }), 卡: page.getByTestId("follow-rec-draft") };
}
const 状态到 = (卡: import("playwright").Locator, 状态: string) => expect.poll(() => 卡.getAttribute("data-status"), { timeout: 15_000 }).toBe(状态);

it("识别失败点重试，没写字：认好后自动填进来", async () => {
  const { page, 况, 内容, 卡 } = await 开失败的();
  try {
    await 钮(page, "重试").click(); await 状态到(卡, "转写中");
    况.草 = 成();
    await expect.poll(() => 内容.inputValue(), { timeout: 15_000 }).toContain("谈了什么：交期");
  } finally { await page.close(); }
}, 45_000);
it("识别失败点重试，写了字：字还在、有「填进下面」，期间不把人写的字存成要点", async () => {
  const { page, 况, 内容, 卡 } = await 开失败的();
  try {
    await 内容.fill("我自己写的一句"); await 钮(page, "重试").click(); await 状态到(卡, "转写中");
    况.草 = 成();
    await 状态到(卡, "待确认"); await 钮(page, "填进下面").waitFor();
    await page.waitForTimeout(1500); // 过了存草稿的一秒
    expect(await 内容.inputValue()).toBe("我自己写的一句");
    expect(况.存).toEqual([]);
  } finally { await page.close(); }
}, 45_000);
it("识别重试又失败：还能再试，再认好能填进来", async () => {
  const { page, 况, 内容, 卡 } = await 开失败的();
  try {
    await 钮(page, "重试").click(); await 状态到(卡, "转写中");
    况.草 = 败(); await 状态到(卡, "整理失败");
    await 钮(page, "重试").click(); await expect.poll(() => 况.重试).toBe(2); await 状态到(卡, "转写中");
    况.草 = 成();
    await expect.poll(() => 内容.inputValue(), { timeout: 15_000 }).toContain("谈了什么：交期");
  } finally { await page.close(); }
}, 60_000);
