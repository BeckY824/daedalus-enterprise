/** T-1457：拍名片建成客户后原图挂到联系人上；没开 AI、额度用完、断网时两颗钮的话 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-t1457-wizard-card", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null,contactId:window.__没联系人?null:'k1'}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>{await new Promise(r=>setTimeout(r,window.__首等??800));return null};export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=async(t,v)=>{await new Promise(r=>setTimeout(r,(window.__查次=(window.__查次||0)+1)===1?(window.__首等??800):(window.__后等??800)));return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 向导查客户名=async(名)=>{(window.__查名||=[]).push(名);await new Promise(r=>setTimeout(r,window.__名等??0));return {ok:true,撞:null}};export const 查号码=向导查号码;export const 查客户名=向导查客户名;export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[{id:'c9',name:'华东展具',附注:null}];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);return {ok:true,projectId:'np9'}};export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'外贸',客户区域线:null,客户有地址:false,客户电话线:null,客户渠道:'ch1'});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/card-scan\/ocr$/, "export const 认名片=async()=>{if(window.__认错)throw new Error(window.__认错);return {框数:1,框们:[],字段:{}}};export const AI整理=async()=>null;export const 没整理的原因=()=>window.__没整理??'';");
  stub(/card-scan\/wechat$/, "export const 认微信截图=()=>window.__微信??null;");
  stub(/wizard-prefill-card$/, "export const 名片认出=()=>({联系人:window.__名片人??'编造人',微信:window.__名片微信,电话们:[{kind:'phone',value:window.__名片号??'13900001234'}]});");
  stub(/lib\/attachment-upload$/, "export const 传附件=async(挂,f,类)=>{(window.__传||=[]).push([挂,f.name,类]);return window.__传败?{ok:false,error:window.__传败}:{ok:true}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 渠道们=[{id:'ch1',name:'示例展会',attr:null,platform:'示例展会',active:true},{id:'ch2',name:'示例阿里国际站',attr:null,platform:'示例阿里国际站',active:true}];
    const 企业数据={渠道们,节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:!window.__市场,按区域:!!window.__市场,本人线:window.__本人线??null,客户只给自己:false};const 数据={users:[{id:'u1',name:'我自己',email:'a'}],要下一步:false,...(window.__团队?{}:{企业:企业数据})};
    function 页(){const [开,set开]=React.useState(true);window.__开合=()=>set开(v=>!v);return <建档弹窗 open={开} 标题={window.__标题||'新增客户'} 项目={window.__开关||'关'} 数据={数据} onClose={()=>set开(false)}/>;}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 设: Record<string, unknown> = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
  return page;
}

const 图 = { name: "card.png", mimeType: "image/png", buffer: Buffer.from("x") };
const 话格 = (p: Page) => p.getByTestId("wizard-prefill").getByRole("status");
const 传过 = (p: Page) => p.evaluate(() => (window as unknown as { __传?: unknown[] }).__传 ?? []);

async function 拍(p: Page) {
  await p.getByRole("dialog").getByLabel("名片照片").setInputFiles(图);
  await expect.poll(() => p.getByRole("dialog").getByLabel("联系人姓名").inputValue()).toBe("编造人");
}
async function 建(p: Page) {
  const 框 = p.getByRole("dialog");
  const 选 = async (标签: string, 项: string) => {
    await 框.getByLabel(标签, { exact: true }).click();
    await p.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click();
  };
  await 框.getByLabel("客户名称").fill("编造公司");
  // 手机宽没露的格收在「更多信息」里（T-1457）：先展开再选
  const 更多 = 框.getByRole("button", { name: "更多信息" });
  if (await 更多.isVisible()) await 更多.click();
  await 选("渠道触点", "公司资源");
  await 选("业务线", "内贸");
  await 框.getByLabel("沟通内容").fill("客户要报价");
  await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
  await expect.poll(() => p.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0)).toBe(1);
}

it("拍名片建成客户：原图挂到建成的联系人上，归「名片」格", async () => {
  const page = await 开(1280);
  try {
    await 拍(page);
    await 建(page);
    await expect.poll(() => 传过(page)).toEqual([[{ contactId: "k1" }, "card.png", "名片"]]);
  } finally { await page.close(); }
});

it("原图没存上、或没建联系人：客户照建，说一句到哪补", async () => {
  for (const [设, 话] of [[{ __传败: "网络中断" }, "名片照片没存上：网络中断"], [{ __没联系人: true }, "名片照片没存上：这次没建联系人"]] as const) {
    const page = await 开(1280, 设);
    try {
      await 拍(page);
      await 建(page);
      await page.getByText(话).waitFor();
    } finally { await page.close(); }
  }
});

it("关掉表单不留文件：重新打开再建，不传上一次拍的图", async () => {
  const page = await 开(1280);
  try {
    await 拍(page);
    const 开合 = () => page.evaluate(() => (window as unknown as { __开合: () => void }).__开合());
    await 开合();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await 开合();
    await page.getByRole("dialog").getByLabel("联系人姓名").waitFor();
    await 建(page);
    await page.waitForTimeout(300);
    expect(await 传过(page)).toEqual([]);
  } finally { await page.close(); }
});

it("拍名片：断网、整理没答上来、太快时说得清，已填的字不丢；粘贴聊天不靠网和 AI", async () => {
  for (const [设, 话] of [
    [{ __认错: "network: 识别文件下不下来" }, "网络不稳，请再点一次「拍名片」，或手动填"],
    [{ __没整理: "没答上来" }, "AI 没整理好，请核对，或再拍一次"],
    [{ __没整理: "太快" }, "拍得太快，AI 这次没整理，请核对"],
  ] as const) {
    const page = await 开(1280, 设);
    try {
      const 框 = page.getByRole("dialog");
      await 框.getByLabel("客户名称").fill("编造公司");
      await 框.getByLabel("名片照片").setInputFiles(图);
      await expect.poll(() => 话格(page).innerText()).toContain(话);
      expect(await 框.getByLabel("客户名称").inputValue()).toBe("编造公司");
      await page.context().setOffline(true);
      await 框.getByRole("button", { name: "粘贴聊天" }).click();
      await 框.getByLabel("粘贴聊天内容").fill("微信号：testwx123456");
      await 框.getByRole("button", { name: "认一认" }).click();
      await expect.poll(() => 话格(page).innerText()).toMatch(/已填|认出来的格里已经有字/);
      expect(await 框.getByLabel("客户名称").inputValue()).toBe("编造公司");
    } finally { await page.close(); }
  }
});

const 另一人话 = "这张可能是另一个人的";
async function 再拍(p: Page, 文件: string, 人: string, 号: string) {
  await p.evaluate(([人, 号]) => Object.assign(window, { __名片人: 人, __名片号: 号 }), [人, 号]);
  await p.getByRole("dialog").getByLabel("名片照片").setInputFiles({ ...图, name: 文件 });
}
const 调参 = (p: Page) => p.evaluate(() => JSON.stringify((window as unknown as { __调: unknown[] }).__调));

it("连拍两个人、手填甲再拍乙：乙的图不收、号码不加，留住甲那张", async () => {
  for (const 手填 of [false, true]) {
    const page = await 开(1280);
    try {
      if (手填) {
        await page.getByRole("dialog").getByLabel("联系人姓名").fill("编造人");
        await page.getByRole("dialog").getByLabel("号码", { exact: true }).fill("13900001234");
      }
      else await 拍(page);
      await 再拍(page, "yi.png", "编造乙", "13900005678");
      await expect.poll(() => 话格(page).innerText()).toContain(另一人话);
      await 建(page);
      await page.waitForTimeout(300);
      expect((await 传过(page)).map((x) => (x as unknown[])[1])).toEqual(手填 ? [] : ["card.png"]);
      expect(await 调参(page)).not.toContain("13900005678");
    } finally { await page.close(); }
  }
});

it("同一个人重拍换成后一张", async () => {
  const page = await 开(1280);
  try {
    await 拍(page);
    await 再拍(page, "chong.png", "编造 人", "13900001234");
    await expect.poll(() => 话格(page).innerText()).toContain("认出来的格里已经有字");
    await 建(page);
    await expect.poll(async () => (await 传过(page)).map((x) => (x as unknown[])[1])).toEqual(["chong.png"]);
  } finally { await page.close(); }
});

it("拍过名片又整页刷新：从草稿恢复时说原图没留住；没拍过的不说", async () => {
  const 没留住 = "名片原图没留住，要挂上请再拍一次";
  const 刷新 = async (page: Page) => {
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
  };
  for (const 拍过 of [true, false]) {
    const page = await 开(1280);
    try {
      if (拍过) await 拍(page);
      else await page.getByRole("dialog").getByLabel("联系人姓名").fill("编造人");
      await 刷新(page);
      expect(await page.getByRole("dialog").getByLabel("联系人姓名").inputValue()).toBe("编造人");
      expect(await page.getByRole("dialog").getByText(没留住).count()).toBe(拍过 ? 1 : 0);
    } finally { await page.close(); }
  }
});


it("聊天截图认出的是另一个人：不往空格里加账号，说同一句；认不出名字的也先不填", async () => {
  for (const [名字, 拦] of [["编造乙", true], [undefined, true], ["编造人", false]] as const) {
    const page = await 开(1280);
    try {
      const 框 = page.getByRole("dialog");
      await 框.getByLabel("联系人姓名").fill("编造人");
      await 框.getByLabel("号码", { exact: true }).fill("13900001234");
      await page.evaluate((名字) => Object.assign(window, { __微信: { 名字, 微信号: "testwx123456" } }), 名字);
      await 框.getByLabel("名片照片").setInputFiles(图);
      await expect.poll(() => 话格(page).innerText()).toContain(拦 ? 另一人话 : "已填");
      await 建(page);
      expect((await 调参(page)).includes("testwx123456")).toBe(!拦);
    } finally { await page.close(); }
  }
});

const 换 = (p: Page) => p.getByTestId("wizard-prefill").getByRole("button", { name: "换成这张" });

it("换成这张：上一张填进来的号码、微信、图都不残留，手填的号码还在", async () => {
  // 三种：拦下后清空姓名再拍；第一张没认出姓名；手填过号码、两张名字对不上（含同一个人的中英文名）
  for (const 场 of ["清姓名再拍", "首张没姓名", "手填号码"] as const) {
    const page = await 开(1280, { __名片微信: "jiawx123456", __名片人: 场 === "首张没姓名" ? "" : "编造人" });
    try {
      const 框 = page.getByRole("dialog");
      if (场 === "手填号码") await 框.getByLabel("号码", { exact: true }).fill("13900009999");
      await 框.getByLabel("名片照片").setInputFiles(图);
      await expect.poll(() => 话格(page).innerText()).toContain("已填");
      await page.evaluate(() => Object.assign(window, { __名片微信: undefined }));
      await 再拍(page, "yi.png", "编造乙", "13900005678");
      await expect.poll(() => 话格(page).innerText()).toContain(另一人话);
      if (场 === "清姓名再拍") {
        await 框.getByLabel("联系人姓名").fill("");
        await 再拍(page, "yi.png", "编造乙", "13900005678");
        await expect.poll(() => 话格(page).innerText()).toContain(另一人话);
        expect(await 框.getByLabel("联系人姓名").inputValue()).toBe("");
      }
      await 换(page).click();
      await expect.poll(() => 框.getByLabel("联系人姓名").inputValue()).toBe("编造乙");
      expect(await 换(page).count()).toBe(0);
      await 建(page);
      await expect.poll(async () => (await 传过(page)).map((x) => (x as unknown[])[1])).toEqual(["yi.png"]);
      const 交 = await 调参(page);
      expect(交).toContain("13900005678");
      expect(交).not.toContain("13900001234");
      expect(交).not.toContain("jiawx123456");
      expect(交.includes("13900009999")).toBe(场 === "手填号码");
    } finally { await page.close(); }
  }
});

it("刷新后点清空：原图没留住那句跟着清掉，下一位直接填", async () => {
  const page = await 开(1280);
  try {
    await 拍(page);
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    const 框 = page.getByRole("dialog");
    await 框.getByText("名片原图没留住").waitFor();
    await 框.getByRole("button", { name: /^清\s*空$/ }).click();
    await expect.poll(() => 框.getByLabel("联系人姓名").inputValue()).toBe("");
    expect(await 框.getByText("名片原图没留住").count()).toBe(0);
    await 再拍(page, "yi.png", "编造乙", "13900005678");
    await expect.poll(() => 框.getByLabel("联系人姓名").inputValue()).toBe("编造乙");
  } finally { await page.close(); }
});

it("粘贴框里的字：关掉再开、刷新后都还在；点清空和建成后是空的（手机宽一样）", async () => {
  for (const w of [1280, 390]) {
    const page = await 开(w);
    try {
      const 框 = page.getByRole("dialog");
      const 格 = 框.getByLabel("粘贴聊天内容");
      const 开合 = () => page.evaluate(() => (window as unknown as { __开合: () => void }).__开合());
      const 刷 = async () => {
        await page.reload();
        await page.addStyleTag({ content: 读全局样式() });
        await page.addScriptTag({ content: bundle });
        await 框.getByLabel("联系人姓名").waitFor();
      };
      const 贴 = async () => {
        await 框.getByRole("button", { name: "粘贴聊天" }).click();
        await 格.fill("王工 13900001111 想要报价");
      };
      await 贴();
      await 开合();
      await 框.waitFor({ state: "hidden" });
      await 开合();
      await expect.poll(() => 格.inputValue()).toBe("王工 13900001111 想要报价");
      await 刷();
      await expect.poll(() => 格.inputValue()).toBe("王工 13900001111 想要报价");
      await 框.getByRole("button", { name: /^清\s*空$/ }).click();
      await expect.poll(() => 格.count().then((n) => (n ? 格.inputValue() : ""))).toBe("");
      if (!(await 格.count())) await 框.getByRole("button", { name: "粘贴聊天" }).click();
      await 格.fill("王工 想要报价");
      await 拍(page);
      await 建(page);
      await 刷();
      await 框.getByRole("button", { name: "粘贴聊天" }).click();
      expect(await 格.inputValue()).toBe("");
    } finally { await page.close(); }
  }
}, 60_000);
