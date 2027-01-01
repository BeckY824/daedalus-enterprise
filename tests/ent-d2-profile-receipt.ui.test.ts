/**
 * 补画像回执逐项退回（E-535，D2）：确认之后回执里列出写入的每一项，每项旁边「退回」；
 *   - 点某一项的「退回」：只带这一项的键去撤销；成了这一项标「已退回」、别的项还能退，整卡「撤销」还在
 *   - 服务端说这一项写入后又改过：这一项标「写入后又改过，不能退」、不再给退回按钮
 *   - 整卡「撤销」遇到又改过的项：卡留在回执里，各项标去向；所有项都有去向后整卡「撤销」收掉
 *   - 390 / 1280 两个宽度：页面不横滚、每项一行不顶出卡，放不下用已有的「…」省略
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "d2-receipt", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>({ok:true,项目们:[],能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const 记AI有用=async()=>({ok:true});export const applyProposal=async p=>window.__回;export const undoProposal=async(u,项们)=>{(window.__撤们=window.__撤们||[]).push(项们??null);return window.__撤回(项们)};");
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
    import ProfileUndoList from '@/components/ProfileUndoList';
    const root=createRoot(document.getElementById('root'));
    const 项=[{键:'budgetLevel',名:'预算能力',旧文:'—',新文:'预算充足'},{键:'priceSense',名:'价格感知',旧文:'—',新文:'价格认可'}];
    const 撤回=async(_p,_号,项们)=>window.__页撤(项们);
    window.__render=(卡,带列表)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div className="cli-col"><ProposalCard proposal={卡}/></div>
      {带列表&&[['x','p1','本条'],['y','p1','别的记录'],['x','p2','别的项目']].map(([号,pid,名])=><div key={名} data-testid={名}><ProfileUndoList 号={号} projectId={pid} 画像项={项} 项态={{}} 能撤 撤回={撤回}/></div>)}
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 条 = (键: string, 名: string, 值: string) => ({ 键, 名, 多选: false, 值: [值], 现值: [], 覆盖: false, 勾: true, 来源: "客户说的", 选项: [值] });
const 卡 = { id: "d2", kind: "project_profile", customerId: "c1", customerName: "客", reason: "按你刚记的这条沟通补画像", targetId: "p1", targetName: "项目", projectId: "p1", followUpId: "f1", 条们: [条("budgetLevel", "预算能力", "预算充足"), 条("priceSense", "价格感知", "价格认可")] };
const 长值 = "这是一个特别特别长的选项文字用来撑满一行看省略号能不能出来".repeat(2);
const 回执项 = [
  { 键: "budgetLevel", 名: "预算能力", 旧文: "—", 新文: "预算充足" },
  { 键: "priceSense", 名: "价格感知", 旧文: 长值, 新文: 长值 + "新" },
];

async function 渲染并确认(width: number, 撤回: string, 额外: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://d2.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://d2.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([c, 项, 撤, 外]) => {
    Reflect.set(window, "__回", { ok: true, message: "已补", 撤销: { kind: "project_profile", customerId: "c1", projectId: "p1", 号: "x" }, 画像项: 项, 项目: "p1", ...(外 as object) });
    Reflect.set(window, "__撤回", new Function("项们", 撤 as string));
    (window as unknown as { __render: (a: unknown) => void }).__render(c);
  }, [卡, 回执项, 撤回, 额外] as const);
  await page.locator(".prop-ok").click();
  await page.locator("[data-testid=prop-done-items]").waitFor();
  return { page, errors };
}

const 不出卡 = (page: Page) => page.evaluate(() => {
  const 卡 = document.querySelector(".prop-done")!.getBoundingClientRect();
  const 出 = [...document.querySelectorAll(".prop-done-items, .prop-done-item, .prop-done-item > *")].filter((e) => e.getBoundingClientRect().right > 卡.right + 1).map((e) => e.className);
  const 行高 = [...document.querySelectorAll(".prop-done-item")].map((e) => e.getBoundingClientRect().height);
  return { 页: document.documentElement.scrollWidth <= window.innerWidth, 出, 行高 };
});

it.each([1280, 390])("回执逐项列出、每项一个「退回」，%ipx 不横滚、不顶出卡，长项折行不省略", async (w) => {
  const { page, errors } = await 渲染并确认(w, "return {ok:true,退了:项们,没退:[],全退:false}");
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button", { hasText: "退回" }).waitFor();
    expect(await page.locator(".prop-done-item").count()).toBe(2);
    expect(await page.locator(".prop-done-item button", { hasText: "退回" }).count()).toBe(2);
    const r = await 不出卡(page);
    expect(r.页).toBe(true);
    expect(r.出).toEqual([]);
    if (w <= 767) for (const b of await page.locator(".prop-done-item-b").all()) { const x = (await b.boundingBox())!; expect(x.width).toBeGreaterThanOrEqual(44); expect(x.height).toBeGreaterThanOrEqual(44); }
    if (w <= 767) expect(await page.locator(".prop-done-acts > .cli-link").count()).toBe(4);
    if (w <= 767) for (const b of await page.locator(".prop-done-acts > .cli-link").all()) { const x = (await b.boundingBox())!; expect(x.width).toBeGreaterThanOrEqual(44); expect(x.height).toBeGreaterThanOrEqual(44); } // 撤销 / 有用 / 没用 / 查看
    const 省略 = await page.locator("[data-testid=prop-done-item-priceSense] .prop-done-item-t").evaluate((e) => ({ 省: getComputedStyle(e).textOverflow, 截: e.scrollWidth > e.clientWidth }));
    expect(省略).toEqual({ 省: "clip", 截: false }); // 备注类明细：折行，不省略
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("逐项退 1 项：只带这一项的键；这一项标已退回，另一项还能退，整卡「撤销」还在", async () => {
  const { page } = await 渲染并确认(390, "return {ok:true,退了:项们,没退:[],全退:false}");
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__撤们"))).toEqual([["budgetLevel"]]);
    expect(await page.locator("[data-testid=prop-done-item-priceSense] button", { hasText: "退回" }).count()).toBe(1);
    expect(await page.locator(".prop-done-acts button", { hasText: "撤销" }).count()).toBe(1);
    expect((await 不出卡(page)).页).toBe(true);
  } finally { await page.close(); }
});

it("这一项写入后又改过：标「不能退」、没有退回按钮；其余项不受影响", async () => {
  const { page } = await 渲染并确认(390, "return {ok:false,error:'这一项写入后又改过，不能退',原因:'改过'}");
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "写入后又改过，不能退" }).waitFor();
    expect(await page.locator("[data-testid=prop-done-item-budgetLevel] button").count()).toBe(0);
    expect(await page.locator("[data-testid=prop-done-item-priceSense] button").count()).toBe(1);
    expect((await 不出卡(page)).页).toBe(true);
    // 长状态另起一行，在项名下面，项名不被它挤窄
    const 位 = await page.evaluate(() => { const li = document.querySelector("[data-testid=prop-done-item-budgetLevel]")!; const t = li.querySelector(".prop-done-item-t")!.getBoundingClientRect(); const s = li.querySelector(".prop-done-item-s")!.getBoundingClientRect(); return { 下: s.top >= t.bottom - 1, 字: li.querySelector(".prop-done-item-t")!.scrollWidth <= li.querySelector(".prop-done-item-t")!.clientWidth }; });
    expect(位).toEqual({ 下: true, 字: true });
  } finally { await page.close(); }
});

it("撤不掉③在回执里：第一行「写入后又改过，不能退」，第二行灰字写谁几点改成了什么，「项目画像」是带 ?project= 的链接", async () => {
  const 句 = "张三 11-29 14:05 改过，现在是「预算不足」。请找改它的 张三 改回来（在项目画像里改这一项）；他改不了的，找 李四 在项目画像里直接改";
  const { page } = await 渲染并确认(390, `return {ok:false,error:'预算能力：这一项写入后又改过，不能退',原因:'改过',说明:{budgetLevel:'${句}'}}`);
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    const 行 = page.locator("[data-testid=prof-undo-hint-budgetLevel]");
    await 行.waitFor();
    expect(await 行.innerText()).toBe(句);
    expect(await 行.locator("a").getAttribute("href")).toBe("/customers/c1?project=p1");
    expect(await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "写入后又改过，不能退" }).count()).toBe(1);
    expect((await 不出卡(page)).页).toBe(true);
  } finally { await page.close(); }
});

it("撤不掉①在回执里：项目转走后点退回，错误句带「请找现在的负责人 谁；要拿回项目走转让」", async () => {
  const { page } = await 渲染并确认(390, "return {ok:false,error:'项目已转给 李四，这里不能再退回。请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」'}");
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[role=alert]", { hasText: "项目已转给 李四，这里不能再退回。请找现在的负责人 李四，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回；有争议走异议：到「转让与合并异议」页点「提异议」" }).waitFor();
  } finally { await page.close(); }
});

it("服务端说这一项已退过（原因=已退）：标已退回、收掉退回按钮，不靠文案", async () => {
  const { page } = await 渲染并确认(390, "return {ok:false,error:'这一项已经退回去过了',原因:'已退'}");
  try {
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    expect(await page.locator("[data-testid=prop-done-item-budgetLevel] button").count()).toBe(0);
    expect(await page.locator("[data-testid=prop-done-item-priceSense] button").count()).toBe(1);
  } finally { await page.close(); }
});

it("整卡撤销遇到又改过的项：卡留在回执里，退了的标已退回、没退的说明；都有去向后整卡「撤销」收掉", async () => {
  const { page } = await 渲染并确认(390, "return {ok:true,退了:['priceSense'],没退:[{键:'budgetLevel',名:'预算能力'}],全退:false}");
  try {
    await page.locator(".prop-done-acts button", { hasText: "撤销" }).click();
    await page.locator("[data-testid=prop-done-item-priceSense] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "写入后又改过，不能退" }).waitFor();
    expect(await page.locator("[role=alert]").innerText()).toContain("预算能力");
    expect(await page.locator(".prop-done-acts button", { hasText: "撤销" }).count()).toBe(0);
    expect(await page.locator(".prop-done-acts a").count()).toBe(1); // 「查看」还在
  } finally { await page.close(); }
});

it("长状态（已改回原值）在项名下方；1280 宽下短项（退回按钮、已退回）与项名同一行", async () => {
  const { page } = await 渲染并确认(1280, "return {ok:true,退了:['budgetLevel'],没退:[],全退:false}");
  try {
    const 同行 = () => page.evaluate(() => [...document.querySelectorAll(".prop-done-item")].map((li) => { const t = li.querySelector(".prop-done-item-t")!.getBoundingClientRect(); const x = li.querySelector(".prop-done-item-b, .prop-done-item-s")!.getBoundingClientRect(); return Math.abs(x.top - t.top) < t.height / 2 + 0.01 && x.height > 0; }));
    expect(await 同行()).toEqual([true, true]); // 两项都是「退回」按钮
    await page.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await page.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    expect(await 同行()).toEqual([true, true]); // 一项「已退回」、一项「退回」
    // 「已改回原值」目前只由 ProfileUndoList 渲染，这里按同一份类名摆一个，钉样式
    await page.evaluate(() => { const li = document.querySelector("[data-testid=prop-done-item-priceSense]")!; li.querySelector("button")?.remove(); const s = document.createElement("span"); s.className = "prop-done-item-s is-long"; s.textContent = "已改回原值"; li.appendChild(s); });
    const 下 = await page.evaluate(() => { const li = document.querySelector("[data-testid=prop-done-item-priceSense]")!; const t = li.querySelector(".prop-done-item-t")!.getBoundingClientRect(); const s = li.querySelector(".prop-done-item-s")!.getBoundingClientRect(); return s.top >= t.bottom - 1; });
    expect(下).toBe(true);
  } finally { await page.close(); }
});

it("撤不掉②在回执里：带了自动推进，回执那行写「找 项目负责人 谁（或系统管理员）在节点卡“更多”里退回」，退节点那句不带链接", async () => {
  const 推进 = "已自动推到 需求确认（这次写入已自动推进了节点，整次不能撤。画像项可在项目画像里逐项直接改；这次推进的节点你是项目负责人，请在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退））";
  const { page } = await 渲染并确认(390, "return {ok:true,退了:项们,没退:[],全退:false}", { 推进 });
  try {
    const 行 = page.locator("[data-testid=prop-done-push]");
    await 行.waitFor();
    expect(await 行.innerText()).toBe(推进);
    expect(await 行.locator("a").count()).toBe(1);
  } finally { await page.close(); }
});

// T-1884：项目页「AI 补画像」记录里退回，同一页右下回执跟着变
it("项目页退回：失败、别的记录 / 项目不动回执；退一项标已退回；整次撤销后回到「等你确认」，回执不再调服务端", async () => {
  const { page, errors } = await 渲染并确认(1280, "return {ok:true,退了:项们,没退:[],全退:false}");
  const 页撤 = (体: string) => page.evaluate((b) => { Reflect.set(window, "__页撤", new Function("项们", b)); }, 体);
  const 回执 = page.locator(".prop-done");
  const 本条 = page.locator("[data-testid=本条]");
  const 还能退 = () => 回执.locator(".prop-done-item button", { hasText: "退回" }).count();
  try {
    await page.evaluate((c) => (window as unknown as { __render: (a: unknown, b: boolean) => void }).__render(c, true), 卡);
    await 页撤("return {ok:false,error:'没撤成'}");
    await 本条.locator(".prof-undo-all").click();
    await 本条.locator("[role=alert]").waitFor();
    expect(await 还能退()).toBe(2);
    await 页撤("return {ok:true,退了:['budgetLevel','priceSense'],没退:[],全退:true}");
    for (const 名 of ["别的记录", "别的项目"]) {
      await page.locator(`[data-testid=${名}] .prof-undo-all`).click();
      await page.locator(`[data-testid=${名}] .prop-done-item-s`).first().waitFor();
    }
    expect(await 还能退()).toBe(2);
    await 页撤("return {ok:true,退了:项们,没退:[],全退:false}");
    await 本条.locator("[data-testid=prop-done-item-budgetLevel] button").click();
    await 回执.locator("[data-testid=prop-done-item-budgetLevel] .prop-done-item-s", { hasText: "已退回" }).waitFor();
    expect(await 还能退()).toBe(1);
    await 页撤("return {ok:true,退了:['priceSense'],没退:[],全退:true}");
    await 本条.locator(".prof-undo-all").click();
    await page.locator(".prop-ok").waitFor();
    expect(await 回执.count()).toBe(0);
    expect(await page.evaluate(() => Reflect.get(window, "__撤们") ?? null)).toBeNull();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
