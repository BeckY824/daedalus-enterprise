/**
 * 补画像回执的收起时机（ProfileSuggestHost）：
 *   - 确认后带「撤销 / 逐项退回」的回执不自动收，12 秒后仍在，点右上「关闭」才收
 *   - 别的情形照旧自动收起：忽略后的回执 6 秒收
 *   - 逐项退遇「改过」：提示带项名，出现在整卡下方的 alert 里
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "d2-host", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>window.__路径||'/p';export const useSearchParams=()=>new URLSearchParams(window.__查询||'');");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>({ok:true,项目们:[],能建项目:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-profile-actions$|project-followup-actions$|projects\/actions$/, "export const 忽略画像建议Action=async()=>({ok:true});export const 取恢复回执Action=async(id)=>{(window.__取们=window.__取们||[]).push(id);return window.__恢复||[]};export const 读项目客户上一条=async()=>({ok:true,复制:false});export const 补填项目底价=async()=>({ok:true});");
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async p=>window.__回;export const undoProposal=async(u,项们)=>{(window.__撤们=window.__撤们||[]).push(项们??null);return window.__撤回(项们)};export const 记AI有用=async()=>({ok:true});");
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
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Select} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Host from '@/components/ProfileSuggestHost';
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><Host/><Select id='sel' style={{position:'fixed',left:10,top:10,width:120}} options={[{value:'a',label:'甲'}]}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 条 = (键: string, 名: string, 值: string) => ({ 键, 名, 多选: false, 值: [值], 现值: [], 覆盖: false, 勾: true, 来源: "客户说的", 选项: [值] });
const 卡 = { id: "d2", kind: "project_profile", customerId: "c1", customerName: "客", reason: "按你刚记的这条沟通补画像", targetId: "p1", targetName: "项目", projectId: "p1", followUpId: "f1", 条们: [条("budgetLevel", "预算能力", "预算充足"), 条("priceSense", "价格感知", "价格认可")] };
const 回执项 = [{ 键: "budgetLevel", 名: "预算能力", 旧文: "—", 新文: "预算充足" }, { 键: "priceSense", 名: "价格感知", 旧文: "—", 新文: "价格认可" }];

async function 开(撤回 = "return {ok:true,退了:项们,没退:[],全退:false}", 宽 = 1280, 前置 = "") {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("**/api/profile-suggest", r => { const fid = JSON.parse(r.request().postData() ?? "{}").followUpId ?? "f1"; return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 卡: { ...卡, id: fid === "f1" ? "d2" : "d3", followUpId: fid } }) }); });
  await page.goto("http://d2.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(([项, 撤]) => {
    Reflect.set(window, "__回", { ok: true, message: "已补", 撤销: { kind: "project_profile", customerId: "c1", projectId: "p1", 号: "x" }, 画像项: 项, 项目: "p1" });
    Reflect.set(window, "__撤回", new Function("项们", 撤 as string));
  }, [回执项, 撤回] as const);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((前) => new Promise<void>((ok) => setTimeout(ok, 300)).then(() => { if (前) new Function(前)(); }).then(() => window.dispatchEvent(new CustomEvent("ent-profile-suggest", { detail: { projectId: "p1", followUpId: "f1" } }))), 前置);
  await page.locator(".prop-ok").waitFor();
  await page.clock.install();
  return page;
}

it("确认后的补画像回执 12 秒后仍在，逐项退回 / 撤销还能点，点「关闭」才收", async () => {
  const page = await 开();
  try {
    await page.locator(".prop-ok").click();
    await page.locator("[data-testid=prop-done-items]").waitFor();
    await page.clock.runFor(30_000);
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
    expect(await page.locator("[data-testid=prop-done-item-budgetLevel] button", { hasText: "退回" }).count()).toBe(1);
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    await page.clock.runFor(30_000);
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
    // 有回执时只留回执自己的 ×，头部不再摆第二个
    expect(await page.locator(".profile-suggest-close").count()).toBe(0);
    await page.locator(".profile-suggest-one-close").click();
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("别的情形照旧自动收起：忽略后的回执 6 秒收", async () => {
  const page = await 开();
  try {
    await page.locator(".prop-no").click();
    await page.clock.runFor(5_000);
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
    await page.clock.runFor(2_000);
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("逐项退遇「改过」：提示带项名", async () => {
  const page = await 开("return {ok:false,error:'价格感知：这一项写入后又改过，不能退。现在是「闻价止步」。要改请在项目画像里直接改这一项',原因:'改过'}");
  try {
    await page.locator(".prop-ok").click();
    await page.locator("[data-testid=prop-done-items]").waitFor();
    await page.locator("[data-testid=prop-done-item-priceSense] button").click();
    await page.locator("[role=alert]", { hasText: "价格感知：这一项写入后又改过，不能退" }).waitFor();
  } finally { await page.close(); }
});

const 再来一张 = (page: import("playwright").Page) => page.evaluate(() => window.dispatchEvent(new CustomEvent("ent-profile-suggest", { detail: { projectId: "p1", followUpId: "f2" } })));

it("回执和待确认卡共存：点回执的单张 × 只收回执，待确认卡还在", async () => {
  const page = await 开();
  try {
    await 再来一张(page);
    await page.locator(".prop-ok").nth(1).waitFor();
    await page.locator(".prop-ok").first().click();
    await page.locator("[data-testid=prop-done-items]").waitFor();
    await page.locator("button[aria-label=收起这条回执]").click();
    expect(await page.locator("[data-testid=prop-done-items]").count()).toBe(0);
    expect(await page.locator(".prop-ok").count()).toBe(1);
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
  } finally { await page.close(); }
});

const 加输入框 = "const t=document.createElement('textarea');t.id='ta';document.body.appendChild(t);t.focus();t.value='写到一半的跟进';";
const 加弹窗 = "const w=document.createElement('div');w.className='ant-modal-wrap';const d=document.createElement('div');d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.style.cssText='width:100px;height:50px';d.textContent='弹窗';w.appendChild(d);document.body.appendChild(w);";

it("焦点在输入框里卡弹出：焦点不动、字不丢；卡收起后焦点仍在输入框", async () => {
  const page = await 开(undefined, 1280, 加输入框);
  try {
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("ta");
    expect(await page.locator("#ta").inputValue()).toBe("写到一半的跟进");
    await page.locator(".profile-suggest-close").click();
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
    expect(await page.locator("#ta").inputValue()).toBe("写到一半的跟进");
  } finally { await page.close(); }
});

it("弹窗开着时卡弹出：焦点不移进卡", async () => {
  const page = await 开(undefined, 1280, 加弹窗);
  try {
    expect(await page.evaluate(() => document.activeElement?.closest("[data-testid=profile-suggest-host]") != null)).toBe(false);
  } finally { await page.close(); }
});

it("焦点在普通按钮上卡弹出：焦点移进卡；卡收起（×）后还回原按钮；原按钮已不在页面上就不还", async () => {
  const 加按钮 = "const b=document.createElement('button');b.id='ob';b.textContent='原';document.body.appendChild(b);b.focus();";
  const page = await 开(undefined, 1280, 加按钮);
  try {
    expect(await page.evaluate(() => document.activeElement?.closest("[data-testid=profile-suggest-host]") != null)).toBe(true);
    await page.locator(".profile-suggest-close").click();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("ob");
  } finally { await page.close(); }
  const p2 = await 开(undefined, 1280, 加按钮);
  try {
    await p2.evaluate(() => document.getElementById("ob")?.remove());
    await p2.locator(".profile-suggest-close").click();
    expect(await p2.evaluate(() => document.activeElement === document.body)).toBe(true);
  } finally { await p2.close(); }
});

it("焦点在浮层内按 Esc 收起整个浮层", async () => {
  const page = await 开();
  try {
    await page.locator(".prop-ok").focus();
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("390 宽下头部 × 和单张 × 点击区都不小于 44×44", async () => {
  const page = await 开("return {ok:true,退了:项们,没退:[],全退:false}", 390);
  try {
    const h = await page.locator(".profile-suggest-close").boundingBox();
    expect(h!.width).toBeGreaterThanOrEqual(43.9);
    expect(h!.height).toBeGreaterThanOrEqual(43.9);
    await page.locator(".prop-ok").click();
    await page.locator("[data-testid=prop-done-items]").waitFor();
    const b = await page.locator(".profile-suggest-one-close").boundingBox();
    expect(b!.width).toBeGreaterThanOrEqual(43.9);
    expect(b!.height).toBeGreaterThanOrEqual(43.9);
    // 逐项「退回」点击区也不小于 44×44；回执外层和顶部那条是实底（不透出下面的按钮）
    for (const x of await page.locator(".prop-done-item-b").all()) { const bb = (await x.boundingBox())!; expect(bb.width).toBeGreaterThanOrEqual(43.9); expect(bb.height).toBeGreaterThanOrEqual(44); }
    // 外层跟全站浮层同一份底（--pop-bg，白 97%：再透底下的字会叠上来）；顶部那条仍是纯实底
    const 底色 = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await 底色(".profile-suggest-float")).toBe("rgba(255, 255, 255, 0.97)");
    expect(await 底色(".profile-suggest-one-bar")).toMatch(/^rgb\(/);
  } finally { await page.close(); }
});

const 恢复一条 = { 审计号: "a1", at: new Date().toISOString(), 号: "11111111-1111-1111-1111-111111111111", 卡, 画像项: 回执项, 项态: { priceSense: "已退" } };

async function 开恢复(恢复: unknown[], 关掉: string[] = []) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://d2.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(([r, k]) => { Reflect.set(window, "__路径", "/projects/p1"); Reflect.set(window, "__恢复", r); localStorage.setItem("ent-profile-receipt-dismissed", JSON.stringify(k)); Reflect.set(window, "__撤回", (项们: string[]) => ({ ok: true, 退了: 项们, 没退: [], 全退: false })); }, [恢复, 关掉] as const);
  await page.addScriptTag({ content: bundle });
  return page;
}

it("直接填的回执 × 掉过（记的是撤回号）：刷新后不再恢复", async () => {
  const page = await 开恢复([恢复一条], [恢复一条.号]);
  try {
    await page.waitForFunction(() => !!Reflect.get(window, "__取们"));
    await page.waitForTimeout(300);
    expect(await page.getByTestId("profile-suggest-host").count()).toBe(0);
  } finally { await page.close(); }
});

it("刷新后恢复：项目页加载就摆回执，逐项「旧 → 新」、已退项置灰、其余项能退、有撤销和查看", async () => {
  const page = await 开恢复([恢复一条]);
  try {
    await page.locator("[data-testid=prop-done-items]").waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__取们"))).toEqual(["p1"]);
    expect((await page.locator("[data-testid=prop-done-item-budgetLevel]").innerText())).toContain("预算能力：— → 预算充足");
    expect(await page.locator("[data-testid=prop-done-item-budgetLevel] button", { hasText: "退回" }).count()).toBe(1);
    expect(await page.locator("[data-testid=prop-done-item-priceSense] .prop-done-item-s", { hasText: "已退回" }).count()).toBe(1);
    expect(await page.locator(".prop-done-acts button", { hasText: "撤销" }).count()).toBe(1);
    expect(await page.locator(".prop-done-acts a", { hasText: "查看" }).count()).toBe(1);
    // 恢复回执时头部 × 个数为 0（只留回执自己的 ×）
    expect(await page.locator(".profile-suggest-close").count()).toBe(0);
    // 单张 × 关掉：当场收、记进 localStorage
    await page.locator("button[aria-label=收起这条回执]").click();
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("ent-profile-receipt-dismissed"))).toContain("a1");
  } finally { await page.close(); }
});

it("入口① 刷新后恢复的回执：项目已转走 → 写「项目已转给 谁」+ 下一步（找现在的负责人 / 走转让「项目转让」），不出退回和撤销按钮", async () => {
  const 指 = { 状态: "项目已转给 李四，这里不能再退回", 下一步: "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」" };
  const page = await 开恢复([{ ...恢复一条, 项目指引: 指 }]);
  try {
    await page.locator("[data-testid=prop-done-items]").waitFor();
    expect(await page.locator("[data-testid=prop-done-pool]").innerText()).toBe(指.状态);
    expect(await page.locator("[data-testid=prof-undo-hint-project]").innerText()).toBe(指.下一步);
    expect(await page.locator("[data-testid=prof-undo-hint-project] a").first().getAttribute("href")).toBe("/customers/c1?project=p1");
    expect(await page.locator("[data-testid=prop-done-item-budgetLevel] button").count()).toBe(0);
    expect(await page.locator(".prop-done-acts button", { hasText: "撤销" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("刷新后恢复的回执（AI 卡）：待裁定半句链到异议页、不带 ?o=", async () => {
  const 下一步 = "请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；你已提异议，等裁定：到「转让与合并异议」页看进度";
  const page = await 开恢复([{ ...恢复一条, 项态: {}, 项目指引: { 状态: "项目已转给 李四，这里不能再退回", 下一步, 待裁定: true } }]);
  try {
    const 行 = page.locator("[data-testid=prof-undo-hint-project]");
    await 行.waitFor();
    expect(await 行.innerText()).toBe(下一步);
    const 链 = 行.locator("[data-testid=prof-undo-objection-link]");
    expect(await 链.getAttribute("href")).toBe("/objections");
    expect(await 链.getAttribute("href")).not.toContain("?o=");
  } finally { await page.close(); }
});

it("× 关过的回执（localStorage 里有审计号）刷新后不再恢复；非项目页不取", async () => {
  const 关过 = await 开恢复([恢复一条], ["a1"]);
  try {
    await 关过.evaluate(() => new Promise<void>((ok) => setTimeout(ok, 500)));
    expect(await 关过.evaluate(() => Reflect.get(window, "__取们"))).toEqual(["p1"]);
    expect(await 关过.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await 关过.close(); }
});

it("企业版项目详情在 /customers/<客户id>?project=<项目id>：按项目 id 恢复回执；没有 project 参数的客户页不取", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://d2.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(([r]) => { Reflect.set(window, "__路径", "/customers/c9"); Reflect.set(window, "__查询", "project=p7"); Reflect.set(window, "__恢复", r); localStorage.setItem("ent-profile-receipt-dismissed", "[]"); Reflect.set(window, "__撤回", (项们: string[]) => ({ ok: true, 退了: 项们, 没退: [], 全退: false })); }, [[恢复一条]] as const);
  await page.addScriptTag({ content: bundle });
  try {
    await page.locator("[data-testid=prop-done-items]").waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__取们"))).toEqual(["p7"]);
  } finally { await page.close(); }
  const 无 = await browser.newPage(); 无.setDefaultTimeout(5000);
  await 无.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await 无.goto("http://d2.test");
  await 无.evaluate(() => { Reflect.set(window, "__路径", "/customers/c9"); Reflect.set(window, "__查询", ""); Reflect.set(window, "__恢复", []); });
  await 无.addScriptTag({ content: bundle });
  try {
    await 无.evaluate(() => new Promise<void>((ok) => setTimeout(ok, 300)));
    expect(await 无.evaluate(() => Reflect.get(window, "__取们"))).toBeUndefined();
  } finally { await 无.close(); }
});

it("点回执 × 后卸载干净：页面里不残留「已写入」文字节点", async () => {
  const page = await 开();
  try {
    await page.locator(".prop-ok").click();
    await page.locator("[data-testid=prop-done-items]").waitFor();
    expect(await page.evaluate(() => document.body.textContent?.includes("已写入"))).toBe(true);
    await page.locator("button[aria-label=收起这条回执]").click();
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
    expect(await page.evaluate(() => document.body.textContent ?? "")).not.toContain("已写入");
    expect(await page.evaluate(() => document.querySelectorAll(".prop-seal, .prop-done").length)).toBe(0);
    await page.clock.runFor(5_000);
    expect(await page.evaluate(() => document.body.textContent ?? "")).not.toContain("已写入");
  } finally { await page.close(); }
});

it("焦点在卡外按 Esc 收卡；有弹窗开着时 Esc 让给弹窗、不收卡", async () => {
  const page = await 开();
  try {
    await page.evaluate(() => { const m = document.createElement("div"); m.className = "ant-modal-wrap"; m.id = "fake-modal"; document.body.appendChild(m); });
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
    await page.evaluate(() => document.getElementById("fake-modal")?.remove());
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("页面里挂着 display:none / hidden 的 aria-modal 弹窗（如背调卡的「开始背调」）不算弹窗开着：Esc 照收卡；弹窗显示后才让给弹窗", async () => {
  const page = await 开();
  try {
    await page.evaluate(() => {
      const w = document.createElement("div"); w.id = "hid-wrap"; w.style.display = "none";
      const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.textContent = "开始背调";
      w.appendChild(d); document.body.appendChild(w);
      const h = document.createElement("div"); h.hidden = true; h.setAttribute("role", "dialog"); h.setAttribute("aria-modal", "true"); document.body.appendChild(h);
    });
    await page.evaluate(() => { (document.getElementById("hid-wrap") as HTMLElement).style.display = "block"; });
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
    await page.evaluate(() => { (document.getElementById("hid-wrap") as HTMLElement).style.display = "none"; });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("开「记沟通」发 ent-profile-suggest-hide 事件先收卡（不按按钮文字匹配）", async () => {
  const page = await 开();
  try {
    await page.evaluate(() => { const b = document.createElement("button"); b.textContent = "新建沟通"; b.id = "nc"; b.style.cssText = "position:fixed;left:10px;top:60px"; document.body.appendChild(b); });
    await page.locator("#nc").click();
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event("ent-profile-suggest-hide")));
    await page.locator("[data-testid=profile-suggest-host]").waitFor({ state: "detached" });
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("antd 下拉开着时 Esc 让给下拉、不收卡", async () => {
  const page = await 开();
  try {
    await page.locator("#sel").click({ force: true });
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").waitFor();
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(1);
  } finally { await page.close(); }
});

it("恢复来的回执：Esc / 开记沟通收卡不写「× 关掉」记号，刷新（重挂）仍恢复；回执上的 × 才写", async () => {
  const page = await 开恢复([恢复一条]);
  try {
    await page.locator("[data-testid=prop-done-items]").waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event("ent-profile-suggest-hide")));
    await page.locator("[data-testid=profile-suggest-host]").waitFor({ state: "detached" });
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("ent-profile-receipt-dismissed"))).not.toContain("a1");
    await page.evaluate(() => { document.getElementById("root")!.innerHTML = ""; });
    await page.addScriptTag({ content: bundle });
    await page.locator("[data-testid=prop-done-items]").waitFor();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await page.locator("[data-testid=profile-suggest-host]").waitFor({ state: "detached" });
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("ent-profile-receipt-dismissed"))).not.toContain("a1");
  } finally { await page.close(); }
});

it("站内跳到项目页：不把回执再拉回来（只在刷新 / 直接打开那一页恢复）", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("**/api/profile-suggest", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 卡: { ...卡, id: "d9", followUpId: "f9" } }) }));
  await page.goto("http://d2.test");
  await page.evaluate(() => { Reflect.set(window, "__路径", "/customers/c1"); Reflect.set(window, "__查询", ""); Reflect.set(window, "__恢复", []); });
  await page.addScriptTag({ content: bundle });
  try {
    await page.evaluate(() => new Promise<void>((ok) => setTimeout(ok, 300)));
    expect(await page.evaluate(() => Reflect.get(window, "__取们"))).toBeUndefined();
    // 真的跳转：路径 / 查询改成项目页，再让 Host 重渲染（来一张新卡）
    await page.evaluate(() => { Reflect.set(window, "__查询", "project=p1"); window.dispatchEvent(new CustomEvent("ent-profile-suggest", { detail: { projectId: "p1", followUpId: "f9" } })); });
    await page.locator(".prop-ok").waitFor();
    await page.evaluate(() => new Promise<void>((ok) => setTimeout(ok, 300)));
    expect(await page.evaluate(() => Reflect.get(window, "__取们"))).toBeUndefined();
  } finally { await page.close(); }
});

it("390 宽：卡的底边在 AI 浮标（40 高 + 16 边）之上，确认 / 忽略点击区 ≥44", async () => {
  const page = await 开("return {ok:true,退了:项们,没退:[],全退:false}", 390);
  try {
    const r = await page.evaluate(() => {
      const f = document.querySelector(".profile-suggest-float") as HTMLElement;
      const 区 = (el: Element) => el.getBoundingClientRect().height;
      return { 底距: innerHeight - f.getBoundingClientRect().bottom, 钮: [...f.querySelectorAll(".prop-ok, .prop-no, .prop-f-pick")].map(区) };
    });
    expect(r.底距).toBeGreaterThanOrEqual(72);
    expect(r.钮.length).toBeGreaterThan(1);
    for (const h of r.钮) expect(h).toBeGreaterThanOrEqual(43.9);
  } finally { await page.close(); }
});

it("1280 宽：卡宽 300、高不超视口留白，不盖 x≤950 的中栏", async () => {
  const page = await 开("return {ok:true,退了:项们,没退:[],全退:false}", 1280);
  try {
    const r = await page.evaluate(() => { const b = (document.querySelector(".profile-suggest-float") as HTMLElement).getBoundingClientRect(); return { 左: b.left, 宽: b.width, 高: b.height }; });
    expect(r.宽).toBeLessThanOrEqual(300);
    expect(r.左).toBeGreaterThanOrEqual(960);
    expect(r.高).toBeLessThanOrEqual(900 - 160);
  } finally { await page.close(); }
});

it("390 宽：转走回执里超长英文项目名一行省略，不撑出横滚", async () => {
  const page = await 开("return {ok:true,退了:项们,没退:[],全退:false}", 390);
  try {
    const r = await page.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", `<div class="cd-zb" style="width:358px"><div class="cd-alert"><div><b>${"VeryLongEnglishProjectName".repeat(8)}</b>：已转走。下一步</div></div></div>`);
      const b = document.querySelector(".cd-alert b") as HTMLElement;
      return { 宽: b.getBoundingClientRect().width, 页宽: document.documentElement.scrollWidth, 省略: getComputedStyle(b).textOverflow };
    });
    expect(r.省略).toBe("ellipsis");
    expect(r.宽).toBeLessThanOrEqual(358);
    expect(r.页宽).toBeLessThanOrEqual(390);
  } finally { await page.close(); }
});

it("卡弹出时焦点移进卡里（不用先点一下，直接按 Esc 就能收）", async () => {
  const page = await 开();
  try {
    const 在卡里 = await page.evaluate(() => !!document.activeElement?.closest("[data-testid=profile-suggest-host]"));
    expect(在卡里).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.locator("[data-testid=profile-suggest-host]").count()).toBe(0);
  } finally { await page.close(); }
});

it("1280×900 下卡高不超过 100dvh-160（内部滚动，不整屏盖住）", async () => {
  const page = await 开();
  try {
    const b = await page.locator("[data-testid=profile-suggest-host]").boundingBox();
    expect(b!.height).toBeLessThanOrEqual(900 - 160);
  } finally { await page.close(); }
});
