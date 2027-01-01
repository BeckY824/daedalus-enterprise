/**
 * 离职交接要接手人确认（客户 11-13）的界面：
 *   - 离职交接看板：在等确认的客户 / 项目行不再给「交」，显示「等 X 确认」（满 7 天带「已等 N 天」），后面「改人」「撤回」；
 *     「全部交给」在等时整张卡顶上写「已全部交给 · 等 X 确认」；有单条在等时「全部交给」点不了并说明
 *   - 「还有 N 笔在等…」那句说明一行放不下省略号 + 悬停看全
 *   - 客户页顶上横幅：离职交接说清交的是什么（1 个项目：X），确认框标题同
 * 1024 / 1280 / 1366 三个宽度：超长人名、客户名一行放不下省略号 + 悬停看全，页面不横滚，按钮整个在格子里、点得中
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 看板: string, 横幅: string;
const 长人 = "名字特别特别长的一位同事".repeat(4);
const 长客户 = "某某超长公司名".repeat(8);
const plugin: Plugin = { name: "offboard-confirm", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = `const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return{ok:true,message:'好了',客户:0}};`;
  stub(/^\.\/actions$/, `${记}export const 交接分线=async()=>({ok:true}),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定');`);
  stub(/handover-actions$/, `${记}export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 打包 = async (contents: string) => (await build({
  stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
})).outputFiles[0].text;

beforeAll(async () => {
  const 等 = (id: string, 天: number, 我能撤回 = true, 超期 = false) => ({ id, 起日: "2000-01-01", 接手人: 长人, 接手人id: "t", 挂起天数: 天, 挂起工作日: 天, 超期, 我能撤回 });
  看板 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    const 长人=${JSON.stringify(长人)}, 长客户=${JSON.stringify(长客户)};
    const 人们=[
      {id:'a',name:长人,上级:长人,交接中:false,单条等确认:2,
        客户:[{id:'c1',name:长客户,项目数:3,交接中:${JSON.stringify(等("h1", 8, true, true))}},{id:'c2',name:'还没交的客户',项目数:0,级别:'A'}],
        项目:[{id:'p1',name:'项目'+长客户,客户:长客户,交接中:${JSON.stringify(等("h2", 1, false))}}],
        其余:{线索:3,渠道:0,主渠道:0,待办:0}},
      {id:'b',name:'全部交了的人',上级:null,交接中:true,单条等确认:0,整包:${JSON.stringify(等("h3", 9))},
        客户:[{id:'c3',name:长客户,项目数:1,交接中:${JSON.stringify(等("h3", 9))}}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}},
    ];
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <HandoverView 人们={人们} 候选={[{id:'t',name:长人},{id:'u',name:'接手人'}]} 项目模式 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
  `);
  const 离职行 = {
    id: "h9", kind: "离职", 从: 长人, 给: 长人, 发起人: 长人, 自己的: false, way: "项目", reason: null, 个数: { 项目: 1 },
    确认说明: "确认后这个项目的负责人改成你，卡点认领跟着转；客户负责人不变。", 客户: [], 客户总数: 0, 离职说: `1 个项目：${长客户}`,
    createdAt: "2026-11-01T00:00:00.000Z", 我能确认: true, 我能撤回: false, 我能改接手人: false, 接手人id: "u1", 状态: "待确认",
  };
  横幅 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    window.__go=()=>createRoot(document.getElementById('root')).render(<App><HandoverPending 等我确认={[${JSON.stringify(离职行)}]} 我发起的={[]} 候选={[]} 我="u1"/></App>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, bundle: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const width of [1024, 1280, 1366]) {
  it(`${width} 宽看板：等确认的行写「等 X 确认」（满 7 天带已等天数），省略号悬停看全，改人 / 撤回在格子里点得中`, async () => {
    const { page, errors } = await 开(width, 看板);
    try {
      const 卡们 = page.locator(".ant-card");
      await expect.poll(() => 卡们.count()).toBe(2);
      expect(await 不横滚(page)).toBe(true);
      // 等确认那一格：一行、省略号、悬停 title 带发起日和天数
      const 格 = await page.evaluate(() => [...document.querySelectorAll(".ant-card .ant-table-tbody .ant-typography[title]")]
        .filter((x) => x.textContent?.startsWith("等 "))
        .map((x) => {
          const el = x as HTMLElement; const 行 = el.closest("td")!.getBoundingClientRect(); const r = el.getBoundingClientRect();
          return { 字: el.textContent, title: el.title, 省略: getComputedStyle(el).textOverflow === "ellipsis" && getComputedStyle(el).whiteSpace === "nowrap", 在格内: r.left >= 行.left - 0.5 && r.right <= 行.right + 0.5, 一行: r.height < 30 };
        }));
      expect(格).toHaveLength(3);
      for (const g of 格) expect(g).toMatchObject({ 省略: true, 在格内: true, 一行: true });
      expect(格[0].title).toContain("2000-01-01 交给");
      expect(格[0].title).toContain("已等 8 天");
      // 满 7 天的带「已等 N 天」，没满的不带（文字可能被省略，按 title 和原文判）
      expect(格[0].字).toContain("已等 8 天");
      expect(格[1].字).not.toContain("已等");
      // 我能撤回的有改人 / 撤回，按钮整个在格子里、点得中；不能撤回的那行没有
      const 钮 = await page.evaluate(() => [...document.querySelectorAll(".ant-card .ant-table-tbody button")]
        .filter((b) => ["改人", "撤回"].includes(b.textContent?.replace(/\s/g, "") ?? ""))
        .map((b) => { b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); const td = b.closest("td")!.getBoundingClientRect(); return { 字: b.textContent?.replace(/\s/g, ""), 在内: r.left >= td.left && r.right <= td.right + 0.5, 点中: b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }; }));
      expect(钮).toEqual([
        { 字: "改人", 在内: true, 点中: true }, { 字: "撤回", 在内: true, 点中: true },
        { 字: "改人", 在内: true, 点中: true }, { 字: "撤回", 在内: true, 点中: true },
      ]);
      // 还没交的那行照旧能选人交；有单条在等，「全部交给」点不了并说明
      const 甲 = 卡们.nth(0);
      expect(await 甲.innerText()).toContain("还有 2 笔在等接手人确认，确认或撤回后才能全部交给");
      expect(await 甲.getByRole("button", { name: /全部交给/ }).isDisabled()).toBe(true);
      // 那句说明一行、省略号、悬停看全，不出卡片
      const 说明 = await 甲.evaluate((卡) => {
        const el = 卡.querySelector(".ofb-hint") as HTMLElement; const k = 卡.getBoundingClientRect(); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        return { title: el.title, 省略: cs.textOverflow === "ellipsis" && cs.whiteSpace === "nowrap" && cs.overflow === "hidden", 一行: r.height < 24, 在内: r.left >= k.left && r.right <= k.right + 0.5 };
      });
      expect(说明).toEqual({ title: "还有 2 笔在等接手人确认，确认或撤回后才能全部交给", 省略: true, 一行: true, 在内: true });
      expect(await 甲.getByRole("button", { name: /^交\s?接$/ }).count()).toBe(1);
      // 全部交了的人：卡顶写已全部交给 · 等确认，没有「全部交给」按钮
      const 乙 = 卡们.nth(1);
      expect(await 乙.innerText()).toContain("已全部交给");
      expect(await 乙.getByRole("button", { name: /全部交给/ }).count()).toBe(0);
      const 顶 = await 乙.evaluate((卡) => { const k = 卡.getBoundingClientRect(); return [...卡.querySelectorAll("button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= k.left && r.right <= k.right; }); });
      expect(顶).toBe(true);
      // 撤回 → 就地确认（ls.ho.revoke，PR5b）：不点确认不调；点了才调 撤回交接(h1)
      await 甲.locator(".ant-table-tbody button", { hasText: "撤回" }).first().click();
      const 问 = 甲.locator(".inlc-ask").first();
      await 问.waitFor();
      expect(await 问.innerText()).toContain("撤回这笔交接");
      expect(await page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? [])).toEqual([]);
      expect(await 不横滚(page)).toBe(true);
      await 问.getByRole("button", { name: "撤回" }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? [])).toEqual([["撤回交接", "h1"]]);
      // 改人 → 选新接手人 → 调 改接手人(h1, u)
      await 甲.locator(".ant-table-tbody button", { hasText: "改人" }).first().click();
      const 改框 = page.locator(".ant-modal:not(.ant-modal-confirm)").filter({ hasText: "改接手人" });
      await 改框.waitFor();
      await 改框.locator(".ant-select").click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手人$/ }).click();
      await 改框.getByRole("button", { name: /^改$/ }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? [])).toEqual([["撤回交接", "h1"], ["改接手人", "h1", "u"]]);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it(`${width} 宽客户页横幅：离职交接写清交的是哪个项目，不横滚，确认框标题同`, async () => {
    const { page, errors } = await 开(width, 横幅);
    try {
      // 方案 C（12-07）：顶部只有一条汇总横幅（交接待确认），点「查看并处理」才展开逐笔明细；明细和按钮都在 [cu-handover] 里
      const 条 = page.getByTestId("cu-handover");
      await 条.waitFor();
      expect(await page.getByTestId("cu-handover-bar").innerText()).toContain("等你确认");
      await page.getByTestId("cu-handover-toggle").click();
      await page.getByTestId("cu-handover-panel").waitFor();
      expect(await 条.innerText()).toContain("名下的 1 个项目：");
      expect(await 不横滚(page)).toBe(true);
      const 钮在屏内 = await page.evaluate(() => [...document.querySelectorAll("[data-testid=cu-handover] button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; }));
      expect(钮在屏内).toBe(true);
      // 11-15（原型 cu.handover）：确认接手不再弹框——原来框里那句「确认后什么转过来」挪到横幅里；点了直接接、按钮原地变 ✓
      expect(await 条.innerText()).toContain("客户负责人不变");
      await 条.getByRole("button", { name: /确认接手/ }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? [])).toEqual([["确认交接", "h9", undefined]]); // 第三个是可选的附言（T-1853），没写就是空
      await 条.getByRole("status").filter({ hasText: "已接手" }).waitFor();
      expect(await page.getByRole("dialog").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("T-1109 离职交接：级别用统一级别章；超期（超过 15 个工作日或 30 个自然日）的等确认行标红；单字钮「交」写成「交接」", async () => {
  const { page, errors } = await 开(1280, 看板);
  try {
    const 卡 = page.locator("#ho-card-a");
    const 章 = 卡.locator("tr[data-row-key='c2'] td .cust-level-A").filter({ visible: true });
    expect(await 章.count()).toBe(1);
    const 超 = 卡.locator("tr[data-row-key='c1']");
    expect(await 超.getAttribute("class")).toContain("tri-overdue");
    expect(await 超.locator(".ofb-wait-t").getAttribute("class")).toContain("ant-typography-danger");
    expect(await 卡.locator("tr[data-row-key='p1']").getAttribute("class")).not.toContain("tri-overdue");
    expect((await 卡.locator("tr[data-row-key='c2'] .ls-ho-give").innerText()).replace(/\s/g, "")).toBe("交接");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
