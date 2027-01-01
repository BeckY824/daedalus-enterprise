import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/*
  金额第二刀 B2：发票卡、回款每笔的凭证 / 财务确认（真浏览器，固定数据，不依赖今天的日期）。
    发票卡：列每张发票、合计分币种、手填对不上的一句话、作废灰显在最后并能看原因；新增带对参数；只能看的人不摆按钮；
            口径 ①（不录金额）不摆金额格；口径 ③ B（确认后不放财务）只摆一句话、不摆按钮；作废必须选原因
    回款卡：已确认的写确认人和时刻、不能删回款、不能传 / 删凭证、不摆汇率改；确认 / 撤销（必填原因）；
            口径 ② A（负责人能传）有「传凭证」、B（仅财务）没有；只能看的人不摆按钮
    上传：只收图片和 PDF（txt 当场拒、不发请求）；失败说原因并能重试；上传中再选文件不重复发请求
    手机宽 390：不横滚、按钮点击区 ≥ 44
*/
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "proof-b2", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)proof-actions$/, `const rec=(n,d)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);return (window.__回&&window.__回[n])||d};
    export const 退回凭证Action=rec('退回',{ok:true}),建发票Action=rec('建',{ok:true,id:'n1'}),改发票Action=rec('改',{ok:true}),作废发票Action=rec('作废',{ok:true}),记手续费Action=async()=>({ok:true}),确认回款Action=rec('确认',{ok:true,变了:true}),撤销回款确认Action=rec('撤销',{ok:true}),删凭证Action=rec('删凭证',{ok:true}),列凭证Action=rec('列',{ok:true,能传:true,附件们:[{id:'f1',name:'回单.pdf',mime:'application/pdf',size:10,删得了:true},{id:'f2',name:'别人传的.png',mime:'image/png',size:10,删得了:false}]});`);
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f,手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectInvoiceCard} from '@/packs/finance/ui/projects/id/ProjectInvoiceCard';
    import {ProjectPaymentsCard} from '@/packs/finance/ui/projects/id/finance/PaymentsCard';
    import {回款行} from '@/packs/finance/ui/projects/id/ProjectAmountCard';
    const root=createRoot(document.getElementById('root'));
    window.__行=(p)=>root.render(<div>{回款行({p,资料行:()=>({}),键:{},待填:()=>'—'},true)}</div>);
    window.__render=(kind,props)=>root.render(<ConfigProvider locale={zhCN}><App>{kind==='inv'?<ProjectInvoiceCard {...props}/>:<ProjectPaymentsCard {...props}/>}</App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/projects/[id]/proof-card.css"), "utf8");
type W = typeof globalThis & { __calls?: unknown[][]; __回?: Record<string, unknown>; __render: (k: string, p: object) => void };
async function open(width: number, kind: "inv" | "pay", props: object, 路由?: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://proof.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  if (路由) await 路由(page);
  await page.goto("http://proof.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, p]) => (window as unknown as W).__render(k as string, p as object), [kind, props]);
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);

/** 固定时刻 + n 天（不写日历日期字面量，不依赖今天） */
const T0 = 1_900_000_000_000;
const 刻 = (n: number) => new Date(T0 + n * 86_400_000).toISOString();
const 日 = (n: number) => 刻(n).slice(0, 10);
const 我 = { id: "me", 系统管理员: false };
const 票 = (id: string, extra: object = {}) => ({ id, amount: 400, currency: "CNY", invoiceDate: 日(2), 登记人: "测试财务甲", 附件数: 0, 已作废: false, 作废人: null, 作废原因: null, 作废时刻: null, 发票号码: `No${id}`, 含订单数: null, 整张票金额: null, ...extra });
const 发票卡 = (extra: object = {}) => ({
  projectId: "p1", 默认币: "CNY", 录金额: true, 能写: true, 锁话: null, 有有效发票: true, 结算已确认: false, 我,
  发票们: [票("i2", { invoiceDate: 日(9), amount: 50, currency: "USD", 附件数: 2 }), 票("i1"), 票("i3", { 已作废: true, 作废原因: "开错了", 作废人: "测试财务乙", 作废时刻: 刻(10), amount: 999 })],
  合计: [{ 币种: "CNY", 数: 400 }, { 币种: "USD", 数: 50 }], 核对话: "手填 500，请财务核对", ...extra,
});
const 回款们 = [
  { id: "r1", paidAt: 刻(1), currency: "CNY", amount: 500, userId: "u", createdAt: 刻(1) },
  { id: "r2", paidAt: 刻(5), currency: "CNY", amount: 800, userId: "u", createdAt: 刻(5) },
];
const 凭证 = (extra: object = {}) => ({
  各笔: { r1: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 1 }, r2: { 已确认: true, 确认人: "测试财务甲", 确认时刻: 刻(6), 凭证数: 2 } },
  能确认: true, 能撤销: false, 能传: true, 我, ...extra,
});
const 回款卡 = (凭证数据: object | undefined, 能改 = true) => ({ projectId: "p1", 回款们, 能改, 凭证: 凭证数据 });

it.each([390, 1280])("%ipx 发票卡：每张发票、合计分币种、核对话、作废灰显排最后并能看原因；作废的行没有按钮；不横滚", async (w) => {
  const { page, errors } = await open(w, "inv", { 数据: 发票卡() });
  try {
    const 行 = page.getByTestId("invoice-row");
    await 行.first().waitFor();
    expect(await 行.count()).toBe(3);
    expect(await 行.evaluateAll((l) => l.map((x) => x.getAttribute("data-status")))).toEqual(["有效", "有效", "作废"]);
    expect(await page.getByTestId("invoice-sum").innerText()).toMatch(/400[\s\S]*50/);
    expect(await page.getByTestId("invoice-sum").locator("b").count()).toBe(2);
    expect(await page.getByTestId("invoice-check").innerText()).toBe("手填 500，请财务核对");
    const 废 = 行.nth(2);
    expect(await 废.innerText()).toContain("已作废");
    expect(await page.getByTestId("invoice-void-why").innerText()).toContain("开错了");
    expect(await page.getByTestId("invoice-void-why").innerText()).toContain("测试财务乙");
    expect(await 废.getByTestId("invoice-edit").count() + await 废.getByTestId("invoice-void").count() + await 废.getByTestId("proof-upload").count()).toBe(0);
    expect(await 行.first().getByTestId("invoice-void").count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (w === 390) for (const t of ["invoice-add", "invoice-void", "invoice-edit"]) { const b = await page.getByTestId(t).first().boundingBox(); expect(b!.height, t).toBeGreaterThanOrEqual(44); }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("发票卡：新增带对参数；作废必须先选原因再确认", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null }) });
  try {
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票金额").fill("100");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    // 发票号码必填：没填号码保存键是灰的
    expect(await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(true);
    await page.getByLabel("发票号码").fill("NO-001");
    await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 0);
    expect((await 调用(page))[0]).toEqual(["建", "p1", { amount: 100, currency: "CNY", invoiceDate: 日(4), invoiceNo: "NO-001" }]);
    await page.getByTestId("invoice-void").first().click();
    const 框 = page.locator(".ant-modal").last();
    const 确认键 = 框.getByRole("button", { name: /作废发票/ });
    await 框.waitFor();
    expect(await 确认键.isDisabled()).toBe(true);
    await 框.getByText("开错了").first().click();
    expect(await 确认键.isDisabled()).toBe(false);
    await 确认键.click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "作废"));
    expect((await 调用(page)).find((c) => c[0] === "作废")).toEqual(["作废", "i1", "开错了", false]);
  } finally { await page.close(); }
});

it("发票卡：只能看的人不摆任何按钮；口径 ③ B（确认后不放财务）只写一句话；口径 ① B（不录金额）不摆金额格、不摆合计", async () => {
  const 只看 = await open(1280, "inv", { 数据: 发票卡({ 能写: false }) });
  try {
    await 只看.page.getByTestId("invoice-row").first().waitFor();
    for (const t of ["invoice-add", "invoice-edit", "invoice-void", "proof-upload"]) expect(await 只看.page.getByTestId(t).count(), t).toBe(0);
    expect(await 只看.page.getByTestId("invoice-lock").count()).toBe(0);
    // 口径 ③ B：能写 = false 且带说明
    await 只看.page.evaluate(([p]) => (window as unknown as W).__render("inv", { 数据: p }), [发票卡({ 能写: false, 锁话: "这个项目的结算已确认，开票要改先请系统管理员撤销结算确认" })]);
    await 只看.page.getByTestId("invoice-lock").waitFor();
    expect(await 只看.page.getByTestId("invoice-lock").innerText()).toContain("结算已确认");
    expect(await 只看.page.getByTestId("invoice-add").count()).toBe(0);
    expect(await 只看.page.getByTestId("invoice-edit").count()).toBe(0);
    // 口径 ① B：不录金额
    await 只看.page.evaluate(([p]) => (window as unknown as W).__render("inv", { 数据: p }), [发票卡({ 录金额: false, 合计: [], 核对话: null, 有有效发票: false })]);
    await 只看.page.getByTestId("invoice-sum").waitFor({ state: "detached" });
    await 只看.page.getByTestId("invoice-add").click();
    expect(await 只看.page.getByLabel("发票金额").count()).toBe(0);
    expect(await 只看.page.getByTestId("invoice-sum").count()).toBe(0);
    expect(await 只看.page.getByTestId("invoice-row").first().innerText()).not.toMatch(/400/);
  } finally { await 只看.page.close(); }
});

it("红字发票（财务板块，T-1056）：总开关关着不出现勾选；开着勾上后金额收负数、「含几个订单」收起，带 red 提交", async () => {
  const 关 = await open(1280, "inv", { 数据: 发票卡() });
  try {
    await 关.page.getByTestId("invoice-add").click();
    await 关.page.getByTestId("invoice-form").waitFor();
    expect(await 关.page.getByLabel("红字发票", { exact: true }).count()).toBe(0);
  } finally { await 关.page.close(); }
  const { page, errors } = await open(1280, "inv", { 数据: 发票卡({ 红字: true }) });
  try {
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票号码").fill("RED-001");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    await page.getByLabel("这张票含多个订单").check();
    await page.getByLabel("红字发票", { exact: true }).check();
    expect(await page.getByLabel("这张票含多个订单").count()).toBe(0);
    await page.getByLabel("发票金额").fill("50");
    expect(await page.getByTestId("invoice-missing").innerText()).toContain("红字发票的金额要填负数");
    await page.getByLabel("发票金额").fill("-50");
    await page.getByLabel("发票号码").click();
    expect(await page.getByLabel("发票金额").inputValue()).toBe("-50");
    expect(await page.getByTestId("invoice-missing").count()).toBe(0);
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 0);
    expect((await 调用(page))[0]).toEqual(["建", "p1", { amount: -50, currency: "CNY", invoiceDate: 日(4), invoiceNo: "RED-001", red: true }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("红字发票：改一张已有的红字票，勾着、金额是负数，改完带 red", async () => {
  const { page, errors } = await open(1280, "inv", { 数据: 发票卡({ 红字: true, 发票们: [票("r1", { amount: -50 })] }) });
  try {
    await page.getByTestId("invoice-edit").click();
    expect(await page.getByLabel("红字发票", { exact: true }).isChecked()).toBe(true);
    expect(await page.getByLabel("发票金额").inputValue()).toBe("-50");
    await page.getByLabel("发票号码").fill("RED-002");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 0);
    expect((await 调用(page))[0]).toEqual(["改", "r1", expect.objectContaining({ amount: -50, red: true, invoiceNo: "RED-002" })]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([390, 1280])("%ipx 回款卡：已确认的写确认人和时刻、没有删除 / 传凭证 / 撤销；没确认的有确认、传凭证、删除；确认调服务端", async (w) => {
  const { page, errors } = await open(w, "pay", 回款卡(凭证()));
  try {
    await page.getByTestId("pay-proof").first().waitFor();
    const 行 = page.locator("[data-testid=pay-proof]");
    expect(await 行.count()).toBe(2);
    const 一 = 行.nth(0), 二 = 行.nth(1);
    expect(await 一.getByTestId("pay-confirm").count()).toBe(1);
    expect(await 一.getByTestId("proof-upload").count()).toBe(1);
    expect(await 一.getByTestId("pay-confirmed").count()).toBe(0);
    expect(await 二.getByTestId("pay-confirmed").innerText()).toContain("测试财务甲");
    for (const t of ["pay-confirm", "proof-upload", "pay-revoke"]) expect(await 二.getByTestId(t).count(), t).toBe(0);
    expect(await 二.getByTestId("proof-view").innerText()).toContain("2");
    // 删除回款：没确认的有、已确认的没有
    expect(await page.getByRole("button", { name: "删除" }).count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (w === 390) for (const t of ["pay-confirm", "proof-upload"]) { const b = await 一.getByTestId(t).boundingBox(); expect(b!.height, t).toBeGreaterThanOrEqual(44); }
    await 一.getByTestId("pay-confirm").click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 0);
    expect(await 调用(page)).toEqual([["确认", "r1"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("回款行：「看凭证（N）」按全部凭证个数（含被退回的），有被退回的标「N 个被退回」；点开后个数不变", async () => {
  const 款 = 凭证({ 各笔: { r1: { 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 3, 有效凭证数: 1 }, r2: { 已确认: true, 确认人: "测试财务甲", 确认时刻: 刻(6), 凭证数: 2, 有效凭证数: 2 } } });
  const { page } = await open(1280, "pay", 回款卡(款));
  try {
    const 一 = page.locator("[data-testid=pay-proof]").nth(0), 二 = page.locator("[data-testid=pay-proof]").nth(1);
    await 一.waitFor();
    expect(await 一.getByTestId("proof-view").innerText()).toBe("看凭证（3）");
    expect(await 一.getByTestId("proof-returned-count").innerText()).toBe("2 个被退回");
    expect(await 二.getByTestId("proof-view").innerText()).toBe("看凭证（2）");
    expect(await 二.getByTestId("proof-returned-count").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as W).__回 = { 列: { ok: true, 能传: true, 附件们: [{ id: "a", name: "甲.pdf", mime: "application/pdf", size: 1, 删得了: false }, { id: "b", name: "乙.pdf", mime: "application/pdf", size: 1, 删得了: false, 已退回: true, 退回原因: "凭证看不清" }, { id: "c", name: "丙.pdf", mime: "application/pdf", size: 1, 删得了: false, 已退回: true, 退回原因: "金额对不上" }] } }; });
    await 一.getByTestId("proof-view").click();
    await 一.getByTestId("proof-list").waitFor();
    expect(await 一.getByTestId("proof-view").innerText()).toBe("收起凭证");
    await 一.getByTestId("proof-view").click();
    expect(await 一.getByTestId("proof-view").innerText()).toBe("看凭证（3）");
    expect(await 一.getByTestId("proof-returned-count").innerText()).toBe("2 个被退回");
  } finally { await page.close(); }
});

it("T-1638 银行手续费：结算确认后不给「记」和「改」，记过的数照样看得到；折人民币那行小字 390 宽换行、不被切", async () => {
  const 款 = (结算已确认: boolean, bankFee: number | null) => ({ ...回款卡(凭证({ 板块: true })), 结算已确认, 回款们: [{ ...回款们[1], currency: "USD", bankFee, fxRate: 7, fxRateDay: 刻(5), fxSource: "测试", fxManual: false, fxManualReason: null }] });
  for (const [锁, 费, 钮] of [[false, null, 1], [true, null, 0], [true, 25, 0], [false, 25, 1]] as const) {
    const { page, errors } = await open(390, "pay", 款(锁, 费));
    try {
      await page.getByTestId("pay-fx-sum").waitFor();
      expect(await page.getByTestId("pay-fee-open").count(), `${锁}/${费}`).toBe(钮);
      expect(await page.getByTestId("pay-fee-now").count()).toBe(费 == null ? 0 : 1);
      expect(await page.locator(".pay-fx-sum .pay-fx-line").evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("财务确认：服务端回「请选现金或后补」时直接弹选择框（不只显示一行红字），选了再带选项确认", async () => {
  const { page } = await open(1280, "pay", 回款卡(凭证()));
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 确认: { ok: false, error: "这笔回款还没有凭证：请选「现金，没有凭证」或「凭证后补」再确认" } }; });
    const 一 = page.locator("[data-testid=pay-proof]").nth(0);
    await 一.getByTestId("pay-confirm").click();
    await page.getByTestId("pay-noproof-choice").waitFor();
    expect(await page.getByTestId("pay-proof-error").count()).toBe(0);
    expect(await page.getByTestId("pay-noproof-ok").isDisabled()).toBe(true);
    await page.getByText("现金，没有凭证").click();
    await page.evaluate(() => { (window as unknown as W).__回 = { 确认: { ok: true, 变了: true } }; });
    await page.getByTestId("pay-noproof-ok").click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 1);
    expect(await 调用(page)).toEqual([["确认", "r1"], ["确认", "r1", "cash"]]);
  } finally { await page.close(); }
});

it("回款卡：结算已确认时撤销框写明结算和提成不会跟着变；没确认不写（T-1572 乙）", async () => {
  for (const 已确认 of [true, false]) {
    const a = await open(1280, "pay", { ...回款卡(凭证({ 能撤销: true, 能确认: false, 能传: false })), 结算已确认: 已确认 });
    try {
      await a.page.getByTestId("pay-revoke").click();
      const 框 = a.page.locator(".ant-modal").last(); await 框.waitFor();
      expect(await 框.getByText("结算和提成不会跟着变").count()).toBe(已确认 ? 1 : 0);
    } finally { await a.page.close(); }
  }
});

it("回款卡：撤销确认只给能撤销的（系统管理员），原因必填；只能看的人没有任何按钮；关着（没有凭证数据）和以前一样", async () => {
  const a = await open(1280, "pay", 回款卡(凭证({ 能撤销: true, 能确认: false, 能传: false })));
  try {
    await a.page.getByTestId("pay-revoke").click();
    const 框 = a.page.locator(".ant-modal").last();
    const 键 = 框.getByRole("button", { name: /撤销确认/ });
    await 框.waitFor();
    expect(await 键.isDisabled()).toBe(true);
    await 框.getByText("金额录错了").first().click();
    await 键.click();
    await a.page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "撤销"));
    expect((await 调用(a.page)).find((c) => c[0] === "撤销")).toEqual(["撤销", "r2", "金额录错了"]);
    // 能撤销 但 能传 = false：已确认的行没有传凭证
    expect(await a.page.getByTestId("proof-upload").count()).toBe(0);
    // 只能看：没有确认、没有传、没有撤销；凭证数大于 0 的仍能看
    await a.page.evaluate(([p]) => (window as unknown as W).__render("pay", p), [回款卡(凭证({ 能撤销: false, 能确认: false, 能传: false }))]);
    await a.page.getByTestId("pay-revoke").waitFor({ state: "detached" });
    for (const t of ["pay-confirm", "pay-revoke", "proof-upload"]) expect(await a.page.getByTestId(t).count(), t).toBe(0);
    expect(await a.page.getByTestId("proof-view").count()).toBe(2);
    // 关着：服务端不给凭证数据 → 整块不存在
    await a.page.evaluate(([p]) => (window as unknown as W).__render("pay", p), [回款卡(undefined)]);
    await a.page.locator("[data-testid=pay-proof]").first().waitFor({ state: "detached" });
    expect(await a.page.locator("[data-testid=pay-proof]").count()).toBe(0);
    expect(await a.page.getByRole("button", { name: "删除" }).count()).toBe(2);
  } finally { await a.page.close(); }
});

it("口径 ② A / B：负责人（非财务）能传的旗 = true 才有「传凭证」；B 下旗为 false，只看不传", async () => {
  const A = await open(1280, "pay", 回款卡(凭证({ 能确认: false, 能传: true })));
  try {
    await A.page.getByTestId("pay-proof").first().waitFor();
    expect(await A.page.getByTestId("proof-upload").count()).toBe(1); // 只有没确认的那笔
    expect(await A.page.getByTestId("pay-confirm").count()).toBe(0);
    await A.page.evaluate(([p]) => (window as unknown as W).__render("pay", p), [回款卡(凭证({ 能确认: false, 能传: false }))]);
    await A.page.getByTestId("proof-upload").waitFor({ state: "detached" });
    expect(await A.page.getByTestId("proof-view").count()).toBe(2);
    expect(await A.page.getByTestId("proof-upload").count()).toBe(0);
  } finally { await A.page.close(); }
});

it("看凭证：点开列表、每个文件是新开页的链接；只有自己传的（删得了）才摆「删」；删调服务端", async () => {
  const { page } = await open(1280, "pay", 回款卡(凭证()));
  try {
    await page.getByTestId("proof-view").first().click();
    await page.getByTestId("proof-list").waitFor();
    const 项 = page.getByTestId("proof-item");
    expect(await 项.count()).toBe(2);
    expect(await 项.first().locator("a").getAttribute("href")).toBe("/api/attachments/f1");
    expect(await 项.first().locator("a").getAttribute("target")).toBe("_blank");
    expect(await 项.first().getByTestId("proof-del").count()).toBe(1);
    expect(await 项.nth(1).getByTestId("proof-del").count()).toBe(0);
    await 项.first().getByTestId("proof-del").click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "删凭证"));
    expect((await 调用(page)).find((c) => c[0] === "删凭证")).toEqual(["删凭证", "f1", "p1"]);
  } finally { await page.close(); }
});

it("上传：txt 当场拒（不发请求）；服务端失败说原因并能重试（文件还在）；上传中再选文件不重复发请求", async () => {
  let 请求 = 0, 模式: "失败" | "慢成功" | "成功" = "失败";
  const { page } = await open(1280, "pay", 回款卡(凭证({ 能确认: false })), async (p) => {
    await p.route("**/api/proof-attachments**", async (r) => {
      请求++;
      if (模式 === "失败") return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "这笔回款已经确认，要改先请系统管理员撤销确认" }) });
      if (模式 === "慢成功") await new Promise((s) => setTimeout(s, 400));
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "n", name: "回单.pdf", mime: "application/pdf", size: 3 } }) });
    });
  });
  try {
    const 入 = page.getByTestId("pay-proof").first().getByTestId("proof-file-input");
    await 入.setInputFiles({ name: "说明.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
    expect(await page.getByTestId("proof-error").innerText()).toContain("只收图片");
    expect(请求).toBe(0);
    await 入.setInputFiles({ name: "回单.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
    await page.getByTestId("proof-error").filter({ hasText: "已经确认" }).waitFor();
    expect(请求).toBe(1);
    expect(await page.getByTestId("proof-error").innerText()).toContain("可以再点一次重试");
    模式 = "慢成功";
    await page.getByTestId("proof-retry").click();
    // 上传中：按钮转圈不可点，再选文件不发第二个请求
    await 入.setInputFiles({ name: "又一张.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).some((c) => c[0] === "列"));
    expect(请求).toBe(2);
    expect(await page.getByTestId("proof-error").count()).toBe(0);
  } finally { await page.close(); }
});

it("发票卡 1215A-27：结算已确认 → 不摆「改」只留「作废」和新增、有一句说明；含多个订单的票带「含 N 单」", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null, 结算已确认: true, 发票们: [票("i1", { 含订单数: 2, 整张票金额: 900 }), 票("i2")] }) });
  try {
    await page.getByTestId("invoice-row").first().waitFor();
    expect(await page.getByTestId("invoice-edit").count()).toBe(0);
    expect(await page.getByTestId("invoice-void").count()).toBe(2);
    expect(await page.getByTestId("invoice-add").count()).toBe(1);
    expect(await page.getByTestId("invoice-confirmed-tip").innerText()).toContain("作废");
    expect(await page.getByTestId("invoice-multi").innerText()).toContain("含 2 单");
    expect(await page.getByTestId("invoice-no").first().innerText()).toBe("Noi1");
  } finally { await page.close(); }
});

it("发票卡 1215A-27：声明含几个订单要填含几单和整张票金额才能保存，随结果带到服务端；超开提醒原样显示", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null }) });
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: true, id: "n9", 提醒: "已开票金额超过可开票金额，请核对；仍可保存。" } }; });
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票金额").fill("100");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    await page.getByLabel("发票号码").fill("NO-9");
    const 存 = page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ });
    await page.getByLabel("这张票含多个订单").check();
    expect(await 存.isDisabled()).toBe(true);
    await page.getByLabel("含几个订单").fill("3");
    expect(await 存.isDisabled()).toBe(true);
    await page.getByLabel("整张票金额").fill("300");
    expect(await 存.isDisabled()).toBe(false);
    await 存.click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 0);
    expect((await 调用(page))[0]).toEqual(["建", "p1", { amount: 100, currency: "CNY", invoiceDate: 日(4), invoiceNo: "NO-9", orderCount: 3, invoiceTotal: 300 }]);
    expect(await page.getByTestId("invoice-over-tip").innerText()).toBe("已开票金额超过可开票金额，请核对；仍可保存。");
  } finally { await page.close(); }
});

it("发票卡 1215A-29：没勾含多个订单不摆含几单 / 整张金额；保存键点不了写明还差什么；同号在别的订单录过先列清单、核对后带标记再存", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null }) });
  try {
    await page.getByTestId("invoice-add").click();
    expect(await page.getByLabel("含几个订单").count()).toBe(0);
    expect(await page.getByLabel("整张票金额").count()).toBe(0);
    expect(await page.getByTestId("invoice-missing").innerText()).toContain("发票号码要填");
    await page.getByLabel("发票号码").fill("NO-7");
    await page.getByLabel("发票金额").fill("100");
    expect(await page.getByTestId("invoice-missing").innerText()).toBe("还差：开票日期要选");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    expect(await page.getByTestId("invoice-missing").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: false, error: "这个号码在别的订单已经录过，请财务核对下面的订单后再存", 需核对: [{ 订单名: "编造订单甲", 登记人: "测试财务甲", 在回收站: true, 在公海: false }, { 订单名: "编造订单乙", 登记人: "测试财务乙", 在回收站: false, 在公海: false }], 核对指纹: "指纹甲" } }; });
    await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
    await page.getByTestId("invoice-cross-check").waitFor();
    const 行 = await page.getByTestId("invoice-cross-row").allInnerTexts();
    expect(行).toEqual(["「编造订单甲」（在回收站） · 登记人 测试财务甲", "「编造订单乙」 · 登记人 测试财务乙"]);
    expect(await page.getByTestId("invoice-cross-check").innerText()).toContain("同一张票分录前核对");
    await page.getByTestId("invoice-cross-confirm").click();
    await page.waitForFunction(() => ((window as unknown as W).__calls ?? []).length > 1);
    const 调 = await 调用(page);
    expect(调[0]).toEqual(["建", "p1", { amount: 100, currency: "CNY", invoiceDate: 日(4), invoiceNo: "NO-7" }]);
    expect(调[1]).toEqual(["建", "p1", { amount: 100, currency: "CNY", invoiceDate: 日(4), invoiceNo: "NO-7", crossChecked: "指纹甲" }]);
  } finally { await page.close(); }
});

const 传多张 = async (场景: Record<string, "成功" | "拒" | "断网">, 文件们: { name: string; mimeType: string; buffer: Buffer }[]) => {
  const 收到: string[] = [];
  const 场 = { ...场景 };
  const { page } = await open(1280, "pay", 回款卡(凭证({ 能确认: false })), async (p) => {
    await p.route("**/api/proof-attachments**", async (r) => {
      const 名 = new URL(r.request().url()).searchParams.get("name") ?? "";
      收到.push(名);
      if (场[名] === "断网") return r.abort("failed");
      if (场[名] === "拒") return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "服务端说这张不收" }) });
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "n", name: 名, mime: "application/pdf", size: 3 } }) });
    });
  });
  const 入 = page.getByTestId("pay-proof").first().getByTestId("proof-file-input");
  await 入.setInputFiles(文件们);
  await page.getByTestId("proof-error").waitFor();
  return { page, 收到, 场 };
};
const 好pdf = (n: string) => ({ name: n, mimeType: "application/pdf", buffer: Buffer.from("%PDF") });

it("传多张：中间一张格式不对，其余照传；最后列出没传上的和原因，没有重试", async () => {
  const { page, 收到 } = await 传多张({ "甲.pdf": "成功", "丙.pdf": "成功" }, [好pdf("甲.pdf"), { name: "乙.txt", mimeType: "text/plain", buffer: Buffer.from("x") }, 好pdf("丙.pdf")]);
  try {
    expect(收到).toEqual(["甲.pdf", "丙.pdf"]);
    const 项 = await page.getByTestId("proof-fail-item").allInnerTexts();
    expect(项.length).toBe(1);
    expect(项[0]).toContain("乙.txt"); expect(项[0]).toContain("只收图片");
    expect(await page.getByTestId("proof-retry").count()).toBe(0);
  } finally { await page.close(); }
});

it("传多张：中间一张太大，其余照传；列出原因，没有重试（要换文件）", async () => {
  const { page, 收到 } = await 传多张({ "甲.pdf": "成功", "丙.pdf": "成功" }, [好pdf("甲.pdf"), { name: "乙.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(21 * 1024 * 1024) }, 好pdf("丙.pdf")]);
  try {
    expect(收到).toEqual(["甲.pdf", "丙.pdf"]);
    const 项 = await page.getByTestId("proof-fail-item").allInnerTexts();
    expect(项.length).toBe(1);
    expect(项[0]).toContain("乙.pdf"); expect(项[0]).toContain("超了");
    expect(await page.getByTestId("proof-retry").count()).toBe(0);
  } finally { await page.close(); }
});

it("传多张：服务端拒了一张，其余照传；重试只带没传上的", async () => {
  const { page, 收到, 场 } = await 传多张({ "甲.pdf": "成功", "乙.pdf": "拒", "丙.pdf": "成功" }, [好pdf("甲.pdf"), 好pdf("乙.pdf"), 好pdf("丙.pdf")]);
  try {
    expect(收到).toEqual(["甲.pdf", "乙.pdf", "丙.pdf"]);
    const 项 = await page.getByTestId("proof-fail-item").allInnerTexts();
    expect(项.length).toBe(1);
    expect(项[0]).toContain("乙.pdf"); expect(项[0]).toContain("服务端说这张不收");
    场["乙.pdf"] = "成功";
    await page.getByTestId("proof-retry").click();
    await page.getByTestId("proof-error").waitFor({ state: "detached" });
    expect(收到).toEqual(["甲.pdf", "乙.pdf", "丙.pdf", "乙.pdf"]);
  } finally { await page.close(); }
});

it("传多张：断网断了一张，其余照传；重试只带没传上的", async () => {
  const { page, 收到, 场 } = await 传多张({ "甲.pdf": "断网", "乙.pdf": "成功", "丙.pdf": "成功" }, [好pdf("甲.pdf"), 好pdf("乙.pdf"), 好pdf("丙.pdf")]);
  try {
    expect(收到).toEqual(["甲.pdf", "乙.pdf", "丙.pdf"]);
    const 项 = await page.getByTestId("proof-fail-item").allInnerTexts();
    expect(项.length).toBe(1);
    expect(项[0]).toContain("甲.pdf"); expect(项[0]).toContain("网络断了");
    场["甲.pdf"] = "成功";
    await page.getByTestId("proof-retry").click();
    await page.getByTestId("proof-error").waitFor({ state: "detached" });
    expect(收到).toEqual(["甲.pdf", "乙.pdf", "丙.pdf", "甲.pdf"]);
  } finally { await page.close(); }
});

it("发票卡 同号核对：核对后号码 / 金额 / 单数一变就清掉核对、回到普通保存键；再点保存不带旧指纹", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null }) });
  try {
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票号码").fill("NO-8");
    await page.getByLabel("发票金额").fill("100");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    await page.getByLabel("这张票含多个订单").check();
    await page.getByLabel("含几个订单").fill("3");
    await page.getByLabel("整张票金额").fill("900");
    const 回 = { ok: false, error: "这个号码在别的订单已经录过，请财务核对下面的订单后再存", 需核对: [{ 订单名: "编造订单甲", 登记人: "测试财务甲", 在回收站: false, 在公海: false }], 核对指纹: "指纹甲" };
    const 核对一遍 = async () => {
      await page.evaluate((r) => { (window as unknown as W).__回 = { 建: r }; }, 回);
      await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
      await page.getByTestId("invoice-cross-check").waitFor();
    };
    const 改后 = [
      async () => page.getByLabel("发票号码").fill("NO-9"),
      async () => page.getByLabel("发票金额").fill("200"),
      async () => page.getByLabel("含几个订单").fill("4"),
    ];
    for (const 改 of 改后) {
      await 核对一遍();
      await 改();
      await page.getByTestId("invoice-cross-check").waitFor({ state: "detached" });
      expect(await page.getByTestId("invoice-cross-confirm").count()).toBe(0);
      expect(await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).count()).toBe(1);
    }
    const 调 = (await 调用(page)) as unknown[][];
    for (const c of 调) expect(JSON.stringify(c[2])).not.toContain("crossChecked");
  } finally { await page.close(); }
});

it("发票卡 1215A-27：出界面截图（设了环境变量才写文件；编造数据，1280 宽）", async () => {
  const 目录 = process.env.AMT2_SHOT_DIR;
  if (!目录) return;
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null, 结算已确认: true, 发票们: [票("i1", { 含订单数: 2, 整张票金额: 900, 发票号码: "24000000000000000001" }), 票("i2", { amount: 600, 发票号码: "24000000000000000002", 附件数: 1 }), 票("i3", { 已作废: true, 作废原因: "开错了", 作废人: "测试财务乙", 作废时刻: 刻(10), amount: 999, 发票号码: "24000000000000000003" })], 合计: [{ 币种: "CNY", 数: 1000 }] }) });
  try {
    await page.getByTestId("invoice-row").first().waitFor();
    fs.mkdirSync(目录, { recursive: true });
    await page.screenshot({ path: path.join(目录, "发票卡-确认后.png"), fullPage: true });
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票号码").fill("24000000000000000009");
    await page.getByLabel("这张票含多个订单").check();
    await page.screenshot({ path: path.join(目录, "发票卡-新增含多订单.png"), fullPage: true });
  } finally { await page.close(); }
});

it("回款卡「删除 / 记一笔」：财务（页面不可改、服务端给能管回款）有；普通只读没有；负责人有；旗不给时旧口径照旧", async () => {
  const 数 = async (props: object) => {
    const { page } = await open(1280, "pay", props);
    try {
      await page.getByText("当前回款").waitFor();
      return { 删: await page.getByRole("button", { name: "删除" }).count(), 记: await page.getByRole("button", { name: /记一笔/ }).count() };
    } finally { await page.close(); }
  };
  // r1 没确认、r2 已确认：未确认的那笔才有删除
  expect(await 数(回款卡(凭证({ 能管回款: true }), false))).toEqual({ 删: 1, 记: 1 });
  expect(await 数(回款卡(凭证({ 能管回款: false }), false))).toEqual({ 删: 0, 记: 0 });
  expect(await 数(回款卡(凭证({ 能管回款: true }), true))).toEqual({ 删: 1, 记: 1 });
  expect(await 数(回款卡(凭证(), true))).toEqual({ 删: 1, 记: 1 });
});

it("发票卡 小账9：390 宽保存被拦，原因写在按钮上方一行、不盖勾选行；改任何一格后收掉", async () => {
  const { page } = await open(390, "inv", { 数据: 发票卡({ 核对话: null }) });
  try {
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票号码").fill("NO-9");
    await page.getByLabel("发票金额").fill("100");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: false, error: "结算已确认：发票不能直接改，请先作废再新增" } }; });
    await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
    const 条 = page.getByTestId("invoice-form").getByRole("alert");
    await 条.waitFor();
    expect(await 条.innerText()).toContain("结算已确认");
    const 条框 = (await 条.boundingBox())!;
    const 勾框 = (await page.getByLabel("这张票含多个订单").boundingBox())!;
    const 钮框 = (await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).boundingBox())!;
    expect(条框.y).toBeGreaterThanOrEqual(勾框.y + 勾框.height - 1);
    expect(条框.y + 条框.height).toBeLessThanOrEqual(钮框.y + 1);
    await page.getByLabel("发票号码").fill("NO-91");
    expect(await page.getByTestId("invoice-form").getByRole("alert").count()).toBe(0);
  } finally { await page.close(); }
});

it("发票卡 小修1：核对后点「已核对，继续保存」再被拒，红字在该键上方、全卡只一处；清单又变时换成最新清单、不重复报错", async () => {
  const { page } = await open(1280, "inv", { 数据: 发票卡({ 核对话: null }) });
  try {
    await page.getByTestId("invoice-add").click();
    await page.getByLabel("发票号码").fill("NO-7");
    await page.getByLabel("发票金额").fill("100");
    await page.getByLabel("开票日期").fill(日(4)); await page.keyboard.press("Enter");
    const 要核对 = (名: string[]) => ({ ok: false, error: "这个号码在别的订单已经录过，请财务核对下面的订单后再存", 需核对: 名.map((n) => ({ 订单名: n, 登记人: "测试财务甲", 在回收站: false, 在公海: false })), 核对指纹: "指纹" + 名.length });
    await page.evaluate((r) => { (window as unknown as W).__回 = { 建: r }; }, 要核对(["编造订单甲"]));
    await page.getByTestId("invoice-form").getByRole("button", { name: /保\s*存/ }).click();
    await page.getByTestId("invoice-cross-check").waitFor();
    // 清单又变：换成最新的两行、没有红字
    await page.evaluate((r) => { (window as unknown as W).__回 = { 建: r }; }, 要核对(["编造订单甲", "编造订单乙"]));
    await page.getByTestId("invoice-cross-confirm").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="invoice-cross-row"]').length === 2);
    expect(await page.getByTestId("invoice-form").getByRole("alert").count()).toBe(0);
    // 别的原因被拒：红字在「已核对，继续保存」上方，全卡只一处
    await page.evaluate(() => { (window as unknown as W).__回 = { 建: { ok: false, error: "结算已确认：发票不能直接改，请先作废再新增" } }; });
    await page.getByTestId("invoice-cross-confirm").click();
    const 条 = page.getByTestId("invoice-form").getByRole("alert");
    await 条.waitFor();
    expect(await 条.count()).toBe(1);
    expect(await page.getByText("结算已确认：发票不能直接改，请先作废再新增").count()).toBe(1);
    const 条框 = (await 条.boundingBox())!;
    const 单框 = (await page.getByTestId("invoice-cross-row").last().boundingBox())!;
    const 钮框 = (await page.getByTestId("invoice-cross-confirm").boundingBox())!;
    expect(条框.y).toBeGreaterThanOrEqual(单框.y + 单框.height - 1);
    expect(条框.y + 条框.height).toBeLessThanOrEqual(钮框.y + 1);
  } finally { await page.close(); }
});

it("补上汇率后「还没有汇率」那句当场消失；别的拦下原因照留", async () => {
  const 缺 = "这笔外币回款还没有汇率，请先补汇率再确认";
  const 别 = "只有财务或系统管理员能确认回款";
  for (const [原因, 留] of [[缺, 0], [别, 1]] as const) {
    const 款 = (fxRate: number | null) => ({ ...回款卡(凭证()), 回款们: [{ ...回款们[0], currency: "USD", fxRate, fxRateDay: null, fxSource: null, fxManual: false, fxManualReason: null }] });
    const { page, errors } = await open(1280, "pay", 款(null));
    try {
      await page.evaluate((e) => { (window as unknown as W).__回 = { 确认: { ok: false, error: e } }; }, 原因);
      await page.getByTestId("pay-confirm").click();
      await page.getByTestId("pay-proof-error").waitFor();
      await page.evaluate((p) => (window as unknown as W).__render("pay", p), 款(7.1));
      await page.getByText("7.1", { exact: false }).first().waitFor();
      expect(await page.getByTestId("pay-proof-error").count(), 原因).toBe(留);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("页面还是旧汇率时服务端回「还没有汇率」：红字留着并刷新；之后汇率从没有变有才清", async () => {
  const 缺 = "这笔外币回款还没有汇率，请先补汇率再确认";
  const 款 = (fxRate: number | null) => ({ ...回款卡(凭证()), 回款们: [{ ...回款们[0], currency: "USD", fxRate, fxRateDay: null, fxSource: null, fxManual: false, fxManualReason: null }] });
  const { page, errors } = await open(1280, "pay", 款(7.1));
  try {
    await page.evaluate((e) => { (window as unknown as W).__回 = { 确认: { ok: false, error: e } }; }, 缺);
    await page.getByTestId("pay-confirm").click();
    await page.waitForFunction(() => (window as unknown as { __刷新?: number }).__刷新! >= 1, null, { timeout: 5000 });
    expect(await page.getByTestId("pay-proof-error").innerText()).toContain(缺);
    await page.evaluate((p) => (window as unknown as W).__render("pay", p), 款(null));
    await page.waitForFunction(() => !document.querySelector("#root")?.textContent?.includes("7.1")); // 等这一屏真画出来，免得和下一次渲染并成一次
    expect(await page.getByTestId("pay-proof-error").count()).toBe(1);
    await page.evaluate((p) => (window as unknown as W).__render("pay", p), 款(7.2));
    await page.getByTestId("pay-proof-error").waitFor({ state: "detached", timeout: 5000 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("当前回款和回款% 减掉已确认的退款，旁边写「已退」；没有退款照旧", async () => {
  const 已退 = [{ paymentId: "r2", currency: "CNY", amount: 300 }];
  const { page, errors } = await open(1280, "pay", 回款卡(凭证()));
  try {
    const 合 = page.locator(".pd-pay-sum");
    await 合.waitFor();
    expect(await 合.innerText()).toContain("1,300");
    expect(await page.getByTestId("pay-refunded").count()).toBe(0);
    await page.evaluate((p) => (window as unknown as W).__render("pay", p), { ...回款卡(凭证()), 已退 });
    await page.getByTestId("pay-refunded").waitFor();
    expect(await page.getByTestId("pay-refunded").innerText()).toMatch(/已退.*300/);
    await page.waitForFunction(() => document.querySelector(".pd-pay-total")?.textContent?.includes("1,000"));
    await page.evaluate((p) => (window as unknown as { __行: (p: object) => void }).__行(p), { 企业版: true, 成交钱: { contractAmount: 2000, contractCurrency: "CNY" }, 回款们, 回款已退: 已退 });
    await page.getByTestId("proj-pay-refunded").waitFor();
    const 行 = await page.locator("#root").innerText();
    expect(行).toContain("1,000");
    expect(行).toContain("50%");
    expect(行).toMatch(/已退.*300/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
