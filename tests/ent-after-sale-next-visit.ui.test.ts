import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
/*
  E-283 第 1 条：项目页「记售后回访」（RecordFollowModal 售后态）加「下次回访（选填）」——
  能排的人（p.能排下次回访：客户负责人、这位客户下项目的负责人）摆日期格，选了保存带 下次回访: YYYY-MM-DD，回执说排在哪天；
  组员（能记不能排，P-沟通-04）不摆这一格、保存也不带。390（手机）和 1280 都能打开、存得上
*/
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "after-sale-next-visit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
  for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, ""));
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", `export const 记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);if(window.__抛)throw new Error('x');return window.__记沟通回??{ok:true,followUpId:'fx'}};`));
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=f,存提成分配=f,更正实际提成=f;`);
  stub(/(^|\/)schedule-actions$/, 补全动作桩("src/app/(app)/leads/schedule-actions.ts", ""));
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/app/(app)/projects/[id]/readonly-card-actions.ts", ""));
  stub(/contract-actions$/, 补全动作桩("src/app/(app)/projects/[id]/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts", ""));
  stub(/^\.\/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/customers\/\[id\]\/ai$/, `export const parseFollowUpDraft=async()=>({ok:false,error:"未启用"});`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=f,解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=f,解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  stub(/customers\/\[id\]\/pick$/, "export const 搜客户=async()=>[];");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    const 基={id:'p1',name:'交付项目甲',remark:null,amount:100000,currency:'CNY',customer:{id:'c1',name:'客户甲',school:''},contact:null,
      来源线索:null,原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'组长甲',creatorName:'组长甲',createdAt:'2026-01-01T00:00:00.000Z',historyOwners:[],
      phase:'订单',node:'交付',result:'交付结清',exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:false,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],
      nextStepAt:null,回收日:null,expectedDealAt:null,要下一步:false,必填:null,不给推:null,能改节点:false,能转让:false,
      balanceSettled:true,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:true,acceptancePassedBy:null,acceptancePassedAt:null,
      logs:[],followUps:[],members:[],删前清点:{留痕:0,组员:0,沟通:0},企业版:true,能记沟通:false,能记售后回访:true,组员记沟通:false,aiEnabled:false};
    window.__render=(x)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <ProjectDetail p={{...基,...x}} 能改={false} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={null}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, x: object) {
  const page = await browser.newPage({ viewport: { width, height: 860 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://proj.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(v => (window as unknown as { __render: (x: object) => void }).__render(v), x);
  await page.getByTestId("after-sale-visit").waitFor();
  return { page, errors };
}
/** 业务日历的今天往后 n 天（测试机时区和北京差不出一天以外，取 10 天后足够稳） */
const 往后 = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

it.each([390, 1280])("%ipx：能排的人——记售后回访框里有「下次回访（选填）」，选了日期保存带 下次回访，回执说排在哪天", async (w) => {
  const { page, errors } = await open(w, { 能排下次回访: true });
  try {
    const 日 = 往后(10);
    await page.evaluate(d => { (window as unknown as { __记沟通回: object }).__记沟通回 = { ok: true, followUpId: "fx", 下次计划id: "pl1", 下次回访: d }; }, 日);
    await page.getByTestId("after-sale-visit").click();
    const 框 = page.locator(".follow-modal .ant-modal");
    await 框.waitFor();
    expect(await 框.locator(".ant-modal-title").innerText()).toBe("记售后回访");
    const 格 = 框.locator('[data-fk="下次回访"]');
    expect(await 格.innerText()).toContain("下次回访（选填）");
    // 下一步那两格售后态照旧不摆
    expect(await 框.locator('[data-fk="下一步计划"], [data-fk="下一步时间"]').count()).toBe(0);
    // 日期格整格在视口里（390 不横滚）
    const box = await 格.locator(".ant-picker").boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(w);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 今天以前的日子点不了
    await 格.locator("input").click();
    expect(await page.locator(".ant-picker-dropdown .ant-picker-cell-today").first().getAttribute("class")).not.toContain("disabled");
    await 格.locator("input").fill(日);
    await page.keyboard.press("Enter");
    expect(await 格.locator("input").inputValue()).toBe(日);
    await 框.getByLabel("沟通内容").fill("回访了使用情况，客户说设备运行稳定");
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await 框.waitFor({ state: "detached" });
    const 交 = await page.evaluate(() => (window as unknown as { __记沟通: unknown[][] }).__记沟通);
    expect(交).toHaveLength(1);
    expect(交[0][0]).toBe("p1");
    expect(交[0][1]).toMatchObject({ 售后回访: true, 下次回访: 日 });
    expect(交[0][1]).not.toHaveProperty("下一步");
    const [, 月, 天] = 日.split("-").map(Number);
    await page.getByText(`下次回访排在 ${月} 月 ${天} 日`).waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("不选日期照常保存：不带 下次回访；组员（能记不能排）框里没有这一格", async () => {
  const { page, errors } = await open(1280, { 能排下次回访: true });
  try {
    await page.getByTestId("after-sale-visit").click();
    const 框 = page.locator(".follow-modal .ant-modal");
    await 框.getByLabel("沟通内容").fill("回访了使用情况，客户说设备运行稳定");
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await 框.waitFor({ state: "detached" });
    const 交 = await page.evaluate(() => (window as unknown as { __记沟通: unknown[][] }).__记沟通);
    expect(交[0][1]).toMatchObject({ 售后回访: true });
    expect(交[0][1]).not.toHaveProperty("下次回访");
    // 组员
    await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({ 能排下次回访: false }));
    await page.getByTestId("after-sale-visit").click();
    await 框.waitFor();
    expect(await 框.locator('[data-fk="沟通内容"]').count()).toBe(1);
    expect(await 框.locator('[data-fk="下次回访"]').count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("服务端说排不了（期间权限变了）：回访照记，回执说下次回访没排上", async () => {
  const { page } = await open(1280, { 能排下次回访: true });
  try {
    await page.evaluate(() => { (window as unknown as { __记沟通回: object }).__记沟通回 = { ok: true, followUpId: "fx", 下次没排: "只有负责人能改这位客户的待办、计划和联系人" }; });
    await page.getByTestId("after-sale-visit").click();
    const 框 = page.locator(".follow-modal .ant-modal");
    await 框.locator('[data-fk="下次回访"] input').click();
    await 框.locator('[data-fk="下次回访"] input').fill(往后(10));
    await page.keyboard.press("Enter");
    await 框.getByLabel("沟通内容").fill("回访了使用情况，客户说设备运行稳定");
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await 框.waitFor({ state: "detached" });
    await page.getByText(/下次回访没排上：只有负责人能改/).waitFor();
  } finally { await page.close(); }
});

const 两位 = { 能记沟通: true, 能记售后回访: false, phase: "线索", node: "需求沟通", result: null, 可选联系人: [{ id: "k1", name: "联系人甲", position: null }, { id: "k2", name: "联系人乙", position: null }] };
async function 开沟通(width: number) {
  const page = await browser.newPage({ viewport: { width, height: 860 } }); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("**/api/page-version", r => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
  await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(v => (window as unknown as { __render: (x: object) => void }).__render(v), 两位);
  await page.getByRole("button", { name: /新建沟通|新增沟通|记一条/ }).first().click();
  const 框 = page.locator(".follow-modal .ant-modal");
  await 框.waitFor();
  return { page, 框 };
}

it.each([390, 1280])("%ipx：两位联系人没选——说清点一位就记成沟通；点「去加联系人」关窗，客户页接了就不跳", async (w) => {
  const { page, 框 } = await 开沟通(w);
  try {
    expect(await 框.locator('[data-fk="对接联系人"]').innerText()).toContain("点上面的框选一位联系人，就记成沟通");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.addEventListener("crm:add-contact", e => { (window as unknown as { __加: unknown }).__加 = (e as CustomEvent).detail; e.preventDefault(); }));
    await 框.getByRole("link", { name: "去加联系人" }).click();
    await 框.waitFor({ state: "detached" });
    expect(await page.evaluate(() => [(window as unknown as { __加: unknown }).__加, location.pathname])).toEqual(["/customers/c1", "/"]);
  } finally { await page.close(); }
});

const 听加 = () => { window.addEventListener("crm:add-contact", e => { (window as unknown as { __加: unknown }).__加 = (e as CustomEvent).detail; e.preventDefault(); }); };
/** 项目进程样式下没有上传框：真实走法是先点一位联系人、挂上文件，再清掉联系人（文件还在） */
async function 挂上再清(page: import("playwright").Page, 框: import("playwright").Locator, 件: { name: string; mimeType: string; buffer: Buffer }) {
  const 格 = 框.locator('[data-fk="对接联系人"]');
  await 格.locator(".ant-select").click();
  await page.locator(".ant-select-dropdown .ant-select-item-option", { hasText: "联系人甲" }).click();
  await 框.locator('input[type="file"]').setInputFiles(件);
  await 框.getByText(件.name).waitFor();
  await 格.locator(".ant-select").hover();
  await 格.locator(".ant-select-clear").click();
  await 框.getByText("记项目进程不会带上").waitFor();
}
const 加了 = (page: import("playwright").Page) => page.evaluate(() => (window as unknown as { __加?: unknown }).__加 ?? null);

it("选了截图：按钮旁说清要回来重选；没选照旧一句，点了直接关", async () => {
  const { page, 框 } = await 开沟通(390);
  try {
    const 格 = 框.locator('[data-fk="对接联系人"]');
    expect(await 格.innerText()).toContain("写的字会留着草稿");
    await 挂上再清(page, 框, { name: "shot.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await expect.poll(() => 格.innerText()).toContain("写的字会留着；选好的截图、文件要回来重选");
    await page.evaluate(听加);
    await 框.getByRole("link", { name: "去加联系人" }).click();
    await 框.waitFor({ state: "detached" });
    expect(await 加了(page)).toBe("/customers/c1");
  } finally { await page.close(); }
});

it("带着没存的录音文件：先问放弃那一问；继续填不关不跳，留着草稿才关窗去加", async () => {
  const { page, 框 } = await 开沟通(1280);
  try {
    await 挂上再清(page, 框, { name: "call.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("x") });
    await page.evaluate(听加);
    await 框.getByRole("link", { name: "去加联系人" }).click();
    await page.getByRole("button", { name: "继续填" }).click();
    expect([await 框.count(), await 加了(page)]).toEqual([1, null]);
    await page.locator(".ant-modal-confirm").waitFor({ state: "detached" });
    await 框.getByRole("link", { name: "去加联系人" }).click();
    await page.getByRole("button", { name: "留着草稿，先关掉" }).click();
    await 框.waitFor({ state: "detached" });
    expect(await 加了(page)).toBe("/customers/c1");
  } finally { await page.close(); }
});

it("客户页开着但这个人加不了联系人：窗不关，原地说找谁加", async () => {
  const { page, 框 } = await 开沟通(390);
  try {
    await page.evaluate(() => window.addEventListener("crm:add-contact-probe", e => e.preventDefault()));
    await 框.getByRole("link", { name: "去加联系人" }).click();
    const 格 = 框.locator('[data-fk="对接联系人"]');
    await expect.poll(() => 格.innerText()).toContain("请负责人或系统管理员");
    expect(await 框.getByRole("link", { name: "去加联系人" }).count()).toBe(0);
    expect(await 框.count()).toBe(1);
  } finally { await page.close(); }
});

it("登录失效时「新建沟通」框叫先复制：旁边有复制钮，字不丢", async () => {
  const { page, 框 } = await 开沟通(390);
  try {
    await page.evaluate(() => { (window as unknown as { __抛: boolean }).__抛 = true; });
    await 框.getByLabel("做了什么、结论是什么").or(框.getByLabel("沟通内容")).first().fill("聊了报价的事，客户要再看看");
    await 框.locator('[data-fk="对接联系人"] .ant-select').click();
    await expect.poll(() => page.locator(".ant-select-dropdown.ant-slide-up-enter, .ant-select-dropdown.ant-slide-up-appear").count()).toBe(0); // 下拉还在展开就点会点空（T-1303）
    await page.locator(".ant-select-dropdown").getByTitle("联系人甲").click();
    await expect.poll(() => 框.locator('[data-fk="对接联系人"]').innerText()).toContain("联系人甲");
    await 框.getByLabel("下一步计划").fill("发报价单");
    await 框.locator(".ant-modal-footer .ant-btn-primary").click();
    await 框.getByText("登录已失效，先复制写好的字").waitFor();
    expect(await 框.getByTestId("login-expired-copy").count()).toBe(1);
    expect(await 框.getByLabel("沟通内容").inputValue()).toBe("聊了报价的事，客户要再看看");
  } finally { await page.close(); }
});

// 记沟通框「对接联系人」那格：客户在别线公海、组员加不了联系人，都不指他去客户页加
async function 开记沟通(x: object) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(v => (window as unknown as { __render: (x: object) => void }).__render(v), { result: null, phase: "商机", node: "需求确认", 能记沟通: true, 能记售后回访: false, ...x });
  await page.getByRole("button", { name: /新建沟通|新增沟通|记一条/ }).first().click();
  const 格 = page.locator('.follow-modal .ant-modal [data-fk="对接联系人"]');
  await 格.waitFor();
  return { page, 格 };
}

it("客户在别线公海：写联系人不显示，不说项目没有联系人、不给「去加联系人」", async () => {
  const { page, 格 } = await 开记沟通({ 客户资料不给: true });
  try {
    const 字 = await 格.innerText();
    expect(字).toContain("没有可选的联系人");
    expect(字).toContain("别业务线的公海客户，联系人不显示");
    expect(字).not.toContain("还没有联系人");
    expect(await 格.getByRole("link", { name: "去加联系人" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("组员加不了这位客户的联系人：写请系统管理员设主联系人，不给「去加联系人」；加得了的照旧给", async () => {
  const 不能 = await 开记沟通({ 组员记沟通: true, 联系人加不了: true });
  try {
    const 字 = await 不能.格.innerText();
    expect(字).toContain("没有可选的联系人");
    expect(字).toContain("要记成沟通，请系统管理员在项目上设一位主联系人");
    expect(await 不能.格.getByRole("link", { name: "去加联系人" }).count()).toBe(0);
  } finally { await 不能.page.close(); }
  const 能 = await 开记沟通({ 组员记沟通: true });
  try {
    expect(await 能.格.getByRole("link", { name: "去加联系人" }).count()).toBe(1);
  } finally { await 能.page.close(); }
});
