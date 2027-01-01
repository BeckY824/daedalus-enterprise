import { 认收款 } from "@/packs/finance/lib/local-ocr/receipt";
import { 北京日 } from "./helpers/beijing-date";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 到账截图认金额（T-1182）：认完三格原样，点「用这个」才填；真浏览器、固定数据、390 宽。文本都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "receipt-shot", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)proof-actions$/, `const f=${空跑};export const 退回凭证Action=f,建发票Action=f,改发票Action=f,作废发票Action=f,记手续费Action=async()=>({ok:true}),确认回款Action=f,撤销回款确认Action=f,删凭证Action=f,列凭证Action=f;`);
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 删回款=f,手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;export const 记回款=async(...a)=>{(window.__calls||=[]).push(a);if(window.__gate)await window.__gate;return window.__拒?{ok:false,error:'编的拒绝'}:{ok:true,id:'p1'}};`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectPaymentsCard} from '@/packs/finance/ui/projects/id/finance/PaymentsCard';
    const root=createRoot(document.getElementById('root'));
    window.__render=(props)=>root.render(<ConfigProvider locale={zhCN}><App><ProjectPaymentsCard {...props}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/projects/[id]/proof-card.css"), "utf8");
type W = typeof globalThis & { __calls?: unknown[][]; __render: (p: object) => void };
const T0 = 1_900_000_000_000;
const 日 = (n: number) => 北京日(T0 + n * 86_400_000);
const 凭证 = (板块: boolean) => ({ 各笔: {}, 能确认: false, 能撤销: false, 能传: true, 能管回款: true, 我: { id: "me", 系统管理员: false }, ...(板块 ? { 板块: true } : {}), 到账截图: true });
const 图 = { name: "shot.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8]) };

async function open(回: object | object[], 板块 = true, 开 = true) {
  let n = 0; const 回们 = Array.isArray(回) ? 回 : [回];
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const 传了: string[] = [];
  await page.route("http://proof.test/**", r => {
    const u = r.request().url();
    if (u.includes("/api/receipt-ocr")) {
      // 开没开的探测；识别请求按次序回，带「慢」的压着不回
      if (r.request().method() === "GET") return r.fulfill({ status: 开 ? 200 : 404, body: "" });
      const { 慢, ...j } = 回们[Math.min(n++, 回们.length - 1)] as { 慢?: number };
      return new Promise((s) => setTimeout(s, 慢 ?? 0)).then(() => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ...j }) }));
    }
    if (u.includes("/api/proof-attachments")) { 传了.push(u); return r.fulfill({ contentType: "application/json", body: "{}" }); }
    return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
  });
  await page.goto("http://proof.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((p) => (window as unknown as W).__render(p as object), { projectId: "p", 回款们: [], 能改: true, 默认: "CNY", 凭证: 凭证(板块) });
  return { page, errors, 传了 };
}
const 选图 = (page: Page) => page.locator('input[type="file"][data-testid="receipt-file"]').setInputFiles(图);
const 金额框 = (page: Page) => page.getByLabel("回款金额");

const 认 = (...行: string[]) => ({ 认到: 认收款(行) });
const 日框 = (page: Page) => page.getByLabel("回款时间");
const 态 = async (p: Page) => `${await 金额框(p).inputValue()}|${await p.locator(".ant-select").first().textContent()}|${await 日框(p).inputValue()}`;
const 传图 = async (page: Page) => { const w = page.waitForResponse((r) => r.url().includes("receipt-ocr") && r.request().method() === "POST"); await 选图(page); await w; await page.getByRole("button", { name: "移除" }).waitFor(); await page.waitForTimeout(60); };
const 记钮 = (page: Page) => page.getByRole("button", { name: "记一笔" });
const 记过 = async (page: Page) => ((await page.evaluate(() => (window as unknown as W).__calls)) ?? []).map((c) => c[1] as { amount: number; currency: string; paidAt: string });
const 移除 = (page: Page) => page.getByRole("button", { name: "移除" }).click();
const 用钱 = (page: Page, i = 0) => page.getByTestId("receipt-amount").nth(i).getByRole("button", { name: "用这个" }).click();
const 用日 = (page: Page) => page.getByTestId("receipt-date").first().getByRole("button", { name: "用这个" }).click();
const 美 = () => 认("转账成功", "金额 US$ 500.00", `到账时间 ${日(-3)}`);
const 无币 = () => 认("转账成功", "金额 ¥800.00");

const 审查文本: string[][] = [
 [`Payment successful`,`Amount QAR 1,000.00`],
 [`转账成功`,`Amount CNH 1,000.00`],
 [`转账成功`,`Amount KWD 1,000.00`],
 [`转账成功`,`到账金额 1,000.00 北欧克朗`],
 [`转账成功`,`Amount Rs. 1,000.00`],
 [`转账成功`,`₦1,000.00`],
 [`转账成功`,`₪1,000.00`],
 [`转账成功`,`Amount 1,000.00 dirhams`],
 [`轉賬成功`,`金額 HK$5萬`],
 [`转账成功`,`转账金额 5w`],
 [`转账成功`,`¥1,234`,`.56`],
 [`转账成功`,`¥12`,`,345.00`],
 [`12.20 14:30`,`收款成功`],
 [`转账成功`,`地址 5号楼2单元1201`],
 [`轉賬成功`,`手續費 HK$50.00`],
 [`轉賬成功`,`可用餘額 HK$5,000.00`],
 [`處理中`,`轉賬金額 HK$1,000.00`],
 [`交易失敗`,`HK$1,000.00`],
 [`待付款`,`¥500.00`],
 [`交易已取消`,`¥500.00`],
 [`Payment declined`,`USD 500.00`],
 [`转账成功`,`金额 ¥500.00`,`付款时间 ${日(-3)}`,`预计到账 ${日(5)}`],
 [`转账成功`,`金额 USD 500.00`,`交易日期 ${日(-3)}`,`预计到账时间`,`${日(5)}`],
 [`转账没有成功`,`¥500.00`],
 [`您的付款未能成功`,`付款金额 ¥500.00`],
 [`制单成功`,`等待复核`,`转账金额 ¥50,000.00`],
 [`指令已成功提交`,`银行审核中`,`转账金额 ¥5,000.00`],
 [`下单成功`,`¥500.00`],
 [`资金已成功退还`,`¥500.00`],
 [`交易完成`,`已原路返还`,`¥500.00`],
 [`We have received your request`,`Amount USD 5,000.00`],
 [`No payment received`,`Amount USD 500.00`],
 [`Transfer isn't completed yet`,`USD 500.00`],
 [`¥5,000.00`,`收款方 成功科技有限公司`],
 [`Transfer initiated successfully`,`Under review`,`USD 5,000.00`],
 [`申請已成功`,`審核中`,`HK$1,000.00`],
 [`Payment successful`,`Amount 1,000.00`,`Try our new app`],
 [`转账成功`,`金额 1,000.00`,`pay.example.com/index.php`],
 [`转账成功`,`金额 1,000.00`,`附言 CAD图纸设计费`],
 [`转账成功`,`币种 某国卢布`,`金额 1,000.00`],
 [`转账成功`,`币种 某国迪拉姆`,`金额 1,000.00`],
 [`Payment successful`,`Currency Egyptian Pound`,`Amount £1,000.00`],
 [`转账成功`,`金额 1,000.00 元`,`币种：美 元`],
 [`转账成功`,`金额 1,000.00 美 元`],
 [`Payment successful`,`Amount $1,000.00`,`Beneficiary HKD savings account`],
 [`转账成功`,`¥120,000`,`收款行 三井住友银行（日本）`],
 [`振込成功`,`振込金額 ¥120,000`],
 [`转账成功`,`JP¥120,000`],
 [`转账成功`,`汇出 EUR 900.00`,`到账 USD 980.00`],
 [`Payment successful`,`$1,000.00`],
 [`Payment successful`,`MX$1,000.00`],
 [`转账成功`,`币种 USDT`,`金额 1,000.00`],
 [`Payment successful`,`U S$500.00`],
 [`转账成功`,`¥500:00`],
 [`转账成功`,`到账金额 USD 1500:00`],
 [`转账成功`,`¥1,234.`,`56`],
 [`转账成功`,`¥1,O00.00`],
 [`转账成功`,`¥1000.O0`],
 [`转账成功`,`¥5O0.00`],
 [`转账成功`,`¥l,000.00`],
 [`转账成功`,`金额：￥１，２３４．５０`],
 [`转账成功`,`¥1,234。56`],
 [`Payment successful`,`EUR 1.234,56`],
 [`Payment successful`,`EUR 1.234`],
 [`转账成功`,`¥1.000.00`],
 [`转账成功`,`USD 1 234.56`],
 [`转账成功`,`单位（万元）`,`金额 ¥5.00`],
 [`汇款成功`,`单位：港币万元`,`汇款金额 HKD 500.00`],
 [`转账成功`,`到账金额 人民币万元`,`5.00`],
 [`Payment successful`,`Amount (in thousands)`,`USD 500.00`],
 [`转账成功`,`¥5千`],
 [`转账成功`,`账户结余`,`¥5,000.00`],
 [`收款成功`,`今日累计收款`,`¥12,000.00`],
 [`转账成功`,`合同金额`,`¥100,000.00`],
 [`收款成功`,`剩余未收`,`¥7,000.00`],
 [`Payment successful`,`Tax`,`USD 5.00`],
 [`转账成功`,`¥5.00`,`手续费`,`¥1,000.00`,`到账金额`],
 [`转账成功`,`到账金额 USD 985.00`,`手续费`,`USD 15.00`],
 [`转账成功`,`应收 USD 10,000.00`,`本次到账 USD 3,000.00`],
 [`转账成功`,`¥500.00`,`交易时间 ${日(-3)}`,`资金将于${日(5)}到账`],
 [`转账成功`,`¥500.00`,`预估到账 ${日(5)}`],
 [`转账成功`,`¥500.00`,`最迟 ${日(5)} 到账`],
 [`Payment successful`,`USD 500.00`,`Will be credited on ${日(5)}`],
 [`转账成功`,`¥500.00`,`到账时间 ${日(-3).slice(0,-1)}O 10:30`],
 [`转账成功`,`¥500.00`,`到账时间 ${日(-3).slice(0,-1)} 0`],
 [`转账成功`,`¥500.00`,`到账时间 ${日(-3)}10:30`],
 [`到账通知`,`打印日期 ${日(5)}`,`¥500.00`,`转账成功`],
 [`转账成功`,`¥500.00`,`到账 05/06`],
 [`微信支付`,`收款成功`,`¥88.00`,`到账时间 ${日(-3)} 10:30`],
 [`Payment successful`,`Amount USD 1,280.50`,`Transaction date ${日(-3)}`],
];

it("审查两轮的触发文本全跑一遍：认完金额、币种、日期三格原样", async () => {
  const { page, errors, 传了 } = await open(审查文本.map((行) => 认(...行)));
  const 原 = await 态(page);
  for (const 行 of 审查文本) {
    await 传图(page);
    expect(await 态(page), 行.join(" / ")).toBe(原);
  }
  expect(await 记钮(page).isEnabled()).toBe(false);
  expect(传了).toEqual([]);
  expect(errors).toEqual([]);
  await page.close();
}, 90_000);

it("不像到账的顶上提醒，候选照列；单位、断行、冒号只列原文不给按钮", async () => {
  const { page } = await open([认("审核中", "金额 USD 500.00"), 认("转账成功", "单位(万元)", "金额 5.00"), 认("转账成功", "¥1,234.", "56"), 认("转账成功", "¥500:00"), 美()]);
  await 传图(page);
  await page.getByText("看着不像已到账，请核对").waitFor();
  expect(await page.getByRole("button", { name: "用这个" }).count()).toBe(1);
  for (let i = 0; i < 3; i++) {
    await 传图(page);
    expect(await page.getByTestId("receipt-amount").count(), `第 ${i} 张`).toBeGreaterThan(0);
    expect(await page.getByRole("button", { name: "用这个" }).count(), `第 ${i} 张`).toBe(0);
  }
  await 传图(page);
  expect(await page.getByText("看着不像已到账，请核对").count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.close();
});

it("点「用这个」只变那一格；没写币种清成请选、记一笔按不了；移除退回点之前的值", async () => {
  const { page } = await open([美(), 无币()]);
  const 原 = await 态(page);
  await 传图(page);
  await 用日(page);
  await expect.poll(() => 态(page), { timeout: 10_000 }).toBe(`|${原.split("|")[1]}|${日(-3)}`);
  await 用钱(page);
  await expect.poll(() => 态(page), { timeout: 10_000 }).toMatch(/^500[.0]*\|USD[^|]*\|/);
  await 移除(page);
  await expect.poll(() => 态(page), { timeout: 10_000 }).toBe(原);
  await 传图(page);
  await 用钱(page);
  await expect.poll(() => 态(page), { timeout: 10_000 }).toMatch(/^800[.0]*\|请选币种\|/);
  expect(await 记钮(page).isEnabled()).toBe(false);
  await 移除(page);
  await expect.poll(() => 态(page), { timeout: 10_000 }).toBe(原);
  await page.close();
});

it("换图退回点填的；点填后又手改算人敲的，币种跟着留下", async () => {
  const { page } = await open([美(), 认("转账成功", "金额 1,000.00")]);
  const 原 = await 态(page);
  await 传图(page); await 用钱(page); await 传图(page);
  expect(await 态(page)).toBe(原);
  await 移除(page);
  await 金额框(page).fill("7"); await 金额框(page).blur();
  const 敲 = await 态(page);
  await 传图(page); await 用钱(page); await 移除(page);
  expect(await 态(page)).toBe(敲);
  const b = await open([美(), 无币()]);
  await 传图(b.page); await 用钱(b.page);
  await 金额框(b.page).fill("600"); await 金额框(b.page).blur();
  await 传图(b.page);
  expect(await 态(b.page)).toMatch(/^600[.0]*\|USD/);
  await b.page.close(); await page.close();
});

it("点填后手改金额再记：币种跟着这个数记下，记成后退回；移除、换图时还配着；亲手选的币种不退", async () => {
  const { page } = await open(美());
  const 原 = await 态(page);
  await 传图(page); await 用钱(page);
  await 金额框(page).fill("600"); await 金额框(page).blur();
  await 移除(page);
  expect(await 态(page)).toMatch(/^600[.0]*\|USD/);
  await 记钮(page).click();
  await expect.poll(async () => (await 记过(page))[0]).toMatchObject({ amount: 600, currency: "USD" });
  await expect.poll(async () => (await 态(page)).split("|")[1]).toBe(原.split("|")[1]);
  await 传图(page); await 用钱(page);
  await page.getByLabel("回款币种").click(); await page.keyboard.type("EUR"); await page.keyboard.press("Enter");
  await expect.poll(async () => (await 态(page)).split("|")[1]).toContain("EUR");
  await 金额框(page).fill("700"); await 金额框(page).blur();
  await 记钮(page).click();
  await expect.poll(async () => (await 记过(page))[1]).toMatchObject({ amount: 700, currency: "EUR" });
  await page.waitForTimeout(150);
  expect((await 态(page)).split("|")[1]).toContain("EUR");
  await page.close();
});

it("记成功后传原图，点填的币种、日期退回", async () => {
  const { page, 传了 } = await open(美());
  const 原 = await 态(page);
  await 传图(page); await 用钱(page); await 用日(page);
  await 记钮(page).click();
  await expect.poll(() => 传了.length).toBe(1);
  expect((await 记过(page))[0]).toMatchObject({ amount: 500, currency: "USD", paidAt: 日(-3) });
  await expect.poll(() => 态(page)).toBe(原);
  await page.close();
});

it("存的那会儿改了金额：存成后改过的留、没改的清，截图照传；被拒全留着（T-1897）", async () => {
  for (const 拒 of [false, true]) {
    const { page, 传了, errors } = await open(美());
    const 流水框 = page.getByLabel("回单流水号"), 付款框 = page.getByLabel("付款方");
    await 传图(page); await 用钱(page);
    const 点后 = (await 态(page)).split("|").slice(1);
    await 流水框.fill("NO-1");
    await page.evaluate((x) => { const w = window as unknown as { __拒: boolean; __gate: Promise<void>; __放: () => void }; w.__拒 = x; w.__gate = new Promise<void>((r) => { w.__放 = r; }); }, 拒);
    await 记钮(page).click();
    await expect.poll(async () => (await 记过(page)).length).toBe(1);
    await 金额框(page).fill("600"); await 金额框(page).blur();
    await 付款框.fill("编的付款方");
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    if (拒) await page.getByText("编的拒绝").first().waitFor();
    else await expect.poll(() => 流水框.inputValue()).toBe("");
    expect(await 金额框(page).inputValue()).toMatch(/^600[.0]*$/);
    expect(await 付款框.inputValue()).toBe("编的付款方");
    expect((await 态(page)).split("|").slice(1), "金额留下了，点填的币种、日期跟着它").toEqual(点后);
    expect(await 流水框.inputValue()).toBe(拒 ? "NO-1" : "");
    await expect.poll(() => 传了.length).toBe(拒 ? 0 : 1);
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("存的那会儿点另一个金额「用这个」，存成后再传凭证图，币种不换；下一笔记成才退回（T-1897）", async () => {
  const { page } = await open([认("转账成功", "汇出 USD 900.00", "到账 USD 980.00"), { 认到: null, 提示: "没认出，请手填" }]);
  await 传图(page); await 用钱(page, 0);
  await page.evaluate(() => { const w = window as unknown as { __gate: Promise<void>; __放: () => void }; w.__gate = new Promise<void>((r) => { w.__放 = r; }); });
  await 记钮(page).click();
  await expect.poll(async () => (await 记过(page)).length).toBe(1);
  await 用钱(page, 1);
  const 点后 = await 态(page);
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  await page.getByRole("button", { name: "移除" }).waitFor({ state: "detached" });
  expect(await 态(page), "存成后").toBe(点后);
  await 传图(page);
  expect(await 态(page), "再传图后").toBe(点后);
  await 记钮(page).click();
  await expect.poll(async () => (await 记过(page)).length).toBe(2);
  expect((await 记过(page))[1].currency, "留下的那笔按美元记").toBe("USD");
  await expect.poll(async () => (await 态(page)).split("|")[1], { message: "记成后退回默认币" }).toContain("人民币");
  await page.close();
});

/** 存的那会儿换了金额留下一笔，再传第二张图 */
async function 留下一笔(第二张: object) {
  const r = await open([认("转账成功", "汇出 USD 900.00", "到账 USD 980.00", `到账时间 ${日(-3)}`), 第二张]);
  const { page } = r, 原 = await 态(page);
  await 传图(page); await 用钱(page, 0); await 用日(page);
  await page.evaluate(() => { const w = window as unknown as { __gate: Promise<void>; __放: () => void }; w.__gate = new Promise<void>((z) => { w.__放 = z; }); });
  await 记钮(page).click();
  await expect.poll(async () => (await 记过(page)).length).toBe(1);
  await 用钱(page, 1);
  const 点后 = await 态(page);
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  await page.getByRole("button", { name: "移除" }).waitFor({ state: "detached" });
  await 传图(page);
  expect(await 态(page), "再传图后").toBe(点后);
  return { page, 原, 点后 };
}
it("审120甲：留下的金额，新图上点金额再移除，币种要回美元", async () => {
  const { page, 点后 } = await 留下一笔(认("转账成功", "到账 EUR 700.00"));
  await 用钱(page); await 移除(page); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(点后);
});
it("审120乙：留下的金额，新图上点日期再移除，日期要回留下的那天", async () => {
  const { page, 点后 } = await 留下一笔(认("转账成功", "到账 EUR 700.00", `到账时间 ${日(-9)}`));
  await 用日(page); await 移除(page); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(点后);
});
it("审120丙：留下的金额清空后移除，币种和日期都退回", async () => {
  const { page, 原 } = await 留下一笔({ 认到: null, 提示: "没认出" });
  await 金额框(page).fill(""); await 金额框(page).blur(); await 移除(page); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(原);
});
it("审120丁：没存过，手敲改金额后，新图上点金额再移除，币种要回美元", async () => {
  const { page } = await open([美(), 认("转账成功", "到账 EUR 700.00")]);
  await 传图(page); await 用钱(page);
  await 金额框(page).fill("600"); await 金额框(page).blur();
  await 传图(page); const 前 = await 态(page);
  await 用钱(page); await 移除(page); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(前);
});

it("慢回来的上一张不盖当前这张", async () => {
  const { page } = await open([{ ...认("转账成功", "金额 111.00"), 慢: 600 }, 认("转账成功", "金额 222.00")]);
  await page.getByRole("button", { name: "传到账截图" }).waitFor();
  await 选图(page); await page.waitForTimeout(80); await 选图(page);
  await page.waitForTimeout(900);
  expect(await page.getByTestId("receipt-found").innerText()).toContain("222");
  expect(await page.getByTestId("receipt-found").innerText()).not.toContain("111");
  await page.close();
});

it("开关关着（接口 404）或板块关着：没有入口", async () => {
  for (const [板块, 开] of [[true, false], [false, true]] as const) {
    const { page } = await open(美(), 板块, 开);
    await 记钮(page).waitFor(); await page.waitForTimeout(200);
    expect(await page.locator('[data-testid="receipt-file"]').count()).toBe(0);
    await page.close();
  }
});

it("开关没随页面带下来：不发请求、不摆入口", async () => {
  const { page } = await open(美());
  await page.getByTestId("receipt-file").waitFor({ state: "attached" });
  const 发了: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/receipt-ocr")) 发了.push(r.url()); });
  await page.evaluate((p) => (window as unknown as W).__render(p as object), { projectId: "p2", 回款们: [], 能改: true, 默认: "CNY", 凭证: { ...凭证(true), 到账截图: undefined } });
  await page.waitForTimeout(300);
  expect(发了).toEqual([]);
  expect(await page.getByTestId("receipt-file").count()).toBe(0);
  await page.close();
});

it("审121甲：同一张图点金额、手改、再点、再手改、再点，记成后币种回默认", async () => {
  const { page } = await open(美());
  const 原 = await 态(page);
  await 传图(page);
  for (const v of ["600", "650"]) { await 用钱(page); await 金额框(page).fill(v); await 金额框(page).blur(); }
  await 用钱(page); await 记钮(page).click();
  await expect.poll(async () => (await 记过(page))[0]).toMatchObject({ amount: 500, currency: "USD" });
  await page.getByRole("button", { name: "移除" }).waitFor({ state: "detached" }); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(原);
});
it("审121乙：留下一笔，新图点金额后手改，再点金额记成，币种和日期回一开始的默认", async () => {
  const { page, 原 } = await 留下一笔(认("转账成功", "到账 EUR 700.00"));
  await 用钱(page); await 金额框(page).fill("650"); await 金额框(page).blur();
  await 用钱(page); await 记钮(page).click();
  await expect.poll(async () => (await 记过(page)).length).toBe(2);
  await page.getByRole("button", { name: "移除" }).waitFor({ state: "detached" }); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(原);
});
it("审121丙：留下一笔，新图点金额和日期，清空金额再移除，币种和日期都退回", async () => {
  const { page, 原 } = await 留下一笔(认("转账成功", "到账 EUR 700.00", `到账时间 ${日(-9)}`));
  await 用钱(page); await 用日(page); await 金额框(page).fill(""); await 金额框(page).blur();
  await 移除(page); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(原);
});
it("审121丁：没存过，点金额、手改、再点、清空、移除，币种回默认", async () => {
  const { page } = await open(美());
  const 原 = await 态(page);
  await 传图(page); await 用钱(page); await 金额框(page).fill("600"); await 金额框(page).blur();
  await 用钱(page); await 金额框(page).fill(""); await 金额框(page).blur();
  await 移除(page); await page.waitForTimeout(200);
  expect(await 态(page)).toBe(原);
});
