/**
 * 首页 AI 卡确认后「已写入」那行取服务端回话的真实结果（F-079 尾巴）：
 *   - 回话带 结果话（已送管理员复核 / 已判无效，这条线索结束）：写入行显示它，不显示出卡时的预告
 *   - 服务端拒了：卡留着、写拒的原因、不出「已写入」，能再点
 *   - 回话没带 结果话（别的卡）：照旧显示 describeProposal
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "f079-seal", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>({ok:true,项目们:[],能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$/, "export const 记AI有用=async()=>({ok:true});export const applyProposal=async p=>window.__回;export const undoProposal=async(u,项们)=>{(window.__撤们=window.__撤们||[]).push(项们??null);return window.__撤回(项们)};");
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
    window.__render=(卡)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div className="cli-col"><ProposalCard proposal={卡}/></div>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


const 卡 = { id: "f1", kind: "project_node", customerId: "c1", customerName: "客", reason: "人说丢了", targetId: "p1", targetName: "项目甲", projectId: "p1", 目标: "终止", 原因: "预算砍了", 异常类别: "", 到: { phase: "线索", node: "潜客培育", result: "线索流失" }, 从阶段: "线索", 从节点: "潜客培育", 判无效预告: "送市场复核" };

async function 渲染(回: Record<string, unknown>, 卡面: Record<string, unknown> = 卡) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://f079.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://f079.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([c, 回]) => {
    Reflect.set(window, "__回", 回);
    (window as unknown as { __render: (a: unknown) => void }).__render(c);
  }, [卡面, 回] as const);
  return page;
}

it("预告写会送管理员复核，服务端回「已判无效，这条线索结束」：写入行显示真实结果，不再是预告", async () => {
  const page = await 渲染({ ok: true, message: "项目「项目甲」终止进程，已判无效，这条线索结束", 结果话: "项目「项目甲」终止进程，已判无效，这条线索结束" });
  try {
    expect(await page.locator(".prop-t").innerText()).toContain("会送管理员复核");
    await page.locator(".prop-ok").click();
    await page.locator("[data-testid=prop-done-t]").waitFor();
    const 行 = await page.locator("[data-testid=prop-done-t]").innerText();
    expect(行).toContain("已判无效，这条线索结束");
    expect(行).not.toContain("会送管理员复核");
  } finally { await page.close(); }
});

it("服务端拒了：不出「已写入」，卡留着、写拒的原因，能再点", async () => {
  const page = await 渲染({ ok: false, error: "项目进程已经变了，刷新后重新让 AI 出卡" });
  try {
    await page.locator(".prop-ok").click();
    const 错 = page.locator(".prop-err", { hasText: "项目进程已经变了" });
    await 错.waitFor();
    expect(await 错.innerText()).toContain("刷新后重新让 AI 出卡");
    await expect.poll(() => page.locator(".prop-ok").isEnabled()).toBe(true);
    expect(await page.locator(".prop-done").count()).toBe(0);
  } finally { await page.close(); }
});

it("回话没带结果话（别的卡）：写入行照旧是 describeProposal", async () => {
  const page = await 渲染({ ok: true, message: "已删除项目回款" }, { id: "f2", kind: "payment_delete", customerId: "c1", customerName: "客", reason: "录错了", targetId: "p1", targetName: "回款乙", projectId: "p1" });
  try {
    await page.locator(".prop-ok").click();
    await page.locator("[data-testid=prop-done-t]").waitFor();
    expect(await page.locator("[data-testid=prop-done-t]").innerText()).toContain("删除项目回款「回款乙」");
  } finally { await page.close(); }
});

// 卡的样子不影响（沟通卡确认前有必填要填），看的是撤完那一下。撤沟通时服务端把自动填的画像也退了：另一张补画像回执要听得到，不能还挂着「已填进项目」（T-1884）
it("撤销沟通连带退了自动填的画像：喊一声，带上是哪条、哪几项", async () => {
  const 连退 = [{ 号: "h1", projectId: "p1", 全退: true, 退了: ["budgetLevel"], 没退: [] }];
  const page = await 渲染({ ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: "c1", id: "fu1" } }, { id: "f3", kind: "payment_delete", customerId: "c1", customerName: "客", reason: "录错了", targetId: "p1", targetName: "回款乙", projectId: "p1" });
  try {
    await page.evaluate((连退) => {
      Reflect.set(window, "__撤回", () => ({ ok: true, 另说: "一起退回了自动填的：预算能力", 连退 }));
      window.addEventListener("ent-profile-undone", (e) => { ((window as unknown as { __听: unknown[] }).__听 ??= []).push((e as CustomEvent).detail); });
    }, 连退);
    await page.locator(".prop-ok").click();
    await page.getByRole("button", { name: "撤销" }).click();
    await page.getByText("一起退回了自动填的：预算能力").waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__听"))).toEqual(连退);
  } finally { await page.close(); }
});
