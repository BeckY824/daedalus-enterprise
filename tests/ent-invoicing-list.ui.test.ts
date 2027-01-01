/**
 * 财务开票列表页（E-593 一，E-599 三）：列头「项目 / 订单」、一行 + 省略号（长项目名 / 客户名不撑高行）、
 * 1280 和 390 宽页面都不横滚；30 天内能取消的键可点，超 30 天的键灰着并写「超过 30 天，请找系统管理员」。
 * 数据都是编的。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "invoicing-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){window.__去=[...(window.__去||[]),u]},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|^\.\/actions$|^@\/packs\/finance\/ui\/invoicing\/actions$/, "export const 导出核对表Action=async()=>{window.__导=(window.__导||0)+1;return window.__导错?{ok:false,error:window.__导错}:{ok:true,订单数:1450,文件名:'财务核对表-编造.xlsx',表们:[{名:'主表',表头:['客户'],行:[['编造客户']]}]}};export const 勾开票列表=async(id,勾,恢复)=>{window.__点=[...(window.__点||[]),恢复?[id,勾,恢复]:[id,勾]];return {ok:true,变了:true}};export const 改开票金额=async(id,值,因)=>{window.__改=[...(window.__改||[]),[id,值,因]];return {ok:true,变了:true}};");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import InvoicingView from '@/packs/finance/ui/invoicing/InvoicingView';
    const 行=[
      {id:'a',客户:'编造客户有限公司'.repeat(8),订单号:'编造项目订单名称很长很长'.repeat(6),可开票金额:123456.5,已手改:false,合同金额:130000,居间费:6000,其他费用:543.5,币种:'CNY',已开票:false,取消不给:null},
      {id:'b',客户:'编造客户乙',订单号:'编造项目乙',可开票金额:1800,已手改:true,合同金额:2000,居间费:100,其他费用:null,币种:'USD',已开票:true,取消不给:null},
      {id:'c',客户:'编造客户丙',订单号:'编造项目丙',可开票金额:null,已手改:false,合同金额:null,居间费:50,其他费用:null,币种:'CNY',已开票:true,取消不给:'超过 30 天，请找系统管理员'},
    ];
    const 覆盖=window.__覆盖||{};
    createRoot(document.getElementById('root')).render(<App><InvoicingView 行={覆盖.行||行} 总数={覆盖.总数??3} 页={1} 每页={20} 能勾={覆盖.能勾??true} 有开票金额列={!!覆盖.有列} 能导核对表={!!覆盖.能导} 页签={覆盖.页签} 条件={覆盖.条件||{keyword:'',status:'',createdFrom:'',createdTo:''}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number, 覆盖?: { 行?: unknown[]; 总数?: number; 条件?: Record<string, string>; 有列?: boolean; 能导?: boolean; 页签?: string; 能勾?: boolean; 卡片?: boolean }): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://inv.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='padding:0 16px'></div>" }));
  await page.goto("http://inv.test/"); if (覆盖) await page.evaluate((v) => { (window as unknown as { __覆盖: unknown }).__覆盖 = v; }, 覆盖); await page.addScriptTag({ content: bundle });
  // 一行 + 省略号的规则在 globals.css（整份要过 tailwind，这里只取 .dl-one-line 那几条）
  const 规则 = 读全局样式().match(/^\.dl-one-line[^{]*\{[^}]*\}/gm);
  if (!规则?.length) throw new Error("globals.css 里没有 .dl-one-line");
  const 开票规则 = 读全局样式().match(/^\.inv-[^{]*\{[^}]*\}/gm) ?? [];
  const 令牌 = 读全局样式().match(/^\s*--r-(?:card|ctl): [^;]+;/gm) ?? [];
  // 卡片用例：整份全局样式、什么都不藏，量手机上真看到的那一版
  if (覆盖?.卡片) { await page.addStyleTag({ content: 读全局样式() }); await page.locator(".dl-cards > li").first().waitFor(); return { page, errors }; }
  await page.addStyleTag({ content: `:root{${令牌.join("")}}\n${[...规则, ...开票规则].join("\n")}` });
  // ≤767 默认画手机卡片行（表格只藏不卸）；本文件量的是表格里的字和行，关掉卡片露出表格
  await page.addStyleTag({ content: ".dl-cards{display:none}.dl-cards-on .ant-table{display:block}" });
  if (!覆盖?.行) await page.locator(".ant-table-row").first().waitFor(); else await page.locator(".ant-table-wrapper").first().waitFor();
  return { page, errors };
}

for (const 宽 of [1280, 390]) {
  it(`${宽} 宽：列头「项目 / 订单」，页面不横滚，行不被长名字撑高`, async () => {
    const { page, errors } = await 打开(宽);
    expect(await page.locator("thead th").allInnerTexts()).toEqual(expect.arrayContaining(["客户", "项目 / 订单", "可开票金额", "开票状态"]));
    expect(await page.locator("thead").innerText()).not.toContain("订单号");
    expect(await page.locator("thead").innerText()).not.toContain("合同金额");
    const 量 = await page.evaluate(() => ({
      页横滚: document.documentElement.scrollWidth > window.innerWidth,
      行高: [...document.querySelectorAll<HTMLElement>(".ant-table-tbody tr.ant-table-row")].map((e) => Math.round(e.getBoundingClientRect().height)),
    }));
    expect(量.页横滚, JSON.stringify(量)).toBe(false);
    expect(Math.max(...量.行高), JSON.stringify(量)).toBeLessThan(80);
    expect(Math.max(...量.行高) - Math.min(...量.行高), JSON.stringify(量)).toBeLessThan(8);
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("30 天内的取消键可点、超 30 天的灰着并写原因；点标为已开票直接做、可撤销", async () => {
  const { page, errors } = await 打开(1280);
  const 取消 = page.getByRole("button", { name: "取消已开票标记" });
  expect(await 取消.count()).toBe(2);
  expect(await 取消.nth(0).isEnabled()).toBe(true);
  expect(await 取消.nth(1).isDisabled()).toBe(true);
  expect(await 取消.nth(1).getAttribute("title")).toBe("超过 30 天，请找系统管理员");
  await page.getByRole("button", { name: "标为已开票" }).click();
  // T-1101 b2乙：能撤回的事直接做，顶部撤销条里撤（不再先弹气泡）
  await expect.poll(() => page.evaluate(() => (window as unknown as { __点?: unknown }).__点)).toEqual([["a", true]]);
  expect(await page.locator(".ant-popover").count()).toBe(0);
  const 条 = page.locator("#undo-host");
  await expect.poll(() => 条.innerText()).toContain("标为已开票，30 天内可取消");
  await 条.getByRole("button", { name: "撤销" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __点?: unknown }).__点)).toEqual([["a", true], ["a", false]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("取消已开票标记：直接做，撤销条里撤（带「恢复」，原来的开票信息由服务端还原）", async () => {
  const { page, errors } = await 打开(1280);
  await page.getByRole("button", { name: "取消已开票标记" }).first().click();
  const 条 = page.locator("#undo-host");
  await expect.poll(() => 条.innerText()).toContain("已取消「编造项目乙」的已开票标记");
  await 条.getByRole("button", { name: "撤销" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __点?: unknown }).__点)).toEqual([["b", false], ["b", true, true]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("可开票金额列（E-628）：合同金额空整格「—」；手改过标已手改；悬停带合同金额、居间费、其他费用（空为「—」）", async () => {
  const { page, errors } = await 打开(1280);
  const 格 = page.locator(".ant-table-tbody tr.ant-table-row").nth(0).locator("td").nth(2);
  expect(await 格.innerText()).toContain("123,456.5");
  expect(await 格.locator("span[title]").count()).toBe(0);
  await 格.locator(".inv-tip").first().focus();
  await page.keyboard.press("Enter");
  const 气泡 = page.locator("[role=note]").last();
  await 气泡.waitFor();
  expect(await 气泡.innerText()).toContain("合同金额 ¥ 130,000");
  expect(await 气泡.innerText()).toContain("居间费 ¥ 6,000");
  expect(await 气泡.innerText()).toContain("其他费用 ¥ 543.50");
  await page.keyboard.press("Escape");
  const 乙 = page.locator(".ant-table-tbody tr.ant-table-row").nth(1).locator("td").nth(2);
  expect(await 乙.innerText()).toContain("已手改");
  await 乙.locator(".inv-tip").first().click();
  const 气泡乙 = page.locator("[role=note]").last();
  await 气泡乙.waitFor();
  expect(await 气泡乙.innerText()).toContain("其他费用 —");
  expect(await 气泡乙.innerText()).toContain("手改过");
  await page.keyboard.press("Escape");
  expect((await page.locator(".ant-table-tbody tr.ant-table-row").nth(2).locator("td").nth(2).innerText()).trim()).toBe("—");
  expect(errors).toEqual([]);
  await page.close();
});

it("手改可开票金额：只有未开票的行有「改可开票金额」键；原因必填，空着不交；填了交 (订单, 新值, 原因)；新值空 = 恢复公式", async () => {
  const { page, errors } = await 打开(1280);
  expect(await page.getByRole("button", { name: "改可开票金额" }).count()).toBe(1);
  await page.getByRole("button", { name: "改可开票金额" }).click();
  const 框 = page.getByRole("dialog");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  expect(await 框.getByRole("alert").innerText()).toContain("原因");
  expect(await page.evaluate(() => (window as unknown as { __改?: unknown }).__改)).toBeUndefined();
  await 框.getByLabel("新的可开票金额").fill("120000");
  await 框.getByLabel("手改原因").fill("客户口头减免");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __改?: unknown }).__改)).toEqual([["a", 120000, "客户口头减免"]]);
  await page.getByRole("dialog").waitFor({ state: "detached" });
  expect(errors).toEqual([]);
  await page.close();
});

it("页头出订单总数和「计算公式说明」小胶囊，悬停出公式；金额悬停也出明细；手改的行多一句「已手动改为」", async () => {
  const { page, errors } = await 打开(1280);
  expect(await page.locator(".inv-total").innerText()).toBe("3 笔订单");
  await page.locator(".inv-formula-pill").hover();
  await page.locator(".inv-formula").waitFor();
  expect(await page.locator(".inv-formula").innerText()).toContain("可开票金额 = 合同金额 − 居间费 − 其他费用");
  await page.mouse.move(0, 0);
  await page.locator(".ant-table-tbody tr.ant-table-row").nth(1).locator(".inv-tip").hover();
  const 气泡 = page.locator("[role=note]:not(.inv-formula):has-text('合同金额')").last();
  await 气泡.waitFor();
  expect(await 气泡.innerText()).toContain("已手动改为");
  expect(await 气泡.innerText()).toContain("原因见操作记录");
  expect(errors).toEqual([]);
  await page.close();
});

it("搜索框：打字停 300ms 后把关键词写进地址；有筛选时筛选条出「重置」，点了清掉条件", async () => {
  const { page, errors } = await 打开(1280);
  const 框 = page.getByPlaceholder(/搜索客户名/);
  await 框.fill("编造客户乙");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string[] }).__去)).toEqual(["/invoicing?pageSize=20&keyword=%E7%BC%96%E9%80%A0%E5%AE%A2%E6%88%B7%E4%B9%99"]);
  expect(await page.locator(".list-reset.is-off").count()).toBe(0);
  await page.locator(".list-reset").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string[] }).__去?.at(-1))).toBe("/invoicing?pageSize=20");
  expect(await 框.inputValue()).toBe("");
  expect(errors).toEqual([]);
  await page.close();
});

it("嵌在财务页「开票列表」页签里：搜索和重置的地址都带着 tab，不掉回待办", async () => {
  const { page, errors } = await 打开(1280, { 页签: "页签条" });
  const 框 = page.getByPlaceholder(/搜索客户名/);
  await 框.fill("编造");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string[] }).__去?.at(-1))).toContain("tab=%E5%BC%80%E7%A5%A8");
  await page.locator(".list-reset").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string[] }).__去?.at(-1))).toBe("/invoicing?pageSize=20&tab=%E5%BC%80%E7%A5%A8");
  expect(errors).toEqual([]);
  await page.close();
});

it("没筛选时「重置」藏着；筛出 0 条：空态有可点的「重置筛选」，点了清掉搜索词回第 1 页", async () => {
  const 条件 = { keyword: "没有的词", status: "yes", createdFrom: "", createdTo: "" };
  const { page, errors } = await 打开(1280, { 行: [], 总数: 0, 条件 });
  expect(await page.getByText("没有符合条件的开票记录").count()).toBe(1);
  expect(await page.getByPlaceholder(/搜索客户名/).inputValue()).toBe("没有的词");
  await page.getByRole("button", { name: "重置筛选" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string[] }).__去)).toEqual(["/invoicing?pageSize=20"]);
  expect(errors).toEqual([]);
  await page.close();
  const 无筛 = await 打开(1280);
  expect(await 无筛.page.locator(".list-reset.is-off").count()).toBe(1);
  await 无筛.page.close();
});

it("改金额弹窗：金额输入框宽度撑满弹窗内容区，输入框、文本域、按钮圆角 10px", async () => {
  const { page, errors } = await 打开(1280);
  await page.getByRole("button", { name: "改可开票金额" }).click();
  const 框 = page.getByRole("dialog");
  // 弹窗放大动画没走完时量到的宽是缩着的（内宽是布局宽、不受缩放影响），等动画结束再量（T-0776）
  await page.waitForFunction(() => { const m = document.querySelector(".ant-modal"); return !!m && !/ant-zoom/.test(m.className) && m.getAnimations({ subtree: true }).every((a) => a.playState !== "running"); });
  const 量 = await 框.evaluate((d) => {
    const 体 = d.querySelector<HTMLElement>(".ant-modal-body")!;
    const 数 = d.querySelector<HTMLElement>(".ant-input-number")!;
    const 文 = d.querySelector<HTMLElement>("textarea")!;
    const 钮 = d.querySelector<HTMLElement>(".ant-modal-footer .ant-btn")!;
    const cs = getComputedStyle(体);
    const 内宽 = 体.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { 内宽, 数宽: 数.getBoundingClientRect().width, 数圆: getComputedStyle(数).borderRadius, 文圆: getComputedStyle(文).borderRadius, 钮圆: getComputedStyle(钮).borderRadius };
  });
  expect(Math.abs(量.数宽 - 量.内宽), JSON.stringify(量)).toBeLessThan(2);
  expect([量.数圆, 量.文圆, 量.钮圆], JSON.stringify(量)).toEqual(["10px", "10px", "10px"]);
  expect(errors).toEqual([]);
  await page.close();
});

/* 金额第一刀·界面（1212A-67D）：财务页的已开票金额、开票% 两列。关着「财务管理」= 没有这两列、表和改前一样；开着才有 */
const 开票行们 = [
  { id: "a", 客户Id: null, 客户: "编造客户甲", 订单号: "编造项目甲", 可开票金额: 1000, 已手改: false, 合同金额: 1000, 居间费: null, 其他费用: null, 币种: "CNY", 已开票: false, 取消不给: null, 开票: { 已开票金额: 455, 已开票币种: "CNY", 开票比: 45.5 } },
  { id: "b", 客户Id: null, 客户: "编造客户乙", 订单号: "编造项目乙", 可开票金额: 1000, 已手改: false, 合同金额: 1000, 居间费: null, 其他费用: null, 币种: "USD", 已开票: false, 取消不给: null, 开票: { 已开票金额: null, 已开票币种: "USD", 开票比: null } },
  { id: "c", 客户Id: null, 客户: "编造客户丙", 订单号: "编造项目丙", 可开票金额: 1000, 已手改: false, 合同金额: 1000, 居间费: null, 其他费用: null, 币种: "USD", 已开票: true, 取消不给: null, 开票: { 已开票金额: 150, 已开票币种: "USD", 开票比: 150 } },
  { id: "d", 客户Id: null, 客户: "编造客户丁".repeat(8), 订单号: "编造项目丁", 可开票金额: 1000, 已手改: false, 合同金额: 1000, 居间费: null, 其他费用: null, 币种: "EUR", 已开票: false, 取消不给: null, 开票: { 已开票金额: 999999999999.99, 已开票币种: "EUR", 开票比: 100000 } },
];
it("关着财务管理：表头没有「已开票金额」「开票%」（和改前一样）", async () => {
  const { page, errors } = await 打开(1280, { 行: 开票行们.map((r) => { const { 开票, ...余 } = r; void 开票; return 余; }), 总数: 4 });
  await page.locator(".ant-table-row").first().waitFor();
  const 头 = await page.locator("thead th").allInnerTexts();
  expect(头.join("|")).not.toContain("已开票金额");
  expect(头.join("|")).not.toContain("开票%");
  expect(头).toEqual(expect.arrayContaining(["客户", "项目 / 订单", "可开票金额", "开票状态"]));
  expect(errors).toEqual([]);
  await page.close();
});
for (const 宽 of [1280, 1440, 390]) {
  it(`${宽} 宽：开着财务管理多「已开票金额」「开票%」两列，空 =「—」，超过 100% 照实，页面不横滚、行不被撑高`, async () => {
    const { page, errors } = await 打开(宽, { 行: 开票行们, 总数: 4, 有列: true });
    await page.locator(".ant-table-row").first().waitFor();
    const 头 = (await page.locator("thead th").allInnerTexts()).join("|");
    expect(头).toContain("已开票金额");
    expect(头).toContain("开票%");
    const 行 = page.locator(".ant-table-tbody tr.ant-table-row");
    const 格 = async (i: number) => (await 行.nth(i).locator("td").allInnerTexts()).join("|");
    expect(await 格(0)).toContain("45.5%");
    // 空值：就是「已开票金额」「开票%」这两格各自是「—」（按表头位置找，不靠整行里有没有「—」）
    const 头们 = await page.locator("thead th").allInnerTexts();
    const 列 = (名: string) => 头们.findIndex((t) => t.trim() === 名);
    expect(列("已开票金额")).toBeGreaterThan(-1);
    expect(列("开票%")).toBeGreaterThan(-1);
    const 空格们 = 行.nth(1).locator("td");
    expect((await 空格们.nth(列("已开票金额")).innerText()).trim()).toBe("—");
    expect((await 空格们.nth(列("开票%")).innerText()).trim()).toBe("—");
      await expect(空格们.nth(列("开票%")).locator(".muted").innerText()).resolves.toBe("—");
    expect(await 格(2)).toContain("150%");
    expect(await 格(3)).toContain("100,000%");
    const 量 = await page.evaluate(() => ({ 页横滚: document.documentElement.scrollWidth > window.innerWidth, 行高: [...document.querySelectorAll<HTMLElement>(".ant-table-tbody tr.ant-table-row")].map((e) => Math.round(e.getBoundingClientRect().height)) }));
    expect(量.页横滚, JSON.stringify(量)).toBe(false);
    expect(Math.max(...量.行高) - Math.min(...量.行高), JSON.stringify(量)).toBeLessThan(8);
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("导出核对表（T-0575）：没给能导就没有这个按钮；给了点一下下载一份并说清不按筛选；服务端拒了照实提示。1280 和 390 都不横滚", async () => {
  const 无 = await 打开(1280);
  expect(await 无.page.getByRole("button", { name: "导出核对表" }).count()).toBe(0);
  await 无.page.close();
  for (const 宽 of [1280, 390]) {
    const { page, errors } = await 打开(宽, { 能导: true });
    const 钮 = page.getByRole("button", { name: "导出核对表" });
    const [下] = await Promise.all([page.waitForEvent("download"), 钮.click()]);
    expect(下.suggestedFilename()).toBe("财务核对表-编造.xlsx");
    await page.getByText("已导出全部 1,450 笔订单（不按页面上的筛选）").waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await page.evaluate(() => { (window as unknown as { __导错: string }).__导错 = "编造的拒绝话"; });
    await 钮.click();
    await page.getByText("编造的拒绝话").waitFor();
    expect(errors).toEqual([]);
    await page.close();
  }
});

for (const 能勾 of [true, false]) it(`390 手机卡片（${能勾 ? "能勾" : "不能勾"}）：开票三个动作按权限看得到、点得到，页面不横滚`, async () => {
  const { page, errors } = await 打开(390, { 能勾, 卡片: true });
  const 卡 = page.locator(".dl-cards");
  const 个数 = async (名: string) => 卡.getByRole("button", { name: 名 }).count();
  expect([await 个数("标为已开票"), await 个数("改可开票金额"), await 个数("取消已开票标记")]).toEqual(能勾 ? [1, 1, 2] : [0, 0, 2]);
  expect(await page.locator(".ant-table-row").first().isVisible()).toBe(false);
  const 不横滚 = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await 不横滚()).toBe(true);
  for (const 钮 of await 卡.getByRole("button", { name: /标为已开票|改可开票金额|取消已开票标记/ }).all()) {
    const 框 = (await 钮.boundingBox())!;
    expect(框.x >= 0 && 框.x + 框.width <= 390, JSON.stringify(框)).toBe(true);
  }
  const 点过 = () => page.evaluate(() => (window as unknown as { __点?: unknown }).__点);
  await 卡.getByRole("button", { name: "取消已开票标记" }).first().click();
  await expect.poll(点过).toEqual([["b", false]]);
  if (能勾) {
    await 卡.getByRole("button", { name: "改可开票金额" }).click();
    await page.getByRole("dialog").getByLabel("新的可开票金额").waitFor();
    await page.getByRole("dialog").getByRole("button", { name: /取\s*消/ }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await 卡.getByRole("button", { name: "标为已开票" }).click();
    await expect.poll(点过).toEqual([["b", false], ["a", true]]);
  }
  expect(await 不横滚()).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});
