/** T-1457：项目名跟客户名、「暂时不知道」、手机底栏「还差 N 项」点了跳到缺的格（键盘弹出时底栏抬起） */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-t1457-wizard-mobile", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>{await new Promise(r=>setTimeout(r,window.__首等??800));return null};export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=async(t,v)=>{await new Promise(r=>setTimeout(r,(window.__查次=(window.__查次||0)+1)===1?(window.__首等??800):(window.__后等??800)));return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 向导查客户名=async(名)=>{(window.__查名||=[]).push(名);await new Promise(r=>setTimeout(r,window.__名等??0));return {ok:true,撞:null}};export const 查号码=向导查号码;export const 查客户名=向导查客户名;export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[{id:'c9',name:'华东展具',附注:null}];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);return {ok:true,projectId:'np9'}};export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'外贸',客户区域线:null,客户有地址:false,客户电话线:null,客户渠道:'ch1'});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 渠道们=[{id:'ch1',name:'示例展会',attr:null,platform:'示例展会',active:true},{id:'ch2',name:'示例阿里国际站',attr:null,platform:'示例阿里国际站',active:true}];
    const 企业数据={渠道们,节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:!window.__市场,按区域:!!window.__市场,本人线:window.__本人线??null,客户只给自己:false};const 数据={users:[{id:'u1',name:'我自己',email:'a'}],要下一步:false,...(window.__团队?{}:{企业:企业数据})};
    function 页(){const [开,set开]=React.useState(true);return <建档弹窗 open={开} 标题={window.__标题||'新增客户'} 项目={window.__开关||'关'} 数据={数据} onClose={()=>set开(false)}/>;}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 设: Record<string, unknown> = {}, 触屏 = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 }, hasTouch: 触屏, isMobile: 触屏 }); page.setDefaultTimeout(5000);
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
  return page;
}

const 聚焦格 = (p: Page) => p.evaluate(() => document.activeElement?.closest("[data-ge]")?.getAttribute("data-ge") ?? null);

it("打客户名项目名跟着；「暂时不知道」填占位名，后打真名按真名；填「未知」时话里指到按钮", async () => {
  const page = await 开(1280, { __开关: "锁开" });
  try {
    const 框 = page.getByRole("dialog"), 名 = 框.getByLabel("客户名称"), 项 = 框.getByLabel("项目名称");
    await 名.fill("编造公司");
    expect(await 项.inputValue()).toBe("编造公司");
    await 名.fill("");
    await 框.getByTestId("wizard-name-unknown").click();
    expect([await 名.inputValue(), await 项.inputValue()]).toEqual(["名称待补", "名称待补"]);
    expect(await 框.getByTestId("wizard-name-unknown").count()).toBe(0);
    await 框.getByLabel("客户市").fill("广州市");
    expect([await 名.inputValue(), await 项.inputValue()]).toEqual(["名称待补 广州", "名称待补 广州"]);
    await 名.fill("编造公司");
    expect(await 项.inputValue()).toBe("编造公司");
    await 名.fill("未知");
    expect(await 框.getByTestId("wizard-name-unknown").count()).toBe(1);
  } finally { await page.close(); }
});

it("手机：没点保存就写「还差 N 项」，点了跳到第一处缺的格并聚焦；键盘弹出时底栏抬起", async () => {
  const page = await 开(390, { __开关: "锁开" });
  try {
    const 条 = page.getByRole("dialog").locator(".cr-miss");
    await 条.waitFor();
    expect(await 条.innerText()).toMatch(/^还差 \d+ 项$/);
    await 条.getByRole("button").click();
    await expect.poll(() => 聚焦格(page)).toBe("号码");
    const 底 = () => page.locator(".cr-foot").evaluate((e) => e.getBoundingClientRect().bottom);
    await page.evaluate(() => document.documentElement.style.setProperty("--kb-lift", "300px"));
    await expect.poll(async () => Math.round(await 底())).toBeLessThanOrEqual(500); // 视口高 800，键盘占 300：底栏整个在键盘上面
  } finally { await page.close(); }
});

it("手机：底栏粘在滚动框底边、不用绝对定位（苹果手机会把它整块裁掉，按钮看不见，T-1762）；滚到哪都在弹窗里、点得到", async () => {
  const page = await 开(390, { __开关: "锁开" });
  try {
    await page.getByRole("dialog").locator(".cr-miss").waitFor();
    const 量 = (到底: boolean) => page.evaluate((底) => {
      const 体 = document.querySelector<HTMLElement>(".ant-modal-body")!, 栏 = document.querySelector<HTMLElement>(".cr-foot")!, 框 = document.querySelector(".ant-modal-container")!.getBoundingClientRect();
      体.scrollTop = 底 ? 体.scrollHeight : 0;
      const 钮 = [...栏.querySelectorAll("button")].pop()!, r = 钮.getBoundingClientRect(), b = 栏.getBoundingClientRect();
      return { 定位: getComputedStyle(栏).position, 贴底: Math.abs(b.bottom - 框.bottom) <= 1, 通栏: Math.abs(b.width - 框.width) <= 2, 点得到: 钮.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
    }, 到底);
    for (const 到底 of [false, true]) expect(await 量(到底)).toEqual({ 定位: "sticky", 贴底: true, 通栏: true, 点得到: true });
  } finally { await page.close(); }
});

it("820 触屏开新建客户：「新建客户」「取消」在屏内、点得到（T-1762）", async () => {
  const page = await 开(820, { __开关: "关", __标题: "新建客户" }, true);
  try {
    await page.getByRole("dialog").locator(".cr-foot button").last().waitFor();
    await page.waitForTimeout(600); // 弹窗缩放动画走完再量
    const 量 = await page.evaluate(() => [...document.querySelectorAll(".cr-foot > button, .cr-foot > :not(.cr-miss) button")].map((钮) => {
      const r = 钮.getBoundingClientRect();
      return { 字: 钮.textContent!.replace(/\s/g, ""), 屏内: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, 点得到: 钮.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
    }));
    expect(量).toEqual([{ 字: "取消", 屏内: true, 点得到: true }, { 字: "新建客户", 屏内: true, 点得到: true }]);
  } finally { await page.close(); }
});

it("电脑：没点保存前底栏不写「还差」", async () => {
  const page = await 开(1280, { __开关: "锁开" });
  try {
    expect(await page.getByRole("dialog").locator(".cr-miss").count()).toBe(0);
  } finally { await page.close(); }
});

it("手机：只露必填和已填的格，「更多信息」一点展开；粘贴填进收起的格自己露出来；电脑不收", async () => {
  const page = await 开(390, { __开关: "锁开" });
  try {
    const 框 = page.getByRole("dialog"), 人 = 框.getByLabel("联系人姓名"), 人话 = 框.getByLabel("联系人电话");
    await expect.poll(() => 人话.isVisible()).toBe(false);
    // 有字的格正收着（名片认出的联系人走这条）：下一次改稿重画时自己露出来。联系方式先填上，「联系人」不算缺项
    await 人.fill("编造人");
    await page.locator('.cr-field[data-ge="联系人"]').evaluate((e) => { e.removeAttribute("data-shown"); e.setAttribute("data-fold", ""); });
    expect(await 人.isVisible()).toBe(false);
    await 框.getByRole("button", { name: "粘贴聊天" }).click();
    await 框.getByLabel("粘贴聊天内容").fill("微信号：testwx123456");
    await 框.getByRole("button", { name: "认一认" }).click();
    await expect.poll(() => 人.isVisible()).toBe(true);
    await 人.fill("");
    expect([await 人.isVisible(), await 人话.isVisible()]).toEqual([true, false]);
    await 框.getByRole("button", { name: "更多信息" }).click();
    await expect.poll(() => 人话.isVisible()).toBe(true);
  } finally { await page.close(); }
  const 宽 = await 开(1280, { __开关: "锁开" });
  try {
    expect(await 宽.getByRole("dialog").getByLabel("联系人电话").isVisible()).toBe(true);
    expect(await 宽.getByRole("button", { name: "更多信息" }).count()).toBe(0);
  } finally { await 宽.close(); }
});

it("手机：「还差 N 项」跳到的格正收着：先展开再聚焦", async () => {
  const page = await 开(390, { __开关: "锁开" });
  try {
    const 钮 = page.getByRole("dialog").locator(".cr-miss-go"), 格 = page.locator('.cr-field[data-ge="号码"]');
    await 钮.waitFor();
    // 缺项格平常不收（WizardMore 缺）：这里手工收起来，验跳过去那一步自己展开
    await 格.evaluate((e) => { e.removeAttribute("data-shown"); e.setAttribute("data-fold", ""); });
    expect(await 格.isVisible()).toBe(false);
    await 钮.click();
    await expect.poll(() => 聚焦格(page)).toBe("号码");
    expect(await 格.isVisible()).toBe(true);
  } finally { await page.close(); }
});

it("草稿存的是跟名之后的稿：逐字打名、点「暂时不知道」、后选省市，各重开一次两格一致，重开后继续跟", async () => {
  const page = await 开(1280, { __开关: "锁开" });
  try {
    const 框 = page.getByRole("dialog"), 名 = 框.getByLabel("客户名称"), 项 = 框.getByLabel("项目名称");
    const 重开 = async () => {
      await page.reload();
      await page.addStyleTag({ content: 读全局样式() });
      await page.evaluate(() => Object.assign(window, { __开关: "锁开" }));
      await page.addScriptTag({ content: bundle });
      await 框.getByText("首条沟通").first().waitFor();
      return [await 名.inputValue(), await 项.inputValue()];
    };
    await 名.pressSequentially("编造公司甲");
    expect(await 重开()).toEqual(["编造公司甲", "编造公司甲"]);
    await 名.fill("编造公司乙");
    expect(await 项.inputValue()).toBe("编造公司乙");
    await 名.fill("");
    await 框.getByTestId("wizard-name-unknown").click();
    expect(await 重开()).toEqual(["名称待补", "名称待补"]);
    await 框.getByLabel("客户市").fill("广州市");
    expect(await 重开()).toEqual(["名称待补 广州", "名称待补 广州"]);
    await 名.fill("编造公司");
    expect(await 项.inputValue()).toBe("编造公司");
  } finally { await page.close(); }
});

it("团队版照旧：项目名不跟客户名，手机不收格，没有粘贴聊天和拍名片", async () => {
  const page = await 开(390, { __开关: "锁开", __团队: true });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("编造公司");
    expect(await 框.getByLabel("项目名称").inputValue()).toBe("");
    expect(await 框.locator("[data-fold]").count()).toBe(0);
    expect(await 框.getByTestId("wizard-prefill").count()).toBe(0);
    expect(await 框.getByTestId("wizard-name-unknown").count()).toBe(0);
  } finally { await page.close(); }
});

const 格 = (p: Page, 名: string) => p.getByRole("dialog").getByLabel(名, { exact: true });
const 选项 = async (p: Page, 名: string, 项: string) => {
  await 格(p, 名).click();
  await p.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click();
};
const 还差 = async (p: Page) => Number((await p.getByRole("dialog").locator(".cr-miss").innerText()).replace(/\D/g, ""));

it.each(["公司资源", "客户介绍"])("手机缺来源：渠道、渠道触点两格一起露出；选了触点（%s）来源不缺了、两格都不收（T-1485）", async (触点) => {
  const page = await 开(390, { __开关: "锁开" });
  try {
    await page.getByRole("dialog").locator(".cr-miss").waitFor();
    await expect.poll(async () => [await 格(page, "渠道").isVisible(), await 格(page, "渠道触点").isVisible()]).toEqual([true, true]);
    const 前 = await 还差(page);
    await page.waitForTimeout(600);
    await 格(page, "渠道触点").evaluate((e) => e.scrollIntoView({ block: "center" }));
    if (process.env.CRM_SHOT_DIR) await page.screenshot({ path: `${process.env.CRM_SHOT_DIR}/T-1485-缺来源.png` });
    await 选项(page, "渠道触点", 触点);
    await expect.poll(() => 还差(page)).toBe(前 - 1);
    expect([await 格(page, "渠道").isVisible(), await 格(page, "渠道触点").isVisible()]).toEqual([true, true]);
    if (process.env.CRM_SHOT_DIR) await page.screenshot({ path: `${process.env.CRM_SHOT_DIR}/T-1485-选了${触点}.png` });
  } finally { await page.close(); }
});

it("手机只填渠道：两格都不收；「还差」点到来源落在渠道（T-1485）", async () => {
  const page = await 开(390, { __开关: "锁开" });
  try {
    const 钮 = page.getByRole("dialog").locator(".cr-miss-go");
    await 钮.waitFor();
    await 格(page, "号码").fill("13905712266");
    await page.getByRole("dialog").getByLabel("客户名称").fill("编造公司");
    await 钮.click();
    await expect.poll(() => 聚焦格(page)).toBe("来源");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("渠道");
    await page.keyboard.press("Escape");
    const 前 = await 还差(page);
    await 格(page, "渠道").click();
    await page.locator(".ant-select-dropdown:visible").getByText("示例展会").first().click();
    await expect.poll(() => 还差(page)).toBe(前 - 1);
    expect([await 格(page, "渠道").isVisible(), await 格(page, "渠道触点").isVisible()]).toEqual([true, true]);
  } finally { await page.close(); }
});

it("电脑：渠道、渠道触点照旧都在（T-1485）", async () => {
  const page = await 开(1280, { __开关: "锁开" });
  try {
    expect([await 格(page, "渠道").isVisible(), await 格(page, "渠道触点").isVisible()]).toEqual([true, true]);
  } finally { await page.close(); }
});
