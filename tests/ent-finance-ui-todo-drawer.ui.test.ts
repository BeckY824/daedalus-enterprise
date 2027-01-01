/**
 * T-1077 财务待办右侧对照面板，真浏览器、固定数据：连点只发一次、确认后到下一条、没凭证先弹「选哪种」不跳走、失败停在原条、390 宽可用。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "todo-drawer", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const rec = "const rec=(n)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);await new Promise(r=>setTimeout(r,80));return (window.__回&&window.__回[n])||{ok:true}};";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/ViewAsContext$/, "export const 看别人时收=(C)=>C;export const useViewAs=()=>null;");
  stub(/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/(^|\/)ShipRelease$|InvoiceAskList$/, "export default ()=>null;");
  stub(/(^|\/)proof-actions$/, `${rec}export const 记手续费Action=async()=>({ok:true}),确认回款Action=rec('到账'),退回凭证Action=rec('退回'),建发票Action=rec('建票'),改发票Action=rec('改票'),作废发票Action=rec('作废票'),列凭证Action=rec('列证'),删凭证Action=rec('删证');`);
  // 结算块（T-1283 面板里办结算）带进来的项目页动作
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", `${rec}const 存=rec('填结算');export const 填项目结算=async(...a)=>{if(window.__断)throw new Error('net');return 存(...a)};export const 确认项目结算=rec('确认结算');export const 撤销项目结算确认=rec('撤结算');export const 改项目已开票金额=rec('改开票');`));
  stub(/board-fill-action$|\/project-actions$|project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `${rec}export const 编辑项目=rec('编辑'),改项目画像Action=rec('画像'),勾项目交付=rec('交付'),补填项目底价=rec('补底价');`);
  stub(/(^|\/)commission-actions$/, `${rec}export const 存项目底价=rec('存底价');`);
  stub(/(^|\/)payment-actions$/, `${rec}export const 录赢单日汇率=rec('录汇率'),重取赢单日汇率=rec('取汇率');`);
  stub(/(^|\/)refund-actions$/, `${rec}export const 确认退款=rec('退款'),退回退款Action=rec('退回'),确认取消Action=rec('取消');`);
  stub(/(^|\/)platform-actions$/, `${rec}export const 确认退货Action=rec('退货'),确认平台单取消Action=rec('平台取消');`);
  stub(/(^|\/)contract-change-actions$/, `${rec}export const 审变更Action=rec('合同');`);
  stub(/(^|\/)shipment-actions$/, "export const 批量放行动作=async()=>[];");
  stub(/todo-detail-actions$/, "export const 读待办详情Action=async(类,id)=>{await new Promise(r=>setTimeout(r,150));return {ok:true,原件叫:'到账凭证',原件:[],段:[{段:'首款',币种:'CNY',应收:5000,已收:0,还差:5000}],付款方:'编造付款方',到账日:'D',流水号:null,重号:null,原因:null,...((window.__详||{})[id]||{})}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Todo from '@/packs/finance/ui/invoicing/board/Todo';
    import TodoFocus from '@/packs/finance/ui/invoicing/board/TodoFocus';
    import {原因手写Provider} from '@/components/ReasonWriteGate';
    const root=createRoot(document.getElementById('root'));
    window.__render=(d)=>{const [类,id]=(new URLSearchParams(location.search).get('todo')||'').split(':');
      root.render(<ConfigProvider locale={zhCN}><App><原因手写Provider 门槛={window.__门槛??null}>{id&&<TodoFocus 类={类} id={id} 在/>}<Todo 数据={d}/></原因手写Provider></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + ["todo.css", "drawer.css"].map((f) => fs.readFileSync(path.resolve("src/packs/finance/ui/invoicing/board", f), "utf8")).join("");
const 行 = (id: string, n: number, 证 = true) => ({
  id, projectId: `p-${id}`, 客户: "编造客户", 项目: `编造项目${id}`, 金额: n, 币种: "CNY", 提人: "测试销售甲", 天: 1, 链: "/x", 能办: true,
  付款方: "编造付款方", 到账日: "D", 凭证: 证 ? [{ id: `f-${id}`, name: "回单.png" }] : [], 凭证退回过: false, 平台单: false,
});
const 数据 = (到账: object[]) => ({ 放行: [], 底价: [], 到账, 退款: [], 合同: [], 开票: [], 取消: [], 退货: [], 结算: [], 追款人们: [] });
type W = typeof globalThis & { __calls?: unknown[][]; __回?: Record<string, unknown>; __render: (d: object) => void };
async function open(width: number, 到账: object[]) {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://todo.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://todo.test"); await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((d) => (window as unknown as W).__render(d), 数据(到账));
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as W).__calls ?? []);
const 面板 = (page: Page) => page.locator(".ftd-drawer");
const 确认钮 = (page: Page, n: string) => 面板(page).getByRole("button", { name: `确认到账 ${n} 人民币` });
const 点行 = (page: Page, id: string) => page.getByRole("button", { name: `编造客户 · 编造项目${id}` }).click();

const 改详 = (page: Page, d: object) => page.evaluate((v) => { (window as unknown as { __详: object }).__详 = v; }, d);
const 重画 = (page: Page, d: object) => page.evaluate((v) => (window as unknown as W).__render(v), d);

it("数没到齐前点不了；连点只发一次；确认后到下一条，办完关面板", async () => {
  const { page, errors } = await open(1280, [行("甲", 5000), 行("乙", 6000)]);
  await 点行(page, "甲");
  await 面板(page).getByText("还剩 2 条").waitFor();
  expect(await 确认钮(page, "5,000").isDisabled()).toBe(true);
  await 确认钮(page, "5,000").dblclick();
  await 面板(page).getByText("还剩 1 条").waitFor();
  expect(await 确认钮(page, "6,000").isDisabled()).toBe(true);
  expect(await 调用(page)).toEqual([["到账", "甲", undefined, { 金额: 5000, 币种: "CNY" }]]);
  await 确认钮(page, "6,000").click();
  await 面板(page).waitFor({ state: "detached" });
  expect(await 调用(page)).toHaveLength(2);
  expect(errors).toEqual([]);
  await page.close();
});

it("刷新后按 id 找下一条，找不到取第一条", async () => {
  const { page } = await open(1280, [行("甲", 5000), 行("乙", 6000), 行("丙", 7000)]);
  await 点行(page, "甲");
  await 确认钮(page, "5,000").click();
  await 确认钮(page, "6,000").waitFor();
  await page.evaluate((d) => (window as unknown as W).__render(d), 数据([行("丙", 7000)]));
  await 确认钮(page, "7,000").waitFor();
  await page.close();
});

it("没凭证的先弹「选哪种」且不跳走；选了才到下一条", async () => {
  const { page } = await open(1280, [行("甲", 5000, false), 行("乙", 6000)]);
  await 点行(page, "甲");
  await 面板(page).getByText("没传原件").waitFor();
  await 确认钮(page, "5,000").click();
  await page.getByText("这笔回款还没有凭证").waitFor();
  expect(await 调用(page)).toEqual([]);
  await 面板(page).getByText("还剩 2 条").waitFor();
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "确认回款" }).click();
  await 确认钮(page, "6,000").waitFor();
  await page.close();
});

it("失败停在原条，原因摆在按钮旁；390 宽上下排、按钮固定在底部", async () => {
  const { page, errors } = await open(390, [行("甲", 5000), 行("乙", 6000)]);
  await page.evaluate(() => { (window as unknown as W).__回 = { 到账: { ok: false, error: "刚有人处理过" } }; });
  await 点行(page, "甲");
  await 确认钮(page, "5,000").click();
  await 面板(page).locator(".ftd-dr-foot").getByText("刚有人处理过").waitFor();
  await 面板(page).getByText("还剩 2 条").waitFor();
  expect(await 确认钮(page, "5,000").isEnabled()).toBe(true);
  const 原 = (await 面板(page).locator(".ftd-dr-files").boundingBox())!, 数 = (await 面板(page).locator(".ftd-dr-nums").boundingBox())!;
  expect(原.y).toBeGreaterThanOrEqual(数.y + 数.height);
  const 钮 = (await 确认钮(page, "5,000").boundingBox())!;
  expect(钮.x + 钮.width).toBeLessThanOrEqual(390);
  expect(钮.y + 钮.height).toBeGreaterThan(740);
  expect(errors).toEqual([]);
  await page.close();
});

it("付款阶段表：有手续费在已收下面另写一行，没有的不写；390 宽不横滚（T-1653）", async () => {
  const { page, errors } = await open(390, [行("甲", 5000)]);
  await 改详(page, { 甲: { 段: [{ 段: "首款", 币种: "CNY", 应收: 100000, 已收: 98000, 还差: 0, 手续费: 2000 }, { 段: "尾款", 币种: "CNY", 应收: 5000, 已收: 0, 还差: 5000 }] } });
  await 点行(page, "甲");
  const 格 = (i: number) => 面板(page).locator(".ftd-dr-table tbody tr").nth(i).locator("td").nth(2);
  await 格(0).waitFor();
  expect(await 格(0).innerText()).toMatch(/^98,000\s+银行手续费 2,000$/);
  expect(await 格(1).innerText()).toBe("0");
  expect(await 面板(page).locator(".ftd-dr-table").evaluate((t) => t.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
  await page.close();
});

it("取消被别人先办掉：面板重读，说已处理过、收掉确认钮", async () => {
  const { page, errors } = await open(1280, []);
  await 重画(page, { ...数据([]), 取消: [行("甲", 5000)] });
  await 改详(page, { 甲: { 现: { 金额: 5000, 币种: "CNY" } } });
  await 点行(page, "甲");
  const 钮 = 面板(page).getByRole("button", { name: "确认取消" });
  await 钮.waitFor();
  await 改详(page, { 甲: { ok: false, error: "这一条已经处理过了，刷新看看" } });
  await page.evaluate(() => { (window as unknown as W).__回 = { 取消: { ok: false, error: "这单刚办过了" } }; });
  await 钮.click();
  await 面板(page).locator(".ftd-dr-nums").getByText("这一条已经处理过了，刷新看看").waitFor();
  await 钮.waitFor({ state: "detached" });
  expect(await 调用(page)).toHaveLength(1);
  expect(errors).toEqual([]);
  await page.close();
});

it("点开时金额和列表不同：写「金额刚改过」，用新数，按钮和发出去的钱一起变", async () => {
  const { page, errors } = await open(1280, []);
  await 改详(page, { 合: { 原件叫: "项目里的合同附件", 段: [], 现: { 金额: 8800, 币种: "CNY", 看到的: "待重审" } } });
  await 重画(page, { ...数据([]), 合同: [{ ...行("合", 9000), 原金额: 10000, 原币种: "CNY", 看到的: "待审", 自己提: false }] });
  await 点行(page, "合");
  await 面板(page).getByText("金额刚改过").waitFor();
  await 面板(page).getByText("10,000 人民币 → 8,800 人民币").waitFor();
  await 面板(page).getByRole("button", { name: "同意改成 8,800 人民币" }).click();
  await 面板(page).waitFor({ state: "detached" });
  expect(await 调用(page)).toEqual([["合同", "p-合", "合", { 同意: true, 看到的: "待重审", 看到的钱: { 金额: 8800, 币种: "CNY" } }]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("跨段写清各冲多少和多出的钱；原件写版次，打不开时按钮旁提示、仍可确认", async () => {
  const { page } = await open(1280, [行("甲", 12000)]);
  const 段 = (名: string, 本笔: number) => ({ 段: 名, 币种: "CNY", 应收: 本笔, 已收: 0, 还差: 本笔, 本笔 });
  await 改详(page, { 甲: { 段: [段("首款", 3000), 段("尾款", 7000)], 多出: 2000, 原件: [{ id: "f", name: "回单.png", mime: "image/png", 注: "第 2 版" }] } });
  await 点行(page, "甲");
  await 面板(page).getByText("多收 2,000 人民币，两段都收齐后还多出来的").waitFor();
  expect(await 面板(page).locator(".ftd-dr-table tbody tr").allInnerTexts()).toEqual(["首款\t3,000\t0\t3,000", "尾款\t7,000\t0\t7,000"]);
  expect(Math.round((await 面板(page).locator(".ant-drawer-content-wrapper").boundingBox())!.width)).toBeLessThanOrEqual(560);
  await 面板(page).getByText("第 2 版").waitFor();
  await 面板(page).locator(".ftd-dr-foot").getByText("原件打不开").waitFor();
  expect(await 确认钮(page, "12,000").isEnabled()).toBe(true);
  await page.close();
});

it("原条没了换第一条后编号跟着换；这一类办空后关掉，新条目进来不自己弹", async () => {
  const { page } = await open(1280, [行("甲", 5000), 行("乙", 6000)]);
  await 点行(page, "甲");
  await 确认钮(page, "5,000").waitFor();
  await 重画(page, 数据([行("丙", 7000)]));
  await 确认钮(page, "7,000").waitFor();
  await 重画(page, 数据([行("甲", 5000), 行("丙", 7000)]));
  await 面板(page).getByText("还剩 2 条").waitFor();
  expect(await 确认钮(page, "7,000").count()).toBe(1);
  await 重画(page, 数据([]));
  await 面板(page).waitFor({ state: "detached" });
  await 重画(page, 数据([行("丁", 8000)]));
  await page.getByRole("button", { name: "编造客户 · 编造项目丁" }).waitFor();
  await page.waitForTimeout(300);
  expect(await 面板(page).count()).toBe(0);
  await page.close();
});

const 补行 = (n: number) => ({ ...行("合", n), 原金额: null, 原币种: null, 看到的: "待审", 自己提: false });
for (const [叫, 额, 币, 宽, 大字, 标, 钮, 后行] of [
  ["加", 20000, "CNY", 1280, "＋20,000 人民币", "补充协议，另加一份", "同意加 20,000 人民币", ["加上后合计", "30,000 人民币"]],
  ["减", -1000, "CNY", 390, "－1,000 人民币", "补充协议，另减一份", "同意减 1,000 人民币", ["减去后合计", "9,000 人民币"]],
  ["异币种加", 2000, "USD", 1280, "＋2,000 美元", "补充协议，另加一份", "同意加 2,000 美元", ["加上后合计", "10,000 人民币2,000 美元"]],
] as const) {
  it(`补充协议（${叫}）：写另一份，列原合计和之后合计；确认发出去的不变`, async () => {
    const { page, errors } = await open(宽, []);
    const 原 = [{ 币种: "CNY", 数: 10000 }];
    const 后 = 币 === "CNY" ? [{ 币种: "CNY", 数: 10000 + 额 }] : [...原, { 币种: 币, 数: 额 }];
    await 改详(page, { 合: { 原件叫: "项目里的合同附件", 段: [], 原因: "编造原因", 种类: "补充协议", 合计: { 原, 后 }, 现: { 金额: 额, 币种: 币, 看到的: "待审" }, 提示: ["编造提示：多收了要退"] } });
    await 重画(page, { ...数据([]), 合同: [{ ...补行(额), 币种: 币 }] });
    await 点行(page, "合");
    await 面板(page).locator(".ftd-dr-amt").getByText(大字).waitFor();
    await 面板(page).getByText(标, { exact: true }).waitFor();
    const 三 = (await 面板(page).locator(".ftd-dr-to .ftd-dr-kv").allTextContents());
    expect(三).toEqual(["原合同合计10,000 人民币", 后行.join(""), "变更原因编造原因"]);
    expect(await 面板(page).locator(".ftd-dr-to .ftd-dr-over").allTextContents()).toEqual(["编造提示：多收了要退"]);
    const 全 = await 面板(page).innerText();
    for (const 错话 of ["请核", "改成", "改了"]) expect(全).not.toContain(错话);
    await 面板(page).getByRole("button", { name: 钮 }).click();
    await 面板(page).waitFor({ state: "detached" });
    expect(await 调用(page)).toEqual([["合同", "p-合", "合", { 同意: true, 看到的: "待审", 看到的钱: { 金额: 额, 币种: 币 } }]]);
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("退款面板写退完还剩，确认带上看到的钱；算不出就不显示", async () => {
  const { page } = await open(1280, []);
  await 改详(page, { 退: { 原件叫: "退的那笔到账的凭证", 现: { 金额: 1000, 币种: "CNY" }, 退款账: { 原到账: 12000, 已退: 500, 还剩: 10500 } }, 不: { 退款账: null, 现: { 金额: 1000, 币种: "CNY" } } });
  await 重画(page, { ...数据([]), 退款: [行("退", 1000), 行("不", 1000)] });
  await 点行(page, "退");
  await 面板(page).locator(".ftd-dr-to .ftd-dr-kv", { hasText: "退完还剩" }).getByText("10,500 人民币").waitFor();
  await 面板(page).getByRole("button", { name: "确认退款 1,000 人民币" }).click();
  await 面板(page).getByText("还剩 1 条").waitFor();
  expect(await 调用(page)).toEqual([["退款", "退", { 金额: 1000, 币种: "CNY" }]]);
  await 面板(page).getByRole("button", { name: "确认退款 1,000 人民币" }).and(page.locator(":enabled")).waitFor();
  expect(await 面板(page).getByText("退完还剩").count()).toBe(0);
  await page.close();
});

for (const [类, 题, 键] of [["到账", "确认到账", "到账"], ["退款", "确认退款", "退款"], ["合同", "审合同", "合同"]] as const) {
  it(`从消息链接进来直接打开${类}的对照面板；关掉后 todo 用掉、刷新不再弹`, async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.route("http://todo.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    const 画 = async () => {
      await page.addStyleTag({ content: 样式() }); await page.addScriptTag({ content: bundle });
      const 条 = { ...行("乙", 6000), 原金额: 5000, 原币种: "CNY", 看到的: "待审", 自己提: false };
      await page.evaluate((d) => (window as unknown as W).__render(d), { ...数据([]), [键]: [{ ...条, ...行("甲", 5000), id: "别条", 项目: "别的项目" }, 条] });
    };
    await page.goto(`http://todo.test/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`${类}:乙`)}`);
    await 画();
    await 面板(page).getByText(题, { exact: true }).waitFor();
    await 面板(page).getByText("编造客户 · 编造项目乙").waitFor();
    await 面板(page).getByRole("button", { name: "Close" }).or(面板(page).getByRole("button", { name: "关闭" })).first().click();
    await 面板(page).waitFor({ state: "detached" });
    expect(new URL(page.url()).search).toBe(`?tab=${encodeURIComponent("待办")}`);
    await page.reload();
    await 画();
    await page.getByRole("button", { name: "编造客户 · 编造项目乙" }).waitFor();
    await page.evaluate(() => new Promise((ok) => setTimeout(ok, 100)));
    expect(await 面板(page).count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });
}

for (const width of [390, 1440]) {
  it(`${width}：合同金额的数和币种连在一起，放不下在箭头那里换行`, async () => {
    const { page } = await open(width, []);
    await 重画(page, { ...数据([]), 合同: [{ ...行("合", 680000), 原金额: 690000, 原币种: "CNY", 看到的: "待审", 自己提: false }] });
    await page.getByRole("button", { name: "编造客户 · 编造项目合" }).click();
    await 面板(page).locator(".ftd-dr-amt small").nth(1).waitFor();
    const 量 = await 面板(page).locator(".ftd-dr-amt").evaluate((p) => {
      /** 「数 + 币种」两段：数的文字节点和后面的 small，各量在第几行、占几截 */
      const 组 = [...p.querySelectorAll("small")].map((s) => {
        const 字 = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        let 数: Node | null = null;
        for (let n = 字.nextNode(); n && !s.contains(n); n = 字.nextNode()) if (/\d/.test(n.textContent!)) 数 = n;
        const r = document.createRange(); r.selectNodeContents(数!);
        const a = r.getClientRects()[0], b = s.getClientRects()[0];
        return { 截: s.getClientRects().length, 同行: a.top < b.bottom && b.top < a.bottom, 底: Math.round(b.bottom) };
      });
      return { 截: 组.map((x) => x.截), 同行: 组.map((x) => x.同行), 两组同一行: 组[0].底 === 组[1].底, 超: p.scrollWidth - p.clientWidth };
    });
    expect(量).toEqual({ 截: [1, 1], 同行: [true, true], 两组同一行: width > 767, 超: 0 });
    await page.close();
  });
}

it("合同签回金额和申请的不同：金额旁写明并列出申请金额和币种；一样就不写", async () => {
  const { page, errors } = await open(1280, []);
  const 合同 = (id: string, 申请金额: number) => ({ id, projectId: `p-${id}`, 客户: "编造客户", 项目: `编造项目${id}`, 金额: 8800, 币种: "CNY", 原金额: 10000, 原币种: "CNY", 申请金额, 申请币种: "CNY", 看到的: "待重审", 自己提: false, 提人: "测试销售甲", 天: 1, 链: "/x", 能办: true });
  await 重画(page, { ...数据([]), 合同: [合同("甲", 9000), 合同("乙", 8800)] });
  await 点行(page, "甲");
  await 面板(page).getByText("签回金额不同，申请的是 9,000 人民币").waitFor();
  await page.keyboard.press("Escape");
  await 面板(page).waitFor({ state: "detached" });
  await 点行(page, "乙");
  await 面板(page).locator(".ftd-dr-amt").waitFor();
  expect(await 面板(page).getByText("签回金额不同，申请的是").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("外币没汇率：待办行和面板都写「汇率待补」，面板给去补的链接，点确认不问凭证、摆服务端那句；有汇率和人民币的不多字", async () => {
  const 链 = "/projects/p-甲#project-payments-fold", 话 = "这笔外币回款还没有汇率，请先补汇率再确认";
  const 美 = (id: string, n: number) => ({ ...行(id, n, false), 币种: "USD" });
  const { page, errors } = await open(390, [{ ...美("甲", 300), 汇率待补: true, 补汇率链: 链 }, { ...美("乙", 400), 汇率待补: true }, 美("丙", 500), 行("丁", 600)]);
  const 行字 = (id: string) => page.locator(`[data-testid="ftd-row"][data-id="${id}"]`).innerText();
  expect(await 行字("甲")).toContain("汇率待补");
  expect(await 行字("丙")).not.toContain("汇率待补");
  expect(await 行字("丁")).not.toContain("汇率待补");
  await page.evaluate((e) => { (window as unknown as W).__回 = { 到账: { ok: false, error: e } }; }, 话);
  await 点行(page, "甲");
  const 提 = 面板(page).getByTestId("ftd-dr-fx");
  await 提.waitFor();
  expect(await 提.innerText()).toContain("汇率待补");
  expect(await 提.getByRole("link", { name: "去补汇率" }).getAttribute("href")).toBe(链);
  await 面板(page).getByRole("button", { name: "确认到账 300 美元" }).click();
  await 面板(page).locator(".ftd-dr-foot").getByText(话).waitFor();
  expect(await page.getByText("这笔回款还没有凭证").count()).toBe(0);
  await 面板(page).getByText("还剩 4 条").waitFor();
  for (const [id, 字] of [["乙", "400 美元"], ["丙", "500 美元"], ["丁", "600 人民币"]]) {
    await page.keyboard.press("Escape");
    await 面板(page).waitFor({ state: "detached" });
    await 点行(page, id);
    await 面板(page).getByRole("button", { name: `确认到账 ${字}` }).waitFor();
    await 面板(page).getByText("编造付款方").first().waitFor();
    expect(await 提.count()).toBe(id === "乙" ? 1 : 0);
    expect(await 面板(page).getByRole("link", { name: "去补汇率" }).count()).toBe(0);
  }
  expect(errors).toEqual([]);
  await page.close();
});

const 格 = (d: object = {}) => ({ 订单: true, 金额: 8000, 币种: "CNY", 状态: "待确认", 确认人: null, 确认于: null, 已开票金额: null, 已开票币种: "CNY", 可开票金额: 9000, 开票比: null, 底价: { 值: null, 币种: null, 已固定: false }, 能填: true, 能撤销: false, ...d });
const 结算面板 = async () => {
  const r = await open(1280, []);
  await 改详(r.page, { 甲: { 结算: 格() }, 乙: { 结算: 格() } });
  await 重画(r.page, { ...数据([]), 结算: [行("甲", 8000), 行("乙", 8000)] });
  await 点行(r.page, "甲");
  await 面板(r.page).getByTestId("ftd-settle").waitFor();
  return r;
};
const 弹框 = (page: Page) => page.locator(".proj-settle-modal");
const 底价框 = (page: Page) => 弹框(page).getByLabel("结算底价");
const 保存 = (page: Page) => 弹框(page).getByRole("button", { name: /保\s*存/ }).click();

it("结算：填底价存好留在本条、框不重挂；确认后到下一条", async () => {
  const { page, errors } = await 结算面板();
  await 面板(page).getByTestId("ftd-settle").evaluate((e) => { (e as unknown as { 记号: number }).记号 = 1; });
  await 面板(page).getByTestId("proj-settle-fill").click();
  await 底价框(page).fill("1234");
  await 改详(page, { 甲: { 结算: 格({ 底价: { 值: 1234, 币种: "CNY", 已固定: false } }) }, 乙: { 结算: 格() } });
  await 保存(page);
  await 面板(page).getByTestId("ftd-settle").getByText("1,234").first().waitFor();
  await 面板(page).getByText("还剩 2 条").waitFor();
  expect(await 面板(page).getByTestId("ftd-settle").evaluate((e) => (e as unknown as { 记号?: number }).记号)).toBe(1);
  await page.evaluate(() => { (window as unknown as W).__回 = { 确认结算: { ok: true, 变了: true } }; });
  await 面板(page).getByTestId("proj-settle-confirm").click();
  await page.locator(".ant-modal-wrap:visible").getByRole("button", { name: /^确\s*认$/ }).click();
  await 面板(page).getByText("还剩 1 条").waitFor();
  expect((await 调用(page)).map((c) => c[0])).toEqual(["填结算", "确认结算"]);
  expect(errors).toEqual([]);
  await page.close();
});

it("结算：存的时候断网，填的数还在并提示没存上", async () => {
  const { page } = await 结算面板();
  await 面板(page).getByTestId("proj-settle-fill").click();
  await 底价框(page).fill("1234");
  await page.evaluate(() => { (window as unknown as { __断: boolean }).__断 = true; });
  await 保存(page);
  await page.getByText("没成功，请稍后再试").waitFor();
  expect(await 底价框(page).inputValue()).toBe("1,234");
  await 面板(page).getByText("还剩 2 条").waitFor();
  await page.close();
});

it("结算：别人先确认了，列表里这一行没了也停在本条、写明是谁", async () => {
  const { page, errors } = await 结算面板();
  await page.evaluate(() => { (window as unknown as W).__回 = { 确认结算: { ok: true, 变了: false } }; });
  await 面板(page).getByTestId("proj-settle-confirm").click();
  await 改详(page, { 甲: { ok: false, error: "已由 测试财务乙 确认过了" } });
  await page.locator(".ant-modal-wrap:visible").getByRole("button", { name: /^确\s*认$/ }).click();
  await 面板(page).getByText("已由 测试财务乙 确认过了").waitFor();
  // 刷新在服务端回话之后：列表里这一行没了
  await 重画(page, { ...数据([]), 结算: [行("乙", 8000)] });
  await 面板(page).getByText("还剩 1 条").waitFor();
  await 面板(page).getByText("已由 测试财务乙 确认过了").waitFor();
  await 面板(page).getByText("编造项目甲").waitFor();
  expect((await 调用(page)).map((c) => c[0])).toEqual(["确认结算"]);
  expect(errors).toEqual([]);
  await page.close();
});

it("平台单取消和退货：面板点得成、连点各发一次，已收那行指去结算批次（T-1441）", async () => {
  const { page, errors } = await open(1280, []);
  const 空详 = { 段: [], 原件叫: "", 现: { 金额: 300, 币种: "CNY" }, 已收: [] };
  await page.evaluate((v) => { (window as unknown as { __详: object }).__详 = v; }, { p1: 空详, 乙: 空详 });
  await 重画(page, { ...数据([]), 取消: [{ ...行("甲", 300), id: "p1", projectId: "p1", 平台单: true, 链: "" }], 退货: [{ ...行("乙", 300), 批: "b1", 平台单: true, 链: "" }] });
  await 点行(page, "乙");
  await 面板(page).getByRole("button", { name: "确认退货 300 人民币" }).dblclick();
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "退货").length).toBe(1);
  await 面板(page).waitFor({ state: "hidden" });
  await 点行(page, "甲");
  await expect.poll(() => 面板(page).innerText()).toContain("平台单的到账看结算批次");
  await 面板(page).getByRole("button", { name: "确认取消" }).dblclick();
  await expect.poll(async () => (await 调用(page)).filter((c) => c[0] === "平台取消").length).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
});

// 退回凭证的原因（T-1536）：开关开着和项目页同一格、边写边说；关着和改前一样
const 开手写 = async (page: Page, d: object) => {
  await page.evaluate((v) => { (window as unknown as { __门槛: object }).__门槛 = { 字: 10, 词: 5 }; (window as unknown as W).__render(v); }, d);
};
const 点退回 = (page: Page, id: string) => page.locator(`[data-testid="ftd-row"][data-id="${id}"]`).getByRole("button", { name: /^退\s*回$/ }).click();
const 弹 = (page: Page) => page.getByRole("dialog");
const 交钮 = (page: Page, n = /^退\s*回$/) => 弹(page).getByRole("button", { name: n });

it.each([1280, 390])("%i 宽退回凭证、开关开：差几个字边写边说，够了才能交，交的是原话不带前缀", async (宽) => {
  const 到账 = [行("甲", 5000)];
  const { page, errors } = await open(宽, 到账);
  await 开手写(page, 数据(到账));
  await 点退回(page, "甲");
  const 格 = 弹(page).getByRole("textbox", { name: "退回原因" });
  await 格.fill("金额对不上呀");
  await 弹(page).getByText("还差 4 个字", { exact: true }).waitFor();
  expect(await 交钮(page).isDisabled()).toBe(true);
  await 格.fill("one two three four five");
  expect(await 弹(page).getByText(/还差/).count()).toBe(0);
  expect(await 交钮(page).isDisabled()).toBe(false);
  await 格.fill("字".repeat(201));
  expect(await 格.inputValue()).toBe("字".repeat(200));
  expect(await 交钮(page).isDisabled()).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await 弹(page).locator(".csq-why-tip").evaluate((e) => e.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
  await 格.fill("回单上的金额和登记的对不上");
  await 交钮(page).click();
  await 弹(page).waitFor({ state: "hidden" });
  expect(await 调用(page)).toEqual([["退回", "f-甲", "回单上的金额和登记的对不上"]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("退回凭证、开关开：写到一半刷新，草稿还在", async () => {
  const 到账 = [行("甲", 5000)];
  const { page } = await open(1280, 到账);
  await 开手写(page, 数据(到账));
  await 点退回(page, "甲");
  await 弹(page).getByRole("textbox", { name: "退回原因" }).fill("金额对不上呀");
  await page.waitForTimeout(600);
  await page.reload(); await page.addScriptTag({ content: bundle });
  await 开手写(page, 数据(到账));
  await 点退回(page, "甲");
  await expect.poll(() => 弹(page).getByRole("textbox", { name: "退回原因" }).inputValue()).toBe("金额对不上呀");
  await page.close();
});

it("退回凭证、开关关：50 字上限、非空就能交、拼「其他原因：」", async () => {
  const { page } = await open(1280, [行("甲", 5000)]);
  await 点退回(page, "甲");
  const 格 = 弹(page).getByRole("textbox", { name: "退回原因" });
  expect(await 格.getAttribute("maxlength")).toBe("50");
  await 格.fill("对不上");
  expect(await 弹(page).getByText(/还差/).count()).toBe(0);
  await 交钮(page).click();
  await 弹(page).waitFor({ state: "hidden" });
  expect(await 调用(page)).toEqual([["退回", "f-甲", "其他原因：对不上"]]);
  await page.close();
});

it("开关开着：退回退款、不同意合同变更和改前一样，非空就能交", async () => {
  const { page } = await open(1280, []);
  await 开手写(page, { ...数据([]), 退款: [行("退", 100)], 合同: [行("合", 200)] });
  for (const [id, 钮, 名, 话] of [["退", /^退\s*回$/, "退回原因", "退回"], ["合", /^不\s*同\s*意$/, "不同意原因", "不同意"]] as const) {
    await page.locator(`[data-testid="ftd-row"][data-id="${id}"]`).getByRole("button", { name: 钮 }).click();
    const 格 = 弹(page).getByRole("textbox", { name: 名 });
    expect(await 格.getAttribute("maxlength"), 话).toBe("200");
    await 格.fill("不对");
    expect(await 弹(page).getByText(/还差/).count()).toBe(0);
    await 交钮(page, 钮).click();
    await 弹(page).waitFor({ state: "hidden" });
  }
  expect((await 调用(page)).map((c) => c[0])).toEqual(["退回", "合同"]);
  await page.close();
});
