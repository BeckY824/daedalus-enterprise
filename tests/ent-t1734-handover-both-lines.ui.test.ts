/** T-1734：离职交接页，内贸 / 外贸各选一位一次交完。数据编造 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { 表 } from "./t1734-handover-table";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "t1734-both", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = `const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return window.__回?await window.__回(名):{ok:true}};`;
  stub(/^\.\/actions$/, `${记}export const 交接分线=记('交接分线'),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定'),交接前留别线=async()=>null;`);
  stub(/handover-actions$/, `${记}export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
      import HandoverView from '@/app/(app)/projects/handover/HandoverView';
      window.__go=(料)=>{
        const 线=料.线;
        const 客户=线.map((l,i)=>({id:'c'+(i+1),name:'客户'+(i+1),项目数:0,...(料.等&&料.等[i]?{交接中:料.等[i]}:{})}));
        const 人=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:料.单条等确认||0,...(料.分线等?{分线等:料.分线等}:{}),客户,项目:料.项目||[],其余:料.其余||{线索:2,渠道:1,主渠道:0,待办:0}}];
        const 同线={行线:Object.fromEntries(线.map((l,i)=>['c:c'+(i+1),l]).concat((料.项目||[]).map(x=>['p:'+x.id,x.线]))),线成员:料.成员||{内贸:['x'],外贸:['z']}};
        const 候选=[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'z',name:'接手丙'}];
        createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
          <HandoverView 人们={人} 候选={候选} 平均候选={{a:候选.slice(1)}} 同线={同线} 项目模式={false} 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
      };
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 两线料 = { 线: ["内贸", "内贸", "外贸", "外贸", null] };
const 等 = (线: "内贸" | "外贸", 接手人: string) => ({ id: `h-${线}`, 起日: "", 接手人, 接手人id: 接手人, 挂起天数: 0, 挂起工作日: 0, 超期: false, 我能撤回: true, 线 });

async function 开(料: object = 两线料, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: readFileSync("src/app/(app)/projects/handover/handover.css", "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __go: (v: unknown) => void }).__go(x), 料);
  await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
  return { page, errors };
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 交钮 = (page: Page) => page.locator(".ho-split-go");
const 下拉 = (page: Page, 线: string) => page.getByTestId(`ho-split-${线}`).locator(".ant-select");
async function 选(page: Page, 线: string, 名: string) {
  await 下拉(page, 线).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: new RegExp(`^${名}$`) }).click();
  await expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
}
const 两位都选 = async (page: Page) => { await 选(page, "内贸", "接手甲"); await 选(page, "外贸", "接手丙"); };
const 确认钮 = (page: Page) => page.locator(".ant-modal:visible").getByRole("button", { name: "全部交出" });
const 气泡 = async (page: Page, 话: string) => {
  await 交钮(page).locator("..").hover();
  await page.getByRole("tooltip").filter({ hasText: 话 }).waitFor();
};

it("只选了一位：全部交出灰，提示还差哪条线", async () => {
  const { page, errors } = await 开();
  try {
    await 选(page, "内贸", "接手甲");
    expect(await 交钮(page).isDisabled()).toBe(true);
    await 气泡(page, "还差外贸接手人");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("确认框写明内贸几位给谁、外贸几位给谁、线索渠道给谁；发出去的参数一致", async () => {
  const { page, errors } = await 开();
  try {
    await 两位都选(page);
    await 交钮(page).click();
    const 弹 = page.locator(".ant-modal:visible");
    await 弹.waitFor();
    const 话 = await 弹.innerText();
    expect(话).toContain("2 位客户交给「接手甲」");
    expect(话).toContain("3 位客户交给「接手丙」");
    expect(话).toContain("2 条线索、1 个渠道交给「接手丙」");
    expect(话).toContain("其中 1 位没标业务线，跟着给「接手丙」");
    await 确认钮(page).click();
    await expect.poll(() => 调(page)).toEqual([["交接分线", "a", { 内贸: "x", 外贸: "z", 其余给: "外贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("点得很快：只发一次", async () => {
  const { page, errors } = await 开();
  try {
    await page.evaluate(() => { (window as unknown as { __回: () => Promise<unknown> }).__回 = () => new Promise(() => {}); });
    await 两位都选(page);
    await 交钮(page).click();
    await 确认钮(page).click({ trial: true }); // 等框弹稳，再用真鼠标连点两下
    const r = (await 确认钮(page).boundingBox())!;
    await page.mouse.dblclick(r.x + r.width / 2, r.y + r.height / 2);
    await expect.poll(async () => (await 调(page)).length).toBe(1);
    await expect.poll(() => 交钮(page).isDisabled()).toBe(true);
    await 交钮(page).click({ force: true });
    expect((await 调(page)).length).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("有客户已单独在等确认：确认框写跳过几位，按钮只数能交的", async () => {
  const { page, errors } = await 开({ ...两线料, 单条等确认: 1, 等: [{ ...等("内贸", "接手甲"), 线: undefined }] });
  try {
    expect(await 交钮(page).innerText()).toContain("4 位");
    await 两位都选(page);
    await 交钮(page).click();
    const 弹 = page.locator(".ant-modal:visible");
    await 弹.waitFor();
    expect(await 弹.innerText()).toContain("1 位客户已单独在等确认，这次不算");
    expect(await 弹.innerText()).toContain("1 位客户交给「接手甲」");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("服务端拒：原因在卡顶，选的人不丢", async () => {
  const { page, errors } = await 开();
  try {
    await page.evaluate(() => { (window as unknown as { __回: () => Promise<unknown> }).__回 = async () => ({ ok: false, error: "接手甲现在接不了" }); });
    await 两位都选(page);
    await 交钮(page).click();
    await 确认钮(page).click();
    await page.locator(".ant-card .ls-ho-err").filter({ hasText: "接手甲现在接不了" }).waitFor();
    await expect.poll(() => 下拉(page, "内贸").innerText()).toContain("接手甲");
    expect(await 下拉(page, "外贸").innerText()).toContain("接手丙");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("一笔确认、一笔还在等：剩下的照实显示，写着在等哪条线的谁", async () => {
  const w = 等("外贸", "接手丙");
  const { page, errors } = await 开({ 线: ["外贸", "外贸"], 分线等: [w], 单条等确认: 1, 等: [w, w] });
  try {
    await page.getByText("还有外贸这一笔在等 接手丙 确认，确认或撤回后才能全部交给").first().waitFor();
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(2);
    expect(await page.getByTestId("ho-split").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("两笔都在等：写两条线各在等谁，各自能撤回", async () => {
  const 内 = 等("内贸", "接手甲"), 外 = 等("外贸", "接手丙");
  const { page, errors } = await 开({ 线: ["内贸", "外贸"], 分线等: [内, 外], 单条等确认: 2, 等: [内, 外] });
  try {
    await page.getByText("还有内贸这一笔在等 接手甲 确认、外贸这一笔在等 接手丙 确认，确认或撤回后才能全部交给").first().waitFor();
    const 行 = page.locator(".ant-table-tbody tr.ant-table-row");
    for (const [i, id] of [[0, "h-内贸"], [1, "h-外贸"]] as const) {
      await 行.nth(i).getByRole("button", { name: /撤\s?回/ }).click();
      await 行.nth(i).locator(".inlc-yes").click();
      await expect.poll(async () => (await 调(page)).at(-1)).toEqual(["撤回交接", id]);
      await expect.poll(() => 行.nth(i).locator(".inlc-yes").count()).toBe(0);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("某条线没人能接：下拉灰着写原因；筛到另一条线仍能单独交", async () => {
  const { page, errors } = await 开({ ...两线料, 成员: { 内贸: ["x"], 外贸: [] } });
  try {
    expect(await page.getByTestId("ho-split-外贸").locator(".ant-select-disabled").count()).toBe(1);
    await page.getByTestId("ho-split").locator(".ls-ho-avg-p").filter({ hasText: "外贸" }).first().waitFor();
    expect(await 交钮(page).isDisabled()).toBe(true);
    await page.locator(".ls-ho-filter-s").nth(5).click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^内贸$/ }).click();
    await page.keyboard.press("Escape");
    await expect.poll(() => page.getByTestId("ho-split").count()).toBe(0);
    await page.locator(".ant-card-body > div").first().locator(".ant-select").first().click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手甲$/ }).click();
    await page.getByRole("button", { name: "全部交给（筛出 2 位）" }).click();
    await page.locator(".ant-modal:visible").getByRole("button", { name: "全部交给" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接全部", "a", "x", { 业务线: "内贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("只有一条线：和原来一样一个下拉", async () => {
  const { page, errors } = await 开({ 线: ["内贸", "内贸", null] });
  try {
    expect(await page.getByTestId("ho-split").count()).toBe(0);
    expect(await page.locator(".ant-card-body > div").first().locator(".ant-select").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("375 宽：上下排、不横滚、下拉和按钮不小于 44 高", async () => {
  const { page, errors } = await 开(两线料, 375);
  try {
    const 框 = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!;
    const 内 = await 框(下拉(page, "内贸")), 外 = await 框(下拉(page, "外贸")), 钮 = await 框(交钮(page));
    const 平均 = await 框(page.getByTestId("ho-split").locator(".ls-ho-avg"));
    const 其余 = await 框(page.getByTestId("ho-split-rest").getByRole("button"));
    expect(外.y).toBeGreaterThanOrEqual(内.y + 内.height);
    expect(钮.y).toBeGreaterThanOrEqual(外.y + 外.height);
    for (const r of [内, 外, 钮, 平均, 其余]) expect(r.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("键盘：Tab 和回车能选、能交", async () => {
  const { page, errors } = await 开();
  try {
    const Tab到 = async (是: string) => {
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Tab");
        const 在 = await page.evaluate(() => { const e = document.activeElement; return e?.getAttribute("aria-label") || e?.textContent || ""; });
        if (在.includes(是)) return;
      }
      throw new Error(`Tab 走不到 ${是}`);
    };
    const 回车选 = async (名: string) => {
      await page.keyboard.press("Enter");
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: 名 }).waitFor();
      await page.keyboard.press("Enter");
      await expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
    };
    await page.getByRole("combobox", { name: "内贸交给" }).focus();
    await 回车选("接手甲");
    await Tab到("外贸交给");
    await 回车选("接手丙");
    await Tab到("全部交出");
    await page.keyboard.press("Enter");
    await 确认钮(page).waitFor();
    await Tab到("全部交出");
    await page.keyboard.press("Enter");
    await expect.poll(() => 调(page)).toEqual([["交接分线", "a", { 内贸: "x", 外贸: "z", 其余给: "外贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("可交 0 位：按钮灰，气泡写原因", async () => {
  const { page, errors } = await 开({ 线: ["内贸", "外贸"], 单条等确认: 2, 其余: { 线索: 0, 渠道: 0, 主渠道: 0, 待办: 0 }, 等: [{ ...等("内贸", "接手甲"), 线: undefined }, { ...等("外贸", "接手丙"), 线: undefined }] });
  try {
    await 两位都选(page);
    expect(await 交钮(page).isDisabled()).toBe(true);
    await 气泡(page, "都已单独在等确认");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

const 两项 = [{ id: "p1", name: "项目1", 客户: "同事客户", 线: "内贸" }, { id: "p2", name: "项目2", 客户: "同事客户", 线: "外贸" }];

it("客户 0 位、两条线各有项目和线索：能交，按钮不写 0 位，确认框写给谁", async () => {
  const { page, errors } = await 开({ 线: [], 项目: 两项, 其余: { 线索: 1, 渠道: 0, 主渠道: 0, 待办: 0 } });
  try {
    await 两位都选(page);
    expect(await 交钮(page).isDisabled()).toBe(false);
    expect(await 交钮(page).textContent()).not.toContain("0 位");
    await 交钮(page).click();
    const 框 = await page.locator(".ant-modal:visible").textContent();
    expect(框).toContain("内贸 1 个项目交给「接手甲」");
    expect(框).toContain("外贸 1 个项目交给「接手丙」");
    expect(框).not.toContain("0 位");
    await 确认钮(page).click();
    await expect.poll(() => 调(page)).toEqual([["交接分线", "a", { 内贸: "x", 外贸: "z", 其余给: "外贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("什么都没得交（项目都单独在等）：灰，原因写实", async () => {
  const 项目 = 两项.map((x) => ({ ...x, 交接中: 等(x.线 as "内贸", "接手甲") }));
  const { page, errors } = await 开({ 线: [], 项目, 其余: { 线索: 0, 渠道: 0, 主渠道: 0, 待办: 0 } });
  try {
    await 两位都选(page);
    expect(await 交钮(page).isDisabled()).toBe(true);
    await 气泡(page, "项目都已单独在等确认");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

const 无其余 = { 线索: 0, 渠道: 0, 主渠道: 0, 待办: 0 };
const 客户都在等 = { 线: ["内贸", "外贸"], 单条等确认: 2, 等: [{ ...等("内贸", "接手甲"), 线: undefined }, { ...等("外贸", "接手丙"), 线: undefined }] };

async function 弹框话(料: object) {
  const { page, errors } = await 开(料);
  try {
    await 两位都选(page);
    expect(await 交钮(page).isDisabled()).toBe(false);
    await 交钮(page).click();
    const 弹 = page.locator(".ant-modal:visible");
    await 弹.waitFor();
    const 话 = await 弹.innerText();
    expect(errors).toEqual([]);
    return 话;
  } finally { await page.close(); }
}

it("客户都单独在等、没有项目、还有线索：不写项目，也不写两位", async () => {
  const 话 = await 弹框话({ ...客户都在等, 其余: { ...无其余, 线索: 2 } });
  expect(话).not.toContain("的项目交给");
  expect(话).not.toContain("个项目交给");
  expect(话).not.toContain("两位");
  expect(话).toContain("2 条线索交给「接手丙」");
  expect(话).toContain("接手人确认后才转过去");
}, 60_000);

it("客户 0 位可交、只有内贸项目：没有外贸那一行", async () => {
  const 话 = await 弹框话({ ...客户都在等, 项目: [两项[0]], 其余: 无其余 });
  expect(话).toContain("内贸 1 个项目交给「接手甲」");
  expect(话).not.toContain("接手丙");
}, 60_000);

it("在等的客户和项目的客户同名：项目照样能交，数目对", async () => {
  const 话 = await 弹框话({ ...客户都在等, 项目: 两项.map((x, i) => ({ ...x, 客户: `客户${i + 1}` })), 其余: 无其余 });
  expect(话).toContain("2 个项目按业务线跟着交");
  expect(话).toContain("内贸 1 个项目交给「接手甲」");
}, 60_000);

it("客户都单独在等、只剩挂在别人客户上的待办：能交", async () => {
  const 话 = await 弹框话({ ...客户都在等, 其余: { ...无其余, 待办: 1 } });
  expect(话).toContain("1 条挂在别人客户上的待办交给「接手丙」");
}, 60_000);

it.each(表)("情况表 $名：框里写的行和给谁 = 实际建的笔", async ({ 内, 外, 待办, 线索, 有项目, 笔 }) => {
  const 侧 = [["内贸", 内], ["外贸", 外]] as const;
  // 没有可交客户的那条线放一位单独在等的，分线框才出得来
  const 料 = {
    线: ["内贸", "外贸"], 单条等确认: 侧.filter(([, v]) => v !== "客").length,
    等: 侧.map(([l, v]) => (v === "客" ? null : { ...等(l, "别人"), 线: undefined })),
    项目: 侧.flatMap(([l, v], i) => (v === "项" ? [{ ...两项[i] }] : [])),
    其余: { 线索, 渠道: 线索, 主渠道: 0, 待办 },
  };
  const { page, errors } = await 开(料);
  try {
    await 两位都选(page);
    if (!笔.内贸 && !笔.外贸) { expect(await 交钮(page).isDisabled()).toBe(true); return; }
    await 交钮(page).click();
    await page.locator(".ant-modal:visible").waitFor();
    const 行 = Object.fromEntries(await page.locator(".ant-modal:visible .csq-row").evaluateAll((els) => els.map((e) => [e.querySelector(".csq-tag")!.textContent!, e.querySelector(".csq-t")!.textContent!])));
    for (const [l, v] of 侧) {
      const 名 = l === "内贸" ? "接手甲" : "接手丙";
      if (v === "客") expect(行[l]).toContain(`1 位客户交给「${名}」`);
      else if (v === "项") expect(行[l]).toContain(`1 个项目交给「${名}」`);
      else expect(行[l]).toBeUndefined();
    }
    const 其余 = [线索 && "1 条线索", 线索 && "1 个渠道", 待办 && !有项目 && "1 条挂在别人客户上的待办"].filter(Boolean).join("、");
    expect(行["其余"]).toBe(其余 ? `${其余}交给「接手丙」` : undefined);
    expect(行["待办"]).toBe(待办 && 有项目 ? "1 条挂在别人客户上的待办跟着那位客户上的项目交，分不出的交给「接手丙」" : undefined);
    // 确定会收到东西的人（线那行、其余那行）= 服务端建的笔
    const 收 = ["内贸", "外贸", "其余"].map((k) => 行[k] ?? "").join();
    expect({ 内贸: 收.includes("接手甲"), 外贸: 收.includes("接手丙") }).toEqual(笔);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("只剩挂在别人客户上的待办：能换给另一位", async () => {
  const { page, errors } = await 开({ ...客户都在等, 其余: { ...无其余, 待办: 1 } });
  try {
    await 两位都选(page);
    await page.getByTestId("ho-split-rest").getByRole("button").click();
    await 交钮(page).click();
    await 确认钮(page).click();
    await expect.poll(() => 调(page)).toEqual([["交接分线", "a", { 内贸: "x", 外贸: "z", 其余给: "内贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
