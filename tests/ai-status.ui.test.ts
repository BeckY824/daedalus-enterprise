/**
 * AI 状态条 + 合并确认（2026-11-15，前端改版交互原型「AI 助手 · 改后」）。
 *
 * 本机没配模型，跑不出真实步骤：这里用构造的 StepEvent 序列直接画 AiStatus / ProposalBatch / ProposalCard。
 *   状态条：进行中只露最近 3 步、头部写人话不写工具名；做完收成一行、点开才有原始调用串；
 *           出错写「停在第 N 步」、前面的步骤留着、有重试；被打断写「已打断」
 *   合并确认：≥2 张卡并成清单，只勾一部分 → 只确认勾上的、没勾的算忽略；写完收成一行，撤销逐张调；
 *           1 张卡保持原样；销售自动分配不再弹框，后果写在按钮上
 *   1024 / 1280 / 1366 / 1440 / 375 宽：超长工具结果、超长客户名不横向撑出
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 北京日 } from "./helpers/beijing-date";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ai-status-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>(window.__可选??{ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  // F-052：AI 项目沟通卡（ProjectProposalFields）自己取无意义沟通开关；回 null 按默认（开着）
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async p=>{if(window.__抛===p.id)throw new Error(window.__抛话||'断网');(window.__交||=[]).push(p);return{ok:true,撤销:{kind:'add_followup',customerId:'c',id:p.id}}};export const undoProposal=async u=>{if(window.__抛===u.id)throw new Error('断网');(window.__撤||=[]).push(u.id);return{ok:true}};export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/project\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
  stub(/(^|\/)RestoreInvalidKey$/, "export default function R(){return null}");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import AiStatus from '@/components/AiStatus';import ProposalBatch from '@/components/ProposalBatch';
    import ProposalCard,{新线索来源,新线索企业} from '@/components/ProposalCard';
    const root=createRoot(document.getElementById('root'));
    const 包=(x)=><ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className="cli-col" style={{padding:16}}>{x}</div></BusinessProvider></App></ConfigProvider>;
    window.__status=(p)=>{window.__重试=0;flushSync(()=>root.render(包(<AiStatus 客户="客户" {...p} onRetry={p.无重试?undefined:()=>{window.__重试++}}/>)))};
    window.__batch=(ps,企)=>{window.__交=[];window.__撤=[];window.__抛=null;const x=<ProposalBatch key={Math.random()} proposals={ps} 记号前缀={'t'+Math.random()}/>;flushSync(()=>root.render(包(企?<新线索来源.Provider value={['展会']}><新线索企业.Provider value={企}>{x}</新线索企业.Provider></新线索来源.Provider>:x)))};
    window.__card=(p,企)=>{window.__交=[];window.__抛=null;root.render(包(企?<新线索来源.Provider value={['展会']}><新线索企业.Provider value={企}><ProposalCard proposal={p}/></新线索企业.Provider></新线索来源.Provider>:<ProposalCard proposal={p}/>))};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width = 1280, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://status.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://status.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  return { page, errors };
}
const 起 = 1_700_000_000_000;
const 步 = (i: number, label: string, status: "running" | "done" | "error", detail?: string, thought?: string) => ({ type: "step", id: `tool-${i}`, label, status, detail, thought, at: 起 + (i + 1) * 2000 });
const 画 = (page: Page, p: Record<string, unknown>) => page.evaluate((p) => (window as unknown as { __status: (p: unknown) => void }).__status(p), p);
const 头 = (page: Page) => page.locator(".ais-tt").innerText();

it("进行中：工具都做完、还没定下一步写「正在想下一步…」，回答写着的时候写「正在写回答…」", async () => {
  const { page, errors } = await open();
  const steps = [步(0, "search_customers(张三)", "done", "3 位"), 步(1, "list_projects()", "done", "4 个")];
  await 画(page, { steps, 态: "running", 起 });
  expect(await 头(page)).toBe("正在想下一步…");
  expect(await page.locator(".ais-mt").first().innerText()).toMatch(/^第 3 步 · /);
  await 画(page, { steps, 态: "running", 起, 写着: true });
  expect(await 头(page)).toBe("正在写回答…");
  expect(errors).toEqual([]);
  await page.close();
});

it("进行中（设计语言 HC-2a C7-A）：一行不带框，点 › 才竖排最近 3 步；不写「Esc 打断」由调用方管", async () => {
  const { page, errors } = await open();
  const steps = [
    步(0, "search_customers(张三)", "done", "3 位"),
    步(1, "get_customer(c1)", "done", "6 条跟进"),
    步(2, "get_customer(c2)", "done", "2 条跟进"),
    步(3, "list_projects()", "done", "4 个"),
    步(4, "query_records(项目)", "done", "7 条"),
    步(5, "get_customer(c3)", "running"),
  ];
  await 画(page, { steps, 态: "running", 起 });
  expect(await 头(page)).toBe("正在读客户的记录…");
  expect(await page.locator(".ais-mt").first().innerText()).toMatch(/^第 6 步 · \d+ 秒$/);
  expect(await page.locator(".ais-row").count()).toBe(0);
  expect(await page.locator(".ais-chev").count()).toBe(1);
  // 不带框、不带底
  const 框 = await page.locator(".ais").evaluate((e) => { const c = getComputedStyle(e); return { 边: c.borderTopWidth, 底: c.backgroundColor }; });
  expect(框).toEqual({ 边: "0px", 底: "rgba(0, 0, 0, 0)" });
  await page.locator(".ais-hd-b").click();
  expect(await page.locator(".ais-hd-b").getAttribute("aria-expanded")).toBe("true");
  expect(await page.locator(".ais-row").count()).toBe(3);
  expect(await page.locator(".ais-more").innerText()).toBe("前面还有 3 步");
  expect(await page.locator(".ais").innerText()).not.toMatch(/get_customer|query_records|list_projects|\(c\d\)/);
  await page.locator(".ais-more").click();
  expect(await page.locator(".ais-row").count()).toBe(6);
  expect(errors).toEqual([]);
  await page.close();
});

it("做完收成一行「用了 X 秒 · N 步」，点开看每步：人话 + 原始调用 + 折叠的打算", async () => {
  const { page } = await open();
  const steps = [步(0, "list_channels()", "done", "12 个渠道", "先看看有哪些渠道"), 步(1, "query_records(客户, 渠道)", "done", "在客户里，找 渠道 是 展会，取 20 条")];
  await 画(page, { steps, 态: "done", 起, ms: 8200 });
  expect(await 头(page)).toBe("用了 8 秒 · 2 步");
  expect(await page.locator(".ais-row").count()).toBe(0);
  expect(await page.locator(".ais").getAttribute("data-state")).toBe("done");
  await page.locator(".ais-hd-b").click();
  expect(await page.locator(".ais-row").count()).toBe(2);
  expect(await page.locator(".ais-raw").first().innerText()).toBe("list_channels()");
  expect(await page.locator(".ais-line").nth(1).innerText()).toContain("按条件查了一次 · 在客户里");
  // thought 默认折叠
  const 打算 = page.locator(".ais-thought").first();
  expect(await 打算.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
  expect(await 打算.locator("div").isVisible()).toBe(false);
  await 打算.locator("summary").click();
  expect(await 打算.locator("div").innerText()).toBe("先看看有哪些渠道");
  await page.locator(".ais-hd-b").click();
  expect(await page.locator(".ais-row").count()).toBe(0);
  await page.close();
});

it("出错：没有重发机制就不摆「重试」；一步都没走到写「出错了：原因」；还有没处理的卡写「等你确认 N 项」", async () => {
  const { page } = await open();
  const steps = [步(0, "search_customers(北岸)", "done", "2 位重名"), 步(1, "list_contracts(p9)", "error")];
  await 画(page, { steps, 态: "error", 起, 原因: "x", 无重试: true });
  expect(await page.getByRole("button", { name: "重试" }).count()).toBe(0);
  await 画(page, { steps: [], 态: "error", 起, 原因: "模型没响应" });
  expect(await 头(page)).toBe("出错了：模型没响应");
  await 画(page, { steps, 态: "wait", 起, ms: 3000, 等确认: 3 });
  expect(await 头(page)).toBe("等你确认 3 项");
  expect(await page.locator(".ais").getAttribute("data-state")).toBe("wait");
  await page.close();
});

it("出错 / 打断（设计语言 HC-2a C11-A）：打断灰点「已停下 · 第 N 步」+ 重新回答；超时写「等了 N 秒没回来」", async () => {
  const { page } = await open();
  const steps = [步(0, "search_customers(北岸)", "done", "2 位重名"), 步(1, "list_contracts(p9)", "error")];
  await 画(page, { steps, 态: "error", 起, 原因: "这个项目还没建合同" });
  expect(await 头(page)).toBe("停在第 2 步：这个项目还没建合同");
  expect(await page.locator(".ais").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  // 收成一行，点开看前面那两步
  expect(await page.locator(".ais-row").count()).toBe(0);
  await page.locator(".ais-hd-b").click();
  expect(await page.locator(".ais-row").count()).toBe(2);
  await page.getByRole("button", { name: "重试", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __重试: number }).__重试)).toBe(1);
  // 超时（HC-2b：服务端带 code = timeout，调用方给 超时）：说等了多久（ms = 起到停）
  await 画(page, { steps: [], 态: "error", 起, ms: 90_000, 原因: "模型那边没回音", 超时: true });
  expect(await 头(page)).toBe("等了 90 秒没回来");
  // 文案里有「超时」但没 code：不算超时，照普通出错写
  await 画(page, { steps: [], 态: "error", 起, ms: 90_000, 原因: "AI 这次超时没回音，稍后再问一次试试" });
  expect(await 头(page)).toBe("出错了：AI 这次超时没回音，稍后再问一次试试");
  await 画(page, { steps: [], 态: "error", 起, ms: 90_000, 原因: "模型那边没回音", 超时: true });
  expect(await page.getByRole("button", { name: "重试", exact: true }).count()).toBe(1);
  // 打断：灰点，不是完成的绿
  await 画(page, { steps: [步(0, "search_customers(x)", "done", "1 位"), 步(1, "get_customer(c)", "done", "被打断")], 态: "interrupted", 起 });
  expect(await 头(page)).toBe("已停下 · 第 2 步");
  expect(await page.locator(".ais").evaluate((e) => e.classList.contains("ais-stopped"))).toBe(true);
  const 点色 = await page.locator(".ais-dot").evaluate((e) => getComputedStyle(e).backgroundColor);
  const 灰 = await page.evaluate(() => { const d = document.createElement("i"); d.style.color = "var(--text-faint)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  expect(点色).toBe(灰);
  await page.getByRole("button", { name: "重新回答", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __重试: number }).__重试)).toBe(1);
  await page.close();
});

it("触屏 / 390（#420 审查挡合 2）：展开钮、「重新回答 / 重试」点击区 ≥ 44，那一行不变高（普通、紧凑都不变）；1280 不撑", async () => {
  const 量 = async (page: Page) => page.locator(".ais-hd").evaluate((e) => {
    const h = (s: string) => { const x = e.querySelector(s); return x ? Math.round(x.getBoundingClientRect().height * 2) / 2 : null; };
    return { 行: Math.round(e.getBoundingClientRect().height * 2) / 2, 钮: h("button.ais-hd-b"), 重: h(".ais-retry") };
  });
  const steps = [步(0, "search_customers(x)", "done", "1 位"), 步(1, "get_customer(c)", "done", "被打断")];
  const 宽钮 = { page: (await open(1280)).page };
  await 画(宽钮.page, { steps, 态: "interrupted", 起 });
  const 电脑 = await 量(宽钮.page);
  await 画(宽钮.page, { steps, 态: "interrupted", 起, compact: true });
  const 电脑紧 = await 量(宽钮.page);
  await 宽钮.page.close();
  expect(电脑.钮!).toBeLessThan(44);
  const { page, errors } = await open(390, 844);
  for (const [compact, 原] of [[false, 电脑], [true, 电脑紧]] as const) {
    await 画(page, { steps, 态: "interrupted", 起, compact });
    const 手机 = await 量(page);
    expect(手机.钮!, `展开钮${compact ? "（紧凑）" : ""}`).toBeGreaterThanOrEqual(44);
    expect(手机.重!, `重新回答${compact ? "（紧凑）" : ""}`).toBeGreaterThanOrEqual(44);
    expect(手机.行, `这一行不变高${compact ? "（紧凑）" : ""}`).toBe(原.行);
    expect(await page.getByRole("button", { name: "重新回答", exact: true }).evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
  }
  // 出错的「重试」（字短）宽也够 44
  await 画(page, { steps: [步(0, "list_contracts(p9)", "error")], 态: "error", 起, 原因: "这个项目还没建合同" });
  const 重试 = await page.getByRole("button", { name: "重试", exact: true }).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  expect(重试[0]).toBeGreaterThanOrEqual(44);
  expect(重试[1]).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

const 长名 = "某某超长国际贸易进出口集团股份有限公司华东区域分公司".repeat(4);
const 计划 = (id: string, 名: string, subject = "发报价") => ({ id, kind: "add_plan", customerId: `c-${id}`, customerName: 名, reason: "到期了", subject, plannedAt: "2026-11-23", method: "电话" });

type 窗 = { __batch: (p: unknown, q?: unknown) => void; __card: (p: unknown, q?: unknown) => void; __交: { id: string; subject: string }[]; __撤: string[]; __抛: string | null };
const 窗 = (page: Page) => ({
  交: () => page.evaluate(() => (window as unknown as 窗).__交.map((p) => p.id)),
  撤: () => page.evaluate(() => (window as unknown as 窗).__撤),
  抛: (id: string | null) => page.evaluate((id) => { (window as unknown as 窗).__抛 = id; }, id),
});
const 企销售 = { 成员: [{ value: "u1", label: "乙" }], 分配方式们: [{ i: 1, 名: "自动分配" }], 默认分配方式: 1, 是销售: true };
const 线索 = (id: string) => ({ id, kind: "add_lead", customerId: "", customerName: "", reason: "x", name: `某公司${id}`, contact: "周经理", phone: "13812000000", source: "展会", status: "待跟进", remark: "", 业务线: "内贸", 节点: undefined });

it("≥2 张卡合并确认：只写勾上的；没勾的仍待确认、还能再确认；撤销只撤已写入的", async () => {
  const { page, errors } = await open();
  const w = 窗(page);
  await page.evaluate((ps) => (window as unknown as 窗).__batch(ps), [计划("a", "华东展具"), 计划("b", "北岸游乐"), 计划("c", "Lumen Arcade")]);
  await page.locator(".pbat").waitFor();
  expect(await page.locator(".pbat-h-t").innerText()).toBe("待确认 3 项");
  expect(await page.locator(".pbat-li").count()).toBe(3);
  // 卡片都在，但收着（字段要展开才看见），也没有每张自己的确认按钮
  expect(await page.locator(".pbat .prop").count()).toBe(3);
  expect(await page.locator(".pbat .prop").first().isVisible()).toBe(false);
  expect(await page.locator(".pbat .prop .prop-ok").count()).toBe(0);
  await page.locator(".pbat-li").nth(1).locator(".ant-checkbox-input").uncheck();
  const 确认 = page.locator(".pbat > .prop-foot .prop-ok");
  expect(await 确认.innerText()).toContain("确认选中 2 项");
  // 展开第一张就地改「谈什么」，⌘↵ 等于点确认
  await page.locator(".pbat-edit").first().click();
  const 谈 = page.locator(".pbat-card").first().locator(".prop-f").filter({ hasText: "谈什么" }).locator("input");
  await 谈.fill("发新版报价");
  await 谈.press("Control+Enter");
  await expect.poll(() => page.locator(".pbat-done-h .prop-seal").count()).toBe(1);
  expect(await w.交()).toEqual(["a", "c"]);
  expect(await page.evaluate(() => (window as unknown as 窗).__交[0].subject)).toBe("发新版报价");
  // 没勾的那张没被忽略：清单收成「已写入 2 项 · 还有 1 项待确认」，它照样能勾
  expect(await page.locator(".pbat-done-h").innerText()).toMatch(/已写入 2 项[\s\S]*还有 1 项待确认/);
  expect(await page.locator(".pbat").evaluate((e) => e.classList.contains("pbat-done"))).toBe(false);
  const 剩 = page.locator(".pbat-li:visible");
  expect(await 剩.count()).toBe(1);
  expect(await 剩.locator(".pbat-n").innerText()).toContain("北岸游乐");
  expect(await 确认.isDisabled()).toBe(true); // 一项都没勾
  // 撤销只撤已写入的那两张，没写过的那张不碰
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(() => w.撤()).toEqual(["c", "a"]); // T-1463：后写的先撤
  await expect.poll(() => page.locator(".pbat-h-t").innerText()).toBe("待确认 3 项");
  // 再勾上它，单独确认
  await page.locator(".pbat-li").nth(0).locator(".ant-checkbox-input").uncheck();
  await page.locator(".pbat-li").nth(2).locator(".ant-checkbox-input").uncheck();
  await page.locator(".pbat-li").nth(1).locator(".ant-checkbox-input").check();
  await 确认.click();
  await expect.poll(() => w.交()).toEqual(["a", "c", "b"]);
  expect(await page.locator(".pbat-done-h").innerText()).toMatch(/已写入 1 项[\s\S]*还有 2 项待确认/);
  // 只有「全部忽略」才算忽略
  await page.getByRole("button", { name: /全部忽略/ }).click();
  await expect.poll(() => page.locator(".pbat").evaluate((e) => e.classList.contains("pbat-done"))).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

it("提交抛错（断网）：清单不锁死，后面的卡照写；只展开失败的那张、卡上写原因，能再试", async () => {
  const { page, errors } = await open();
  const w = 窗(page);
  await page.evaluate((ps) => (window as unknown as 窗).__batch(ps), [计划("a", "甲"), 计划("b", "乙"), 计划("c", "丙")]);
  await page.locator(".pbat").waitFor();
  await w.抛("b");
  const 确认 = page.locator(".pbat > .prop-foot .prop-ok");
  await 确认.click();
  await expect.poll(() => w.交()).toEqual(["a", "c"]);
  // 「写入中」复位，失败的那张展开、写着原因，别的不展开
  await expect.poll(() => 确认.innerText()).toContain("确认选中 1 项");
  expect(await 确认.isEnabled()).toBe(true);
  expect(await page.locator(".pbat-card:visible").count()).toBe(1);
  expect(await page.locator(".pbat-card:visible .prop-err").innerText()).toContain("没写进去：断网");
  // g.notice：没写进去的几项就地说在清单头下面，不弹顶部提示
  expect(await page.locator(".pbat > [role=alert]").innerText()).toBe("有 1 项没确认写成，原因写在卡上");
  expect(await page.locator(".ant-message-notice").count()).toBe(0);
  await w.抛(null);
  await 确认.click();
  await expect.poll(() => w.交()).toEqual(["a", "c", "b"]);
  await expect.poll(() => page.locator(".pbat").evaluate((e) => e.classList.contains("pbat-done"))).toBe(true);
  // 撤销抛错：也不锁死
  await w.抛("a");
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(() => w.撤()).toEqual(["c", "b"]); // T-1463：后写的先撤
  expect(await page.getByRole("button", { name: /撤销/ }).first().isEnabled()).toBe(true);
  // 撤成的不弹「已撤销」顶部提示；没撤成的那张回执摊开，原因写在它那一行上
  await expect.poll(() => page.locator(".prop-done [role=alert]").innerText()).toContain("没撤销成功");
  expect(await page.locator(".ant-message-notice").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("单张卡提交抛错：回到可重试、卡上写原因", async () => {
  const { page } = await open();
  const w = 窗(page);
  await page.evaluate((p) => (window as unknown as 窗).__card(p), 计划("a", "甲"));
  await page.locator(".prop-ok").waitFor();
  await w.抛("a");
  await page.locator(".prop-ok").click();
  await expect.poll(() => page.locator(".prop-err").innerText()).toContain("没写进去：断网");
  expect((await page.locator(".prop-ok").innerText()).trim()).toBe("确认");
  expect(await page.locator(".prop-ok").isEnabled()).toBe(true);
  await w.抛(null);
  await page.locator(".prop-ok").click();
  await page.locator(".prop-done").waitFor();
  expect(await w.交()).toEqual(["a"]);
  await page.close();
});

const 没回应话 = "没收到回应，可能已经写进去了；再点一次不会重复记";
const 带号卡: [string, Record<string, unknown>][] = [
  ["记客户沟通", { kind: "add_followup", customerId: "c1", customerName: "甲", type: "PHONE", content: "聊了报价" }],
  ["记项目沟通", { kind: "project_followup", customerId: "", customerName: "", targetId: "pj1", targetName: "某项目", type: "PHONE", content: "客户确认了交期和数量，约好周内回复报价细节", 下一步: "周内回复报价细节", 下一步时间: "", 要时间: false }],
  ["记回款", { kind: "payment_add", targetId: "pj1", targetName: "某项目", customerId: "c1", customerName: "甲", paidAt: 北京日(起), currency: "USD", amount: 1000 }],
  ["建客户", { ...线索("x") }],
];
const 抛成 = (page: Page, 话: string) => page.evaluate((话) => { (window as unknown as { __抛话: string }).__抛话 = 话; }, 话);

for (const [名, 卡] of 带号卡) it(`带卡号的${名}卡断网：说可能已经写进去了，再点显示已写入（T-1445）`, async () => {
  const { page } = await open();
  const w = 窗(page);
  await page.evaluate((p) => (window as unknown as 窗).__card(p), { ...卡, id: "a", reason: "x", 卡号: "k-a" });
  await page.locator(".prop-ok").waitFor();
  await w.抛("a");
  await 抛成(page, "Failed to fetch");
  await page.locator(".prop-ok").click();
  await expect.poll(() => page.locator(".prop-err", { hasText: "没收到回应" }).allInnerTexts()).toEqual([没回应话]);
  expect(await page.locator(".prop-err", { hasText: "没写进去" }).count()).toBe(0);
  await w.抛(null);
  await page.locator(".prop-ok").click();
  await page.locator(".prop-done").waitFor();
  expect(await w.交()).toEqual(["a"]);
  await page.close();
});

for (const 话 of ["An unexpected response was received from the server.", "Connection closed."]) it(`带卡号的建客户卡回包是「${话}」：说可能已经写进去了，再点显示已写入（T-1449）`, async () => {
  const { page } = await open();
  const w = 窗(page);
  await page.evaluate((p) => (window as unknown as 窗).__card(p), { ...线索("x"), id: "a", reason: "x", 卡号: "k-a" });
  await page.locator(".prop-ok").waitFor();
  await w.抛("a");
  await 抛成(page, 话);
  await page.locator(".prop-ok").click();
  await expect.poll(() => page.locator(".prop-err", { hasText: "没收到回应" }).allInnerTexts()).toEqual([没回应话]);
  await w.抛(null);
  await page.locator(".prop-ok").click();
  await page.locator(".prop-done").waitFor();
  expect(await w.交()).toEqual(["a"]);
  await page.close();
});

it("带卡号的建客户卡碰上旧版本动作：不说可能已经写进去了（T-1449）", async () => {
  const { page } = await open();
  const w = 窗(page);
  await page.evaluate((p) => (window as unknown as 窗).__card(p), { ...线索("x"), id: "a", reason: "x", 卡号: "k-a" });
  await page.locator(".prop-ok").waitFor();
  await w.抛("a");
  await 抛成(page, 'Server Action "abc" was not found on the server.');
  await page.locator(".prop-ok").click();
  await expect.poll(() => page.locator(".prop-err").innerText()).toContain("没写进去：页面已更新");
  expect(await page.locator(".prop-err", { hasText: "可能已经写进去" }).count()).toBe(0);
  await page.close();
});

it("服务器拒了照旧「没写进去：原因」；没带卡号的卡断网也照旧（T-1445）", async () => {
  for (const [话, 卡号, 要] of [["没有权限", "k-a", "没写进去：没有权限"], ["Failed to fetch", undefined, "没写进去：网络断了"]] as const) {
    const { page } = await open();
    const w = 窗(page);
    await page.evaluate((p) => (window as unknown as 窗).__card(p), { ...带号卡[0][1], id: "a", reason: "x", 卡号 });
    await page.locator(".prop-ok").waitFor();
    await w.抛("a");
    await 抛成(page, 话);
    await page.locator(".prop-ok").click();
    await expect.poll(() => page.locator(".prop-err").innerText()).toContain(要);
    await page.close();
  }
});

it("只有 1 张卡保持原样；自动分配不弹框，后果整句写在屏上（不靠 title），清单里也是", async () => {
  const { page } = await open(375);
  await page.evaluate((p) => (window as unknown as 窗).__card(p), 计划("a", "华东展具"));
  await page.locator(".prop-ok").waitFor();
  expect(await page.locator(".pbat").count()).toBe(0);
  expect((await page.locator(".prop-ok").innerText()).trim()).toBe("确认");
  await page.locator(".prop-ok").click();
  await page.locator(".prop-done").waitFor();
  await page.evaluate(([p, q]) => (window as unknown as 窗).__card(p, q), [线索("l1"), 企销售] as const);
  await page.locator(".prop-ok").waitFor();
  expect(await page.locator(".prop-ok").innerText()).toContain("确认，自动分出去");
  const 句 = page.locator(".prop-consequence");
  expect(await 句.innerText()).toBe("确认后自动分出去，你将看不到这个项目");
  // 整句真的露在屏上：没被省略号截掉
  expect(await 句.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await page.locator(".prop-ok").click();
  await page.locator(".prop-done").waitFor();
  expect(await page.locator(".ant-modal").count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as 窗).__交.map((p) => p.id))).toEqual(["l1"]);
  // 合并清单：选中项含自动分配，⌘↵ 之前底部已经写着那句
  await page.evaluate(([ps, q]) => (window as unknown as 窗).__batch(ps, q), [[线索("l2"), 计划("x", "甲")], 企销售] as const);
  await page.locator(".pbat").waitFor();
  const 清单句 = page.locator(".pbat > .prop-foot .prop-consequence");
  await expect.poll(() => 清单句.innerText()).toBe("其中 1 项会自动分出去，你将看不到这个项目");
  expect(await 清单句.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await page.locator(".pbat-li").nth(0).locator(".ant-checkbox-input").uncheck();
  expect(await 清单句.count()).toBe(0);
  await page.close();
});

it("1024 / 1280 / 1366 / 1440 / 375 宽：超长工具结果、超长客户名不横向撑出，一行省略", async () => {
  for (const w of [1024, 1280, 1366, 1440, 375]) {
    const { page } = await open(w);
    const 长结果 = `在客户里，找 名称 是 ${长名}，取 20 条`;
    await 画(page, { steps: [步(0, `query_records(${长名})`, "done", 长结果), 步(1, "get_customer(c)", "running")], 态: "running", 起 });
    const 状态 = await page.evaluate(() => {
      const a = document.querySelector(".ais")!;
      const 行 = [...document.querySelectorAll(".ais-line, .ais-tt")] as HTMLElement[];
      return { 页: document.documentElement.scrollWidth <= window.innerWidth, 框: a.scrollWidth <= a.clientWidth + 1, 一行: 行.every((e) => e.getBoundingClientRect().height < 26) };
    });
    expect(状态, `${w} 宽状态条`).toEqual({ 页: true, 框: true, 一行: true });
    await page.evaluate((ps) => (window as unknown as { __batch: (p: unknown) => void }).__batch(ps), [计划("a", 长名, 长名), 计划("b", 长名, 长名)]);
    await page.locator(".pbat").waitFor();
    const 清单 = await page.evaluate(() => {
      const a = document.querySelector(".pbat")!;
      const 行 = [...document.querySelectorAll(".pbat-n")] as HTMLElement[];
      return { 页: document.documentElement.scrollWidth <= window.innerWidth, 框: a.scrollWidth <= a.clientWidth + 1, 一行: 行.every((e) => e.getBoundingClientRect().height < 26), 有悬停: 行.every((e) => !!e.title) };
    });
    expect(清单, `${w} 宽合并清单`).toEqual({ 页: true, 框: true, 一行: true, 有悬停: true });
    await page.close();
  }
});
