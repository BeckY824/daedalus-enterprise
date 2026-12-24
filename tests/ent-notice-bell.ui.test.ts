/**
 * 企业版站内通知的铃铛（components/NoticeBell.tsx，11-01）。
 *
 *   左栏顶上搜索框右边：红数 = 未读条数；aria-label「通知，N 条未读」
 *   点开右侧抽屉「通知」：列最近的通知，没读的加粗 + 蓝点；「全部已读」清掉红数
 *   点一条：标已读、红数减一、关抽屉、跳到那条的链接
 *   空：「还没有通知」
 *   Windows 1024：搜索框 + 铃铛一行不折、页面不横向溢出；抽屉标题和「全部已读」不折行；超长标题截断
 *   暗黑：标题字是暗底的浅色；减弱动态：抽屉不走过渡
 *   此刻还能放弃的（服务端给 放弃项目，11-21）：条目下多一颗「放弃（豁免）」，点了原地弹放弃框、交了换成「已放弃，转给 X」；
 *   「申请恢复」那条服务端给了 驳回客户（E-599 二）：多一颗「驳回」，点了弹后果框、理由预选「该客户已核实为无效，不予恢复」可改成「其他」自己写（必填）、交了换成「已驳回，申请人已收到通知」；没给的没有这颗
 *   链接带 ?giveup=1 但服务端没给 放弃项目（现在放弃不了）的没有这颗；点条目本身去不带参数的
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { 补全动作桩 } from "./helpers/action-stubs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-notice-bell", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){window.__刷=(window.__刷||0)+1},replace:记});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  // 服务端动作：读 window.__通知，标已读改它，并把调用记在 window.__调
  stub(/notice-actions$/, 补全动作桩("src/app/(app)/notice-actions.ts", `
    const 记=(x)=>{(window.__调||(window.__调=[])).push(x)};
    const 未=()=>window.__通知.filter(r=>!r.read).length;
    export const 读我的通知=async()=>{记('读');return {行们:window.__通知.map(r=>({...r})),未读:未()}};
    export const 读通知动静=async()=>({未读:未(),最新:window.__最新||0});
    export const 标已读=async(id)=>{记('标:'+id);window.__通知=window.__通知.map(r=>r.id===id?{...r,read:true}:r);return 未()};
    export const 全部标已读=async()=>{记('全部');window.__通知=window.__通知.map(r=>({...r,read:true}));return 0};
    export const 驳回恢复申请=async(...a)=>{记('驳回:'+a.join('|'));return window.__驳回回||{ok:true,提示:'已驳回'}};
  `));
  // 放弃框（projects/[id]/GiveUpDialog）的动作：记下调用，回 window.__放弃回 或成功
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts",
    "export const 放弃线索Action=async(...a)=>{(window.__放弃||(window.__放弃=[])).push(a);return window.__放弃回||{ok:true,接手人:'乙'}};"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import NoticeBell from '@/components/NoticeBell';
    window.__画=(o)=>{
      window.__通知=o.行们;
      const 未读=o.行们.filter(r=>!r.read).length;
      // 晚到（11-26）：layout 不等这个数，初始未读是个 Promise，测试里手动 __给(n) 让它到
      const 初=o.晚?new Promise(r=>{window.__给=r}):未读;
      createRoot(document.getElementById('root')).render(<App><div style={{display:'flex'}}>
        <nav className="rail" aria-label="主导航"><div className="rail-top">
          <button type="button" className="rail-search"><span>搜索</span><kbd>⌘K</kbd></button>
          <NoticeBell 初始未读={初}/>
        </div></nav>
        <main style={{flex:1,minWidth:0,padding:24}}>页面</main>
      </div></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心";
const 刚才 = (分钟: number) => new Date(Date.now() - 分钟 * 60_000).toISOString();
const 三条 = [
  { id: "n1", kind: "自动分配", title: "自动分配给你一条新线索：" + 长, body: "市场小李 点的自动分配，轮到了你。", link: "/leads", read: false, createdAt: 刚才(0) },
  { id: "n2", kind: "卡点", title: "销售经理 把卡点 KD-0012 指给了你", body: "项目「华东二期」· 技术：" + 长 + 长, link: "/projects/p2", read: false, createdAt: 刚才(90) },
  { id: "n3", kind: "交接", title: "总管 确认接手了 3 位客户", body: "", link: "/customers", read: true, createdAt: 刚才(60 * 24 * 2) },
];

async function 打开(行们: unknown[] = 三条, o: { width?: number; 暗?: boolean; 减弱?: boolean; 地址?: string; 晚?: boolean } = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: o.width ?? 1280, height: 800 }, reducedMotion: o.减弱 ? "reduce" : "no-preference" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${o.暗 ? ' data-mode="dark"' : ""}><meta charset='utf-8'><body><div id='root'></div></body></html>` }));
  await page.goto(`http://ent.test${o.地址 ?? "/customers"}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/app/dark.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([x, 晚]) => (window as unknown as { __画: (o: unknown) => void }).__画({ 行们: x, 晚 }), [行们, !!o.晚] as const);
  await page.locator(".notice-bell").waitFor();
  return { page, errors };
}
const 窗 = <T,>(page: Page, k: string) => page.evaluate((k) => (window as unknown as Record<string, unknown>)[k], k) as Promise<T>;
const 铃 = (page: Page) => page.locator(".notice-bell");

it("红数 = 未读；点开抽屉列通知，没读的标出来；时间说人话", async () => {
  const { page, errors } = await 打开();
  expect(await 铃(page).getAttribute("aria-label")).toBe("通知，2 条未读");
  // 12-07：角上不再压数字（「99+」会被裁），只一个 6px 红点，且在搜索框外；未读数在抽屉标题
  expect(await page.locator(".ant-badge-count").count()).toBe(0);
  const 点 = await page.locator(".notice-bell-badge .ant-badge-dot").boundingBox();
  expect(点 && Math.round(点.width)).toBe(6);
  const 搜 = await page.locator(".rail-search").boundingBox();
  expect(点!.x).toBeGreaterThanOrEqual(搜!.x + 搜!.width);
  await 铃(page).click();
  const 抽屉 = page.locator(".notice-drawer .ant-drawer-section");
  await 抽屉.waitFor();
  expect(await page.locator(".notice-drawer .ant-drawer-title").innerText()).toBe("通知 · 未读 2");
  expect(await 抽屉.locator(".ant-drawer-title").innerText()).toBe("通知 · 未读 2");
  const 项 = page.getByRole("list", { name: "通知列表" }).locator(".notice-item");
  await expect.poll(() => 项.count()).toBe(3);
  expect(await 项.nth(0).getAttribute("aria-label")).toBe("未读，自动分配给你一条新线索：" + 长);
  expect(await 项.nth(2).getAttribute("aria-label")).toBe("总管 确认接手了 3 位客户");
  expect(await page.locator(".notice-item.unread").count()).toBe(2);
  expect(await 项.locator(".notice-meta").allInnerTexts()).toEqual(["刚刚", "1 小时前", "2 天前"]);
  // 12-07 飞书样式：类型小圆图标（首字）、分组小标题、未读点只在未读条上显、条目无内层描边
  expect(await 项.locator(".notice-ic").allInnerTexts()).toEqual(["自", "卡", "交"]);
  expect((await page.locator(".notice-g-h").allInnerTexts()).length).toBeGreaterThanOrEqual(1);
  expect(await 项.nth(0).locator(".notice-dot").evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  expect(await 项.nth(2).locator(".notice-dot").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  for (const 选 of [".notice-item", ".notice-main", ".notice-ic"]) expect(await 项.first().locator(选).first().evaluate((e) => getComputedStyle(e).borderTopWidth).catch(() => "0px")).toBe("0px");
  // 顶上「全部 / 未读」：切到未读只剩没读的
  await page.getByRole("tab", { name: /^未读/ }).click();
  await expect.poll(() => 项.count()).toBe(2);
  await page.getByRole("tab", { name: "全部" }).click();
  await expect.poll(() => 项.count()).toBe(3);
  expect(await 窗<string[]>(page, "__调")).toEqual(["读"]);
  expect(errors).toEqual([]); await page.close();
});

it("点一条：标已读、红数减一、关抽屉、跳到链接", async () => {
  const { page } = await 打开();
  await 铃(page).click();
  await page.locator(".notice-item").nth(1).click();
  expect(await 窗<string[]>(page, "__去")).toEqual(["/projects/p2"]);
  await expect.poll(() => 窗<string[]>(page, "__调")).toEqual(["读", "标:n2"]);
  expect(await 铃(page).getAttribute("aria-label")).toBe("通知，1 条未读");
  await expect.poll(() => page.locator(".notice-drawer .ant-drawer-section").isVisible()).toBe(false);
  // 已读的再点：不再标、照样跳
  await 铃(page).click();
  await page.locator(".notice-item").nth(2).click();
  expect(await 窗<string[]>(page, "__去")).toEqual(["/projects/p2", "/customers"]);
  expect((await 窗<string[]>(page, "__调")).filter((x) => x.startsWith("标"))).toEqual(["标:n2"]);
  await page.close();
});

it("[11-21] 此刻能放弃的那条：多一颗「豁免」，原地弹豁免框（标已读、不跳页），交了换成「已豁免，转给了 X」；现在放弃不了的没有这颗", async () => {
  const 行们 = [
    { id: "g1", kind: "自动分配", title: "自动分配给你一条新线索：" + 长, body: "", link: "/projects/p9?giveup=1", 放弃项目: "p9", read: false, createdAt: 刚才(0) },
    { id: "g2", kind: "超时未跟进", title: "超时未跟进：华东二期", body: "接手已满 1 小时还没记有效沟通", link: "/projects/p8?giveup=1", read: false, createdAt: 刚才(5) },
    三条[2],
  ];
  for (const w of [1280, 390]) {
    const { page, errors } = await 打开(行们, { width: w, 减弱: true });
    try {
      await 铃(page).click();
      await page.locator(".notice-drawer .ant-drawer-section").waitFor();
      expect(await page.getByTestId("notice-giveup").count()).toBe(1);
      const 键 = page.getByTestId("notice-giveup");
      expect((await 键.innerText()).replace(/\s/g, "")).toBe("豁免"); // antd 两个字的按钮中间自动加空格
      const 框位 = (await 键.boundingBox())!;
      expect(框位.x + 框位.width).toBeLessThanOrEqual(w);
      // 3703 实操 11-21：390 宽只有 28 高不好点；和首页置顶条那两颗同一规格（≥40 高）
      expect(框位.height).toBeGreaterThanOrEqual(40);
      await 键.click();
      const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
      await 框.waitFor();
      expect(await 窗<string[] | undefined>(page, "__去")).toBeUndefined();
      await expect.poll(() => 窗<string[]>(page, "__调")).toEqual(["读", "标:g1"]);
      const 盒 = (await 框.boundingBox())!;
      expect(盒.x).toBeGreaterThanOrEqual(0);
      expect(盒.x + 盒.width).toBeLessThanOrEqual(w);
      await 框.getByText("忙不过来", { exact: true }).click();
      await 框.getByRole("button", { name: "确认豁免" }).click();
      await page.getByTestId("notice-giveup-done").waitFor();
      expect(await page.getByTestId("notice-giveup-done").innerText()).toBe("已豁免，转给了 乙");
      expect(await page.getByTestId("notice-giveup").count()).toBe(0);
      expect(await 窗<unknown[][]>(page, "__放弃")).toEqual([["p9", "忙不过来", ""]]);
      // 点条目本身：去不带参数的地址
      await page.locator(".notice-item").nth(1).click();
      expect(await 窗<string[]>(page, "__去")).toEqual(["/projects/p8"]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[11-21] 放弃没成：错误写在框里，按钮还在；「去判无效」关抽屉去项目页", async () => {
  const 行们 = [{ id: "g1", kind: "分配", title: "分配给你一条新线索：华东", body: "", link: "/projects/p9?giveup=1", 放弃项目: "p9", read: true, createdAt: 刚才(0) }];
  const { page } = await 打开(行们, { width: 390, 减弱: true });
  try {
    await page.evaluate(() => { (window as unknown as { __放弃回: unknown }).__放弃回 = { ok: false, error: "这条转不出去：本线其他人都不能接" }; });
    await 铃(page).click();
    await page.getByTestId("notice-giveup").click();
    const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
    await 框.getByText("外出", { exact: true }).click();
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await 框.getByTestId("proj-giveup-error").waitFor();
    expect(await 框.getByTestId("proj-giveup-error").innerText()).toContain("转不出去");
    await 框.getByTestId("proj-giveup-to-invalid").click();
    expect(await 窗<string[]>(page, "__去")).toEqual(["/projects/p9"]);
    expect(await page.getByTestId("notice-giveup").count()).toBe(1);
  } finally { await page.close(); }
});

it("[11-21 审查] 放弃成了：正停在这条（项目页、客户详情 ?project=这条、跟着转走 / 没留给他的这位客户）不刷新、去项目列表；别的页照旧刷新", async () => {
  const 行们 = [{ id: "g1", kind: "分配", title: "分配给你一条新线索：华东", body: "", link: "/projects/p9?giveup=1", 放弃项目: "p9", read: true, createdAt: 刚才(0) }];
  const 情形: [string, unknown, boolean][] = [
    ["/projects/p9", undefined, true],
    ["/customers/c1?project=p9", undefined, true],
    ["/customers/c1", { ok: true, 接手人: "乙", customerId: "c1", 客户去向: "跟着走" }, true],
    ["/customers/c1", { ok: true, 接手人: "乙", customerId: "c1", 客户去向: "留给原负责人" }, false],
    // 审查 3：客户没留给他（不动）、停在客户详情没选项目 = 也离开
    ["/customers/c1", { ok: true, 接手人: "乙", customerId: "c1", 客户去向: "不动" }, true],
    ["/customers/c1?project=p8", { ok: true, 接手人: "乙", customerId: "c1", 客户去向: "不动" }, false],
    ["/customers/c1?project=p8", undefined, false],
    ["/projects/p8", undefined, false],
  ];
  for (const [地址, 回, 离开] of 情形) {
    const { page, errors } = await 打开(行们, { width: 390, 减弱: true, 地址 });
    try {
      if (回) await page.evaluate((x) => { (window as unknown as { __放弃回: unknown }).__放弃回 = x; }, 回);
      await 铃(page).click();
      await page.getByTestId("notice-giveup").click();
      const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
      await 框.getByText("外出", { exact: true }).click();
      await 框.getByRole("button", { name: "确认豁免" }).click();
      await page.getByTestId("notice-giveup-done").waitFor();
      expect(await page.getByTestId("notice-giveup-done").innerText()).toBe("已豁免，转给了 乙");
      expect([地址, await 窗<string[] | undefined>(page, "__去") ?? [], await 窗<number | undefined>(page, "__刷") ?? 0])
        .toEqual([地址, 离开 ? ["/projects"] : [], 离开 ? 0 : 1]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("全部已读：红数没了、按钮变灰、蓝点没了", async () => {
  const { page } = await 打开();
  await 铃(page).click();
  const 全 = page.getByRole("button", { name: "全部已读" });
  await expect.poll(() => page.locator(".notice-item").count()).toBe(3);
  await 全.click();
  await expect.poll(() => page.locator(".notice-item.unread").count()).toBe(0);
  expect(await 铃(page).getAttribute("aria-label")).toBe("通知");
  // 红数退场有个缩小动画：等它走完
  await expect.poll(() => page.locator(".notice-bell-badge .ant-badge-dot:visible").count()).toBe(0);
  expect(await 全.isDisabled()).toBe(true);
  expect(await 窗<string[]>(page, "__调")).toEqual(["读", "全部"]);
  await page.close();
});

it("空：还没有通知，没有红数", async () => {
  const { page } = await 打开([]);
  expect(await 铃(page).getAttribute("aria-label")).toBe("通知");
  await 铃(page).click();
  await expect.poll(() => page.locator(".notice-drawer").innerText()).toContain("还没有通知");
  expect(await page.getByRole("button", { name: "全部已读" }).isDisabled()).toBe(true);
  await page.close();
});

it.each([1024, 1280])("Windows %ipx：搜索框 + 铃铛一行不折，页面不横向溢出；抽屉头不折行，超长标题截断", async (w) => {
  const 多 = Array.from({ length: 12 }, (_, i) => ({ ...三条[i % 3], id: "m" + i }));
  const { page } = await 打开(多, { width: w });
  const 顶 = await page.locator(".rail-top").boundingBox();
  const 搜 = await page.locator(".rail-search").boundingBox();
  const 钟 = await 铃(page).boundingBox();
  expect(顶!.height).toBeLessThanOrEqual(40);
  expect(Math.abs(搜!.y + 搜!.height / 2 - (钟!.y + 钟!.height / 2))).toBeLessThanOrEqual(2);
  expect(钟!.x).toBeGreaterThan(搜!.x + 搜!.width - 1);
  expect(钟!.x + 钟!.width).toBeLessThanOrEqual(顶!.x + 顶!.width + 1);
  expect(await page.locator(".rail-search span").evaluate((e) => e.getBoundingClientRect().height)).toBeLessThan(24);
  await 铃(page).click();
  await expect.poll(() => page.locator(".notice-item").count()).toBe(12);
  await page.waitForTimeout(400);
  const 头 = page.locator(".notice-drawer .ant-drawer-header");
  expect((await 头.boundingBox())!.height).toBeLessThanOrEqual(56);
  const 全 = await page.getByRole("button", { name: "全部已读" }).boundingBox();
  expect(全!.height).toBeLessThanOrEqual(32);
  const 标题 = page.locator(".notice-title").first();
  expect(await 标题.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await 标题.evaluate((e) => getComputedStyle(e).textOverflow)).toBe("ellipsis");
  const 抽屉 = await page.locator(".notice-drawer .ant-drawer-content-wrapper").boundingBox();
  expect(抽屉!.x + 抽屉!.width).toBeLessThanOrEqual(w + 1);
  expect(抽屉!.width).toBeLessThanOrEqual(380);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.close();
});

it("手机 375：抽屉不超出屏幕（浮起的面板两边各留 8px）", async () => {
  const { page } = await 打开(三条, { width: 375 });
  await 铃(page).click();
  await page.waitForTimeout(400);
  const 抽屉 = await page.locator(".notice-drawer .ant-drawer-content-wrapper").boundingBox();
  expect(抽屉!.x).toBeGreaterThanOrEqual(-1);
  expect(抽屉!.width).toBeLessThanOrEqual(376);
  await page.close();
});

it("暗黑：抽屉是暗底、标题是浅色字", async () => {
  const { page } = await 打开(三条, { 暗: true });
  await 铃(page).click();
  await expect.poll(() => page.locator(".notice-item").count()).toBe(3);
  const 亮度 = (rgb: string) => { const [r, g, b] = rgb.match(/\d+/g)!.map(Number); return (r * 299 + g * 587 + b * 114) / 1000; };
  const 字 = await page.locator(".notice-title").first().evaluate((e) => getComputedStyle(e).color);
  expect(亮度(字)).toBeGreaterThan(180);
  await page.close();
});

it.each([true, false])("抽屉里面那层 .ant-drawer-section 的底：暗色 = --panel（不再是 antd 的浅色白板），浅色不动（暗色=%s）", async (暗) => {
  const { page } = await 打开(三条, { 暗 });
  await 铃(page).click();
  await expect.poll(() => page.locator(".notice-item").count()).toBe(3);
  const r = await page.locator(".notice-drawer .ant-drawer-section").first().evaluate((e) => {
    const 探 = document.createElement("i"); 探.style.background = "var(--panel)"; document.body.appendChild(探);
    const 板 = getComputedStyle(探).backgroundColor; 探.remove();
    return { 底: getComputedStyle(e).backgroundColor, 板 };
  });
  if (暗) expect(r.底).toBe(r.板);
  else expect(r.底).not.toBe("rgba(0, 0, 0, 0)"); // 浅色不被这条规则改：保持 antd 自己的底
  await page.close();
});

it("减弱动态：抽屉打开不走过渡，一点就到位", async () => {
  const { page, errors } = await 打开(三条, { 减弱: true });
  await 铃(page).click();
  // 不等动画：下一帧抽屉就在最终位置
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const 盒 = await page.locator(".notice-drawer .ant-drawer-content-wrapper").boundingBox();
  // g.notice：浮起的面板离窗口右边 8px
  expect(Math.round(盒!.x + 盒!.width)).toBe(1280 - 8);
  const 时长 = await page.locator(".notice-drawer .ant-drawer-content-wrapper").evaluate((e) => getComputedStyle(e).transitionDuration);
  expect(时长.split(",").every((d) => parseFloat(d) === 0)).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

it.each([1024, 1280])("%ipx 「展开全文」按真被截断才给：放得下的不给（含超 50 字但两行放得下的）、放不下的给；窄一点放不下了重量就出现（1216A-75）", async (w) => {
  // 62 个英文字符：老规矩按字数（>50）会给，实际两行里放得下，不该给
  const 放得下 = "order 2024 follow up customer sample shipped via express today";
  const 放不下 = "展会上又聊了一次，客户想先看样机再定。".repeat(8);
  const { page, errors } = await 打开([
    { id: "S", kind: "提醒", title: "放得下", body: 放得下, link: "/projects/pS", read: false, createdAt: 刚才(2) },
    { id: "M", kind: "提醒", title: "放不下", body: 放不下, link: "/projects/pM", read: false, createdAt: 刚才(3) },
  ], { width: w });
  await 铃(page).click();
  await expect.poll(() => page.locator(".notice-item").count()).toBe(2);
  const 有展开 = () => page.locator(".notice-list > li").evaluateAll((l) => l.map((x) => !!x.querySelector(".notice-more")));
  await expect.poll(有展开).toEqual([false, true]);
  // 放得下的条没被截断（量出来的）
  expect(await page.locator(".notice-body").first().evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  // 把抽屉里的正文撑窄：放得下的变放不下，重量后出现
  await page.addStyleTag({ content: ".notice-drawer .notice-list { width: 150px !important; }" });
  await expect.poll(有展开).toEqual([true, true]);
  expect(errors).toEqual([]);
  await page.close();
});

it.each([1024, 1280, 1366])("%ipx 正文 1200 字：铃铛里只两行，「展开全文」原地看全文、不跳页；短的不给展开（11-03 B6-6）", async (w) => {
  const 千字 = "展会上又聊了一次，客户想先看样机再定。".repeat(64).slice(0, 1200);
  const { page, errors } = await 打开([{ id: "L", kind: "撞号", title: "同号又录了一次：" + 长, body: 千字, link: "/projects/pL", read: false, createdAt: 刚才(3) }, 三条[0]], { width: w });
  await 铃(page).click();
  await expect.poll(() => page.locator(".notice-item").count()).toBe(2);
  const 正文 = page.locator(".notice-body").first();
  const 行高 = await 正文.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.6);
  expect((await 正文.boundingBox())!.height).toBeLessThanOrEqual(行高 * 2 + 2);
  // 只有长的那条有「展开全文」
  expect(await page.getByRole("button", { name: "展开全文" }).count()).toBe(1);
  await page.getByRole("button", { name: "展开全文" }).click();
  const 全 = page.locator(".notice-body.full");
  await 全.waitFor();
  expect((await 全.innerText()).length).toBe(1200);
  // 展开后在这一格里滚，不撑过 40vh；不跳页、不标已读
  expect((await 全.boundingBox())!.height).toBeLessThanOrEqual(800 * 0.4 + 2);
  expect(await 窗<string[] | undefined>(page, "__去")).toBeUndefined();
  expect(await 窗<string[]>(page, "__调")).toEqual(["读"]);
  expect(await page.getByRole("button", { name: "收起" }).getAttribute("aria-expanded")).toBe("true");
  const 抽屉 = await page.locator(".notice-drawer .ant-drawer-content-wrapper").boundingBox();
  expect(抽屉!.x + 抽屉!.width).toBeLessThanOrEqual(w + 1);
  expect(await page.locator(".notice-drawer .ant-drawer-body").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await page.getByRole("button", { name: "收起" }).click();
  await expect.poll(() => page.locator(".notice-body.full").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("g.notice：浮起的面板——离窗口边 8px、四角圆、不压暗页面；条目依次落位（减弱动态不位移）", async () => {
  for (const 减弱 of [false, true]) {
    const { page, errors } = await 打开(三条, { width: 1024, 减弱 });
    await 铃(page).click();
    const 壳 = page.locator(".notice-drawer .ant-drawer-content-wrapper");
    await 壳.waitFor();
    await page.getByRole("list", { name: "通知列表" }).waitFor();
    await expect.poll(() => 壳.evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(8);
    await expect.poll(() => 壳.evaluate((e) => Math.round(innerWidth - e.getBoundingClientRect().right))).toBe(8);
    const 位 = await 壳.evaluate((e) => { const r = e.getBoundingClientRect(); return { 右: Math.round(innerWidth - r.right), 下: Math.round(innerHeight - r.bottom), 圆: parseFloat(getComputedStyle(e).borderTopLeftRadius) }; });
    expect(位).toMatchObject({ 右: 8, 下: 8 });
    expect(位.圆).toBeGreaterThan(0);
    // 遮罩极轻（T-1095），点页面别处照样收
    expect(await page.locator(".notice-drawer .ant-drawer-mask").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0.12)"); // T-1095：三个右侧抽屉同一个极轻遮罩
    // 第一条落位后不再有位移；减弱动态从头到尾没有 transform
    const 第一条 = page.getByRole("list", { name: "通知列表" }).locator("li").first();
    if (减弱) expect(await 第一条.evaluate((e) => getComputedStyle(e).transform)).toBe("none");
    await expect.poll(() => 第一条.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    await expect.poll(() => 第一条.evaluate((e) => getComputedStyle(e).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
    await page.mouse.click(300, 400);
    await expect.poll(() => page.locator(".notice-drawer.ant-drawer-open").count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("初始未读晚到（11-26 layout 不等这个数）：铃铛先出、不带红数；数到了只多出角上红数，铃铛不挪位置", async () => {
  const { page, errors } = await 打开(三条, { 晚: true });
  try {
    expect(await 铃(page).getAttribute("aria-label")).toBe("通知");
    expect(await page.locator(".notice-bell-badge .ant-badge-dot").count()).toBe(0);
    const 前 = await 铃(page).boundingBox();
    await page.evaluate(() => (window as unknown as { __给: (n: number) => void }).__给(2));
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("通知，2 条未读");
    expect(await page.locator(".notice-bell-badge .ant-badge-dot").count()).toBe(1);
    expect(await 铃(page).boundingBox()).toEqual(前);
    // 之后照旧以自己问到的为准：点开抽屉、点一条，红数减一
    await 铃(page).click();
    await page.getByRole("button", { name: /^未读，自动分配给你/ }).click();
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("通知，1 条未读");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[E-599 二] 「申请恢复」条目：有 驳回客户 才有「驳回」键；理由预选可改、必填；交了换成已驳回；没成写在框里", async () => {
  const 行们 = [
    { id: "r1", kind: "申请恢复", title: "小销 申请恢复无效客户：甲", body: "客户号 NO.1", link: "/customers/c1", 驳回客户: "c1", read: false, createdAt: 刚才(0) },
    { id: "r2", kind: "申请恢复", title: "小另 申请恢复无效客户：乙", body: "客户号 NO.2", link: "/customers/c2", read: false, createdAt: 刚才(1) },
  ];
  for (const w of [1280, 390]) {
    const { page, errors } = await 打开(行们, { width: w, 减弱: true });
    try {
      await 铃(page).click();
      await page.locator(".notice-drawer .ant-drawer-section").waitFor();
      expect(await page.getByTestId("notice-reject-restore").count()).toBe(1);
      const 键 = page.getByTestId("notice-reject-restore");
      expect((await 键.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await 键.click();
      const 框 = page.getByRole("dialog", { name: "驳回这条恢复申请" });
      await 框.waitFor();
      const 盒 = (await 框.boundingBox())!;
      expect(盒.x).toBeGreaterThanOrEqual(0);
      expect(盒.x + 盒.width).toBeLessThanOrEqual(w);
      // 预选默认理由，确认键可点；改成「其他」不写就点不了
      expect(await 框.getByRole("radio", { name: "该客户已核实为无效，不予恢复" }).getAttribute("aria-checked")).toBe("true");
      await 框.getByRole("radio", { name: "其他" }).click();
      expect(await 框.getByRole("button", { name: "驳回申请" }).isDisabled()).toBe(true);
      await 框.getByPlaceholder("具体是什么（必填）").fill("资料对不上");
      // 服务端没成：原因写在框里、框不关
      await page.evaluate(() => { (window as unknown as { __驳回回: unknown }).__驳回回 = { ok: false, error: "这个客户已经恢复了，不能再驳回申请" }; });
      await 框.getByRole("button", { name: "驳回申请" }).click();
      await 框.getByRole("alert").waitFor();
      expect(await 框.getByRole("alert").innerText()).toContain("已经恢复了");
      await page.evaluate(() => { Reflect.deleteProperty(window, "__驳回回"); });
      await 框.getByRole("button", { name: "驳回申请" }).click();
      await page.getByTestId("notice-reject-done").waitFor();
      expect(await page.getByTestId("notice-reject-restore").count()).toBe(0);
      const 调 = (await 窗<string[]>(page, "__调")).filter((x) => x.startsWith("驳回"));
      expect(调).toEqual(["驳回:c1|其他：资料对不上|r1", "驳回:c1|其他：资料对不上|r1"]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[E-599 二] 不改理由、直接交：提交的是默认理由", async () => {
  const 行们 = [{ id: "r1", kind: "申请恢复", title: "小销 申请恢复无效客户：甲", body: "", link: "/customers/c1", 驳回客户: "c1", read: true, createdAt: 刚才(0) }];
  const { page } = await 打开(行们, { width: 1280, 减弱: true });
  try {
    await 铃(page).click();
    await page.getByTestId("notice-reject-restore").click();
    await page.getByRole("dialog", { name: "驳回这条恢复申请" }).getByRole("button", { name: "驳回申请" }).click();
    await page.getByTestId("notice-reject-done").waitFor();
    expect((await 窗<string[]>(page, "__调")).filter((x) => x.startsWith("驳回"))).toEqual(["驳回:c1|该客户已核实为无效，不予恢复|r1"]);
  } finally { await page.close(); }
});

it("[T-0856] 驳回过一次后，同一客户又来新申请：重开铃铛，新的那条有「驳回」键、不显示上次的「已驳回」", async () => {
  const 条 = (id: string, 谁: string, 分: number) => ({ id, kind: "申请恢复", title: `${谁} 申请恢复无效客户：甲`, body: "", link: "/customers/c1", 驳回客户: "c1", read: true, createdAt: 刚才(分) });
  const { page } = await 打开([条("r1", "小销", 5), 条("r0", "小另", 6)], { width: 1280, 减弱: true });
  try {
    await 铃(page).click();
    await page.getByTestId("notice-reject-restore").first().click();
    await page.getByRole("dialog", { name: "驳回这条恢复申请" }).getByRole("button", { name: "驳回申请" }).click();
    // 驳回按客户办结：当时在场的两条都换成已驳回
    await expect.poll(() => page.getByTestId("notice-reject-done").count()).toBe(2);
    await page.locator(".notice-drawer .ant-drawer-close").click();
    await page.evaluate((x) => { const w = window as unknown as { __通知: unknown[] }; w.__通知 = [x, ...w.__通知.map((r) => ({ ...(r as object), 驳回客户: undefined }))]; }, 条("r2", "小另", 0));
    await 铃(page).click();
    await expect.poll(() => page.locator(".notice-item").count()).toBe(3);
    await expect.poll(() => page.getByTestId("notice-reject-restore").count()).toBe(1);
    expect(await page.getByTestId("notice-reject-done").count()).toBe(0);
  } finally { await page.close(); }
});

it("[12-06] 库里残留的「挂靠」kind 和旧文案：抽屉里整页不出现「挂靠」，标签是「重复客户处理」", async () => {
  const 行们 = [
    { id: "g1", kind: "挂靠", title: "挂靠申请的审批人已停用，转给你审批：客户「甲」", body: "李四 申请挂靠 张三 负责的这位客户，原审批人已停用。到「挂靠申请」里批准或拒绝", link: "/projects/attach", read: false, createdAt: 刚才(60 * 24 * 3) },
    { id: "g2", kind: "挂靠", title: "查看申请已批准：客户「乙」", body: "张三 批准了。客户负责人不变，点这条通知，打开这家客户的只读卡", link: "/projects/attach", read: true, createdAt: 刚才(5) },
  ];
  const { page } = await 打开(行们, { width: 1280, 减弱: true });
  try {
    await 铃(page).click();
    await page.locator(".notice-item").first().waitFor();
    const 页 = await page.locator("body").innerText();
    expect(页).not.toContain("挂靠");
    // 12-07 起类型标签是 aria-hidden 的首字头像（kind 映射后为「重复客户处理」→「重」）
    expect(await page.locator(".notice-item .notice-ic").allInnerTexts()).toEqual(["重", "重"]);
    expect(页).toContain("申请查看 张三 负责的这位客户");
    expect(await page.locator("body").innerHTML()).not.toContain("挂靠");
  } finally { await page.close(); }
});

it("[12-06] 非挂靠种类、正文含「挂靠」的通知原样显示", async () => {
  const 行们 = [{ id: "n1", kind: "跟进提醒", title: "资质挂靠客户待跟进", body: "客户在问车辆挂靠的事", link: "/customers/c1", read: false, createdAt: 刚才(5) }];
  const { page } = await 打开(行们, { width: 1280, 减弱: true });
  try {
    await 铃(page).click();
    await page.locator(".notice-item").first().waitFor();
    const 页 = await page.locator("body").innerText();
    expect(页).toContain("资质挂靠客户待跟进");
    expect(页).toContain("车辆挂靠的事");
  } finally { await page.close(); }
});

for (const [宽, 该在] of [[1024, "右"], [1280, "下"]] as const) {
  it(`悬停提示在 ${宽} 宽出在铃铛${该在}边：左栏收成图标时出在下面会盖住下一项`, async () => {
    const { page } = await 打开(三条, { width: 宽, 减弱: true });
    try {
      await 铃(page).hover();
      await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").waitFor();
      await page.waitForFunction((右) => {
        const 提 = document.querySelector(".ant-tooltip:not(.ant-tooltip-hidden)")?.getBoundingClientRect();
        const 钮 = document.querySelector(".notice-bell")!.getBoundingClientRect();
        return !!提 && (右 ? 提.left >= 钮.right && Math.abs(提.top + 提.height / 2 - 钮.top - 钮.height / 2) <= 2 : 提.top >= 钮.bottom);
      }, 该在 === "右");
    } finally { await page.close(); }
  });
}

it("未读整条左侧 3px 蓝竖条 + 浅蓝底，悬停不丢；已读的没有（T-1095）", async () => {
  const { page, errors } = await 打开();
  await 铃(page).click();
  const 条 = page.getByRole("list", { name: "通知列表" }).locator("li");
  await expect.poll(() => 条.count()).toBe(3);
  const 量 = (i: number) => 条.nth(i).evaluate((e) => ({ 影: getComputedStyle(e).boxShadow, 底: getComputedStyle(e).backgroundColor, 钮底: getComputedStyle(e.querySelector(".notice-item")!).backgroundColor }));
  await 条.nth(0).hover();
  for (const i of [0, 1]) {
    await expect.poll(async () => (await 量(i)).钮底).toBe("rgba(0, 0, 0, 0)");
    expect(await 量(i)).toMatchObject({ 影: "rgb(10, 102, 216) 3px 0px 0px 0px inset", 底: "rgb(232, 240, 251)" });
  }
  await page.mouse.move(1, 1);
  expect(await 量(2)).toMatchObject({ 影: "none", 底: "rgba(0, 0, 0, 0)" });
  expect(errors).toEqual([]); await page.close();
});
