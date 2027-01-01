/* T-1372 乙：记沟通勾「没联系上」——项目页和客户页两个框。时刻按注入的时钟算，不写日历日期 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "no-reach-form", setup(b) {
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
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 项目沟通须知=async()=>window.__须知,记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return window.__记沟通回??{ok:true,followUpId:'fx'}};`));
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
  stub(/^\.\.\/\.\.\/projects\/actions$/, `export const 项目沟通须知=async()=>{await window.__须知等;return window.__须知},记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return window.__记沟通回??{ok:true,followUpId:'fk'}};`);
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

/** 明天北京 10 点（固定注入给页面的钟） */
const 现在 = (Math.floor(Date.now() / 86400e3) + 1) * 86400e3 + 2 * 3600e3;
const 到 = new Date(现在 + 3.5 * 3600e3).toISOString();
const 须知 = (x: object = {}) => ({ 上限: 1, 已用: 0, 到, ...x });
const 京 = (iso: string) => new Date(Date.parse(iso) + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
const 回须知 = (没联系上?: object) => ({ ok: true, 能记: true, phase: "线索", 要下一步: false, 回收预演: null, contactId: "k1", 卡点默认: null, 卡点原因们: [], 组员记: false, ...(没联系上 ? { 没联系上 } : {}) });
const 图 = { name: "通话截图.png", mimeType: "image/png", buffer: Buffer.from("png") };

async function open(没联系上: object | undefined, 宽 = 1280) {
  const context = await browser.newContext({ viewport: { width: 宽, height: 860 }, timezoneId: "Asia/Shanghai" });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(现在);
  await page.route("http://proj.test/**", (r) => r.request().url().includes("/api/") ? r.fulfill({ json: { ok: true, 口: null, 话: null } }) : r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test/projects/p1");
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => Reflect.set(window, "__须知", x), 回须知(没联系上));
  return { page, context };
}
const 项目框 = async (page: Page) => {
  await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({ phase: "线索", node: "建联" }));
  await page.getByRole("button", { name: "新增沟通" }).first().click(); await page.locator(".follow-modal .ant-modal").waitFor();
};
const 客户框 = async (page: Page) => {
  await page.evaluate(() => (window as unknown as { __客户表: (x: boolean) => void }).__客户表(true));
  await page.locator(".ant-modal-footer .save-btn").waitFor();
  await 选到(page, page.locator(".ant-form-item", { hasText: "关联项目" }).locator(".ant-select"), "甲项目");
  await page.locator(".ant-modal .ant-form-item", { hasText: "关联项目" }).locator(".ant-select", { hasText: "甲项目" }).waitFor(); // 点中了再往下走
};
const 勾 = (page: Page) => page.getByRole("checkbox", { name: "没联系上" });
const 回执话 = `多给半小时，最晚 ${京(到).slice(5)} 前记一条有效沟通`;
const 没凭据话 = "没附截图、录音或通话记录，这次不多给时间，照原来的时间算";
const 记的 = (page: Page) => page.evaluate(() => (Reflect.get(window, "__记沟通") ?? []) as [string, Record<string, unknown>, ...unknown[]][]);
const 记下 = (page: Page) => page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").click();

it("服务端没给：整个不出", async () => {
  const { page, context } = await open(undefined);
  try { await 项目框(page); await page.waitForTimeout(300); expect(await page.getByTestId("no-reach").count()).toBe(0); } finally { await context.close(); }
}, 30_000);

it("勾上出说明写到几点、没有时间格、没附提醒；取消勾收起；先写的字不丢", async () => {
  const { page, context } = await open(须知({ 上限: 2, 已用: 1 }));
  try {
    await 项目框(page);
    const 字 = page.getByRole("textbox", { name: "沟通内容" }), 下 = page.getByRole("textbox", { name: "下一步计划" });
    await 字.fill("打了两次没人接");
    await 勾(page).check();
    await page.getByText(`附上截图、录音或通话记录，多给半小时，到 ${京(到).slice(5)}；最多 2 次，已用 1 次`).waitFor();
    expect(await page.getByLabel("再联系时间").count()).toBe(0);
    expect(await page.locator("[data-testid=no-reach] .ant-picker").count()).toBe(0);
    await page.getByText("还没附凭据，保存后不多给时间").waitFor();
    expect(await 下.inputValue()).toBe("再联系客户");
    await page.locator(".follow-modal input[type=file]").last().setInputFiles(图);
    await expect.poll(() => page.getByText("还没附凭据，保存后不多给时间").count()).toBe(0);
    await 勾(page).uncheck();
    expect(await page.getByText("附上截图、录音或通话记录").count()).toBe(0);
    expect(await 下.inputValue()).toBe("");
    expect(await 字.inputValue()).toBe("打了两次没人接");
    await 下.fill("发资料"); await 记下(page);
    await expect.poll(async () => (await 记的(page)).length).toBe(1);
    expect((await 记的(page))[0][1]).not.toHaveProperty("没联系上");
  } finally { await context.close(); }
}, 30_000);

it("三下存上：勾、附截图、记下；回执写到几点", async () => {
  const { page, context } = await open(须知());
  try {
    await 项目框(page);
    await 勾(page).check();
    await page.getByText(`多给半小时，到 ${京(到).slice(5)}；只有一次`).waitFor();
    await page.locator(".follow-modal input[type=file]").last().setInputFiles(图);
    await page.evaluate((x) => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fk", 多给到: x }), 到);
    await 记下(page);
    await page.getByText(回执话).waitFor();
    expect((await 记的(page))[0][1]).toMatchObject({ 没联系上: true });
    expect((await 记的(page))[0][1]).not.toHaveProperty("再联系时间");
  } finally { await context.close(); }
}, 30_000);

it("停着没有钟点：说明不写到几点；回执让尽快记有效沟通", async () => {
  const { page, context } = await open(须知({ 到: null }));
  try {
    await 项目框(page);
    await 勾(page).check();
    await page.getByText("多给半小时；只有一次").waitFor();
    expect(await page.getByTestId("no-reach").innerText()).not.toContain("，到");
    await page.locator(".follow-modal input[type=file]").last().setInputFiles(图);
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fk", 多给到: null }));
    await 记下(page);
    await page.getByText("多给半小时，请尽快记一条有效沟通").waitFor();
  } finally { await context.close(); }
}, 30_000);

it("只记的线索：勾选旁写明不再加时间，不提示附凭据；存后说明同一句", async () => {
  const 只记话 = "这条线索不再加时间，只记一笔";
  const { page, context } = await open(须知({ 上限: 1, 已用: 1, 到: null, 只记: true }));
  try {
    await 项目框(page);
    await page.getByTestId("no-reach").getByText(只记话).waitFor();
    await 勾(page).check();
    const 块 = await page.getByTestId("no-reach").innerText();
    for (const 不该 of ["附上截图", "还没附凭据", "已经多给过"]) expect(块).not.toContain(不该);
    await page.getByRole("textbox", { name: "沟通内容" }).fill("打了两次没人接");
    await page.evaluate((x) => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fk", 没顺延: x }), 只记话);
    await 记下(page);
    await page.locator(".pd-note", { hasText: 只记话 }).waitFor();
    expect((await 记的(page))[0][1]).toMatchObject({ 没联系上: true });
  } finally { await context.close(); }
}, 30_000);

it("服务端拒存：字和附件留着、错话看得到", async () => {
  const { page, context } = await open(须知());
  try {
    await 项目框(page);
    await 勾(page).check();
    await page.getByRole("textbox", { name: "沟通内容" }).fill("打了两次没人接");
    await page.locator(".follow-modal input[type=file]").last().setInputFiles(图);
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: false, error: "这条沟通没存上，请再试一次" }));
    await 记下(page);
    await page.getByText("这条沟通没存上，请再试一次").waitFor();
    expect(await page.getByRole("textbox", { name: "沟通内容" }).inputValue()).toBe("打了两次没人接");
    expect(await page.locator(".follow-modal").getByLabel("通话截图.png 的类型").count()).toBe(1);
    expect(await 勾(page).isChecked()).toBe(true);
  } finally { await context.close(); }
}, 30_000);

it("没附凭据：照样存好，没多给那句和存好一起、不自己收", async () => {
  const { page, context } = await open(须知());
  try {
    await 项目框(page);
    await 勾(page).check();
    await page.getByRole("textbox", { name: "沟通内容" }).fill("打了两次没人接");
    await page.evaluate((x) => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fk", 没顺延: x }), 没凭据话);
    await 记下(page);
    const 条 = page.locator(".pd-note", { hasText: "这次不多给时间" });
    await 条.waitFor();
    expect(await 条.innerText()).toContain("已记下这条沟通");
    await page.clock.runFor(10_000);
    expect(await 条.count()).toBe(1);
  } finally { await context.close(); }
}, 30_000);

it("次数用满直接写明、勾了也不出说明；390 宽不横滚、勾选高不小于 44", async () => {
  const { page, context } = await open(须知({ 上限: 2, 已用: 2 }), 390);
  try {
    await 项目框(page);
    await page.getByText("已经多给过 2 次半小时，再记也不加").waitFor();
    await 勾(page).check();
    expect(await page.getByText("附上截图、录音或通话记录").count()).toBe(0);
    expect(await page.getByLabel("再联系时间").count()).toBe(0);
    await expect.poll(async () => (await page.locator("[data-testid=no-reach] .ant-checkbox-wrapper").boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => [document.documentElement, document.querySelector(".follow-modal .ant-modal-body")!].every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  } finally { await context.close(); }
}, 30_000);

it("客户页记沟通框：同一块，两个字段一起交，回执写在框里", async () => {
  const { page, context } = await open(须知());
  try {
    await 客户框(page);
    await 勾(page).check();
    await page.locator(".ant-modal input[type=file]").last().setInputFiles(图);
    await page.evaluate((x) => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fk", 多给到: x }), 到);
    await page.locator(".ant-modal-footer .save-btn").click();
    await page.getByText(回执话).waitFor();
    expect((await 记的(page))[0][1]).toMatchObject({ 没联系上: true, 下一步: "再联系客户" });
    expect((await 记的(page))[0][1]).not.toHaveProperty("再联系时间");
  } finally { await context.close(); }
}, 30_000);

/** 附一张截图，类型选「通话记录」 */
const 附记录 = async (page: Page, 框: string) => {
  await page.locator(`${框} input[type=file]`).last().setInputFiles({ ...图, name: "记录.png" });
  await 选到(page, page.locator(".follow-att-type", { has: page.getByLabel("记录.png 的类型") }), "通话记录");
};
const 二选一 = (page: Page) => page.getByRole("radiogroup", { name: "这通电话" });

it("客户页：打字打到一半表单换成项目那一套，光标留在原处，后半句照样进去（T-1660）", async () => {
  const { page, context } = await open(undefined);
  try {
    await page.evaluate(() => Reflect.set(window, "__须知等", new Promise((r) => Reflect.set(window, "__须知放", r))));
    await 客户框(page);
    const 内容 = page.locator(".ant-modal").getByRole("textbox", { name: /沟通内容/ }), 下一步 = page.locator(".ant-modal").getByRole("textbox", { name: "下一步计划" });
    await 内容.click(); await page.keyboard.type("客户说先寄");
    expect(await 下一步.count()).toBe(0);
    await page.evaluate(() => (Reflect.get(window, "__须知放") as () => void)());
    await 下一步.waitFor();
    await page.keyboard.type("样品");
    expect(await 内容.inputValue()).toBe("客户说先寄样品");
  } finally { await context.close(); }
}, 30_000);

it("附了通话记录才问；没选存不了、字和附件留着；两边同步只留一个", async () => {
  const { page, context } = await open(须知());
  try {
    await 项目框(page);
    await page.locator(".follow-modal input[type=file]").last().setInputFiles(图);
    expect(await 二选一(page).count()).toBe(0);
    await page.getByRole("textbox", { name: "沟通内容" }).fill("打了两次没人接");
    await 附记录(page, ".follow-modal");
    await 二选一(page).waitFor();
    await page.getByRole("textbox", { name: "下一步计划" }).fill("发资料");
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: false, error: "附了通话记录，请选接通了还是没接通" }));
    await 记下(page);
    await page.getByTestId("no-reach").getByRole("alert").getByText("请选接通了还是没接通").waitFor();
    expect(await page.getByRole("textbox", { name: "沟通内容" }).inputValue()).toBe("打了两次没人接");
    await 二选一(page).getByText("没接通", { exact: true }).click();
    expect(await 勾(page).isChecked()).toBe(true);
    await page.getByText(`多给半小时，到 ${京(到).slice(5)}`).waitFor();
    await 二选一(page).getByText("接通了", { exact: true }).click();
    expect(await 勾(page).isChecked()).toBe(false);
    await page.evaluate(() => Reflect.set(window, "__记沟通回", undefined));
    await 记下(page);
    await expect.poll(async () => (await 记的(page)).length).toBe(2);
    const 参 = (await 记的(page))[1][1];
    expect(参).toMatchObject({ 已接通: true });
    expect(参).not.toHaveProperty("没联系上");
    expect((await 记的(page))[1][3]).toMatchObject({ 通话记录: true });
  } finally { await context.close(); }
}, 30_000);

it("客户页：附通话记录选没接通，两个字段一起交", async () => {
  const { page, context } = await open(须知());
  try {
    await 客户框(page);
    await 附记录(page, ".ant-modal");
    await 二选一(page).getByText("没接通", { exact: true }).click();
    await page.locator(".ant-modal-footer .save-btn").click();
    await expect.poll(async () => (await 记的(page)).length).toBe(1);
    expect((await 记的(page))[0][1]).toMatchObject({ 没联系上: true });
    expect((await 记的(page))[0][1]).not.toHaveProperty("再联系时间");
  } finally { await context.close(); }
}, 30_000);

const 拒 = { ok: false, error: "附了通话记录，请选接通了还是没接通" };
// 项目页 = 开框那次没读到；客户页没读到时不摆附件格，走的是开框时须知里还没有这一项（开着框时开关才打开）
for (const [页, 开框, 框, 存键, 开框时] of [["项目页", 项目框, ".follow-modal", ".follow-modal .ant-modal-footer .ant-btn-primary", { ok: false, error: "" }], ["客户页", 客户框, ".ant-modal", ".ant-modal-footer .save-btn", 回须知()]] as const) {
  it(`${页}：手上没有须知就保存，补出二选一；字和附件留着，再选再存只记一条`, async () => {
    const { page, context } = await open(须知());
    try {
      await page.evaluate((x) => { Reflect.set(window, "__须知", x.开框时); Reflect.set(window, "__记沟通回", x.拒); }, { 开框时, 拒 });
      await 开框(page);
      const 内容 = page.locator(框).getByRole("textbox", { name: /沟通内容/ });
      await 内容.fill("打了两次没人接");
      await page.locator(框).getByRole("textbox", { name: "下一步计划" }).fill("发资料");
      await 附记录(page, 框);
      expect(await 二选一(page).count()).toBe(0);
      await page.evaluate((x) => Reflect.set(window, "__须知", x), 回须知(须知()));
      await page.locator(存键).click();
      await 二选一(page).waitFor();
      expect(await 内容.inputValue()).toBe("打了两次没人接");
      expect(await page.locator(框).getByLabel("记录.png 的类型").count()).toBe(1);
      await page.evaluate(() => Reflect.set(window, "__记沟通回", undefined));
      await 二选一(page).getByText("没接通", { exact: true }).click();
      const 前 = (await 记的(page)).length;
      await page.locator(存键).click();
      await expect.poll(async () => (await 记的(page)).length).toBe(前 + 1);
      expect((await 记的(page))[前][1]).toMatchObject({ 没联系上: true });
      expect((await 记的(page))[前][1]).not.toHaveProperty("再联系时间");
    } finally { await context.close(); }
  }, 30_000);
}

it("390 宽二选一、选没接通出说明：不横滚、两个选项高不小于 44", async () => {
  const { page, context } = await open(须知(), 390);
  try {
    await 项目框(page);
    await 附记录(page, ".follow-modal");
    await 二选一(page).waitFor();
    for (const 件 of await 二选一(page).locator(".ant-segmented-item").all()) await expect.poll(async () => (await 件.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await 二选一(page).getByText("没接通", { exact: true }).click();
    await page.getByText(`多给半小时，到 ${京(到).slice(5)}`).waitFor();
    expect(await page.evaluate(() => [document.documentElement, document.querySelector(".follow-modal .ant-modal-body")!].every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  } finally { await context.close(); }
}, 30_000);

it("审三H 客户页：补读那次断网，填的下一步和附件还在", async () => {
  const { page, context } = await open(须知());
  try {
    await page.evaluate((x) => { Reflect.set(window, "__须知", x.a); Reflect.set(window, "__记沟通回", x.拒); }, { a: 回须知(), 拒 });
    await 客户框(page);
    const 框 = page.locator(".ant-modal");
    await 框.getByRole("textbox", { name: /沟通内容/ }).fill("打了两次没人接");
    await 框.getByRole("textbox", { name: "下一步计划" }).fill("发资料");
    await 附记录(page, ".ant-modal");
    await page.evaluate(() => { const p = Promise.reject(new Error("断网")); p.catch(() => {}); Reflect.set(window, "__须知", p); });
    await page.locator(".ant-modal-footer .save-btn").click();
    await expect.poll(async () => (await 记的(page)).length).toBe(1);
    await page.waitForTimeout(800);
    const 步 = 框.getByRole("textbox", { name: "下一步计划" });
    console.log("探 H", JSON.stringify({ 内容: await 框.getByRole("textbox", { name: /沟通内容/ }).inputValue(), 下一步格: await 步.count(), 下一步: (await 步.count()) ? await 步.inputValue() : null, 附件: await 框.getByLabel("记录.png 的类型").count() }));
    expect(await 步.count()).toBe(1);
    expect(await 步.inputValue()).toBe("发资料");
  } finally { await context.close(); }
}, 30_000);
