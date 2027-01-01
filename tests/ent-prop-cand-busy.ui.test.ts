/**
 * 首页 AI 确认卡 · 重名候选的「忙」状态（1216 审后改 1）：
 *   - 候选还没取回：「确认」禁用；候选取失败：放开并写一句「没查到有没有重名」
 *   - 点了另一位、正在取现值：「确认」禁用；取不到现值：写「没换，仍写原来那位」，不静默
 *   - 连点两位：以最后点的为准，先点的那位后回来也不许盖掉
 * 候选 / 现值两个服务端调用换成页面里手动放行的承诺，不连库。数据全是编造的，不涉及日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "prop-cand-busy", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  // 项目卡那几格是 dynamic 进来的：照样渲染（lazy + Suspense），不像别的用例那样空掉
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>(window.__可选??{ok:true,项目们:[],能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  // F-052：AI 项目沟通卡（ProjectProposalFields）自己取无意义沟通开关；回 null 按默认（开着）
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=(...a)=>window.__取候选(...a);export const 取换人现值=(...a)=>window.__取现值(...a);");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async p=>{window.__交=p;return window.__回??{ok:true}};export const undoProposal=async()=>({ok:true});export const 记AI有用=async()=>({ok:true});");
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
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalCard from '@/components/ProposalCard';
    const root=createRoot(document.getElementById('root'));
    window.__q={候选:[],现值:[]};
    window.__取候选=()=>new Promise((res,rej)=>window.__q.候选.push({res,rej}));
    window.__取现值=(原,新)=>new Promise((res,rej)=>window.__q.现值.push({res,rej,新}));
    window.__render=(卡)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div className="cli-col"><ProposalCard proposal={卡}/></div>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡 = { id: "p2", kind: "set_status", field: "followStatus", to: "意向较高", customerId: "c1", customerName: "星河贸易", reason: "测试", 现值: { followStatus: "初次接触" } };
const 候选们 = { 本人: "星河贸易 · NO.00001", 候选: [{ id: "c2", 文: "星河贸易 · NO.00002" }, { id: "c3", 文: "星河贸易 · NO.00003" }] };
const 放行 = (page: Page, 队: "候选" | "现值", i: number, 值: unknown) => page.evaluate(([队, i, 值]) => (window as never as { __q: Record<string, { res: (v: unknown) => void }[]> }).__q[队 as string][i as number].res(值), [队, i, 值] as const);
const 拒 = (page: Page, 队: "候选" | "现值", i: number) => page.evaluate(([队, i]) => (window as never as { __q: Record<string, { rej: (v: unknown) => void }[]> }).__q[队 as string][i as number].rej(new Error("x")), [队, i] as const);

async function open(假钟 = false) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  if (假钟) await page.clock.install();
  await page.route("http://cand.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://cand.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((卡) => (window as never as { __render: (a: unknown) => void }).__render(卡), 卡);
  await page.locator(".prop-ok").waitFor();
  return page;
}
const 确认禁用 = (page: Page) => page.locator(".prop-ok").isDisabled();

it("候选还没取回：确认禁用；取回后放开", async () => {
  const page = await open();
  try {
    expect(await 确认禁用(page)).toBe(true);
    await 放行(page, "候选", 0, 候选们);
    await page.locator("[data-testid=prop-cand]").waitFor();
    expect(await 确认禁用(page)).toBe(false);
  } finally { await page.close(); }
});

it("候选取失败：放开确认，写一句「没查到有没有重名」", async () => {
  const page = await open();
  try {
    await 拒(page, "候选", 0);
    await page.getByText("没查到有没有重名").waitFor();
    expect(await 确认禁用(page)).toBe(false);
  } finally { await page.close(); }
});

it("点了另一位、正在取现值：确认禁用；取不到现值：写明没换成、还是原来那位，确认放开", async () => {
  const page = await open();
  try {
    await 放行(page, "候选", 0, 候选们);
    await page.locator("[data-testid=prop-cand-pick]").first().click();
    await page.waitForFunction(() => (window as never as { __q: { 现值: unknown[] } }).__q.现值.length === 1);
    await expect.poll(() => 确认禁用(page)).toBe(true);
    await 放行(page, "现值", 0, null);
    await page.getByText("没换，仍写原来那位").waitFor();
    expect(await 确认禁用(page)).toBe(false);
    expect(await page.locator("[data-testid=prop-cand-now]").innerText()).toContain("NO.00001");
  } finally { await page.close(); }
});

it("连点两位：以最后点的为准，先点那位后回来也不盖掉", async () => {
  const page = await open();
  try {
    await 放行(page, "候选", 0, 候选们);
    const 钮 = page.locator("[data-testid=prop-cand-pick]");
    await 钮.nth(0).click(); // 先点 c2（在途）
    await 钮.nth(1).click(); // 再点 c3
    await page.waitForFunction(() => (window as never as { __q: { 现值: unknown[] } }).__q.现值.length === 2);
    // 最后一次（c3）先回来，前面的 c2 后回来
    await 放行(page, "现值", 1, { 值: { followStatus: "意向较高" } });
    await page.waitForFunction(() => document.querySelector("[data-testid=prop-cand-now]")?.textContent?.includes("NO.00003"));
    await 放行(page, "现值", 0, { 值: { followStatus: "已签约" } });
    await page.waitForTimeout(150);
    expect(await page.locator("[data-testid=prop-cand-now]").innerText()).toContain("NO.00003");
    expect(await 确认禁用(page)).toBe(false);
  } finally { await page.close(); }
});

it("候选 8 秒没回来：按「没查到有没有重名」放开确认；之后才回来的结果不许再改卡", async () => {
  const page = await open(true);
  try {
    expect(await 确认禁用(page)).toBe(true);
    await page.clock.fastForward(7000);
    expect(await 确认禁用(page)).toBe(true); // 还没到 8 秒
    await page.clock.fastForward(1500);
    await page.getByText("没查到有没有重名").waitFor();
    expect(await 确认禁用(page)).toBe(false);
    await 放行(page, "候选", 0, 候选们); // 迟到的结果
    await page.waitForTimeout(200);
    expect(await page.locator("[data-testid=prop-cand]").count()).toBe(0);
    expect(await page.getByText("没查到有没有重名").count()).toBe(1);
    expect(await 确认禁用(page)).toBe(false);
  } finally { await page.close(); }
});

it("取现值期间改了卡上别的格：现值回来不盖掉刚改的", async () => {
  const page = await open();
  try {
    await 放行(page, "候选", 0, 候选们);
    await page.locator("[data-testid=prop-cand-pick]").first().click();
    await page.waitForFunction(() => (window as never as { __q: { 现值: unknown[] } }).__q.现值.length === 1);
    const 选 = page.locator(".prop-body .ant-select");
    const 原文 = await 选.locator(".ant-select-content").innerText();
    await 选.click();
    const 项 = page.locator(".ant-select-item-option").filter({ hasNotText: 原文 }).last();
    const 新文 = (await 项.innerText()).trim();
    await 项.click();
    expect(新文).not.toBe(原文);
    await 放行(page, "现值", 0, { 值: { followStatus: "初次接触" } });
    await page.waitForFunction(() => document.querySelector("[data-testid=prop-cand-now]")?.textContent?.includes("NO.00002"));
    expect((await 选.locator(".ant-select-content").innerText()).trim()).toBe(新文);
  } finally { await page.close(); }
});
