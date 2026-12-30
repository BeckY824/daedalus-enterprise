/**
 * 企业版客户页记跟进默认挂项目（10-27 会议：「默认自动关联当前项目」；服务端规则见 ent-followup-project.test.ts）。
 *
 *   给了一个在推项目：「关联商机」换成「关联项目」，默认选它；必选，不能清空（10-28 A2）
 *   几个在推项目（11-17 沟通必须挂项目）：不预选、不猜，不选存不了，选了交上去带它
 *   给了空列表（11-17，取代 P-界面-35）：这一格写「这位客户还没有项目，先建一个项目再记沟通」+「新建项目」（我不能建：「请联系负责人先建项目」）；
 *     点保存拦下、不发请求，写好的内容留在框里
 *   编辑：不摆这一格，交上去不带 projectId
 *   开关关闭（页面不给 projects）：和原来一样是「关联商机」，交上去不带 projectId
 *   Windows 1024 / 1280 / 1366：超长项目名不横向撑出，「保存」点得中
 *   选了项目且项目能记（2026-10-30 P0-3）：多出「下一步计划」「下一步时间」，走项目详情同一个 记项目沟通Action；
 *     11-05 起不再问「客户明确回复了吗」，下一步计划必填；
 *     选下一步时间时预演回收日（记完这条 → 回收日变为 MM-DD，11-18 起下一步时间不改回收日）；下一步时间默认 3 天后（P-界面-34），可改
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 北京日 } from "./helpers/beijing-date";
import { 本人改公海话, 本人改沟通项目话, 本人改沟通过时话, 本人改过时提示 } from "@/lib/enterprise/follow-edit-text";

let browser: Browser, bundle: string;
const 基 = new Date(1_700_000_000_000); // 注入的固定时钟（北京时间下午）
const plugin: Plugin = { name: "followup-project-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1},push(){}});");
  stub(/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 项目沟通须知=async()=>(window.__须知??{ok:true,能记:false}),记项目沟通Action=async(id,x,卡点)=>{window.__项目存={id,...x};window.__卡点=卡点;(window.__沟通写??=new Set()).add(x.提交号);if(window.__丢回应){window.__丢回应=0;throw new TypeError('Failed to fetch')}if(window.__项目抛)throw new TypeError('Failed to fetch');return window.__项目存回??{ok:true,followUpId:'f1',自动推到:window.__推到}};"));
  stub(/^\.\/actions$/, "export const 读同客户上一条=async()=>({ok:true,上一条:window.__上一条??null});export const saveFollowUp=async x=>{window.__存=x;window.__存次=(window.__存次||0)+1;return{ok:true,id:'f1',...(window.__存回??{})}},completePlan=async()=>({ok:true});export const saveTask=async x=>{(window.__待办号??=[]).push(x.提交号);if(window.__待办抛){window.__待办抛=0;throw new TypeError('Failed to fetch')}return{ok:true,id:'t1'}},savePlan=async()=>({ok:true,id:'n1'});");
  stub(/^\.\/ai$/, "export const parseFollowUpDraft=async()=>window.__解析??({ok:false,error:'no'});");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  // 缺联系人那一问（T-0727）用到的项目进程件：服务端动作和时间线不打进来
  stub(/projects\/process-actions$/, 补全动作桩("src/app/(app)/projects/process-actions.ts", "export const 记项目进程Action=async()=>({ok:true});"));
  stub(/projects\/\[id\]\/Timeline$/, "export const KindPick=()=>null;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import FollowUpForm from '@/app/(app)/customers/[id]/FollowUpForm';import {QuickNurtureProvider} from '@/components/QuickNurture';
    const 一键={能建:async()=>window.__不能一键?{能:false,原因:window.__不能一键}:{能:true},建:async(c)=>{window.__一键=[...(window.__一键||[]),c];await new Promise(r=>setTimeout(r,80));return window.__一键回??{ok:true,projectId:'n1',项目们:[{id:'n1',name:'新培育'}],进程:'后售培育',提示:'请在 今天 10:30 前记录一条有效沟通'}}};
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司年度框架采购项目'.repeat(5);
    window.__render=({项目,编辑,新建,售后,关,一键开,只记售后,速记,录音口})=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><QuickNurtureProvider value={一键开?一键:null}>
      <FollowUpForm open={!关} onClose={()=>{}} onSaved={(id)=>{window.__存好=[id??null]}} customerId="c1" aiEnabled={!!速记||!!录音口} initialAiText={速记}
        record={编辑?{id:'f9',type:'PHONE',title:'',content:'原来的',status:'已完成',occurredAt:'2026-10-20T10:00:00.000Z',updatedAt:'2026-10-20T10:00:00.000Z'}:null}
        contacts={[]} opportunities={项目==null?[{id:'o1',name:'一个商机'}]:[]}
        projects={项目==='有'?[{id:'p1',name:长}]:项目==='多'?[{id:'p1',name:长},{id:'p2',name:'二号项目'}]:项目==='空'?[]:null}
        只记售后={只记售后} 售后项目={售后?[{id:'d1',name:'已交付一号'}]:null}
        新建项目={新建==='能'?()=>{window.__建=(window.__建||0)+1}:新建==='不能'?null:undefined}/>
    </QuickNurtureProvider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
type 参数 = { 项目?: "有" | "多" | "空" | null; 编辑?: boolean; 须知?: unknown; 新建?: "能" | "不能"; 售后?: boolean; 关?: boolean; 一键开?: boolean; 只记售后?: boolean; 不能一键?: string; 速记?: string; 解析?: unknown; 录音口?: { 账号: string; 不能: null; 录音不能: null; 草稿们: object[] } };
async function open(p: 参数, width = 1366, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(5000); await page.addInitScript(拨表, 基.getTime());
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://fup.test/**", r => r.fulfill(p.录音口 && r.request().url().includes("/api/coach-rec/follow") ? { json: { 口: p.录音口 } } : { contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://fup.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(x => { Reflect.set(window, "__须知", x.须知); Reflect.set(window, "__不能一键", x.不能一键); Reflect.set(window, "__解析", x.解析); (window as unknown as { __render: (x: 参数) => void }).__render(x); }, p);
  if (!p.关) await page.getByRole("button", { name: /保\s*存/ }).waitFor();
  return { page, errors };
}
async function 存(page: import("playwright").Page) {
  await page.locator("#content").fill("聊了报价");
  await page.getByRole("button", { name: /保\s*存/ }).click();
  await page.waitForFunction(() => Reflect.get(window, "__存"));
  return page.evaluate(() => Reflect.get(window, "__存") as Record<string, unknown>);
}
const 格 = (page: import("playwright").Page, 名: string) => page.locator(".ant-form-item").filter({ has: page.locator(`label:text-is("${名}")`) });

it("只有一个在推项目：「关联项目」默认选它，交上去带它；没有「关联商机」", async () => {
  const { page, errors } = await open({ 项目: "有" });
  try {
    expect(await 格(page, "关联商机").count()).toBe(0);
    expect(await 格(page, "关联项目").locator(".ant-select-content").innerText()).toContain("年度框架采购项目");
    expect((await 存(page)).projectId).toBe("p1");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("有在推项目时「关联项目」必选：没有清除按钮", async () => {
  const { page } = await open({ 项目: "有" });
  try {
    const 项 = 格(page, "关联项目");
    expect(await 项.locator(".ant-select-content-has-value").count()).toBe(1);
    await 项.locator(".ant-select").hover();
    expect(await 项.locator(".ant-select-clear").count()).toBe(0);
    expect(await 项.locator(".ant-form-item-required").count()).toBe(1);
  } finally { await page.close(); }
});

it("几个在推项目：不预选（不猜），不选存不了；选了交上去带它", async () => {
  const { page, errors } = await open({ 项目: "多" });
  try {
    const 项 = 格(page, "关联项目");
    expect(await 项.locator(".ant-select-content-has-value").count()).toBe(0);
    await page.locator("#content").fill("聊了报价");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => 项.innerText()).toContain("请选择关联项目");
    expect(await page.evaluate(() => Reflect.get(window, "__存"))).toBeUndefined();
    // 拦下了，写好的内容还在
    expect(await page.locator("#content").inputValue()).toBe("聊了报价");
    await 项.locator(".ant-select").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "二号项目" }).click();
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    expect((await page.evaluate(() => Reflect.get(window, "__存") as Record<string, unknown>)).projectId).toBe("p2");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有项目（11-17）：写明先建项目、给「新建项目」；保存拦下不发请求，内容留在框里", async () => {
  const { page, errors } = await open({ 项目: "空", 新建: "能" });
  try {
    const 项 = 格(page, "关联项目");
    expect(await 项.getByRole("note").innerText()).toContain("这位客户还没有项目，先建一个项目再记沟通");
    await 项.getByRole("button", { name: "新建项目" }).click();
    expect(await page.evaluate(() => Reflect.get(window, "__建"))).toBe(1);
    await page.locator("#content").fill("聊了报价");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => page.getByText("这位客户还没有项目，先建一个项目再记沟通").count()).toBeGreaterThan(1);
    expect(await page.evaluate(() => Reflect.get(window, "__存"))).toBeUndefined();
    expect(await page.locator("#content").inputValue()).toBe("聊了报价");
    // 框还开着，没有「已记下」
    expect(await page.getByRole("dialog").count()).toBe(1);
    expect(await page.getByRole("button", { name: "已记下" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有项目、我不能新建项目：不摆按钮，说「请联系负责人先建项目」", async () => {
  const { page, errors } = await open({ 项目: "空", 新建: "不能" });
  try {
    const 项 = 格(page, "关联项目");
    expect(await 项.getByRole("button", { name: "新建项目" }).count()).toBe(0);
    expect(await 项.innerText()).toContain("请联系负责人先建项目");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("挂上了：保存键里说「已记下」，不出旧的「记为客户沟通」", async () => {
  const { page } = await open({ 项目: "有" });
  try {
    await 存(page);
    // 成了在保存键里说（原型 g.save）
    await page.getByRole("button", { name: "已记下" }).waitFor();
    expect(await page.getByText("记为客户沟通").count()).toBe(0);
  } finally { await page.close(); }
});

it("编辑：不摆「关联项目」，交上去不带 projectId", async () => {
  const { page, errors } = await open({ 项目: "有", 编辑: true });
  try {
    expect(await 格(page, "关联项目").count()).toBe(0);
    expect(await 格(page, "关联商机").count()).toBe(0);
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    expect(await page.evaluate(() => Reflect.get(window, "__存") as Record<string, unknown>)).not.toHaveProperty("projectId");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("开关关闭（不给 projects）：还是「关联商机」，交上去不带 projectId", async () => {
  const { page, errors } = await open({ 项目: null });
  try {
    expect(await 格(page, "关联商机").count()).toBe(1);
    expect(await 格(page, "关联项目").count()).toBe(0);
    expect(await 存(page)).not.toHaveProperty("projectId");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：没项目的提示和「新建项目」在框里不撑出、按钮点得中", async (w) => {
  const { page } = await open({ 项目: "空", 新建: "能" }, w, 768);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 框 = (await page.getByRole("dialog").boundingBox())!;
    const 话 = (await page.locator(".fu-np-note").boundingBox())!;
    expect(话.x).toBeGreaterThanOrEqual(框.x);
    expect(话.x + 话.width).toBeLessThanOrEqual(框.x + 框.width);
    // 一句话不折行（量出来只有一行高）
    expect(await page.locator(".fu-np-note").evaluate((e) => e.getClientRects().length)).toBe(1);
    const 钮 = page.locator(".fu-np").getByRole("button", { name: "新建项目" });
    await 钮.scrollIntoViewIfNeeded();
    const b = (await 钮.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(框.x + 框.width);
    const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [b.x + b.width / 2, b.y + b.height / 2]);
    expect(点中).toBe("新建项目");
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：超长项目名不横向撑出，「保存」点得中", async (w) => {
  const { page } = await open({ 项目: "有" }, w);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 框 = (await page.getByRole("dialog").boundingBox())!;
    const 项 = (await 格(page, "关联项目").boundingBox())!;
    expect(项.x + 项.width).toBeLessThanOrEqual(框.x + 框.width);
    const btn = page.getByRole("button", { name: /保\s*存/ });
    const box = (await btn.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(w);
    const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box.x + box.width / 2, box.y + box.height / 2]);
    expect(点中).toBe(await btn.textContent());
  } finally { await page.close(); }
});

const 卡点默认 = { 默认类型: "轻度卡点", 默认影响: "短期不影响" };
const 须知 = (底子: { 起点日: string; 天数: number } | null, 能发卡点 = true) => ({ ok: true, 能记: true, phase: "线索", 要下一步: true, 回收预演: 底子, contactId: "k1", 卡点默认: 能发卡点 ? 卡点默认 : null, 卡点原因们: 能发卡点 ? ["价格", "交期"] : [] });
/**
 * 页面里的 Date 从固定时刻起照常走。不用 page.clock：它连 setTimeout 一起换掉，速记自动整理靠 0 毫秒定时器，
 * 会赶在触发前被重画清掉；时间定死不走，防连点又会吞掉第二次点
 */
function 拨表(起: number) {
  const 真 = Date, 开 = performance.now(), 此刻 = () => 起 + Math.floor(performance.now() - 开);
  window.Date = new Proxy(真, {
    construct: (T, a: unknown[]) => Reflect.construct(T, a.length ? a : [此刻()]) as Date,
    apply: () => new 真(此刻()).toString(),
    get: (T, k) => (k === "now" ? 此刻 : Reflect.get(T, k)),
  });
}
/** 页面时钟那天往后数 n 天 */
const 天后 = (n: number) => 北京日(基.getTime() + n * 86400_000);
const 今天 = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(基);

it("项目能记：不再问客户明确回复了吗，下一步计划必填，走项目同一个 action，选明天预演回收日", async () => {
  const { page, errors } = await open({ 项目: "有", 须知: 须知({ 起点日: 今天(), 天数: 7 }) });
  try {
    // F-跟进-06：主区只有内容、卡点、下一步、下一步时间；别的在默认折起的「更多」里
    const 更多 = page.getByRole("button", { name: /更多：/ });
    await 更多.waitFor();
    expect(await 更多.getAttribute("aria-expanded")).toBe("false");
    expect(await 格(page, "客户明确回复了吗").count()).toBe(0);
    expect(await page.getByText("客户明确回复了", { exact: true }).count()).toBe(0);
    expect(await 格(page, "标题").isVisible()).toBe(false);
    await page.locator("#content").fill("聊了报价");
    // 没写下一步就存：拦在主区「下一步计划」，「更多」不用展开
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => 格(page, "下一步计划").innerText()).toContain("请写下一步计划");
    expect(await 更多.getAttribute("aria-expanded")).toBe("false");
    expect(await page.evaluate(() => Reflect.get(window, "__项目存"))).toBeUndefined();
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    const 时 = page.locator(".ant-form-item").filter({ has: page.locator('label:text-is("下一步时间")') });
    // P-界面-34（原型 dt.follow）：下一步时间默认 3 天后，「3 天后」那颗亮着；改成明天照样能改
    expect(await 时.getByRole("button", { name: "3 天后" }).getAttribute("aria-pressed")).toBe("true");
    // F-062（E-792）：默认值是 3 天后北京 08:30，输入框里带钟点；点快捷钮也是 08:30
    expect(await 时.locator('input[aria-label="下一步时间"]').inputValue()).toMatch(/ 08:30$/);
    await 时.getByRole("button", { name: /明\s*天/ }).click();
    expect(await 时.locator('input[aria-label="下一步时间"]').inputValue()).toMatch(/ 08:30$/);
    const 明 = 天后(1);
    // 下一步时间只提醒、不改回收日（11-18）：回收日 = 起点（今天）+ 7 天，不是明天过完
    const 后 = new Date(Date.parse(今天() + "T00:00:00Z") + 7 * 86400_000).toISOString().slice(5, 10);
    await expect.poll(() => 时.innerText()).toContain(`记完这条 → 回收日变为 ${后}`);
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__项目存"));
    const 交 = await page.evaluate(() => Reflect.get(window, "__项目存") as Record<string, unknown>);
    expect(交).toMatchObject({ id: "p1", 阶段: "线索", 下一步: "周五前发报价单", 下一步时间: `${明} 08:30`, content: "聊了报价" });
    expect(交).not.toHaveProperty("明确回复");
    // 标题、状态等随这一次交（额外），不再补一刀 saveFollowUp（M-权限-09 成员改不了沟通）
    expect(交).toMatchObject({ 额外: { status: "已完成", durationMinutes: null } });
    expect(await page.evaluate(() => Reflect.get(window, "__存"))).toBeUndefined();
    // 卡点没动：类型「暂无卡点」，照样交给服务端判（不生成）；11-19 起不再带标题、描述
    expect(await page.evaluate(() => Reflect.get(window, "__卡点"))).toEqual({ type: "暂无卡点", impact: null, reasons: [] });
    // T-0881：带回新沟通的 id，客户页据此就地读回、计数立刻加 1
    // 对勾放完（SaveButton 成了留 1400 ms）才交给页面，默认等 1 秒不够
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "__存好")), { timeout: 10_000 }).toEqual(["f1"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目模式被拦以后改任何一格就收掉按钮上方那行旧原因（11-26 / 1215A-25）：断网后逐字改下一步计划收、服务端拦后点下一步时间收；保存键的字始终不变", async () => {
  const { page, errors } = await open({ 项目: "有", 须知: 须知({ 起点日: 今天(), 天数: 7 }) });
  try {
    const 因 = page.locator(".fm-foot-err");
    await page.locator("#content").click();
    await page.keyboard.type("聊了报价细节", { delay: 20 });
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    // 断网（网络错）：原因写在按钮上方一行，保存键不改字
    await page.evaluate(() => Reflect.set(window, "__项目抛", true));
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await 因.waitFor();
    // 不是沟通内容那格：逐字改下一步计划，一敲就收
    await 格(page, "下一步计划").locator("input").click();
    await page.keyboard.press("End");
    await page.keyboard.type("和样品", { delay: 20 });
    await expect.poll(() => 因.count(), { timeout: 1000 }).toBe(0);
    // 服务端拦：点下一步时间的快捷键也收
    await page.evaluate(() => { Reflect.deleteProperty(window, "__项目抛"); Reflect.set(window, "__项目存回", { ok: false, error: "刚被别人结束了，请刷新" }); });
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => 因.innerText()).toBe("刚被别人结束了，请刷新");
    expect(await page.locator(".save-why").count()).toBe(0);
    expect(await page.getByRole("button", { name: /保\s*存/ }).count()).toBe(1);
    await 格(page, "下一步时间").getByRole("button", { name: /明\s*天/ }).click();
    await expect.poll(() => 因.count(), { timeout: 1000 }).toBe(0);
    expect(await page.locator("#content").inputValue()).toBe("聊了报价细节");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-26 审查：本人限时改被服务端拒的那几句（客户进了公海、挂的项目记不了沟通、过了 30 分钟）改哪格都改不好：
// 保存灰掉、原因只写在表单下方（不再同时浮在保存键上，同一句不显示两遍）、页面刷一下（同项目页 EditFollowModal）；关了再开从头来。
// 别的原因（比如撞了版本）照旧浮在保存键上、一改就收
const 重开 = async (page: import("playwright").Page, x: 参数) => {
  await page.evaluate((v) => (window as unknown as { __render: (x: 参数) => void }).__render({ ...v, 关: true }), x);
  await expect.poll(() => page.locator(".ant-modal-wrap:visible").count()).toBe(0);
  await page.evaluate((v) => (window as unknown as { __render: (x: 参数) => void }).__render(v), x);
  await page.getByRole("button", { name: /保\s*存/ }).waitFor();
};
// 等弹框动画走完：改老记录的草稿只存「和打开那一刻不一样的格子」，那一刻在动画走完时才记（form-guard 开好了），之前打的字不算改过
const 等开稳 = (page: import("playwright").Page) => page.waitForTimeout(600);
// 这条沟通（f9）在本机的草稿：几份、连起来的原文
const 稿 = (page: import("playwright").Page) => page.evaluate(() => {
  const 们 = Object.keys(localStorage).filter((k) => k.includes("编辑跟进:f9"));
  return { 数: 们.length, 文: 们.map((k) => localStorage.getItem(k) ?? "").join("\n") };
});
it("编辑沟通被拒「客户进了公海 / 挂的项目记不了沟通」：保存灰掉、原因只在框里写一遍、刷新页面；草稿不清、再改照常存；关了再开从头来；别的原因写在按钮上方一行（保存键不改字）、一改就收", async () => {
  const { page, errors } = await open({ 项目: null, 编辑: true });
  try {
    const 因 = page.locator(".save-why");
    const 行 = page.locator(".fm-foot-err");
    const 键 = page.getByRole("button", { name: /保\s*存/ });
    const 框里 = page.locator(".ant-modal-body .csq-err[role=alert]");
    for (const [话, 先写, 再写] of [[本人改公海话, "甲一", "甲二"], [本人改沟通项目话, "乙一", "乙二"]] as const) {
      const 刷前 = await page.evaluate(() => (Reflect.get(window, "__刷") as number | undefined) ?? 0);
      await 等开稳(page);
      await page.locator("#content").click();
      await page.keyboard.press("End");
      await page.keyboard.type(先写, { delay: 20 });
      await expect.poll(async () => (await 稿(page)).文).toContain(先写);
      await page.evaluate((x) => Reflect.set(window, "__存回", { ok: false, error: x }), 话);
      await 键.click();
      await expect.poll(() => 键.isDisabled()).toBe(true);
      expect(await 框里.innerText()).toBe(话);
      expect(await 键.getAttribute("title")).toBe(话);
      // 同一句不在保存键上再浮一遍
      await page.waitForTimeout(300);
      expect(await 因.count()).toBe(0);
      expect(await page.getByText(话, { exact: true }).count()).toBe(1);
      expect(await page.evaluate(() => Reflect.get(window, "__刷"))).toBe(刷前 + 1);
      // 不是过时：草稿不清，再改照常存
      expect((await 稿(page)).文).toContain(先写);
      await page.locator("#content").click();
      await page.keyboard.press("End");
      await page.keyboard.type(再写, { delay: 20 });
      await expect.poll(async () => (await 稿(page)).文).toContain(再写);
      expect(await 因.count()).toBe(0);
      expect(await 键.isDisabled()).toBe(true);
      // 关了再开：上一次的拒绝不带过来，保存又能点、框里那句没了
      await 重开(page, { 项目: null, 编辑: true });
      expect(await 键.isDisabled()).toBe(false);
      expect(await 框里.count()).toBe(0);
    }
    await page.evaluate(() => Reflect.set(window, "__存回", { ok: false, error: "这条刚被别人改过，请刷新后再改" }));
    await 键.click();
    await expect.poll(() => 行.innerText()).toBe("这条刚被别人改过，请刷新后再改");
    expect(await 因.count()).toBe(0);
    expect(await 键.isDisabled()).toBe(false);
    expect(await 框里.count()).toBe(0);
    await page.locator("#content").click();
    await page.keyboard.type("再", { delay: 20 });
    await expect.poll(() => 行.count(), { timeout: 1000 }).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("编辑沟通被拒「超过 30 分钟」：同项目页——换成过时那句（只在框里写一遍）、保存灰掉、草稿清掉且再改也不存、刷新页面；灰着不再交；关了再开草稿恢复保存", async () => {
  const { page, errors } = await open({ 项目: null, 编辑: true });
  try {
    const 因 = page.locator(".save-why");
    const 键 = page.getByRole("button", { name: /保\s*存/ });
    const 框里 = page.locator(".ant-modal-body .csq-err[role=alert]");
    const 稿数 = async () => (await 稿(page)).数;
    await page.locator("#content").click();
    await page.keyboard.press("End");
    await page.keyboard.type("补一句", { delay: 20 });
    await expect.poll(稿数).toBeGreaterThan(0);
    await page.evaluate((x) => Reflect.set(window, "__存回", { ok: false, error: x }), 本人改沟通过时话);
    await 键.click();
    await expect.poll(() => 键.isDisabled()).toBe(true);
    expect(await 框里.innerText()).toBe(本人改过时提示);
    await page.waitForTimeout(300);
    expect(await 因.count()).toBe(0);
    expect(await page.getByText(本人改过时提示, { exact: true }).count()).toBe(1);
    expect(await page.evaluate(() => Reflect.get(window, "__刷"))).toBe(1);
    await expect.poll(稿数).toBe(0);
    await page.keyboard.type("又", { delay: 20 });
    await page.waitForTimeout(300);
    expect(await 稿数()).toBe(0);
    expect(await 框里.innerText()).toBe(本人改过时提示);
    await 键.click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => Reflect.get(window, "__存次"))).toBe(1);
    // 关了再开：从头来，改了照常存草稿
    await 重开(page, { 项目: null, 编辑: true });
    expect(await 键.isDisabled()).toBe(false);
    expect(await 框里.count()).toBe(0);
    await 等开稳(page);
    await page.locator("#content").click();
    await page.keyboard.press("End");
    await page.keyboard.type("重开后", { delay: 20 });
    await expect.poll(async () => (await 稿(page)).文).toContain("重开后");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("组员记（11-19 客户答复，原审核 11-18 权限 P1-11）：须知说是组员——不摆下一步计划、下一步时间；不写下一步也存得上，交上去不带下一步；1024 / 1280 / 1366", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await open({ 项目: "有", 须知: { ...须知(null), 要下一步: false, 组员记: true } }, w);
    try {
      await page.locator("#content").waitFor();
      expect(await 格(page, "下一步计划").count()).toBe(0);
      expect(await page.locator('label:text-is("下一步时间")').count()).toBe(0);
      await page.locator("#content").fill("组员聊了报价");
      await page.getByRole("button", { name: /保\s*存/ }).click();
      await page.waitForFunction(() => Reflect.get(window, "__项目存"));
      const 交 = await page.evaluate(() => Reflect.get(window, "__项目存") as Record<string, unknown>);
      expect(交).toMatchObject({ content: "组员聊了报价" });
      expect(交.下一步 ?? null).toBeNull();
      expect(交.下一步时间 ?? null).toBeNull();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("项目不能记（比如已结束）、规则关着：照旧走 saveFollowUp；不显示回收日预演", async () => {
  const { page, errors } = await open({ 项目: "有", 须知: { ok: true, 能记: false } });
  try {
    expect(await 格(page, "客户明确回复了吗").count()).toBe(0);
    expect((await 存(page)).projectId).toBe("p1");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const b = await open({ 项目: "有", 须知: 须知(null) });
  try {
    const 时 = b.page.locator(".ant-form-item").filter({ has: b.page.locator('label:text-is("下一步时间")') });
    await 时.getByRole("button", { name: "3 天后" }).click();
    expect(await 时.innerText()).not.toContain("回收日变为");
  } finally { await b.page.close(); }
});

it("F-跟进-08：卡点在沟通内容和下一步之间；11-19 选了类型阻碍原因必填（没选拦下）、能打字新增，没有标题和卡在哪儿；不能发卡点的不摆", async () => {
  const { page, errors } = await open({ 项目: "有", 须知: 须知(null) });
  try {
    const 类型 = page.getByRole("combobox", { name: "卡点类型" });
    await 类型.waitFor();
    // 位置：沟通内容 < 卡点 < 下一步
    const y = async (l: import("playwright").Locator) => (await l.boundingBox())!.y;
    expect(await y(page.locator("#content"))).toBeLessThan(await y(类型));
    expect(await y(类型)).toBeLessThan(await y(格(page, "下一步计划")));
    // 打开默认「暂无卡点」；11-19：暂无时只摆类型一格，不带出影响、原因（不留卡点标识）；标题、卡在哪儿任何时候都没有
    expect(await page.locator(".follow-blocker").innerText()).toContain("暂无卡点");
    expect(await page.getByRole("combobox", { name: "卡点影响" }).count()).toBe(0);
    expect(await page.getByRole("combobox", { name: "阻碍原因" }).count()).toBe(0);
    expect(await page.getByLabel("卡点标题").count()).toBe(0);
    expect(await page.getByLabel("卡点描述").count()).toBe(0);
    await 类型.click();
    await page.locator(".ant-select-item-option").filter({ hasText: "重要卡点" }).click();
    expect(await page.getByRole("combobox", { name: "卡点影响" }).count()).toBe(1);
    const 原因 = page.getByRole("combobox", { name: "阻碍原因" });
    expect(await 原因.count()).toBe(1);
    expect(await page.getByLabel("卡点标题").count()).toBe(0);
    expect(await page.getByLabel("卡点描述").count()).toBe(0);
    await page.locator("#content").fill("聊了报价");
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    await 格(page, "下一步时间").getByRole("button", { name: "3 天后" }).click();
    // 没选原因就存：拦下、说「请选阻碍原因」，不交
    const 存键 = page.getByRole("button", { name: /保\s*存/ });
    await 存键.click();
    await expect.poll(() => page.locator("body").innerText()).toContain("请选阻碍原因");
    expect(await page.evaluate(() => Reflect.get(window, "__项目存"))).toBeUndefined();
    // 选一个 + 直接打字新增一个（纯空格不算）
    await 原因.click();
    await page.locator(".ant-select-item-option").filter({ hasText: "价格" }).click();
    await page.keyboard.type("   ");
    await page.keyboard.press("Enter");
    await page.keyboard.type("对方法务卡合同");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await 存键.click();
    await page.waitForFunction(() => Reflect.get(window, "__项目存"));
    expect(await page.evaluate(() => Reflect.get(window, "__卡点"))).toEqual({ type: "重要卡点", impact: null, reasons: ["价格", "对方法务卡合同"] });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const b = await open({ 项目: "有", 须知: 须知(null, false) });
  try {
    await b.page.getByRole("button", { name: /更多：/ }).waitFor();
    expect(await b.page.getByRole("combobox", { name: "卡点类型" }).count()).toBe(0);
  } finally { await b.page.close(); }
});
it("卡点（11-19）：挑了原因再换回「暂无卡点」，原因清空，交上去是暂无、原因空", async () => {
  const { page, errors } = await open({ 项目: "有", 须知: 须知(null) });
  try {
    const 类型 = page.getByRole("combobox", { name: "卡点类型" });
    await 类型.waitFor();
    await 类型.click();
    await page.locator(".ant-select-item-option").filter({ hasText: "中度卡点" }).click();
    await page.getByRole("combobox", { name: "阻碍原因" }).click();
    await page.locator(".ant-select-item-option").filter({ hasText: "价格" }).click();
    await page.keyboard.press("Escape");
    await 类型.click();
    await page.locator(".ant-select-item-option").filter({ hasText: "暂无卡点" }).click();
    expect(await page.getByRole("combobox", { name: "阻碍原因" }).count()).toBe(0);
    await page.locator("#content").fill("聊了报价");
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__项目存"));
    expect(await page.evaluate(() => Reflect.get(window, "__卡点"))).toEqual({ type: "暂无卡点", impact: null, reasons: [] });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([375, 1024, 1280, 1366])("卡点（11-19）%ipx：选了类型、挂上超长原因，卡点那几格不出框、弹框不横溢", async (w) => {
  const { page, errors } = await open({ 项目: "有", 须知: { ...须知(null), 卡点原因们: ["价格", "原因".repeat(10)] } }, w);
  try {
    const 类型 = page.getByRole("combobox", { name: "卡点类型" });
    await 类型.waitFor();
    await 类型.click();
    await page.locator(".ant-select-item-option").filter({ hasText: "中度卡点" }).click();
    const 原因 = page.getByRole("combobox", { name: "阻碍原因" });
    await 原因.click();
    await page.locator(".ant-select-item-option").filter({ hasText: "原因原因" }).click();
    await page.locator(".ant-select-item-option").filter({ hasText: "价格" }).click();
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 框 = (await page.getByRole("dialog").first().boundingBox())!;
    const 格们 = await page.locator(".follow-blocker").evaluate((el) => [...el.querySelectorAll(".ant-select")].filter((e) => !e.parentElement?.closest(".ant-select")).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }));
    expect(格们.length).toBe(3);
    for (const [左, 右] of 格们) {
      expect(左).toBeGreaterThanOrEqual(框.x - 1);
      expect(右).toBeLessThanOrEqual(框.x + 框.width + 1);
    }
    expect(await page.locator(".follow-blocker").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「更多」整行可点：点箭头、点文字都能展开，展开后滚进可视区，再点收起（11-04，1024/1280/1366 × 768 高）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await open({ 项目: "有", 须知: 须知({ 起点日: 今天(), 天数: 7 }) }, w, 768);
    try {
      const 更多 = page.getByRole("button", { name: /更多：/ });
      await 更多.scrollIntoViewIfNeeded();
      const 点 = async (sel: string) => {
        const b = (await 更多.locator(sel).first().boundingBox())!;
        const x = b.x + Math.min(b.width / 2, 6), y = b.y + b.height / 2;
        expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("button.follow-more-toggle"), [x, y])).toBe(true);
        await page.mouse.click(x, y);
      };
      await 点(".anticon");
      await expect.poll(() => 更多.getAttribute("aria-expanded")).toBe("true");
      const 问 = 格(page, "标题");
      await expect.poll(async () => { const b = await 问.boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= 768; }).toBe(true);
      await 更多.scrollIntoViewIfNeeded();
      await 点(".anticon");
      await expect.poll(() => 更多.getAttribute("aria-expanded")).toBe("false");
      await 点("span");
      await expect.poll(() => 更多.getAttribute("aria-expanded")).toBe("true");
      // 整行不溢出：按钮不比所在列宽
      expect(await 更多.evaluate((e) => e.scrollWidth <= e.parentElement!.clientWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// 售后回访（11-25，E-283）：交付结清的项目另列一组「已交付结清 · 售后回访」，不默认选中；只有交付结清项目时不说「先建项目」，要人选。
// 选了它（项目沟通须知 回 售后回访）：锁着「售后回访」标，不摆卡点、下一步，换成「下次回访（选填）」；保存走 saveFollowUp，带 售后回访 和下次回访计划（主题「售后回访 · 项目名」）
it("售后回访：只有交付结清项目时分组列出、要人选；选了锁着标记、换成下次回访，保存带标记和下次回访计划", async () => {
  const 须知 = { ok: true, 能记: true, phase: "订单", 要下一步: false, 回收预演: null, contactId: null, 卡点默认: null, 卡点原因们: [], 组员记: false, 售后回访: true };
  const { page, errors } = await open({ 项目: "空", 售后: true, 须知 });
  try {
    const 项 = 格(page, "关联项目");
    // 不说先建项目；不预选
    expect(await page.getByText("这位客户还没有项目").count()).toBe(0);
    expect(await 项.locator(".ant-select-content-has-value").count()).toBe(0);
    await 项.locator(".ant-select").click();
    await expect.poll(() => page.locator(".ant-select-item-group").allInnerTexts()).toEqual(["已交付结清 · 售后回访"]);
    await page.locator(".ant-select-item-option").filter({ hasText: "已交付一号" }).click();
    await page.getByTestId("after-sale-lock").waitFor();
    expect(await 格(page, "下一步计划").count()).toBe(0);
    expect(await 格(page, "下次回访（选填）").count()).toBe(1);
    const 日 = new Date(基.getTime() + 5 * 86400_000);
    const 日字 = `${日.getFullYear()}-${String(日.getMonth() + 1).padStart(2, "0")}-${String(日.getDate()).padStart(2, "0")}`;
    await page.getByLabel("下次回访").fill(日字);
    await page.getByLabel("下次回访").press("Enter");
    const x = await 存(page);
    expect(x.projectId).toBe("d1");
    expect(x.售后回访).toBe(true);
    expect((x.附带 as { plan: { subject: string; plannedAt: string } }).plan).toMatchObject({ subject: "售后回访 · 已交付一号", plannedAt: 日字 });
    // 不走 记项目沟通Action（那条不建计划）
    expect(await page.evaluate(() => Reflect.get(window, "__项目存"))).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("售后回访：有在推项目时分两组，默认照旧选在推的那个（交付结清的从不默认）", async () => {
  const { page } = await open({ 项目: "有", 售后: true });
  try {
    const 项 = 格(page, "关联项目");
    expect(await 项.locator(".ant-select-content").innerText()).toContain("年度框架采购项目");
    await 项.locator(".ant-select").click();
    await expect.poll(() => page.locator(".ant-select-item-group").allInnerTexts()).toEqual(["在推", "已交付结清 · 售后回访"]);
  } finally { await page.close(); }
});

it.each([390, 1280])("%ipx：没有在推项目点「建一个培育项目」（T-0763）：连点只发一次，写的内容还在，自动选中新项目，保存带它", async (w) => {
  const { page, errors } = await open({ 项目: "空", 新建: "能", 一键开: true }, w, 844);
  try {
    await page.locator("#content").fill("聊了报价");
    const 项 = 格(page, "关联项目");
    const 钮 = 项.getByRole("button", { name: "建一个培育项目" });
    await 钮.waitFor();
    expect(await 项.getByRole("button", { name: "新建项目" }).count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 钮.evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await expect.poll(() => 项.innerText()).toContain("已建好培育项目（后售培育），接着写完保存就行；请在 今天 10:30 前记录一条有效沟通");
    expect(await page.evaluate(() => Reflect.get(window, "__一键"))).toEqual(["c1"]);
    expect(await 项.locator(".ant-select-content").innerText()).toContain("新培育");
    expect(await page.locator("#content").inputValue()).toBe("聊了报价");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    expect((await page.evaluate(() => Reflect.get(window, "__存") as Record<string, unknown>)).projectId).toBe("n1");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("AI 速记认出方式后一键建（T-0763 复审）：方式留着，不冲回默认", async () => {
  const 草稿 = { followUp: { type: "VISIT", status: "已完成", title: "", content: "上门聊了报价", durationMinutes: null, occurredAt: null, contactId: null, opportunityId: null }, tasks: [], plan: null };
  const { page, errors } = await open({ 项目: "空", 新建: "能", 一键开: true, 速记: "上门拜访聊了报价", 解析: { ok: true, draft: 草稿 } });
  try {
    await expect.poll(() => page.locator("#content").inputValue()).toBe("上门聊了报价");
    await 格(page, "关联项目").getByRole("button", { name: "建一个培育项目" }).click();
    await expect.poll(() => 格(page, "关联项目").innerText()).toContain("已建好培育项目");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    expect(await page.evaluate(() => Reflect.get(window, "__存"))).toMatchObject({ projectId: "n1", type: "VISIT" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("一键没建成：原因写在按钮旁，内容还在；不能新建项目的人不摆这颗", async () => {
  const { page } = await open({ 项目: "空", 新建: "能", 一键开: true });
  try {
    await page.evaluate(() => Reflect.set(window, "__一键回", { ok: false, error: "超了上限，项目没有建" }));
    await page.locator("#content").fill("聊了报价");
    await page.getByRole("button", { name: "建一个培育项目" }).click();
    await expect.poll(() => page.getByRole("alert").allInnerTexts()).toContain("超了上限，项目没有建");
    expect(await page.locator("#content").inputValue()).toBe("聊了报价");
  } finally { await page.close(); }
  const 不能 = await open({ 项目: "空", 新建: "不能", 一键开: true });
  try {
    expect(await 不能.page.getByText("请联系负责人先建项目").count()).toBe(1);
    expect(await 不能.page.getByRole("button", { name: "建一个培育项目" }).count()).toBe(0);
  } finally { await 不能.page.close(); }
});

it("成交过、没有在推项目（T-0763）：下拉下面也能一键建；先选了售后的，建好自动换成新项目、不带售后回访", async () => {
  const { page, errors } = await open({ 项目: "空", 售后: true, 新建: "能", 一键开: true });
  try {
    const 项 = 格(page, "关联项目");
    await 项.locator(".ant-select").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "已交付一号" }).click();
    await expect.poll(() => 项.locator(".ant-select-content").innerText()).toContain("已交付一号");
    await 项.getByRole("button", { name: "建一个培育项目" }).click();
    await expect.poll(() => 项.locator(".ant-select-content").innerText()).toContain("新培育");
    expect(await 项.innerText()).toContain("已建好培育项目（后售培育）");
    const x = await 存(page);
    expect(x.projectId).toBe("n1");
    expect(x.售后回访).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("下拉下面不摆「建一个培育项目」的（T-0763）：有在推项目、记售后回访、不能新建项目", async () => {
  for (const p of [{ 项目: "有", 售后: true, 新建: "能" }, { 项目: "空", 售后: true, 新建: "能", 只记售后: true }, { 项目: "空", 售后: true, 新建: "不能" }] as 参数[]) {
    const { page } = await open({ ...p, 一键开: true });
    try {
      await 格(page, "关联项目").locator(".ant-select").waitFor();
      expect(await page.getByRole("button", { name: "建一个培育项目" }).count()).toBe(0);
    } finally { await page.close(); }
  }
});

it("不能一键建但说得清原因的（T-0763）：两处都不摆按钮，写那一句", async () => {
  for (const 售后 of [false, true]) {
    const { page } = await open({ 项目: "空", 售后, 新建: "能", 一键开: true, 不能一键: "要先判定，请用「新建项目」" });
    try {
      await 格(page, "关联项目").getByText("要先判定，请用「新建项目」").waitFor();
      expect(await page.getByRole("button", { name: "建一个培育项目" }).count()).toBe(0);
    } finally { await page.close(); }
  }
});

it("T-0519 连点保存：同一下点两次、对勾还在时又点一次，都只建一条", async () => {
  const { page } = await open({ 项目: "有" });
  try {
    await page.locator("#content").fill("聊了报价");
    // 对勾只停 1.4 秒：由页面里的观察器一见「成了」就点第三下，不靠测试这头赶上（机器忙时赶不上）
    await page.locator(".ant-modal-footer .save-btn").evaluate((b: HTMLButtonElement) => {
      const 态们: string[] = []; Reflect.set(window, "__态们", 态们);
      new MutationObserver(() => { const 态 = b.dataset.state!; if (态们.at(-1) === 态) return; 态们.push(态); if (态们.filter((x) => x === "成了").length === 1 && 态 === "成了") b.click(); }).observe(b, { attributes: true, attributeFilter: ["data-state"] });
      b.click(); b.click();
    });
    await page.waitForFunction(() => Reflect.get(window, "__存好"), undefined, { timeout: 15_000 });
    const 态们 = await page.evaluate(() => Reflect.get(window, "__态们") as string[]);
    expect(态们).toContain("成了"); expect(态们).not.toContain("没成");
    expect(态们.slice(0, -1)).not.toContain("闲"); // 对勾没被同一下的第二次点冲掉
    expect(await page.evaluate(() => Reflect.get(window, "__存次"))).toBe(1);
  } finally { await page.close(); }
});

const 录音稿 = { 用途: "沟通", id: "r1", status: "待确认", sourceKind: "网页录", 文件名: null, 已收片: [], 段数: 1, 能补: false, 错: null, 确认: { 主题: "", 要点: "谈了什么：交期", 转写: null } };
const 录音参 = (): 参数 => ({ 项目: "有", 须知: 须知(null), 录音口: { 账号: "qa", 不能: null, 录音不能: null, 草稿们: [录音稿] } });
const 再画 = (page: import("playwright").Page, p: 参数) => page.evaluate((x) => (window as unknown as { __render: (x: 参数) => void }).__render(x), p);
const 点存 = async (page: import("playwright").Page) => {
  await page.evaluate(() => Reflect.set(window, "__项目存", undefined));
  await page.locator(".ant-modal-footer .save-btn").click(); await page.waitForFunction(() => Reflect.get(window, "__项目存"));
  return page.evaluate(() => Reflect.get(window, "__项目存") as Record<string, unknown>);
};
const 展开 = async (page: import("playwright").Page) => { const 键 = page.getByRole("button", { name: /更多：/ }); await 键.waitFor(); if ((await 键.getAttribute("aria-expanded")) !== "true") await 键.click(); };
const 选录音 = async (page: import("playwright").Page) => {
  await 展开(page); await page.getByTestId("follow-rec").getByRole("button", { name: "填进下面" }).click();
  await expect.poll(() => page.locator("#content").inputValue()).toBe("谈了什么：交期");
  await 格(page, "下一步计划").locator("input").fill("回电");
};

it("T-0519 连存两条：第一条带录音，不刷新再记一条不带旧编号；没存成、关掉再开，选好的录音还在", async () => {
  const p = 录音参(); const { page, errors } = await open(p);
  try {
    await 选录音(page);
    await page.evaluate(() => Reflect.set(window, "__项目存回", { ok: false, error: "网络断了" }));
    expect((await 点存(page)).录音id).toBe("r1");
    await page.locator('.save-btn[data-state="闲"]').waitFor({ timeout: 15_000 });
    // 没存成：选着的还在；关掉（内容留草稿）再开也还在
    expect(await page.getByText("会随这条沟通一起保存").count()).toBe(1);
    await page.locator(".ant-modal-footer").getByRole("button", { name: /取\s*消/ }).click();
    await page.getByRole("button", { name: "留着草稿，先关掉" }).click();
    await 再画(page, { ...p, 关: true }); await page.locator(".ant-modal-footer").waitFor({ state: "hidden" }); await 再画(page, p); await 展开(page);
    await page.getByText("会随这条沟通一起保存").waitFor();
    await expect.poll(() => 格(page, "下一步计划").locator("input").inputValue()).toBe("回电"); // 录音自动再填不算人动手，草稿照样带回
    await page.evaluate(() => Reflect.set(window, "__项目存回", undefined));
    expect((await 点存(page)).录音id).toBe("r1");
    await page.waitForFunction(() => Reflect.get(window, "__存好"), undefined, { timeout: 15_000 });
    p.录音口!.草稿们 = [];
    await 再画(page, { ...p, 关: true }); await page.locator(".ant-modal-footer").waitFor({ state: "hidden" }); await 再画(page, p);
    await page.locator("#content").fill("又聊了一次报价"); await 格(page, "下一步计划").locator("input").fill("回电");
    const 二 = await 点存(page);
    expect(二.content).toBe("又聊了一次报价"); expect(二.录音id).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0519 客户页：选了录音、改了字留草稿，整页重开直接保存，录音照样挂上、字不重复填", async () => {
  const 甲 = await open(录音参()); let 稿们: [string, string][];
  try {
    await 选录音(甲.page); await 甲.page.locator("#content").fill("我改过的话");
    await 甲.page.locator(".ant-modal-footer").getByRole("button", { name: /取\s*消/ }).click(); await 甲.page.getByRole("button", { name: "留着草稿，先关掉" }).click();
    稿们 = await 甲.page.evaluate(() => Object.entries(localStorage) as [string, string][]);
  } finally { await 甲.page.close(); }
  const p = 录音参(), { page } = await open({ ...p, 关: true });
  try {
    await page.evaluate((x) => x.forEach(([k, v]) => localStorage.setItem(k, v)), 稿们);
    await 再画(page, p); await 等开稳(page); await 展开(page); await page.getByText("会随这条沟通一起保存").waitFor();
    const 存 = await 点存(page); expect(存.录音id).toBe("r1"); expect(存.content).toBe("我改过的话");
  } finally { await page.close(); }
}, 60_000);
it("T-0519 存成了但卡点没成、框停着：录音那一块收起，删不到刚存进沟通的录音", async () => {
  const { page } = await open(录音参());
  try {
    await 选录音(page);
    await page.evaluate(() => Reflect.set(window, "__项目存回", { ok: true, followUpId: "f1", 卡点没发: "没权限" }));
    await 点存(page); await page.getByRole("button", { name: "知道了" }).waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("follow-rec").count()).toBe(0);
  } finally { await page.close(); }
}, 30_000);

it.each(["保存", "放弃", "清空", "留着"] as const)("T-0519 客户页贴了原文没整理、手写了内容，%s：只有留着的草稿还在", async (怎么) => {
  const 参: 参数 = { ...录音参(), 录音口: { 账号: "qa", 不能: null, 录音不能: null, 草稿们: [] } };
  const { page } = await open(参);
  const 原文稿 = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("daedalus:草稿:-:沟通纪要原文:")).map(([, v]) => v as string).join("｜") || null); // 一条沟通一个键，按编号记
  const 贴 = page.getByRole("button", { name: "贴纪要" }), 格子 = page.getByLabel("会议纪要");
  const 关 = async (名: RegExp) => { await page.locator(".ant-modal-close").first().click(); await page.getByRole("button", { name: 名 }).click(); await 再画(page, { ...参, 关: true }); await page.locator("#content").waitFor({ state: "detached" }); };
  try {
    await 等开稳(page); await 展开(page); await 贴.click(); await 格子.fill("甲的原文"); await page.locator("#content").fill("手写的");
    await expect.poll(原文稿).toContain("甲的原文");
    if (怎么 === "保存") { await 格(page, "下一步计划").locator("input").fill("回电"); await 点存(page); }
    else if (怎么 === "放弃") await 关(/^放\s*弃$/);
    else await 关(/^留着草稿/);
    if (怎么 === "清空") {
      await 再画(page, 参); await 等开稳(page); await 展开(page); await expect.poll(async () => (await 格子.count()) ? 格子.inputValue() : null).toBe("甲的原文");
      await page.locator('.draft-hint:not([data-testid="follow-rec"] .draft-hint) .draft-hint-clear').click(); await expect.poll(() => 格子.count()).toBe(0);
    }
    if (怎么 === "留着") { await page.waitForTimeout(300); expect(await 原文稿()).toContain("甲的原文"); }
    else await expect.poll(原文稿).toBeNull();
  } finally { await page.close(); }
}, 40_000);

/* T-1218：服务端写成了、回应丢了 → 同一个提交号再发；沟通已记下、待办没回来 → 只补待办 */
const 写了 = (page: import("playwright").Page) => page.evaluate(() => [...(Reflect.get(window, "__沟通写") as Set<string>)]);
for (const 宽 of [1440, 390]) {
  it(`项目上记沟通：先写成再抛 Failed to fetch，再点只有一条；改了内容算新的（宽 ${宽}）`, async () => {
    const { page, errors } = await open({ 项目: "有", 须知: 须知({ 起点日: 今天(), 天数: 7 }) }, 宽);
    try {
      const 键 = page.getByRole("button", { name: /保\s*存/ });
      await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
      await page.locator("#content").fill("聊了报价");
      await page.evaluate(() => Reflect.set(window, "__丢回应", 1));
      await 键.click();
      await expect.poll(() => page.locator(".fm-foot-err").innerText()).toContain("再点一次");
      await 键.click();
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "__存好")), { timeout: 10_000 }).toEqual(["f1"]);
      expect(await 写了(page)).toHaveLength(1);
      await page.evaluate(() => Reflect.set(window, "__丢回应", 1));
      await page.locator("#content").fill("聊了交期");
      await 键.click();
      await expect.poll(() => 写了(page).then((x) => x.length)).toBe(2);
      await page.locator("#content").fill("聊了交期和付款");
      await 键.click();
      await expect.poll(() => 写了(page).then((x) => x.length)).toBe(3);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it(`项目上记沟通：建待办断网 → 说沟通已记下，再点只补待办；中途关框按已记下收尾（宽 ${宽}）`, async () => {
    for (const 关掉 of [false, true]) {
      const 解析 = { ok: true, draft: { followUp: { type: "PHONE", status: "已完成", content: "聊了报价" }, tasks: [{ title: "发样品", dueAt: null }], plan: null } };
      const { page } = await open({ 项目: "有", 须知: 须知({ 起点日: 今天(), 天数: 7 }), 速记: "刚和客户聊了报价的事", 解析 }, 宽);
      try {
        await page.getByText("已预填").waitFor();
        await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
        // 带速记原文打开的框没有默认下一步时间
        await page.getByRole("button", { name: /明\s*天/ }).click();
        await page.evaluate(() => Reflect.set(window, "__待办抛", 1));
        await page.getByRole("button", { name: /保\s*存/ }).click();
        await expect.poll(() => page.locator(".fm-foot-err").innerText()).toContain("沟通已记下，待办没存上，再点一次只补待办");
        expect(await page.locator("body").innerText()).not.toContain("没记上");
        expect(await page.locator("#content").isDisabled()).toBe(true);
        if (关掉) await page.getByRole("button", { name: /^取\s*消$/ }).click();
        else await page.getByRole("button", { name: /保\s*存/ }).click();
        await expect.poll(() => page.evaluate(() => Reflect.get(window, "__存好")), { timeout: 10_000 }).toEqual(["f1"]);
        expect(await 写了(page)).toHaveLength(1);
        const 号们 = await page.evaluate(() => Reflect.get(window, "__待办号") as string[]);
        expect(号们).toHaveLength(关掉 ? 1 : 2);
        expect(new Set(号们).size).toBe(1);
      } finally { await page.close(); }
    }
  });
}

it("项目上记沟通：回应丢了之后刷新页面，草稿带回的还是同一个提交号", async () => {
  const p = 须知({ 起点日: 今天(), 天数: 7 });
  const { page } = await open({ 项目: "有", 须知: p });
  try {
    const 号 = () => page.evaluate(() => (Reflect.get(window, "__项目存") as { 提交号: string }).提交号);
    const 键 = page.getByRole("button", { name: /保\s*存/ });
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    await page.locator("#content").fill("聊了报价");
    await page.evaluate(() => Reflect.set(window, "__丢回应", 1));
    await 键.click();
    await expect.poll(() => page.locator(".fm-foot-err").innerText()).toContain("再点一次");
    const 原 = await 号();
    await page.reload(); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate((x) => { Reflect.set(window, "__须知", x); (window as unknown as { __render: (x: 参数) => void }).__render({ 项目: "有" }); }, p);
    await expect.poll(() => page.locator("#content").inputValue()).toBe("聊了报价");
    await 格(page, "下一步计划").locator("input").waitFor();
    await 键.click();
    await page.waitForFunction(() => Reflect.get(window, "__项目存"));
    expect(await 号()).toBe(原);
  } finally { await page.close(); }
});

for (const 时机 of ["等回话时点", "点完再换"] as const) it(`换项目「${时机}」沿用：甲项目的约不写进乙项目`, async () => {
  const 甲约 = `${天后(9)} 10:00`;
  const { page } = await open({ 项目: "多", 须知: { ...(须知({ 起点日: 今天(), 天数: 7 }) as object), 原约: 甲约 } });
  try {
    const 选 = async (名: RegExp) => { await 格(page, "关联项目").locator(".ant-select").click(); await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: 名 }).click(); };
    const 约行 = page.getByTestId("old-appointment");
    await 选(/某某超长/); await 约行.waitFor();
    if (时机 === "点完再换") await 约行.getByRole("button").click();
    await page.evaluate((x) => { const w = window as unknown as Record<string, unknown>; w.__须知 = new Promise((r) => { w.__放 = () => r(x); }); }, { ...(须知({ 起点日: 今天(), 天数: 7 }) as object), 原约: null });
    await 选(/二号项目/);
    await page.waitForTimeout(200);
    if (时机 === "等回话时点" && await 约行.count()) { await 约行.getByRole("button").click(); }
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => 约行.count()).toBe(0);
    await page.locator("#content").fill("聊了报价");
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__项目存"));
    const 交 = await page.evaluate(() => Reflect.get(window, "__项目存") as Record<string, unknown>);
    expect(交.id).toBe("p2");
    expect(交.下一步时间).not.toBe(甲约);
  } finally { await page.close(); }
});

for (const 情形 of ["手选的日期", "刷新带回草稿的沿用"] as const) it(`换项目：${情形}${情形 === "手选的日期" ? "不丢" : "不写进乙项目"}`, async () => {
  const 甲约 = `${天后(9)} 10:00`;
  const p = { ...(须知({ 起点日: 今天(), 天数: 7 }) as object), 原约: 甲约 };
  const { page, errors } = await open({ 项目: "多", 须知: p });
  try {
    const 选 = async (名: RegExp) => { await 格(page, "关联项目").locator(".ant-select").click(); await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: 名 }).click(); };
    const 约行 = page.getByTestId("old-appointment"), 时间框 = page.getByRole("textbox", { name: "下一步时间" });
    await 选(/某某超长/); await 约行.getByRole("button").click();
    await expect.poll(() => 时间框.inputValue()).toBe(甲约);
    await page.locator("#content").fill("聊了报价");
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    if (情形 === "手选的日期") await page.getByRole("button", { name: /明\s*天/ }).click();
    else {
      // 草稿写进本机有延迟：等它带上甲的约再刷新
      await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain("周五前发报价单");
      await page.reload(); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      await page.evaluate((x) => { Reflect.set(window, "__须知", x); (window as unknown as { __render: (x: 参数) => void }).__render({ 项目: "多" }); }, p);
      await expect.poll(() => page.locator("#content").inputValue()).toBe("聊了报价");
    }
    await 选(/二号项目/);
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__项目存"));
    const 交 = await page.evaluate(() => Reflect.get(window, "__项目存") as Record<string, unknown>);
    expect(交.id).toBe("p2");
    if (情形 === "手选的日期") expect(交.下一步时间).toBe(`${天后(1)} 08:30`);
    else expect(交.下一步时间).toBe(`${天后(3)} 08:30`);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("保存带上打开时看到的下一步；撞上同事改过的那句显示在框里（T-1472）", async () => {
  const { page, errors } = await open({ 项目: "有", 须知: { ...须知({ 起点日: 今天(), 天数: 7 }), 下一步版: "版甲" } });
  try {
    await page.evaluate(() => Reflect.set(window, "__项目存回", { ok: true, followUpId: "f1", 撞上话: "项目下一步刚被 同事 改过" }));
    await page.getByRole("button", { name: /更多：/ }).waitFor();
    await page.locator("#content").fill("聊了报价");
    await 格(page, "下一步计划").locator("input").fill("周五前发报价单");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.getByText("项目下一步刚被 同事 改过").first().waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__项目存"))).toMatchObject({ id: "p1", 下一步版: "版甲" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
