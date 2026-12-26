/**
 * 「挂靠申请」页「重复咨询待补建」一栏（projects/attach/UnbuiltCard.tsx，P-公海-15 后半），真 Chromium，1280 宽和手机 390 宽：
 *   - 管的人：一行 + 省略号（超长渠道 / 对接人 / 沟通悬停看全文）、页面不横滚；带锚点 id（通知点进来落在这一栏）
 *   - 补建：锚在键上的确认浮层确认了才调（浮层挂在 body 上，不被卡内表格可视区截；Esc 收起、焦点回「补建」）；服务端回「要手选」= 弹框列这条线能接的销售，选一位再点，带着选的人再调一次；成了顶上一句结果、不弹顶部提示
 *   - 不补建：弹框原因必填（空着确认键点不了），写了才调、带原因
 *   - 被挡（已被处理）：原因就地写在那一行
 *   - 市场同事：只看「我交的」，只有客户编号 / 时间 / 状态 / 结果，没有任何键；销售（两份都空）：整栏不出现
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser;
const 包: Record<string, string> = {};
const 长 = "特别特别长的一段文字".repeat(6);
const 桩 = `
  const 记=(名,成)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);const 挡=(window.__挡||{})[名];if(挡)return {ok:false,error:挡};return typeof 成==='function'?成(...x):成};
  export const 补建待补建=记('补建待补建',(键,指定)=>指定?{ok:true,提示:'已补建，交给 小王 跟进'}:(window.__要手选?{ok:false,要手选:{为什么:'规则「线索分配」没开，没有自动分配',候选:[{id:'s1',名:'小王'},{id:'s2',名:${JSON.stringify(长)}}]}}:{ok:true,提示:'已补建，建在客户负责人 老李 名下'}));
  export const 不补建待补建=记('不补建待补建',{ok:true,提示:'已关闭，已告诉交的同事'});`;
const plugin: Plugin = { name: "unbuilt", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){(window.__刷=(window.__刷||0)+1)},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/unbuilt-actions$/, 补全动作桩("src/app/(app)/projects/attach/unbuilt-actions.ts", 桩));
  stub(/^\.\/repeat-actions$/, 补全动作桩("src/app/(app)/projects/attach/repeat-actions.ts", "export const 选待办=async()=>({ok:true});export const 审二次新建申请=async()=>({ok:true});"));
  stub(/^\.\/actions$/, "export const 打开挂靠只读卡=async()=>({ok:false,error:'x'});");
  stub(/readonly-card-actions$/, 补全动作桩("src/app/(app)/projects/[id]/readonly-card-actions.ts", "export const 打开客户只读卡Action=async()=>({ok:false,error:'x'});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 打包 = async (body: string) => (await build({
  stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import AttachView from '@/app/(app)/projects/attach/AttachView';
    ${body}
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={DEFAULT_BUSINESS}><Test/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
})).outputFiles[0].text;

const 行 = (键: string, 状态: string, 补: object = {}) => ({
  键, 状态, 类: "没人接", 客户编号: "NO.000123", 渠道: `小红书|${长}`, 对接人: `王经理${长}（号码撞上的联系人）`, 沟通方式: "电话",
  沟通时间: "2026-11-20T02:00:00.000Z", 沟通内容: `老客户来电问新一期报价${长}`, 没建原因: "能接的销售本月都已满额", 通知了: `销售管理：${长}`,
  交的人: `渠运${长}`, 交的时间: "2026-11-23T03:00:00.000Z", 结果: null, ...补,
});

beforeAll(async () => {
  const 管 = [
    行("h1:0", "待补建"),
    // 已补建、看的人进得了那条线索：服务端给了最终地址
    行("h2:0", "已补建", { 结果: { 话: "补成线索「重复咨询-NO.000123」，交给 小王 跟进", 谁: "销管某", 时间: "2026-11-23T05:00:00.000Z", 线索: { 名: "重复咨询-NO.000123", 链接: "/customers/c1?p=p1#proj" } } }),
    // 已补建、看的人进不了：链接 null，只有字
    行("h3:0", "已补建", { 客户编号: "NO.000456", 结果: { 话: "补成线索「重复咨询-NO.000456」，按区域自动分配给 小李 跟进", 谁: "销管某", 时间: "2026-11-23T04:00:00.000Z", 线索: { 名: "重复咨询-NO.000456", 链接: null } } }),
  ];
  包.管 = await 打包(`function Test(){return <AttachView 我的={[]} 待补建={{管:${JSON.stringify(管)},我交的:[]}}/>}`);
  const 我交的 = [{ 键: "h1:0", 客户编号: "NO.000123", 交的时间: "2026-11-23T03:00:00.000Z", 状态: "已关闭", 结果: { 话: "不补建：客户只是问问价", 谁: "销管某", 时间: "2026-11-23T05:00:00.000Z" } }];
  包.市场 = await 打包(`function Test(){return <AttachView 我的={[]} 待补建={{管:null,我交的:${JSON.stringify(我交的)}}}/>}`);
  包.销售 = await 打包("function Test(){return <AttachView 我的={[]} 待补建={{管:null,我交的:[]}}/>}");
  包.管空 = await 打包("function Test(){return <AttachView 我的={[]} 待补建={{管:[],我交的:[]}}/>}");
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(bundle: string, width: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
  return { page, errors };
}
const 调了 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const 无顶部提示 = async (page: Page) => expect(await page.locator(".ant-message-notice").count()).toBe(0);
const 栏 = (page: Page) => page.locator("#repeat-unbuilt");
/** 「补建」的确认浮层（开着的那个） */
const 确认浮层 = (page: Page) => page.locator(".ls-ub-pop:not(.ant-popover-hidden)");
/** antd 两个汉字的键会自动插空格（「补 建」）；「不补建」三个字不插，免得被当成「补建」 */
const 补建键 = /^补\s?建$/;
const 取消键 = /^取\s?消$/;

/** 卡片、表格可视区、某个元素的框（横向） */
const 框of = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { 左: r.left, 右: r.right, 上: r.top, 下: r.bottom }; });

// 1280 宽：真页面左栏占掉一截，卡内约 982（3703 实操量的），这里把根节点收到 1010 宽照着摆；别的宽度照视口
for (const [宽, 根宽] of [[1280, 1010], [1366, 0], [1920, 0]] as const) {
  it(`${宽} 宽：「补建 / 不补建」钉在右边、不横滑就在卡片可视范围里，往右滑时左边有分隔；点补建后确认浮层整块在屏里、不用横滑，Esc / 取消收起焦点回原键；页面不横滚；已补建行进得了的有链接、进不了的没有`, async () => {
    const { page, errors } = await 开(包.管, 宽);
    try {
      if (根宽) await page.evaluate((w) => { document.getElementById("root")!.style.width = `${w}px`; }, 根宽);
      await 栏(page).locator(".ant-table-tbody tr").first().waitFor();
      expect(await 不横滚(page)).toBe(true);
      const 卡 = await 框of(page, "#repeat-unbuilt .ant-card-body");
      const 可视 = await 框of(page, "#repeat-unbuilt .ant-table-content");
      const 待 = 栏(page).locator(".ant-table-tbody tr").filter({ hasText: "待补建" }).first();
      for (const 名 of [补建键, "不补建"]) {
        const b = await 待.getByRole("button", { name: 名 }).evaluate((e) => { const r = e.getBoundingClientRect(); const td = e.closest("td")!.getBoundingClientRect(); return { 左: r.left, 右: r.right, 格左: td.left, 格右: td.right }; });
        // 在卡片里、在表格可视区里（不用横滑），也没被操作格自己截掉
        expect(b.左).toBeGreaterThanOrEqual(Math.max(卡.左, 可视.左) - 0.5);
        expect(b.右).toBeLessThanOrEqual(Math.min(卡.右, 可视.右, 宽) + 0.5);
        expect(b.左).toBeGreaterThanOrEqual(b.格左);
        expect(b.右).toBeLessThanOrEqual(b.格右);
      }
      const 量 = await page.locator("#repeat-unbuilt .ant-table-content").evaluate((e) => ({ 要滑: e.scrollWidth > e.clientWidth + 1 }));
      const 操作格 = 待.locator("td").last();
      expect(await 操作格.getAttribute("class")).toContain("ant-table-cell-fix-end");
      if (量.要滑) {
        // 还能往右滑：操作列左边那道分隔亮着；滑到最右收起、键还在原处
        await expect.poll(() => 操作格.evaluate((e) => getComputedStyle(e, "::after").opacity)).toBe("1");
        const 前 = await 待.getByRole("button", { name: "不补建" }).evaluate((e) => e.getBoundingClientRect().left);
        await page.locator("#repeat-unbuilt .ant-table-content").evaluate((e) => { e.scrollLeft = e.scrollWidth; });
        await expect.poll(() => 操作格.evaluate((e) => getComputedStyle(e, "::after").opacity)).toBe("0");
        expect(await 待.getByRole("button", { name: "不补建" }).evaluate((e) => e.getBoundingClientRect().left)).toBeCloseTo(前, 0);
        await page.locator("#repeat-unbuilt .ant-table-content").evaluate((e) => { e.scrollLeft = 0; });
      }
      // 点「补建」：确认浮层（问句 + 补建 / 取消）整块在屏里、离屏边至少 8px，不用横滑就点得到（中心点上就是它自己、没被盖住），页面不横滚；
      // 操作列不变宽、照旧钉右；只是问，还没调
      const 列宽 = await 操作格.evaluate((e) => e.getBoundingClientRect().width);
      const 补 = 待.getByRole("button", { name: 补建键 });
      await 补.click();
      const 浮 = 确认浮层(page);
      await 浮.waitFor();
      await expect.poll(() => 浮.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
      const 块 = await 浮.locator(".ant-popover-container").evaluate((e) => { const r = e.getBoundingClientRect(); return { 左: r.left, 右: r.right, 上: r.top, 下: r.bottom }; });
      expect(块.左, JSON.stringify(块)).toBeGreaterThanOrEqual(8);
      expect(块.右, JSON.stringify(块)).toBeLessThanOrEqual(宽 - 8);
      expect(块.上).toBeGreaterThanOrEqual(0);
      expect(块.下).toBeLessThanOrEqual(900);
      expect(await 浮.innerText()).toContain("负责人这时能接就给他，接不了由你选一位销售");
      for (const 件 of [浮.locator(".ant-popconfirm-description"), 浮.getByRole("button", { name: 补建键 }), 浮.getByRole("button", { name: 取消键 })]) {
        const 量 = await 件.evaluate((e) => {
          const r = e.getBoundingClientRect(); const 点 = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          return { 左: r.left, 右: r.right, 上: r.top, 下: r.bottom, 是它: !!点 && e.contains(点) };
        });
        expect(量.左, JSON.stringify(量)).toBeGreaterThanOrEqual(块.左 - 0.5);
        expect(量.右, JSON.stringify(量)).toBeLessThanOrEqual(块.右 + 0.5);
        expect(量.上).toBeGreaterThanOrEqual(块.上 - 0.5);
        expect(量.下).toBeLessThanOrEqual(块.下 + 0.5);
        expect(量.是它, JSON.stringify(量)).toBe(true);
      }
      expect(await 不横滚(page)).toBe(true);
      expect(await 操作格.evaluate((e) => e.getBoundingClientRect().width)).toBeCloseTo(列宽, 0);
      expect(await 操作格.getAttribute("class")).toContain("ant-table-cell-fix-end");
      expect(await 调了(page)).toEqual([]);
      // 取消：收起、焦点回「补建」
      await 浮.getByRole("button", { name: 取消键 }).click();
      await 浮.waitFor({ state: "hidden" });
      await expect.poll(() => 补.evaluate((e) => document.activeElement === e)).toBe(true);
      // 键盘点开：焦点挪到「取消」；Esc 收起、焦点回「补建」；没调
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect.poll(() => 补.evaluate((e) => document.activeElement === e)).toBe(true);
      await page.keyboard.press("Enter");
      await 浮.waitFor();
      await expect.poll(() => page.evaluate(() => document.activeElement?.closest(".ls-ub-pop") ? document.activeElement.textContent?.replace(/\s/g, "") : null)).toBe("取消");
      await page.keyboard.press("Escape");
      await 浮.waitFor({ state: "hidden" });
      await expect.poll(() => 补.evaluate((e) => document.activeElement === e)).toBe(true);
      expect(await 调了(page)).toEqual([]);
      // 已补建：进得了的那行，线索名是链接（最终地址），整格照旧一行 + 悬停看全文；进不了的那行没有链接
      const 有 = 栏(page).locator(".ant-table-tbody tr").filter({ hasText: "重复咨询-NO.000123" });
      const 链 = 有.locator("a.ls-ub-lead");
      expect(await 链.count()).toBe(1);
      expect(await 链.getAttribute("href")).toBe("/customers/c1?p=p1#proj");
      expect(await 链.innerText()).toBe("重复咨询-NO.000123");
      const 格 = 有.locator(".ls-ub-one[title*='补成线索']");
      expect(await 格.getAttribute("title")).toMatch(/^补成线索「重复咨询-NO.000123」，交给 小王 跟进；销管某 2026-11-23 \d\d:00$/);
      expect(await 格.evaluate((e) => getComputedStyle(e).whiteSpace)).toBe("nowrap");
      const 没 = 栏(page).locator(".ant-table-tbody tr").filter({ hasText: "重复咨询-NO.000456" });
      expect(await 没.locator("a").count()).toBe(0);
      expect(await 没.locator(".ls-ub-one[title*='补成线索']").innerText()).toContain("重复咨询-NO.000456");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("操作列左边的分隔、补建的确认浮层：浅色、深色都跟着颜色 token 走（分隔线色 / 浮层底，不是写死的白）", async () => {
  const 底色 = async (深: boolean) => {
    const { page } = await 开(包.管, 1280);
    try {
      if (深) {
        await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
        for (const f of ["antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
      }
      await page.evaluate(() => { document.getElementById("root")!.style.width = "1010px"; });
      const 格 = 栏(page).locator(".ant-table-tbody tr").filter({ hasText: "待补建" }).first().locator("td").last();
      await 格.waitFor();
      const 分隔 = await 格.evaluate((e) => ({ 图: getComputedStyle(e, "::after").backgroundImage, 面板: getComputedStyle(document.documentElement).getPropertyValue("--panel").trim() }));
      // 「补建」的确认浮层：底色是浮层底 --pop-bg（深色跟着换），问句是可读的字色、不是底色
      await 格.getByRole("button", { name: 补建键 }).click();
      const 浮 = 确认浮层(page).locator(".ant-popover-container");
      await 浮.waitFor();
      const 浮层 = await 浮.evaluate((e) => {
        const 样 = document.createElement("i"); 样.style.background = "var(--pop-bg)"; 样.style.color = "var(--ink)"; document.body.append(样);
        const 要 = { 底: getComputedStyle(样).backgroundColor, 墨: getComputedStyle(样).color }; 样.remove();
        return { 底: getComputedStyle(e).backgroundColor, 要底: 要.底, 字: getComputedStyle(e.querySelector(".ant-popconfirm-title")!).color, 墨: 要.墨 };
      });
      return { ...分隔, 浮层 };
    } finally { await page.close(); }
  };
  const 浅 = await 底色(false), 深 = await 底色(true);
  expect(浅.图).toContain("linear-gradient");
  expect(深.图).toContain("linear-gradient");
  expect(深.面板).not.toBe(浅.面板);
  expect(深.图).not.toBe(浅.图);
  for (const 色 of [浅.浮层, 深.浮层]) {
    expect(色.底, JSON.stringify(色)).toBe(色.要底);
    expect(色.字, JSON.stringify(色)).not.toBe(色.底);
  }
  expect(深.浮层.底).not.toBe(浅.浮层.底);
}, 60_000);

for (const 宽 of [1280, 390]) {
  it(`${宽} 宽：一行 + 省略号、悬停看全文、页面不横滚；补建在浮层里确认了才调，成了顶上一句结果`, async () => {
    const { page, errors } = await 开(包.管, 宽);
    try {
      await 栏(page).waitFor();
      expect(await 栏(page).locator(".ant-card-head-title").innerText()).toBe("重复咨询待补建");
      // 超长的格子：电脑一行、省略号；手机卡片里写全。title 都是全文
      const 格 = 栏(page).locator(".ls-ub-one", { hasText: "老客户来电问新一期报价" }).first();
      const 量 = await 格.evaluate((e) => ({ 一行: getComputedStyle(e).whiteSpace === "nowrap", 截了: e.scrollWidth > e.clientWidth, 高: e.getBoundingClientRect().height }));
      expect(量.一行).toBe(宽 >= 768);
      expect(量.截了).toBe(宽 >= 768);
      if (宽 >= 768) expect(量.高).toBeLessThan(30);
      expect(await 格.getAttribute("title")).toContain(长);
      expect(await 不横滚(page)).toBe(true);
      // 已补建那一行没有键，处理结果写着
      const 已 = 栏(page).locator(宽 < 768 ? ".dl-card" : ".ant-table-tbody tr").filter({ hasText: "已补建" });
      expect(await 已.getByRole("button").count()).toBe(0);
      expect(await 已.locator(".ls-ub-one[title*='补成线索']").count()).toBe(2);
      // 补建：先在浮层里确认
      await 栏(page).getByRole("button", { name: 补建键 }).first().click();
      const 问 = 确认浮层(page);
      await 问.waitFor();
      expect(await 调了(page)).toEqual([]);
      await 问.getByRole("button", { name: 补建键 }).click();
      await page.getByRole("alert").filter({ hasText: "已补建，建在客户负责人 老李 名下" }).waitFor();
      expect(await 调了(page)).toEqual([["补建待补建", "h1:0", null]]);
      await 无顶部提示(page);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it(`${宽} 宽：选的人本月分满了：框留着、那句话整句看得到；换一位再交就成（T-0845）`, async () => {
    const { page, errors } = await 开(包.管, 宽);
    try {
      const 满话 = "他这个月已经分了 30 条，配额 30 条，分满了：找他的上级调配额，或者分给别人";
      const 挡 = (话: string | null) => page.evaluate((x) => { (window as unknown as { __挡: object }).__挡 = x ? { 补建待补建: x } : {}; }, 话);
      await page.evaluate(() => { (window as unknown as { __要手选: boolean }).__要手选 = true; });
      await 栏(page).getByRole("button", { name: 补建键 }).first().click();
      await 确认浮层(page).getByRole("button", { name: 补建键 }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "选一位接手的销售" });
      await 框.waitFor();
      await 挡(满话);
      await 框.locator(".ant-select").click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").nth(1).click();
      await 框.getByRole("button", { name: "补建给他" }).click();
      const 错 = 框.locator(".ls-row-err");
      await 错.waitFor();
      expect(await 错.innerText()).toBe(满话);
      expect(await 错.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)).toBe(true);
      await 挡(null);
      await 框.locator(".ant-select").click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: "小王" }).click();
      await 错.waitFor({ state: "detached" });
      await 框.getByRole("button", { name: "补建给他" }).click();
      await 框.waitFor({ state: "hidden" });
      expect(await 调了(page)).toEqual([["补建待补建", "h1:0", null], ["补建待补建", "h1:0", "s2"], ["补建待补建", "h1:0", "s1"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it(`${宽} 宽：挑不到人弹框手选，选了才点得了、带着选的人再调；不补建原因必填`, async () => {
    const { page, errors } = await 开(包.管, 宽);
    try {
      await page.evaluate(() => { (window as unknown as { __要手选: boolean }).__要手选 = true; });
      await 栏(page).getByRole("button", { name: 补建键 }).first().click();
      await 确认浮层(page).getByRole("button", { name: 补建键 }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "选一位接手的销售" });
      await 框.waitFor();
      expect(await 框.innerText()).toContain("规则「线索分配」没开");
      const 交钮 = 框.getByRole("button", { name: "补建给他" });
      expect(await 交钮.isDisabled()).toBe(true);
      await 框.locator(".ant-select").click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: "小王" }).click();
      await 交钮.click();
      await expect.poll(() => 调了(page)).toEqual([["补建待补建", "h1:0", null], ["补建待补建", "h1:0", "s1"]]);
      await page.getByRole("alert").filter({ hasText: "已补建，交给 小王 跟进" }).waitFor();
      await 框.waitFor({ state: "hidden" });
      // 不补建：原因空着点不了
      await 栏(page).getByRole("button", { name: "不补建" }).first().click();
      const 关框 = page.getByRole("dialog").filter({ hasText: "原因必填" });
      await 关框.waitFor();
      const 关钮 = 关框.getByRole("button", { name: "不补建" });
      expect(await 关钮.isDisabled()).toBe(true);
      await 关框.locator("input").fill("   ");
      expect(await 关钮.isDisabled()).toBe(true);
      await 关框.locator("input").fill("客户只是问问价");
      await 关钮.click();
      await expect.poll(async () => (await 调了(page)).at(-1)).toEqual(["不补建待补建", "h1:0", "客户只是问问价"]);
      await page.getByRole("alert").filter({ hasText: "已关闭，已告诉交的同事" }).waitFor();
      await 无顶部提示(page);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it(`${宽} 宽：被挡（已被处理）原因就地写在那一行；市场同事只看我交的、没有键；销售整栏不出现`, async () => {
    const { page, errors } = await 开(包.管, 宽);
    try {
      await page.evaluate(() => { (window as unknown as { __挡: Record<string, string> }).__挡 = { 补建待补建: "这条已经补建了（销管某 处理），不用再处理" }; });
      await 栏(page).getByRole("button", { name: 补建键 }).first().click();
      await 确认浮层(page).getByRole("button", { name: 补建键 }).click();
      await 栏(page).locator(".ls-row-err").filter({ hasText: "这条已经补建了" }).waitFor();
      await 无顶部提示(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
    const 市 = await 开(包.市场, 宽);
    try {
      await 栏(市.page).waitFor();
      expect(await 栏(市.page).locator(".ant-card-head-title").innerText()).toBe("我交的重复咨询");
      expect(await 市.page.locator(".ant-card-head-title", { hasText: "重复咨询待补建" }).count()).toBe(0);
      expect(await 栏(市.page).getByRole("button").count()).toBe(0);
      const 字 = await 栏(市.page).innerText();
      expect(字).toContain("NO.000123");
      expect(字).toContain("已关闭");
      expect(字).not.toContain("小红书");
      expect(await 不横滚(市.page)).toBe(true);
      expect(市.errors).toEqual([]);
    } finally { await 市.page.close(); }
    // 销售（不给看）、上级一条都没有（T-0839）：都只留一句，不摆空卡
    for (const 谁 of ["销售", "管空"] as const) {
      const 销 = await 开(包[谁], 宽);
      try {
        await 销.page.getByText(/没有要处理的重复客户|没有待补建的重复咨询/).first().waitFor();
        expect(await 销.page.getByText("没有要处理的重复客户").count(), 谁).toBe(1);
        expect(await 栏(销.page).count(), 谁).toBe(0);
        expect(await 销.page.getByText(/重复咨询待补建|我交的重复咨询|没有待补建/).count(), 谁).toBe(0);
        expect(销.errors).toEqual([]);
      } finally { await 销.page.close(); }
    }
  }, 60_000);
}
