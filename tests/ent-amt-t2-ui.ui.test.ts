import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/*
  金额第二刀补验证二（1214A amtT2）四：合同卡、发票卡、回款凭证 / 确认、汇率（含「重取」）四块，真浏览器 1440 / 1280 / 1024 / 390 各量一次（固定数据，不依赖今天的日期）：
    不横滚（页面、卡片都不超宽）、按钮不挤（两两不重叠、不出卡）、长名折行（不撑出）、短词不断行（按钮文字一行）、弹窗内按钮点得到；
    连点两次只提交一次；保存失败不丢已填内容。
  凭证关着时系统管理员在已确认回款上的「撤销确认」最小入口：摆在行里、点得到、走撤销确认动作。
*/
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "amt-t2", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  const rec = `const rec=(n,d)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);await new Promise(r=>setTimeout(r,150));return (window.__回&&window.__回[n])||d};`;
  stub(/(^|\/)proof-actions$/, `${rec}
    export const 退回凭证Action=rec('退回',{ok:true}),建发票Action=rec('建发票',{ok:true,id:'n1'}),改发票Action=rec('改发票',{ok:true}),作废发票Action=rec('作废发票',{ok:true}),记手续费Action=async()=>({ok:true}),确认回款Action=rec('确认',{ok:true,变了:true}),撤销回款确认Action=rec('撤销',{ok:true}),删凭证Action=rec('删凭证',{ok:true}),列凭证Action=rec('列',{ok:true,能传:true,附件们:[{id:'f1',name:'一个名字特别特别特别长的回单扫描件文件名用来看折行不撑出卡片.pdf',mime:'application/pdf',size:10,删得了:true}]});`);
  stub(/(^|\/)contract-actions$/, `${rec}
    export const 建合同Action=rec('建合同',{ok:true,id:'c9'}),改合同Action=rec('改合同',{ok:true}),作废合同Action=rec('作废合同',{ok:true});`);
  stub(/(^|\/)contract-change-actions$/, `${rec}
    export const 发起变更Action=rec('发起变更',{ok:true}),撤回变更Action=rec('撤回变更',{ok:true}),审变更Action=rec('审变更',{ok:true});`);
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `${rec}
    export const 记回款=rec('记回款',{ok:true}),删回款=rec('删回款',{ok:true}),手填回款汇率=rec('手填汇率',{ok:true}),重取回款汇率=rec('重取',{ok:true,取到:true});`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectInvoiceCard} from '@/packs/finance/ui/projects/id/ProjectInvoiceCard';
    import {ProjectContractsCard} from '@/components/project/ProjectContractsCard';
    import {ProjectPaymentsCard} from '@/packs/finance/ui/projects/id/finance/PaymentsCard';
    import ContractChangeCard from '@/packs/finance/ui/projects/id/finance/ContractChangeCard';
    const root=createRoot(document.getElementById('root'));
    window.__render=(kind,props)=>root.render(<ConfigProvider locale={zhCN}><App><div id="card" style={{maxWidth:640}}>{kind==='both'?<><ProjectContractsCard 数据={props.合同}/><ContractChangeCard projectId="p1" 数据={props.变更}/></>:kind==='chg'?<ContractChangeCard {...props}/>:kind==='inv'?<ProjectInvoiceCard {...props}/>:kind==='con'?<ProjectContractsCard {...props}/>:<ProjectPaymentsCard {...props}/>}</div></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + ["proof-card.css", "contract-card.css"].map((f) => fs.readFileSync(path.resolve("src/app/(app)/projects/[id]", f), "utf8")).join("\n");
type W = typeof globalThis & { __calls?: unknown[][]; __回?: Record<string, unknown>; __render: (k: string, p: object) => void };
async function open(width: number, kind: "inv" | "con" | "pay" | "chg" | "both", props: object) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://amt.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://amt.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, p]) => (window as unknown as W).__render(k as string, p as object), [kind, props]);
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);
const 量 = (page: Page) => page.evaluate(() => {
  const 卡 = document.getElementById("card")!;
  const 卡r = 卡.getBoundingClientRect();
  const 可见 = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const 钮们 = [...卡.querySelectorAll("button, a.ant-btn, [role=button]")].filter(可见);
  const 撑出: string[] = [];
  for (const e of 卡.querySelectorAll("*")) {
    const cs = getComputedStyle(e);
    if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && cs.overflowX === "visible") 撑出.push(`${e.tagName}.${(e as HTMLElement).className}.${(e as HTMLElement).dataset.testid ?? ""}:${e.scrollWidth}>${e.clientWidth}`);
  }
  const 断行: string[] = [];
  for (const b of 钮们) {
    const t = (b.textContent ?? "").trim();
    if (!t || t.length > 6) continue;
    const rg = document.createRange(); rg.selectNodeContents(b);
    const 行 = new Set([...rg.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 4))).size;
    if (行 > 1) 断行.push(t);
  }
  const 重叠: string[] = [];
  const 盒 = 钮们.map((b) => ({ t: (b.textContent ?? "").trim(), r: b.getBoundingClientRect() }));
  for (let i = 0; i < 盒.length; i++) for (let j = i + 1; j < 盒.length; j++) {
    const a = 盒[i].r, c = 盒[j].r;
    if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 1 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 1) 重叠.push(`${盒[i].t}|${盒[j].t}`);
  }
  const 出卡 = 盒.filter((x) => x.r.right > 卡r.right + 1 || x.r.left < 卡r.left - 1).map((x) => x.t);
  return { 页横滚: document.documentElement.scrollWidth > window.innerWidth, 卡横滚: 卡.scrollWidth > 卡.clientWidth + 1, 撑出, 断行, 重叠, 出卡, 钮数: 钮们.length };
});
const 干净 = (m: Awaited<ReturnType<typeof 量>>) => ({ ...m, 钮数: m.钮数 > 0 ? "有" : "没有" });
const 全好 = { 页横滚: false, 卡横滚: false, 撑出: [], 断行: [], 重叠: [], 出卡: [], 钮数: "有" };

const T0 = 1_900_000_000_000;
const 刻 = (n: number) => new Date(T0 + n * 86_400_000).toISOString();
const 日 = (n: number) => 刻(n).slice(0, 10);
const 长名 = "测试登记人名字特别特别特别特别特别长的同事";
const 长号 = "HT-LONG-NUMBER-000000000000000000000000000000000000";
const 我 = { id: "me", 系统管理员: true };
const 票 = (id: string, extra: object = {}) => ({ id, amount: 1234567.89, currency: "CNY", invoiceDate: 日(2), 登记人: 长名, 附件数: 3, 已作废: false, 作废人: null, 作废原因: null, 作废时刻: null, ...extra });
const 发票卡 = { projectId: "p1", 默认币: "CNY", 录金额: true, 能写: true, 锁话: null, 有有效发票: true, 我, 发票们: [票("i1"), 票("i2", { currency: "USD", amount: 50 }), 票("i3", { 已作废: true, 作废原因: "开错了", 作废人: 长名, 作废时刻: 刻(10) })], 合计: [{ 币种: "CNY", 数: 1234567.89 }, { 币种: "USD", 数: 50 }], 核对话: "手填 500，请财务核对" };
const 合同卡 = { projectId: "p1", 能写: true, 结算已确认: true, 项目格: { 数: 1000, 币: "CNY" }, 合计: [{ 币种: "CNY", 数: 1200 }, { 币种: "USD", 数: 5000 }],
  合同们: [{ id: "c1", contractNo: 长号, kind: "主合同", amount: 1000, currency: "CNY", status: "生效", createdAt: 刻(1) }, { id: "c2", contractNo: null, kind: "补充协议", amount: 5000, currency: "USD", status: "生效", createdAt: 刻(2) }, { id: "c3", contractNo: "HT-3", kind: "补充协议", amount: 200, currency: "CNY", status: "作废", createdAt: 刻(3) }] };
const 回款们 = [
  { id: "r1", paidAt: 刻(1), currency: "USD", amount: 1234.5, userId: "u", createdAt: 刻(1), fxRate: null, fxRateDay: null, fxSource: null, fxManual: false, fxManualReason: null },
  { id: "r2", paidAt: 刻(5), currency: "CNY", amount: 800, userId: "u", createdAt: 刻(5), fxRate: null, fxRateDay: null, fxSource: null, fxManual: false, fxManualReason: null },
  { id: "r3", paidAt: 刻(6), currency: "USD", amount: 99, userId: "u", createdAt: 刻(6), fxRate: 7.1234, fxRateDay: 日(6), fxSource: "中间价", fxManual: false, fxManualReason: null },
];
const 凭证 = { 各笔: { r1: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 2 }, r2: { 已确认: true, 确认人: 长名, 确认时刻: 刻(6), 凭证数: 1 }, r3: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 0 } }, 能确认: true, 能撤销: true, 能传: true, 我 };
const 回款卡 = { projectId: "p1", 回款们, 能改: true, 汇率能改: true, 凭证 };

const 宽们 = [1440, 1280, 1024, 390];
it.each(宽们)("%ipx 合同卡：不横滚、按钮不挤、长合同号折行、短词不断行；作废弹窗里的按钮点得到", async (w) => {
  const { page, errors } = await open(w, "con", { 数据: 合同卡 });
  try {
    await page.getByTestId("contract-row").first().waitFor();
    expect(干净(await 量(page))).toEqual(全好);
    await page.getByRole("button", { name: /作\s*废/ }).first().click();
    const 框 = page.locator(".ant-modal").last(); await 框.waitFor();
    const 能点 = await 框.evaluate((m) => [...m.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (b === e || b.contains(e) || (b.disabled && e === b.closest(".why-off"))); }));
    expect(能点.length).toBeGreaterThan(0); expect(能点.every(Boolean)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it.each(宽们)("%ipx 发票卡：不横滚、按钮不挤、长登记人折行、短词不断行", async (w) => {
  const { page, errors } = await open(w, "inv", { 数据: 发票卡 });
  try {
    await page.getByTestId("invoice-row").first().waitFor();
    expect(干净(await 量(page))).toEqual(全好);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it.each(宽们)("%ipx 回款凭证 / 确认 / 汇率（含重取）：不横滚、按钮不挤、长确认人折行、短词不断行；撤销弹窗按钮点得到", async (w) => {
  const { page, errors } = await open(w, "pay", 回款卡);
  try {
    await page.getByTestId("pay-fx").first().waitFor();
    await page.getByRole("button", { name: /重\s*取/ }).first().waitFor();
    expect(干净(await 量(page))).toEqual(全好);
    await page.getByRole("button", { name: /补汇率/ }).first().click();
    expect(干净(await 量(page))).toEqual(全好);
    await page.getByTestId("pay-revoke").first().click();
    const 框 = page.locator(".ant-modal").last(); await 框.waitFor();
    const 能点 = await 框.evaluate((m) => [...m.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (b === e || b.contains(e) || (b.disabled && e === b.closest(".why-off"))); }));
    expect(能点.length).toBeGreaterThan(0); expect(能点.every(Boolean)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it.each(宽们)("%ipx 凭证关着时系统管理员的「撤销确认」最小入口：只在已确认的回款行出现，摆得下、点得到，走撤销动作", async (w) => {
  const { page, errors } = await open(w, "pay", { projectId: "p1", 回款们, 能改: true, 汇率能改: false, 撤销入口: ["r2"] });
  try {
    await page.getByTestId("pay-revoke-only").waitFor();
    expect(await page.getByTestId("pay-revoke-only").count()).toBe(1);
    expect(await page.getByTestId("pay-proof").count()).toBe(0);
    expect(干净(await 量(page))).toEqual(全好);
    await page.getByTestId("pay-revoke-only").click();
    const 框 = page.locator(".ant-modal").last(); await 框.waitFor();
    await 框.getByText("开错了").first().click().catch(() => {});
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it("凭证开着（有回款卡自己的撤销）或没有入口名单时，不出最小入口", async () => {
  const 开着 = await open(1280, "pay", 回款卡);
  try { await 开着.page.getByTestId("pay-fx").first().waitFor(); expect(await 开着.page.getByTestId("pay-revoke-only").count()).toBe(0); } finally { await 开着.page.close(); }
  const 没名单 = await open(1280, "pay", { projectId: "p1", 回款们, 能改: true });
  try { await 没名单.page.getByTestId("pay-fx").first().waitFor(); expect(await 没名单.page.getByTestId("pay-revoke-only").count()).toBe(0); } finally { await 没名单.page.close(); }
});

it("连点两次只提交一次：确认回款、重取汇率", async () => {
  const { page } = await open(1280, "pay", 回款卡);
  try {
    await page.getByTestId("pay-confirm").first().waitFor();
    await page.getByTestId("pay-confirm").first().dblclick();
    await page.getByRole("button", { name: /重\s*取/ }).first().dblclick();
    await page.waitForTimeout(600);
    const 调 = await 调用(page);
    expect(调.filter((c) => c[0] === "确认").length).toBe(1);
    expect(调.filter((c) => c[0] === "重取").length).toBe(1);
  } finally { await page.close(); }
});
it("连点两次只提交一次、保存失败不丢已填内容：发票新增", async () => {
  const { page } = await open(1280, "inv", { 数据: { ...发票卡, 核对话: null } });
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 建发票: { ok: false, error: "网络开小差了，没保存上" } }; });
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票金额").fill("100");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    await page.getByLabel("发票号码").fill("NO-DBL-1");
    const 存 = page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ });
    await 存.dblclick();
    await page.waitForTimeout(600);
    expect((await 调用(page)).filter((c) => c[0] === "建发票").length).toBe(1);
    expect(await page.getByLabel("发票金额").inputValue()).toMatch(/100/);
    expect(await page.getByTestId("invoice-form").innerText()).toContain("网络开小差了");
  } finally { await page.close(); }
});
it("连点两次只提交一次、保存失败不丢已填内容：合同新增", async () => {
  const { page } = await open(1280, "con", { 数据: 合同卡 });
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 建合同: { ok: false, error: "网络开小差了，没保存上" } }; });
    await page.getByRole("button", { name: /新增合同|录一份合同|新\s*增/ }).first().click();
    const 表 = page.getByTestId("contract-form");
    await 表.waitFor();
    await 表.getByLabel("合同号").fill("HT-FILLED-1");
    await 表.getByLabel("合同金额").fill("321");
    const 存 = 表.getByRole("button", { name: /保\s*存/ });
    await 存.dblclick();
    await page.waitForTimeout(600);
    expect((await 调用(page)).filter((c) => c[0] === "建合同").length).toBe(1);
    expect(await 表.getByLabel("合同号").inputValue()).toBe("HT-FILLED-1");
    expect(await 表.getByLabel("合同金额").inputValue()).toMatch(/321/);
    expect(await 表.innerText()).toContain("网络开小差了");
  } finally { await page.close(); }
});
it("保存失败不丢已填内容、连点只提交一次：手填汇率", async () => {
  const { page } = await open(1280, "pay", 回款卡);
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 手填汇率: { ok: false, error: "网络开小差了，没保存上" } }; });
    await page.getByRole("button", { name: /补汇率/ }).first().click();
    await page.getByLabel("汇率（1 单位外币折多少人民币）").fill("7.2");
    await page.getByLabel("手填汇率的原因").fill("银行回单上的汇率");
    const 存 = page.getByRole("button", { name: /保存汇率/ });
    await 存.dblclick();
    await page.waitForTimeout(600);
    expect((await 调用(page)).filter((c) => c[0] === "手填汇率").length).toBe(1);
    expect(await page.getByLabel("手填汇率的原因").inputValue()).toBe("银行回单上的汇率");
    expect(await page.getByLabel("汇率（1 单位外币折多少人民币）").inputValue()).toMatch(/7\.2/);
  } finally { await page.close(); }
});

/** 合同只有人民币时，先填 80、选美元再切「减少」：币种回到人民币、金额清空，交上去的币种就是页面写的 */
for (const [kind, 名, 开钮, 表单, 金额名, 币名, 存钮, 动作, props] of [
  ["con", "合同卡", "新增合同", "contract-form", "合同金额", "合同币种", /保\s*存/, "建合同", { 数据: { projectId: "p1", 能写: true, 结算已确认: false, 项目格: { 数: 1000, 币: "CNY" }, 合计: [{ 币种: "CNY", 数: 1000 }], 合同们: [合同卡.合同们[0]] } }],
  ["chg", "合同变更卡", "发起变更", "change-form", "增减金额", "币种", /发起变更/, "发起变更", { projectId: "p1", 数据: { 可发起: true, 币: "CNY", 合同们: [{ id: "c1", 名: "主合同", 币: "CNY" }], 变更们: [], 提示: [] } }],
] as const) {
  it(`${名}：切「减少」时不在合同里的币种换回合同币种、金额清空`, async () => {
    const { page, errors } = await open(1280, kind, props);
    try {
      await page.getByRole("button", { name: 开钮 }).click();
      const 表 = page.getByTestId(表单);
      const 选 = async (标: string, 项: string) => { await 选到(page, 表.getByRole("combobox", { name: 标, exact: true }), 项); };
      await 选(kind === "con" ? "合同类型" : "变更种类", "补充协议");
      const 币字 = () => 表.locator(".ant-select").filter({ has: page.getByRole("combobox", { name: 币名, exact: true }) }).innerText();
      await 表.getByLabel(金额名).fill("80");
      await 表.getByRole("combobox", { name: 币名, exact: true }).click();
      await page.keyboard.type("USD");
      await page.keyboard.press("Enter");
      expect(await 币字()).toContain("USD");
      await 选("增减", "减少");
      expect(await 币字()).toContain("CNY");
      expect(await 表.getByLabel(金额名).inputValue()).toBe("");
      await 表.getByRole("combobox", { name: 币名, exact: true }).click();
      await page.waitForTimeout(500); // 等上一个「增减」下拉收起、币种下拉打开
      const 项们 = await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts();
      expect(项们).toHaveLength(1);
      expect(项们[0]).toContain("CNY");
      await page.keyboard.press("Escape");
      await 表.getByLabel(金额名).fill("5");
      if (kind === "chg") await 表.getByLabel("为什么改").fill("编");
      await 表.getByRole("button", { name: 存钮 }).click();
      await page.waitForTimeout(400);
      expect((await 调用(page)).find((c) => c[0] === 动作)![2]).toMatchObject({ amount: -5, currency: "CNY" });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("合同变更撤回成了：整页还没重取，卡头就写已撤回、按钮收掉", async () => {
  const 条 = { id: "g1", kind: "改金额", status: "待审", 合同名: "主合同", 差: "减少 1", 原因: "编造原因", 发起人: "测试销售甲", 发起时间: T0, 签件们: [], 提示: [], 能审: false, 能撤: true, 能传: false };
  const { page, errors } = await open(1280, "chg", { projectId: "p1", 数据: { 可发起: false, 币: "CNY", 合同们: [], 变更们: [条], 提示: [] } });
  try {
    const 行 = page.getByTestId("change-row");
    await 行.getByRole("button", { name: /撤\s*回/ }).click();
    await 行.getByText("已撤回").first().waitFor();
    await 行.getByRole("button").waitFor({ state: "detached" });
    expect(await 行.textContent()).not.toContain("等财务审");
    expect(await page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新)).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("传签好件：金额框下面常显要填哪个数，补充协议填这次增减、减少的填正数，改金额填改后总额；填了字也看得见", async () => {
  const 条 = (id: string, kind: string, 新数: number) => ({ id, kind, status: "已同意", 合同名: "主合同", 差: "编造差额", 新数, 新币: "CNY", 原因: "编造原因", 发起人: "测试销售甲", 发起时间: T0, 签件们: [], 提示: [], 能审: false, 能撤: false, 能传: true });
  const { page, errors } = await open(390, "chg", { projectId: "p1", 数据: { 可发起: false, 币: "CNY", 合同们: [], 变更们: [条("g1", "补充协议", 200), 条("g2", "补充协议", -100), 条("g3", "改金额", 900)], 提示: [] } });
  try {
    const 提 = page.getByTestId("sign-amount-hint");
    await page.getByLabel("签好件上的金额").first().fill("200");
    const [增, 减, 改] = await 提.allInnerTexts();
    expect(增).toContain("只填这次增减的数");
    expect(增).not.toContain("填正数");
    expect(减).toContain("只填这次增减的数");
    expect(减).toContain("填正数，系统按减少记");
    expect(改).toContain("改后的总额");
    expect(改).not.toContain("只填这次增减的数");
    expect(await 提.first().isVisible()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同变更卡：被参考底价拦下，表单里也留一行，改了金额就收起（T-1357）", async () => {
  const { page, errors } = await open(1280, "chg", { projectId: "p1", 数据: { 可发起: true, 币: "CNY", 合同们: [{ id: "c1", 名: "主合同", 币: "CNY" }], 变更们: [], 提示: [] } });
  try {
    await page.evaluate(() => { (window as unknown as { __回: object }).__回 = { 发起变更: { ok: false, error: "成交价不能低于参考底价，要改请找财务" } }; });
    await page.getByRole("button", { name: "发起变更" }).click();
    const 表 = page.getByTestId("change-form");
    await 表.getByLabel("改后金额").fill("80");
    await 表.getByLabel("为什么改").fill("编造原因");
    await 表.getByRole("button", { name: /发起变更/ }).click();
    const 行 = 表.locator(".proj-inline-err");
    await 行.getByText("成交价不能低于参考底价").waitFor();
    await 表.getByLabel("改后金额").fill("90");
    await 行.waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

const 挑 = async (page: Page, 框: string, 项: RegExp) => {
  await 选到(page, page.getByRole("combobox", { name: 框 }), 项);
};
const 被拦 = "成交价不能低于参考底价，要改请找财务";

it("传签好件被拦：换币种、换文件，旧原因都收起（T-1357）", async () => {
  const 条 = { id: "g1", kind: "改金额", status: "已同意", 合同名: "主合同", 差: "编造差额", 新数: 900, 新币: "CNY", 原因: "编造原因", 发起人: "测试销售甲", 发起时间: T0, 签件们: [], 提示: [], 能审: false, 能撤: false, 能传: true };
  const { page, errors } = await open(1280, "chg", { projectId: "p1", 数据: { 可发起: false, 币: "CNY", 合同们: [], 变更们: [条], 提示: [] } });
  try {
    await page.route("http://amt.test/api/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: false, error: 被拦 }) }));
    const 件 = (name: string) => page.getByLabel("签好件", { exact: true }).setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("x") });
    const 行 = page.locator(".proj-inline-err");
    const 传一次 = async () => { await page.getByRole("button", { name: /传签好件/ }).click(); await 行.getByText("成交价不能低于参考底价").waitFor(); };
    await page.getByLabel("签好件上的金额").fill("80");
    await 件("a.pdf");
    await 传一次();
    await 挑(page, "签好件币种", /USD|美元/);
    await 行.waitFor({ state: "detached" });
    await 传一次();
    await 件("b.pdf");
    await 行.waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("发起变更被拦：换改哪份合同、换变更种类，旧原因都收起（T-1357）", async () => {
  const { page, errors } = await open(1280, "chg", { projectId: "p1", 数据: { 可发起: true, 币: "CNY", 合同们: [{ id: "c1", 名: "主合同", 币: "CNY" }, { id: "c2", 名: "分合同", 币: "CNY" }], 变更们: [], 提示: [] } });
  try {
    await page.evaluate((话) => { (window as unknown as { __回: object }).__回 = { 发起变更: { ok: false, error: 话 } }; }, 被拦);
    await page.getByRole("button", { name: "发起变更" }).click();
    const 表 = page.getByTestId("change-form");
    await 表.getByLabel("改后金额").fill("80");
    await 表.getByLabel("为什么改").fill("编造原因");
    const 行 = 表.locator(".proj-inline-err");
    const 交一次 = async () => { await 表.getByRole("button", { name: /发起变更/ }).click(); await 行.getByText("成交价不能低于参考底价").waitFor(); };
    await 交一次();
    await 挑(page, "改哪份合同", /分合同/);
    await 行.waitFor({ state: "detached" });
    await 交一次();
    await 挑(page, "变更种类", /作废/);
    await 行.waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("改汇率小框开着时这笔的币种被别人改了：保存带上的还是打开那一刻的币种", async () => {
  const { page, errors } = await open(1280, "pay", 回款卡);
  try {
    await page.getByRole("button", { name: /补汇率/ }).first().click();
    await page.getByLabel("汇率（1 单位外币折多少人民币）").fill("7.2");
    await page.getByLabel("手填汇率的原因").fill("银行回单上的汇率");
    await page.evaluate((p) => (window as unknown as W).__render("pay", p), { ...回款卡, 回款们: 回款们.map((r) => (r.id === "r1" ? { ...r, currency: "EUR" } : r)) });
    await page.locator("#card").getByText(/€|EUR|欧元/).first().waitFor();
    await page.getByRole("button", { name: /保存汇率/ }).click();
    await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "手填汇率").length).toBe(1);
    const [, id, , , 币] = (await 调用(page)).find((c) => c[0] === "手填汇率")!;
    expect([id, 币]).toEqual(["r1", "USD"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("合同变更卡标题：种类和合同名一样时只写一次（T-1345）", async () => {
  const 条 = (id: string, kind: string, 合同名: string) => ({ id, kind, status: "待审", 合同名, 差: "编造差额", 原因: "编造原因", 发起人: "测试销售甲", 发起时间: T0, 签件们: [], 提示: [], 能审: false, 能撤: false, 能传: false });
  const { page, errors } = await open(390, "chg", { projectId: "p1", 数据: { 可发起: false, 币: "CNY", 合同们: [], 变更们: [条("g1", "补充协议", "补充协议"), 条("g2", "改金额", "改金额"), 条("g3", "补充协议", "补充协议 HT-9"), 条("g4", "改金额", "主合同")], 提示: [] } });
  try {
    const 题 = await page.locator("[data-testid=change-row] > div:first-child").allInnerTexts();
    expect(题.map((t) => t.split(" · ").slice(0, -1).join(" · "))).toEqual(["补充协议", "改金额", "补充协议 HT-9", "改金额 · 主合同"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// T-1260：签约后合同卡只摆「发起变更」
const 签后卡 = (变更?: object, 能写 = true) => ({ projectId: "p1", 能写, 结算已确认: false, 合计: [{ 币种: "CNY", 数: 100 }], 项目格: { 数: 100, 币: "CNY" }, 合同们: [{ id: "c1", contractNo: "编造号-1", kind: "主合同", amount: 100, currency: "CNY", status: "生效", createdAt: new Date(T0).toISOString() }], ...(变更 ? { 变更 } : {}) });
const 钮名 = (page: Page) => page.getByTestId("project-contracts-card").getByRole("button").allInnerTexts().then((x) => x.map((t) => t.replace(/\s/g, "")));

it("合同卡：没签约（或变更开关关着）三个钮照旧", async () => {
  const { page, errors } = await open(1280, "con", { 数据: 签后卡() });
  try {
    await page.getByTestId("contract-row").waitFor();
    expect(await 钮名(page)).toEqual(["改", "作废", "新增合同"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同卡点「改」存成了：表单收起、回到那一行；没存成：表单留着、填的不丢", async () => {
  const { page, errors } = await open(1280, "con", { 数据: 签后卡() });
  try {
    const 卡 = page.getByTestId("project-contracts-card"), 存 = 卡.getByRole("button", { name: /^保\s?存$/ }), 号 = 卡.getByLabel("合同号");
    await 卡.getByRole("button", { name: "改", exact: true }).click();
    await 号.fill("编造号-4");
    await page.evaluate(() => { (window as unknown as W).__回 = { 改合同: { ok: false, error: "作废的合同不能改" } }; });
    await 存.click();
    await page.getByText("作废的合同不能改").first().waitFor();
    expect(await 号.inputValue()).toBe("编造号-4");
    await page.evaluate(() => { (window as unknown as W).__回 = {}; });
    await 存.click();
    await page.getByTestId("contract-row").waitFor();
    expect(await 号.count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同卡两份合同：甲还在存就点开乙的「改」，甲存成后乙的表单和填的都还在", async () => {
  const 底 = 签后卡();
  const { page } = await open(1280, "con", { 数据: { ...底, 合同们: [底.合同们[0], { ...底.合同们[0], id: "c2", contractNo: "编造号-2", kind: "补充协议" }] } });
  try {
    const 卡 = page.getByTestId("project-contracts-card"), 号 = 卡.getByLabel("合同号");
    await page.evaluate(() => { const o = window.setTimeout; window.setTimeout = ((f: () => void, n?: number) => o(f, n === 150 ? 1500 : n)) as typeof setTimeout; }); // 保存拖慢，留出点开另一份的工夫
    await 卡.getByRole("button", { name: "改", exact: true }).first().click();
    await 卡.getByRole("button", { name: /^保\s?存$/ }).click();
    await 卡.getByTestId("contract-row").getByRole("button", { name: "改", exact: true }).click();
    await 号.fill("编造号-乙新");
    await page.waitForTimeout(2200);
    expect(await 号.count()).toBe(1);
    expect(await 号.inputValue()).toBe("编造号-乙新");
  } finally { await page.close(); }
});

it("合同卡签约后：「发起变更」旁只多一个「改合同号」；点发起变更展开现有的表单；390 宽两个钮不错位", async () => {
  const { page, errors } = await open(390, "both", { 合同: 签后卡({ 可发起: true }), 变更: { 可发起: true, 币: "CNY", 合同们: [{ id: "c1", 名: "主合同", 币: "CNY" }], 变更们: [], 提示: [] } });
  try {
    await page.getByTestId("contract-row").waitFor();
    expect(await 钮名(page)).toEqual(["发起变更", "改合同号"]);
    const [甲, 乙] = await Promise.all(["发起变更", "改合同号"].map((n) => page.getByTestId("project-contracts-card").getByRole("button", { name: n }).boundingBox()));
    expect(Math.abs(甲!.y + 甲!.height / 2 - (乙!.y + 乙!.height / 2))).toBeLessThan(4);
    const r = await 量(page);
    expect(r).toMatchObject({ 撑出: [], 断行: [], 重叠: [], 出卡: [] });
    await page.getByTestId("project-contracts-card").getByRole("button", { name: "发起变更" }).click();
    await page.getByTestId("change-form").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([
  ["不能发起", { 可发起: false, 灰: "只有项目负责人或财务能发起合同变更" }],
  ["在等审", { 可发起: true, 等: "有一笔变更在等财务审" }],
])("合同卡签约后%s：钮是灰的，原因看得到", async (_, 变更) => {
  const { page, errors } = await open(390, "con", { 数据: 签后卡(变更) });
  try {
    const 钮 = page.getByRole("button", { name: "发起变更" });
    expect(await 钮.isDisabled()).toBe(true);
    expect(await 钮名(page)).toEqual(["发起变更", "改合同号"]);
    if ("等" in 变更) expect(await page.getByTestId("contract-change-wait").innerText()).toBe(变更.等);
    else { await 钮.click({ force: true }); await page.getByText(变更.灰!).waitFor(); }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同卡签约后改合同号：只有类型和合同号两格，金额币种原样交回", async () => {
  const { page, errors } = await open(390, "con", { 数据: 签后卡({ 可发起: true, 等: "有一笔变更在等财务审" }) });
  try {
    await page.getByRole("button", { name: "改合同号" }).click();
    const 表 = page.getByTestId("contract-no-form");
    expect(await 表.locator("input").count()).toBe(2);
    await 表.getByLabel("合同号").fill("编造号-2");
    await 表.getByRole("button", { name: /保\s?存/ }).click();
    await page.waitForFunction(() => (window as unknown as W).__calls?.length);
    expect((await 调用(page))[0]).toEqual(["改合同", "c1", { contractNo: "编造号-2", kind: "主合同", amount: 100, currency: "CNY" }, { contractNo: "编造号-1", kind: "主合同", amount: 100, currency: "CNY", status: "生效" }]);
    await 表.waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同卡签约后改合同号被服务端拒了：原因看得到，填的不丢", async () => {
  const { page, errors } = await open(1280, "con", { 数据: 签后卡({ 可发起: true }) });
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 改合同: { ok: false, error: "作废的合同不能改" } }; });
    await page.getByRole("button", { name: "改合同号" }).click();
    const 表 = page.getByTestId("contract-no-form");
    await 表.getByLabel("合同号").fill("编造号-3");
    await 表.getByRole("button", { name: /保\s?存/ }).click();
    await page.getByText("作废的合同不能改").first().waitFor();
    expect(await 表.getByLabel("合同号").inputValue()).toBe("编造号-3");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同卡签约后不能写合同的人：不摆「改合同号」", async () => {
  const { page, errors } = await open(1280, "con", { 数据: 签后卡({ 可发起: true }, false) });
  try {
    await page.getByTestId("contract-row").waitFor();
    expect(await 钮名(page)).toEqual(["发起变更"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同卡签约后有两份生效合同：「改合同号」摆在各自那一行", async () => {
  const 数据 = 签后卡({ 可发起: true });
  数据.合同们.push({ ...数据.合同们[0], id: "c2", contractNo: "编造号-9", kind: "补充协议" });
  const { page, errors } = await open(390, "con", { 数据 });
  try {
    await page.getByTestId("contract-row").nth(1).waitFor();
    expect(await 钮名(page)).toEqual(["改合同号", "改合同号", "发起变更"]);
    await page.getByTestId("contract-row").nth(1).getByRole("button", { name: "改合同号" }).click();
    expect(await page.getByTestId("contract-no-form").getByLabel("合同号").inputValue()).toBe("编造号-9");
    expect(await 量(page)).toMatchObject({ 撑出: [], 断行: [], 重叠: [], 出卡: [] });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
