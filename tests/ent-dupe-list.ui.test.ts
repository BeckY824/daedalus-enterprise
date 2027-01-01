import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 疑似重复清单第二阶段 · 界面（12-15 第三批 C，customers/dupes/DupesView.tsx + MergeHost 的 MergePairDialog）：真组件 + globals.css + merge.css + dupes.css，只桩掉服务端动作。钉的是：
   合并框带预选：一开就是两家并排预览、不出搜索框；
   清单两个页签、每组「合并」「不是同一个人」；标完出撤销条、点撤销调撤销标记；已标页签列「撤销标记」；
   只读身份两颗按钮置灰、悬停写原因；390 宽一组一张卡、不横滚 */
let browser: Browser, bundle: string;
const 动作 = `
  const 记=(...a)=>(window.__调??=[]).push(a);
  export const 搜合并候选=async(id,词)=>{记('搜',id,词);return []};
  export const 预览合并=async(a,b)=>{记('预览',a,b);return {ok:true,预览:window.__预览}};
  export const 能并同事的=async()=>true;`;
const 标动作 = `
  const 记=(...a)=>(window.__调??=[]).push(a);
  export const 标为不是同一个人=async(ids)=>{记('标',ids);return {ok:true,对们:['a__b']}};
  export const 撤销不是同一个人标记=async(ids)=>{记('撤标',ids);return {ok:true,撤了:ids.length}};
  export const 核对清单合并=async(a,b)=>{记('核对',a,b);return window.__核对?.(a,b)??{ok:true}};`;
const 池动作 = `
  const 记=(...a)=>(window.__调??=[]).push(a);
  export const 领取=async(ids)=>{记('领取',ids);return window.__领取?.(ids)??{ok:true,updated:ids.length,unchanged:0,没权限:0}};`;
const plugin: Plugin = { name: "dupe-list", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/(^|\/)merge-actions$/, 补全动作桩("src/actions/merge-actions.ts", 动作));
  stub(/(^|\/)dupe-actions$/, 补全动作桩("src/app/(app)/customers/dupe-actions.ts", 标动作));
  stub(/pool-claim-actions$|dedupe-claim-actions$|(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts", 池动作));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){(window.__调??=[]).push(['刷新'])},push(u){window.__去=u},replace(){},prefetch(){}});export const usePathname=()=>'/customers/dupes';");
  stub(/^next\/link$/, "import React from 'react';export default function Link({href,onClick,prefetch,unstable_dynamicOnHover,children,...p}){return React.createElement('a',{...p,href,onClick:e=>{onClick?.(e);if(!e.defaultPrevented){e.preventDefault();window.__去=href}}},children)}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import DupesView from '@/app/(app)/customers/dupes/DupesView';import {MergePairDialog} from '@/app/(app)/customers/[id]/MergeHost';
    import {切换视图Provider} from '@/components/ViewAsContext';
    window.__渲清单=(p)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><切换视图Provider value={!!p.切换}><DupesView 清单={p.清单} 已标={p.已标??null} 只读原因={p.只读原因??null} 栏={p.栏??"普通"}/></切换视图Provider></App></ConfigProvider>);
    window.__渲合并框=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><MergePairDialog 留下={{id:'a',name:'同名测试客户'}} 并掉={{id:'b',name:'同名测试客户',编号:'NO.00012',负责人:'QA'}} 关={()=>{window.__关=true}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 行 = (格: string, 留下: string, 并掉: string) => ({ 格, 留下, 并掉, 不同: 留下 !== 并掉 });
const 预览 = {
  能并: true, 原因: [], 要勾选: false, 补空: [],
  并排: [行("客户名称", "同名测试客户", "同名测试客户"), 行("客户编号", "NO.00001", "NO.00012"), 行("负责人", "QA", "QA")],
  条数: { 联系人: 1, 项目: 2, 订单项目: 0, 回款: 0, 沟通: 3, 待办: 0, 跟进计划: 0, 关联客户: 0, 项目关联: 0, 撞号记录: 0 },
  联系人们: { 留下: [{ id: "a1", name: "张三", position: null, 关键: false, 号: [] }], 并掉: [{ id: "b1", name: "张三", position: null, 关键: false, 号: [] }] },
};
const 成员 = (id: string, 编号: string, 我的 = true) => ({ id, 名: "同名测试客户", 编号, 负责人: "QA", 在公海: false, 我的, 建档: 1_700_000_000_000, 项目数: 2, 要申请: false });
const 清单 = {
  组们: [
    { 键: "g1", 组名: "同名测试客户", 家数: 2, 们: [成员("a", "NO.00001"), 成员("b", "NO.00012")], 留下: "a", 并掉: "b", 对们: ["a__b"], 太多: false, 公海组: false, 先领: [], 能并: true },
    { 键: "g2", 组名: "同名测试客户", 家数: 3, 们: [成员("c", "NO.00020"), 成员("d", "NO.00021"), 成员("e", "NO.00022")], 留下: "c", 并掉: "d", 对们: ["c__d", "c__e", "d__e"], 太多: false, 公海组: false, 先领: [], 能并: true },
  ],
  共: 2, 页: 1, 每页: 20, 管: false, 公海共: 0,
};
const 已标 = [{ id: "x__y", 两家: [{ id: "x", 名: "已标测试客户", 负责人: "QA", 我的: true }, { id: "y", 名: "已标测试客户", 负责人: null, 我的: false }], 谁标: "QA", 标于: 1_700_000_000_000 }];

async function open(width: number, 渲: "清单" | "合并框", 参: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width, height: width < 768 ? 844 : 900 } }); page.setDefaultTimeout(5000);
  const 错: string[] = [];
  page.on("pageerror", e => 错.push(String(e)));
  page.on("console", m => { if (m.type() === "error") 错.push(m.text()); });
  await page.route("http://dupe.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dupe.test");
  await page.addStyleTag({ content: 读全局样式() });
  for (const f of ["src/app/(app)/customers/merge.css", "src/app/(app)/customers/dupes/dupes.css"]) await page.addStyleTag({ path: path.resolve(f) });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => Object.assign(window, x), { __预览: 预览 });
  await page.evaluate(([k, p]) => (window as unknown as Record<string, (p: unknown) => void>)[k as string](p), [渲 === "清单" ? "__渲清单" : "__渲合并框", { 清单, ...参 }] as const);
  return { page, 错 };
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);

it("合并框带预选：一开就是两家并排预览，不出搜索框，预览只读一次", async () => {
  const { page, 错 } = await open(1280, "合并框");
  try {
    await page.getByTestId("merge-row").first().waitFor();
    expect(await page.getByLabel("搜客户").count()).toBe(0);
    expect(await page.getByTestId("merge-candidate").count()).toBe(0);
    expect(await page.locator(".mrg-body").innerText()).toContain("NO.00012");
    expect((await 调(page)).filter((x) => x[0] === "预览")).toEqual([["预览", "a", "b"]]);
    expect((await 调(page)).some((x) => x[0] === "搜")).toBe(false);
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("清单：两个页签、每组「合并」「不是同一个人」；点合并开预选框；标完出撤销条、撤销调撤销标记", async () => {
  const { page, 错 } = await open(1280, "清单");
  try {
    await page.getByTestId("dupe-group").first().waitFor();
    const 页签 = await page.locator(".dp-tabs").innerText();
    expect(页签).toContain("待处理 2 组");
    expect(页签).toContain("已标不是同一个人");
    expect(await page.getByTestId("dupe-group").count()).toBe(2);
    expect(await page.getByTestId("dupe-merge").count()).toBe(2);
    expect(await page.getByTestId("dupe-not-same").count()).toBe(2);
    expect(await page.getByTestId("dupe-member").count()).toBe(5);
    // 合并 → 预选框，一开就是预览
    await page.getByTestId("dupe-merge").first().click();
    await page.getByTestId("merge-row").first().waitFor();
    expect(await page.getByLabel("搜客户").count()).toBe(0);
    expect((await 调(page)).find((x) => x[0] === "预览")).toEqual(["预览", "a", "b"]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".mrg-modal .ant-modal-container"));
    // 不是同一个人 → 标 → 撤销条 → 撤销
    await page.getByTestId("dupe-not-same").first().click();
    await page.locator(".undo-bar").waitFor();
    expect(await page.locator(".undo-t").innerText()).toBe("已标「同名测试客户」这 2 家不是同一个人，不再列出");
    expect((await 调(page)).find((x) => x[0] === "标")).toEqual(["标", ["a", "b"]]);
    await page.locator(".undo-btn").last().click();
    await page.waitForFunction(() => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).some((x) => x[0] === "撤标"));
    expect((await 调(page)).find((x) => x[0] === "撤标")).toEqual(["撤标", ["a__b"]]);
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("三家及以上点「不是同一个人」先弹确认（写明两两都不是同一位），取消不标、确认才标；两家照旧一键", async () => {
  const { page, 错 } = await open(1280, "清单");
  try {
    await page.getByTestId("dupe-group").first().waitFor();
    await page.getByTestId("dupe-not-same").nth(1).click();
    const 框 = page.locator(".csq");
    await 框.waitFor();
    expect(await 框.innerText()).toContain("这 3 家两两都不是同一位；其中有同一位的请先合并");
    expect((await 调(page)).some((x) => x[0] === "标")).toBe(false);
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await page.waitForFunction(() => !document.querySelector(".csq"));
    expect((await 调(page)).some((x) => x[0] === "标")).toBe(false);
    await page.getByTestId("dupe-not-same").nth(1).click();
    await 框.waitFor();
    await 框.getByRole("button", { name: "都不是同一位，标上" }).click();
    await page.waitForFunction(() => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).some((x) => x[0] === "标"));
    expect((await 调(page)).find((x) => x[0] === "标")).toEqual(["标", ["c", "d", "e"]]);
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("超 30 家的组折叠成「同名 N 家，太多请逐家处理」，不列成员、没有合并和不是同一个人按钮", async () => {
  const { page, 错 } = await open(1280, "清单", { 清单: { 组们: [{ 键: "big", 组名: "同名测试客户", 家数: 31, 们: [], 留下: "", 并掉: "", 对们: [], 太多: true, 公海组: false, 先领: [], 能并: false }], 共: 1, 页: 1, 每页: 20, 管: false, 公海共: 0 } });
  try {
    await page.getByTestId("dupe-group-toomany").waitFor();
    expect(await page.getByTestId("dupe-group-toomany").innerText()).toContain("同名 31 家，太多请逐家处理");
    expect(await page.getByTestId("dupe-not-same").count()).toBe(0);
    expect(await page.getByTestId("dupe-merge").count()).toBe(0);
    expect(await page.getByTestId("dupe-member").count()).toBe(0);
    expect(await page.getByTestId("dupe-toomany-link").getAttribute("href")).toBe(`/customers?keyword=${encodeURIComponent("同名测试客户")}`);
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("三家里只标部分对时，确认文案写「会标 M 对」而不是两两全对", async () => {
  const 组 = { 键: "p", 们: [成员("c", "NO.1"), 成员("d", "NO.2"), 成员("e", "NO.3")], 留下: "c", 并掉: "d", 对们: ["c__e", "d__e"], 太多: false, 公海组: false, 先领: [], 能并: true };
  const { page, 错 } = await open(1280, "清单", { 清单: { 组们: [组], 共: 1, 页: 1, 每页: 20, 管: false, 公海共: 0 } });
  try {
    await page.getByTestId("dupe-group").first().waitFor();
    await page.getByTestId("dupe-not-same").first().click();
    const 框 = page.locator(".csq");
    await 框.waitFor();
    expect(await 框.innerText()).toContain("这 3 家里会标 2 对互不是同一位；其中有同一位的请先合并");
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("已标页签：列已标的对，每行「撤销标记」，点了调撤销；切页签走路由", async () => {
  const { page, 错 } = await open(1280, "清单", { 已标 });
  try {
    await page.getByTestId("dupe-marked").first().waitFor();
    expect(await page.getByTestId("dupe-group").count()).toBe(0);
    expect(await page.getByTestId("dupe-marked").innerText()).toContain("QA标的");
    // 自己负责那家点得进、别人的只是文字（非管理员）
    expect(await page.getByTestId("dupe-marked").locator("a.dp-link").evaluateAll((l) => l.map((x) => x.getAttribute("href")))).toEqual(["/customers/x"]);
    await page.getByTestId("dupe-undo-mark").click();
    await page.waitForFunction(() => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).some((x) => x[0] === "撤标"));
    expect((await 调(page)).find((x) => x[0] === "撤标")).toEqual(["撤标", ["x__y"]]);
    await page.locator(".dp-tabs").getByText("待处理", { exact: true }).click();
    await page.waitForFunction(() => (window as unknown as { __去?: string }).__去 !== undefined);
    expect(await page.evaluate(() => (window as unknown as { __去?: string }).__去)).toBe("/customers/dupes");
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("只读身份：两颗按钮置灰、悬停写原因；已标页签的「撤销标记」同样置灰；切换视图也算", async () => {
  for (const [名, 参, 原因] of [
    ["只读管理员", { 只读原因: "你的身份是只读，不能改" }, "你的身份是只读，不能改"],
    ["切换视图", { 切换: true }, "正在看别人的视角，只能看"],
  ] as const) {
    const { page, 错 } = await open(1280, "清单", 参);
    try {
      await page.getByTestId("dupe-group").first().waitFor();
      for (const id of ["dupe-merge", "dupe-not-same"]) {
        const 钮 = page.getByTestId(id).first();
        expect(await 钮.isDisabled(), `${名} ${id}`).toBe(true);
        expect(await 钮.locator("xpath=..").getAttribute("aria-description"), `${名} ${id}`).toBe(原因);
      }
      await page.getByTestId("dupe-merge").first().click({ force: true }).catch(() => {});
      expect(await page.locator(".mrg-modal .ant-modal-container").count()).toBe(0);
      expect((await 调(page)).some((x) => x[0] === "标" || x[0] === "预览"), 名).toBe(false);
      expect(错).toEqual([]);
    } finally { await page.close(); }
  }
  const { page } = await open(1280, "清单", { 已标, 只读原因: "你的身份是只读，不能改" });
  try {
    await page.getByTestId("dupe-marked").first().waitFor();
    expect(await page.getByTestId("dupe-undo-mark").isDisabled()).toBe(true);
    expect(await page.getByTestId("dupe-undo-mark").locator("xpath=..").getAttribute("aria-description")).toBe("你的身份是只读，不能改");
  } finally { await page.close(); }
}, 60_000);

it("390 宽：一组一张卡（上下排开）、按钮各占一行里的半边、不横滚；已标页签同样不横滚", async () => {
  for (const 参 of [{}, { 已标 }]) {
    const { page, 错 } = await open(390, "清单", 参);
    try {
      await page.locator(".dp-row").first().waitFor();
      expect(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, [...document.querySelectorAll(".dp-page, .dp-list, .dp-row")].some((e) => e.scrollWidth > e.clientWidth + 1)])).toEqual([false, false]);
      const 卡 = await page.locator(".dp-row").evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width]; }));
      expect(卡.length).toBe("已标" in 参 ? 1 : 2);
      if (卡.length === 2) {
        expect(卡[1][1]).toBeGreaterThan(卡[0][1]);
        expect(Math.abs(卡[1][0] - 卡[0][0])).toBeLessThanOrEqual(1);
        const [合, 标] = await Promise.all([page.getByTestId("dupe-merge").first().boundingBox(), page.getByTestId("dupe-not-same").first().boundingBox()]);
        expect(Math.abs(合!.y - 标!.y)).toBeLessThanOrEqual(1);
        expect(合!.x).toBeGreaterThan(标!.x + 标!.width - 1); // 主钮在右（T-1101b1 起全站统一）
      }
      expect(错).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

const 池成员 = (id: string, 编号: string) => ({ ...成员(id, 编号, false), 负责人: null, 在公海: true });
const 管清单 = (组们: unknown[], 共: number, 公海共: number) => ({ 组们, 共, 页: 1, 每页: 20, 管: true, 公海共 });

it("公海组（12-15 D）：只有系统管理员摆「公海组」页签；公海组行写「都在公海」、有合并；点合并先核对再开框；核对被拒时写原话、不开框", async () => {
  const 池组 = { 键: "p1", 组名: "同名测试客户", 家数: 2, 们: [池成员("p", "NO.00031"), 池成员("q", "NO.00032")], 留下: "p", 并掉: "q", 对们: ["p__q"], 太多: false, 公海组: true, 先领: [], 能并: true };
  const { page, 错 } = await open(1280, "清单", { 清单: 管清单([池组], 1, 1), 栏: "公海" });
  try {
    await page.getByTestId("dupe-group").waitFor();
    const 页签 = await page.locator(".dp-tabs").innerText();
    expect(页签).toContain("公海组 1 组");
    expect(await page.getByTestId("dupe-pool-tag").innerText()).toBe("都在公海");
    expect(await page.getByTestId("dupe-claim-first").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as { __核对: () => unknown }).__核对 = () => ({ ok: false, error: "两家都在公海里，只有系统管理员能合并" }); });
    await page.getByTestId("dupe-merge").click();
    await page.getByRole("alert").waitFor();
    expect(await page.getByRole("alert").innerText()).toBe("两家都在公海里，只有系统管理员能合并");
    expect(await page.locator(".mrg-modal").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as { __核对: unknown }).__核对 = undefined; });
    await page.getByTestId("dupe-merge").click();
    await page.getByTestId("merge-row").first().waitFor();
    expect((await 调(page)).filter((x) => x[0] === "核对")).toEqual([["核对", "p", "q"], ["核对", "p", "q"]]);
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("390 宽总管理：三个页签都带组数时整页不横滚，三个字都露全；组数很大时只在页签条里横滑", async () => {
  for (const [共, 公海共, 要露全] of [[12, 34, true], [12345, 67890, false]] as const) {
    const { page, 错 } = await open(390, "清单", { 清单: 管清单([], 共, 公海共) });
    try {
      await page.locator(".dp-tabs").waitFor();
      const 量 = await page.evaluate(() => {
        const 条 = document.querySelector(".dp-tabs")!.getBoundingClientRect();
        return { 页: document.documentElement.scrollWidth - innerWidth, 条右: 条.right, 出: [...document.querySelectorAll(".dp-tabs .ant-segmented-item")].filter((e) => e.getBoundingClientRect().right > 条.right + 0.5).length };
      });
      expect(量.页).toBe(0);
      expect(量.条右).toBeLessThanOrEqual(390);
      if (要露全) expect(量.出).toBe(0);
      expect(错).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("非管理员的清单没有「公海组」页签", async () => {
  const { page, 错 } = await open(1280, "清单");
  try {
    await page.getByTestId("dupe-group").first().waitFor();
    expect(await page.locator(".dp-tabs").innerText()).not.toContain("公海组");
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("一家公海一家有主：行上写「公海里那家先领出来再并」、不给合并；负责人有「去领取」、点了调领取；被拒写原话；管理员（没有自己那家）只看到提示", async () => {
  const 组 = { 键: "m1", 组名: "同名测试客户", 家数: 2, 们: [成员("a", "NO.00001"), 池成员("b", "NO.00012")], 留下: "a", 并掉: "b", 对们: ["a__b"], 太多: false, 公海组: false, 先领: ["b"], 能并: false };
  const { page, 错 } = await open(1280, "清单", { 清单: { ...清单, 组们: [组], 共: 1 } });
  try {
    await page.getByTestId("dupe-claim-first").waitFor();
    expect(await page.getByTestId("dupe-claim-first").innerText()).toContain("公海里那家先领出来再并");
    expect(await page.getByTestId("dupe-merge").count()).toBe(0);
    expect(await page.getByTestId("dupe-not-same").count()).toBe(1);
    await page.evaluate(() => { (window as unknown as { __领取: () => unknown }).__领取 = () => ({ ok: false, error: "你是这家的原负责人，不能领回" }); });
    await page.getByTestId("dupe-claim").click();
    await page.getByRole("alert").waitFor();
    expect(await page.getByRole("alert").innerText()).toBe("你是这家的原负责人，不能领回");
    await page.evaluate(() => { (window as unknown as { __领取: unknown }).__领取 = undefined; });
    await page.getByTestId("dupe-claim").click();
    await page.waitForFunction(() => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).some((x) => x[0] === "刷新"));
    expect((await 调(page)).filter((x) => x[0] === "领取")).toEqual([["领取", ["b"]], ["领取", ["b"]]]);
  } finally { await page.close(); }
  // 管理员：这组里没有他自己的客户，只看到提示、没有去领取
  const 管 = await open(1280, "清单", { 清单: { ...管清单([{ ...组, 们: [成员("a", "NO.00001", false), 池成员("b", "NO.00012")] }], 1, 0) } });
  try {
    await 管.page.getByTestId("dupe-claim-first").waitFor();
    expect(await 管.page.getByTestId("dupe-claim").count()).toBe(0);
    expect(await 管.page.getByTestId("dupe-merge").count()).toBe(0);
    expect(错).toEqual([]);
    expect(管.错).toEqual([]);
  } finally { await 管.page.close(); }
}, 60_000);

it("公海栏（12-15 D3a 审查）：翻页的地址带 tab=pool（不跳回普通栏）；普通栏翻页不带；公海「太多」组的淡链去 /pool?keyword=…&hist=1，普通组仍 /customers?keyword=", async () => {
  const 池组们 = Array.from({ length: 2 }, (_, i) => ({ 键: `pp${i}`, 组名: "同名测试客户", 家数: 2, 们: [池成员(`p${i}a`, "NO.1"), 池成员(`p${i}b`, "NO.2")], 留下: `p${i}a`, 并掉: `p${i}b`, 对们: [`p${i}a__p${i}b`], 太多: false, 公海组: true, 先领: [], 能并: true }));
  const 太多池组 = { 键: "pbig", 组名: "同名测试客户", 家数: 31, 们: [], 留下: "", 并掉: "", 对们: [], 太多: true, 公海组: true, 先领: [], 能并: false };
  const { page, 错 } = await open(1280, "清单", { 清单: { ...管清单([...池组们, 太多池组], 45, 45), 每页: 20 }, 栏: "公海" });
  try {
    await page.getByTestId("dupe-toomany-link").waitFor();
    expect(await page.getByTestId("dupe-toomany-link").getAttribute("href")).toBe(`/pool?keyword=${encodeURIComponent("同名测试客户")}&hist=1`);
    await page.locator(".dp-pager").getByTitle("2").click();
    expect(await page.evaluate(() => (window as unknown as { __去?: string }).__去)).toBe("/customers/dupes?tab=pool&page=2");
  } finally { await page.close(); }
  const 普 = await open(1280, "清单", { 清单: { ...清单, 共: 45 } });
  try {
    await 普.page.locator(".dp-pager").waitFor();
    await 普.page.locator(".dp-pager").getByTitle("2").click();
    expect(await 普.page.evaluate(() => (window as unknown as { __去?: string }).__去)).toBe("/customers/dupes?page=2");
    expect(错).toEqual([]);
  } finally { await 普.page.close(); }
}, 60_000);

it("一组里公海那边有 22 家要先领（T-0843）：「去领取」折行，1440 和 390 宽整页都不横向超出，按钮不重叠、不出卡、不变小", async () => {
  const 池们 = Array.from({ length: 22 }, (_, i) => 池成员(`h${i}`, `NO.${100 + i}`));
  const 组 = { 键: "many", 组名: "同名测试客户", 家数: 23, 们: [成员("a", "NO.00001"), ...池们], 留下: "a", 并掉: "h0", 对们: ["a__h0"], 太多: false, 公海组: false, 先领: 池们.map((m) => m.id), 能并: false };
  const 单 = { ...组, 键: "one", 们: [成员("a", "NO.00001"), 池们[0]], 家数: 2, 先领: ["h0"] };
  for (const 宽 of [1440, 390]) {
    const { page, 错 } = await open(宽, "清单", { 清单: { 组们: [组, 单], 共: 2, 页: 1, 每页: 20, 管: false, 公海共: 0 } });
    try {
      const 卡 = page.getByTestId("dupe-group");
      await 卡.first().waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const 量 = (n: number) => 卡.nth(n).evaluate((e) => ({ 右: e.getBoundingClientRect().right, 钮: [...e.querySelectorAll('[data-testid="dupe-claim"]')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }) }));
      const 多 = await 量(0), 少 = await 量(1);
      expect(多.钮).toHaveLength(22);
      for (const [i, b] of 多.钮.entries()) {
        expect(b.x + b.w).toBeLessThanOrEqual(多.右);
        expect(b.w).toBeGreaterThanOrEqual(少.钮[0].w - 1);
        expect(b.h).toBeGreaterThanOrEqual(少.钮[0].h - 1);
        for (const c of 多.钮.slice(i + 1)) expect(b.x + b.w <= c.x || c.x + c.w <= b.x || b.y + b.h <= c.y || c.y + c.h <= b.y).toBe(true);
      }
      expect(错).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);
