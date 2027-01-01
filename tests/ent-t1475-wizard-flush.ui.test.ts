/** T-1475 第 4 趟：真建档向导，手机宽和电脑宽一样不丢字、不混字（等服务端时接着打、名片回填时在打、建成后草稿不回来） */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

type 调 = [string, { 客户: { name: string }; 跟进?: { content?: string }; 首条?: { content?: string } }];
type 窗 = { __调?: 调[]; __那刻: string; __认好: () => void; __再开: () => void; __查号们?: string[] };
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-t1475-wizard-flush", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);await new Promise(r=>setTimeout(r,window.__建等??0));return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>{await new Promise(r=>setTimeout(r,window.__首等??800));return null};export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=async(t,v)=>{(window.__查号们||=[]).push(v);await new Promise(r=>setTimeout(r,(window.__查次=(window.__查次||0)+1)===1?(window.__首等??800):(window.__后等??800)));return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 向导查客户名=async(名)=>{(window.__查名||=[]).push(名);await new Promise(r=>setTimeout(r,window.__名等??0));return {ok:true,撞:null}};export const 查号码=向导查号码;export const 查客户名=向导查客户名;export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[{id:'c9',name:'华东展具',附注:null}];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);return {ok:true,projectId:'np9'}};export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'外贸',客户区域线:null,客户有地址:false,客户电话线:null,客户渠道:'ch1'});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/card-scan\/ocr$/, "export const 认名片=async()=>{await new Promise(r=>{window.__认好=r});return {框数:1,框们:[],字段:{}}};export const AI整理=async()=>null;export const 没整理的原因=()=>'';");
  stub(/wizard-prefill-card$/, "export const 名片认出=()=>({客户名:'名片公司',公司:'名片公司',电话们:[]});");
  stub(/card-scan\/cloud$/, "export const 走网页登录=()=>{};export const 服务器预热=async()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 渠道们=[{id:'ch1',name:'示例展会',attr:null,platform:'示例展会',active:true},{id:'ch2',name:'示例阿里国际站',attr:null,platform:'示例阿里国际站',active:true}];
    const 企业数据={渠道们,节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:!window.__市场,按区域:!!window.__市场,本人线:window.__本人线??null,客户只给自己:false};const 数据={users:[{id:'u1',name:'我自己',email:'a'}],要下一步:false,...(window.__团队?{}:{企业:企业数据})};
    function 页(){const [开,set开]=React.useState(true);window.__再开=()=>set开(true);return <建档弹窗 open={开} 标题={window.__标题||'新增客户'} 项目={window.__开关||'关'} 数据={数据} onClose={()=>set开(false)}/>;}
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


const 设 = { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __首等: 50, __后等: 50 };
const 钉 = (p: Page) => p.getByRole("dialog");
const 存 = async (p: Page) => 钉(p).getByRole("button", { name: /^(保\s?存|新建客户)$/ });
async function 填齐(p: Page) {
  const 框 = 钉(p);
  await 框.getByLabel("号码", { exact: true }).fill("13900000066"); await 框.getByLabel("号码", { exact: true }).blur(); await p.waitForTimeout(300);
  await 框.getByLabel("联系人姓名").fill("示例联系人"); await 框.getByLabel("客户名称").fill("示例");
  for (const [标, 项] of [["渠道", "示例展会"], ["业务线", "内贸"]]) { await 框.getByLabel(标, { exact: true }).click(); await p.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click(); }
  await 框.getByLabel("沟通内容").fill("");
}
const 交了 = async (p: Page) => { await p.waitForFunction(() => (window as unknown as 窗).__调?.length, null, { timeout: 12000 }).catch(() => {}); return p.evaluate(() => { const x = (window as unknown as 窗).__调?.[0]?.[1]; return x ? { 名: x.客户.name, 内容: x.跟进?.content ?? x.首条?.content ?? JSON.stringify(x).slice(0, 600) } : null; }); };
const 再开 = async (p: Page) => { await p.waitForTimeout(700); await p.evaluate(() => (window as unknown as 窗).__再开()); await 钉(p).getByLabel("沟通内容").waitFor(); return { 名: await 钉(p).getByLabel("客户名称").inputValue(), 内容: await 钉(p).getByLabel("沟通内容").inputValue(), 号: await 钉(p).getByLabel("号码", { exact: true }).inputValue() }; };
const 拼 = async (p: Page, 半: string) => { const c = await p.context().newCDPSession(p); for (let i = 1; i <= 半.length; i++) await c.send("Input.imeSetComposition", { text: 半.slice(0, i), selectionStart: i, selectionEnd: i }); return c; };
const 内 = (p: Page) => 钉(p).getByLabel("沟通内容"), 名 = (p: Page) => 钉(p).getByLabel("客户名称");
const 软点 = (p: Page, 名: RegExp) => 钉(p).getByRole("button", { name: 名 }).first().evaluate((e: HTMLElement) => e.click());
const 保存 = /^(保\s?存|新建客户)$/;
const 慢机 = async (p: Page) => { await (await p.context().newCDPSession(p)).send("Emulation.setCPUThrottlingRate", { rate: 4 }); };
const 稿数 = (p: Page) => p.evaluate(() => Object.values(localStorage).filter((v) => String(v).includes("示例")).length);
const 设窗 = (p: Page, s: Record<string, unknown>) => p.evaluate((x) => { Object.assign(window, x); }, s);

for (const w of [390, 1280]) {
  const 案 = (题: string, 做: (p: Page) => Promise<void>) => it(`${题}（${w}）`, async () => { const p = await 开(w, 设); try { await 做(p); } finally { await p.close(); } }, 60_000);

  for (const 拼着 of [true, false]) 案(`建成那刻还在${拼着 ? "拼" : "打"}：草稿不回来，再开三格都空`, async (p) => {
    await 填齐(p); await 内(p).fill("聊了"); await 设窗(p, { __建等: 1500 });
    await (await 存(p)).click(); await p.waitForFunction(() => (window as unknown as 窗).__调?.length);
    await 内(p).focus();
    if (拼着) { await 拼(p, "zai"); await p.waitForTimeout(3000); }
    else { await 慢机(p); for (let i = 0; i < 60; i++) await p.keyboard.type(String(i % 10), { delay: 30 }); await p.waitForTimeout(1500); }
    expect(await 稿数(p)).toBe(0);
    expect(await 再开(p)).toEqual({ 名: "", 内容: "", 号: "" });
  });

  for (const 拼着 of [true, false]) 案(`名片回来时名称正在${拼着 ? "拼" : "打"}：算本人填的，不换掉`, async (p) => {
    await 钉(p).locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await p.waitForFunction(() => (window as unknown as 窗).__认好); await 名(p).click();
    const c = 拼着 ? await 拼(p, "示例甲") : null; if (!c) await p.keyboard.type("示例甲");
    await p.evaluate(() => (window as unknown as 窗).__认好()); await p.waitForTimeout(600);
    expect(await 名(p).inputValue()).toBe("示例甲");
    if (c) await c.send("Input.insertText", { text: "示例甲" });
    await p.waitForTimeout(300); expect(await 名(p).inputValue()).toBe("示例甲");
  });

  for (const 拼着 of [true, false]) 案(`点保存后等查名，这阵接着${拼着 ? "拼" : "打"}：提交的就是那刻框里的`, async (p) => {
    await 填齐(p); await 内(p).fill("聊了"); await 设窗(p, { __名等: 4000 }); await 名(p).fill("示例乙"); await 慢机(p);
    await p.evaluate(() => { const o: 调[] = []; Object.defineProperty(o, "push", { value(x: 调) { (window as unknown as 窗).__那刻 = (document.querySelector('[aria-label="沟通内容"]') as HTMLTextAreaElement).value; return Array.prototype.push.call(o, x); } }); (window as unknown as 窗).__调 = o; });
    await 软点(p, 保存); await 内(p).focus(); await p.keyboard.press("End");
    if (拼着) await 拼(p, "zai");
    else for (let i = 0; i < 200 && !(await p.evaluate(() => (window as unknown as 窗).__那刻)); i++) await p.keyboard.type(String(i % 10), { delay: 30 });
    const 交 = await 交了(p), 那刻 = await p.evaluate(() => (window as unknown as 窗).__那刻);
    expect(那刻.length).toBeGreaterThan(2); expect(交!.内容).toBe(那刻);
  });

  案("只有拼着的字就点保存、按钮不抢焦点：不当没填，整段进提交", async (p) => {
    await 填齐(p); await 内(p).focus(); await 拼(p, "zai"); await 软点(p, 保存);
    expect((await 交了(p))?.内容).toBe("zai");
  });

  案("打着字点清空：草稿不回来，接着打照常存", async (p) => {
    await 内(p).fill("示例旧字"); await 软点(p, /^取\s?消$/); await 再开(p); await 慢机(p);
    await 内(p).focus(); await p.keyboard.type("123456"); await 软点(p, /^清\s?空$/); await p.waitForTimeout(800);
    expect([await 内(p).inputValue(), await 稿数(p)]).toEqual(["", 0]);
    await 内(p).fill("示例新字"); await expect.poll(() => 稿数(p)).toBe(1);
  });

  案("号码打完按回车：查的是最后一版号码", async (p) => {
    await 慢机(p); const 号 = 钉(p).getByLabel("号码", { exact: true }); await 号.focus();
    await p.keyboard.type("13900000066"); await p.keyboard.press("Enter");
    await expect.poll(() => p.evaluate(() => (window as unknown as 窗).__查号们?.[0])).toBe("13900000066");
  });

  案("切到已有客户再切回：名称和沟通内容都在", async (p) => {
    await 内(p).pressSequentially("聊了报价"); await 名(p).pressSequentially("华东");
    await p.locator(".ant-select-dropdown:visible").getByText("华东展具").first().click();
    await 名(p).waitFor({ state: "detached" });
    await 钉(p).getByRole("button", { name: /^换/ }).first().click(); await 名(p).waitFor();
    expect([await 名(p).inputValue(), await 内(p).inputValue()]).toEqual(["华东", "聊了报价"]);
  });
}

it("打完马上点「还差 N 项」：字都在，跳到真缺的那格（390，电脑宽没有这颗）", async () => {
  const p = await 开(390, 设);
  try {
    await 慢机(p); await 名(p).focus(); await p.keyboard.type("12345678");
    await 钉(p).locator(".cr-miss-go").evaluate((e: HTMLElement) => e.click()); await p.waitForTimeout(600);
    expect(await 名(p).inputValue()).toBe("12345678");
    expect(await p.evaluate(() => document.activeElement?.closest("[data-ge]")?.getAttribute("data-ge"))).toBe("号码");
    await p.reload(); expect(await p.evaluate(() => JSON.stringify(Object.values(localStorage)).includes("12345678"))).toBe(true);
  } finally { await p.close(); }
}, 60_000);
