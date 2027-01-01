import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* PR10a ②：设置 →「客户回收」（客户三态）。
   原来关开关一点就存、改天数点保存就存（当晚全员按新天数重算）。现在：
   - 关开关先弹后果确认框（关掉后客户不再自动回收），不确认不存，开关还是开；
   - 开着时改天数先弹确认框（改了哪几项、今晚起对全员重算、约几位客户受影响），不确认不存；数不出来就不写数字；
   - 关着时改天数不重算任何人，一次存完不弹框（能一次做完的不加确认）。
   确认框认 role=dialog 和里面的字，不认 antd 类名。服务端动作换成假的：改组织规则 记下交了什么，预览客户回收 回 window.__预览 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "recycle-confirm", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  // 设置页分段后组件带进了 next/link（T-1089 / T-1090），不换掉的话脚本一加载就报 process is not defined
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={String(href)} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(){}});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `
    export const 改组织规则=async(改)=>{(window.__calls??=[]).push(['改组织规则',改]);return {ok:true,收回:0}};
    export const 预览客户回收=async(改)=>{(window.__calls??=[]).push(['预览客户回收',改]);if(window.__预览==='throw')throw new Error('x');return window.__预览};`));
  stub(/customers\/tri-state-actions$/, "export const 三态存占位词=async(词们)=>({ok:true,词们});export const 三态存敷衍词=async(词们)=>({ok:true,词们});export const 三态开驻场暂缓=async()=>({ok:true});export const 三态撤驻场暂缓=async(...a)=>{(window.__calls??=[]).push(['撤驻场暂缓',a]);if(window.__等撤)await new Promise(r=>{window.__放=r});return window.__撤??{ok:true}};export const 三态续驻场暂缓=async()=>({ok:true});");
  stub(/onsite-preview-actions$/, "export const 三态预览填错撤销=async(...a)=>{(window.__calls??=[]).push(['预览填错撤销',a]);if(window.__等预览)await new Promise(r=>{window.__放=r});if(window.__填错==='throw')throw new Error('x');return window.__填错??{ok:true,影响:{总数:6,最早日:'2000-01-12',最早数:1}}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import RecycleTab from '@/app/(app)/settings/RecycleTab';import {默认三态规则} from '@/lib/project-core/org-rules';
    window.__render=(开,超时回收开,驻场暂缓)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><RecycleTab value={{三态:{...默认三态规则,开},超时回收开,挡:null,占位词:[],驻场暂缓}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(开: boolean, 预览: unknown = { ok: true, 预览: { 变: 12, 进公海: 3 } }, width = 1366, 超时回收开 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://recycle.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://recycle.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((x) => { (window as unknown as Record<string, unknown>).__预览 = x; }, 预览);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([a, c]) => (window as unknown as { __render: (x: boolean, y: boolean) => void }).__render(a, c), [开, 超时回收开] as const);
  await page.getByRole("switch").waitFor();
  return { page, errors };
}
type 调用 = [string, Record<string, unknown>];
const 调用们 = (page: Page) => page.evaluate(() => (window as unknown as { __calls?: unknown[] }).__calls ?? []) as Promise<调用[]>;
const 存了的 = async (page: Page) => (await 调用们(page)).filter((c) => c[0] === "改组织规则").map((c) => c[1]);
/** antd 两个字的按钮中间插空格：「保 存」 */
const 保存钮 = (page: Page) => page.getByRole("button", { name: /^保\s?存$/ });
const 开关 = (page: Page) => page.getByRole("switch", { name: /客户回收/ });
const 沉睡格 = (page: Page) => page.getByRole("spinbutton", { name: "内贸客户进入沉睡待定的天数" });
async function 改沉睡(page: Page, n: number) {
  await 沉睡格(page).fill(String(n));
  await 沉睡格(page).blur();
}

it("关开关：先弹后果确认框；点「再想想」不存、开关还开着；确认了才存", async () => {
  const { page, errors } = await open(true);
  try {
    await 开关(page).click();
    const 框 = page.getByRole("dialog", { name: "关掉客户回收？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("关掉后客户不再自动回收");
    expect(await 框.innerText()).not.toContain("超时回收」开着");
    await 框.getByRole("button", { name: /^取\s?消$/ }).click();
    await 框.waitFor({ state: "detached" });
    expect(await 存了的(page)).toEqual([]);
    expect(await 开关(page).isChecked()).toBe(true);

    await 开关(page).click();
    await page.getByRole("dialog").getByRole("button", { name: "确认关掉" }).click();
    // 成了框就关、不弹顶部提示（开关跟着服务端的值变）
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(await 存了的(page)).toEqual([{ 三态: { 开: false } }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("开开关：确认打开后在页签底部就地照实说「已打开客户回收，已开始计时」，不弹顶部提示", async () => {
  const { page, errors } = await open(false);
  try {
    await 开关(page).click();
    await page.getByRole("dialog", { name: "打开客户回收？" }).getByRole("button", { name: "确认打开" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(await 存了的(page)).toEqual([{ 三态: { 开: true } }]);
    await page.locator(".set-note[role=status]").filter({ hasText: "已打开客户回收，已开始计时" }).waitFor();
    expect(await page.locator(".ant-message").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("关开关时旧「超时回收」开着：确认框里说清会改回按项目超时回收", async () => {
  const { page } = await open(true, undefined, 1366, true);
  try {
    await 开关(page).click();
    const 框 = page.getByRole("dialog", { name: "关掉客户回收？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("改回按项目超时回收");
  } finally { await page.close(); }
});

it("开着时改天数：先数会变几位再弹确认框；点「再想想」不存；确认了才存新天数", async () => {
  const { page, errors } = await open(true);
  try {
    await 改沉睡(page, 60);
    await 保存钮(page).click();
    const 框 = page.getByRole("dialog", { name: "改客户回收天数？" });
    await 框.waitFor();
    const 字 = await 框.innerText();
    expect(字).toContain("内贸客户进入沉睡待定：90 → 60 天");
    expect(字).toContain("今晚（北京时间 0 点后）起按新天数对全员重算");
    expect(字).toContain("约 12 位客户的状态会变，其中约 3 位会到期自动进客户公海");
    // 预览交的就是要存的那份
    expect((await 调用们(page)).filter((c) => c[0] === "预览客户回收").map((c) => (c[1].三态 as { 内贸: { 沉睡: number } }).内贸.沉睡)).toEqual([60]);
    await 框.getByRole("button", { name: /^取\s?消$/ }).click();
    await 框.waitFor({ state: "detached" });
    expect(await 存了的(page)).toEqual([]);
    await 保存钮(page).click();
    await page.getByRole("dialog").getByRole("button", { name: "确认修改" }).click();
    // 按钮内反馈（PR9）：保存键里亮「已保存」，不弹顶部提示
    await page.getByRole("button", { name: /已保存/ }).waitFor();
    const [存] = await 存了的(page);
    expect(存).toMatchObject({ 三态: { 内贸: { 沉睡: 60, 待回收: 180, 进公海: 30 }, 外贸: { 沉睡: 90, 待回收: 180, 进公海: 30 } } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("数不出来（预览出错）：确认框照弹、不写数字；没有客户会变时照实说", async () => {
  const { page } = await open(true, "throw");
  try {
    await 改沉睡(page, 60);
    await 保存钮(page).click();
    const 框 = page.getByRole("dialog", { name: "改客户回收天数？" });
    await 框.waitFor();
    expect(await 框.innerText()).not.toMatch(/约 \d+ 位/);
    expect(await 框.innerText()).not.toContain("没有客户的状态会变");
  } finally { await page.close(); }
  const b = await open(true, { ok: true, 预览: { 变: 0, 进公海: 0 } });
  try {
    await 改沉睡(b.page, 60);
    await 保存钮(b.page).click();
    await b.page.getByRole("dialog", { name: "改客户回收天数？" }).getByText("按现在的数据，没有客户的状态会变。").waitFor();
  } finally { await b.page.close(); }
});

it("预览被服务端挡（没权限）：直接说那句，不弹确认、不存", async () => {
  const { page } = await open(true, { ok: false, error: "客户三态规则只有系统管理员能改" });
  try {
    await 改沉睡(page, 60);
    await 保存钮(page).click();
    await page.getByRole("alert").filter({ hasText: "客户三态规则只有系统管理员能改" }).waitFor();
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(await 存了的(page)).toEqual([]);
  } finally { await page.close(); }
});

it("关着时改天数：不重算任何人，一次存完、不弹框、不去数", async () => {
  const { page } = await open(false);
  try {
    await 改沉睡(page, 60);
    await 保存钮(page).click();
    // 按钮内反馈（PR9）：保存键里亮「已保存」，不弹顶部提示
    await page.getByRole("button", { name: /已保存/ }).waitFor();
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect((await 调用们(page)).map((c) => c[0])).toEqual(["改组织规则"]);
  } finally { await page.close(); }
});

it("确认框在 Windows 常见宽度（1024 / 1280 / 1366）不溢出、页面不横滚", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page } = await open(true, { ok: true, 预览: { 变: 12345, 进公海: 678 } }, w);
    try {
      // 两套六个数全改，确认框里那一句最长
      for (const 格 of await page.getByRole("spinbutton").all()) { await 格.fill("200"); await 格.blur(); }
      await 保存钮(page).click();
      const 框 = page.getByRole("dialog", { name: "改客户回收天数？" });
      await 框.waitFor();
      const r = await 框.evaluate((el) => {
        const b = el.getBoundingClientRect();
        // 框里每个字块都不超出框
        const 超出 = [...el.querySelectorAll("div")].some((d) => d.scrollWidth > d.clientWidth + 1 && getComputedStyle(d).overflowX !== "visible");
        return { 左: b.left, 右: b.right, 底: b.bottom, 超出 };
      });
      expect(r.左).toBeGreaterThanOrEqual(0);
      expect(r.右).toBeLessThanOrEqual(w);
      expect(r.超出).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await 框.getByRole("button", { name: /^取\s?消$/ }).click();
      await 开关(page).click();
      const 关框 = page.getByRole("dialog", { name: "关掉客户回收？" });
      await 关框.waitFor();
      const k = await 关框.evaluate((el) => { const b = el.getBoundingClientRect(); return [b.left, b.right]; });
      expect(k[0]).toBeGreaterThanOrEqual(0);
      expect(k[1]).toBeLessThanOrEqual(w);
    } finally { await page.close(); }
  }
}, 60_000);

it("[T-0857] 驻场暂缓撤销：过了开始日的先选「已回岗 / 填错了」，没选点不了；填错了带上那段的开始日；当天开始的直接撤", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await open(true, undefined, w);
    try {
      const 行 = (userId: string, 起日: string, 到期日: string) => ({ 态: "暂缓中", userId, 起日, 到期日, 续了几次: 0 });
      await page.evaluate((x) => { document.getElementById("root")!.id = "旧"; document.getElementById("旧")!.remove(); const d = document.createElement("div"); d.id = "root"; document.body.append(d); (window as unknown as { __render: (...a: unknown[]) => void }).__render(true, false, x); },
        { 今天: "2000-01-11", 概览: [行("u1", "2000-01-01", "2000-01-15"), 行("u2", "2000-01-11", "2000-01-25")], 名们: { u1: "某某超长名字的外派负责人", u2: "小乙" }, 候选: [] });
      const 撤 = page.getByRole("button", { name: "撤销（回岗）" });
      const 撤了 = async () => (await 调用们(page)).filter((c) => c[0] === "撤驻场暂缓").map((c) => c[1]);
      await expect.poll(() => page.getByTestId("onsite-status").count()).toBe(2);
      await page.getByRole("button", { name: /^撤\s?销$/ }).click();
      const 框 = page.getByRole("dialog");
      await 框.waitFor();
      const 盒 = (await 框.boundingBox())!;
      expect(盒.x).toBeGreaterThanOrEqual(0);
      expect(盒.x + 盒.width).toBeLessThanOrEqual(w);
      expect(await 框.getByRole("button", { name: "撤销暂缓" }).isDisabled()).toBe(true);
      const 字 = await 框.innerText();
      for (const 句 of ["补算回来", "今晚起就可能进公海", "6 位", "最早 2000-01-12 凌晨 1 位", "选了以后不能改", "撤销后当天就重新设置"]) expect(字).toContain(句);
      await 框.getByRole("radio", { name: "填错了" }).click();
      await 框.getByRole("button", { name: "撤销暂缓" }).click();
      await 框.waitFor({ state: "detached" });
      expect(await 撤了()).toEqual([["u1", "填错了", "2000-01-01", false]]);
      await page.getByRole("button", { name: /^撤\s?销$/ }).click();
      await page.getByRole("dialog").getByRole("radio", { name: "已回岗" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "撤销暂缓" }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await 撤.click();
      await expect.poll(async () => (await 撤了()).length).toBe(3);
      expect((await 撤了()).slice(1)).toEqual([["u1", "已回岗", "2000-01-01", false], ["u2"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[T-0857] 填错了那行：位数 0 写没有客户因此马上进公海、有的以后可能更早到期；数不出来照样写会进公海、不写数字；那一段已被换掉直接说、不弹框", async () => {
  for (const [回, 有, 弹] of [
    [{ ok: true, 影响: { 总数: 0, 最早日: null, 最早数: 0 } }, "没有客户因此马上要进公海；有的客户以后可能更早到期", true],
    ["throw", "今晚起就可能进公海", true],
    [{ ok: false, error: "这一段暂缓刚被改过，请刷新后再看" }, "请刷新后再看", false],
  ] as const) {
    const { page, errors } = await open(true, undefined, 1280);
    try {
      await page.evaluate(([x, y]) => { (window as unknown as Record<string, unknown>).__填错 = y; document.getElementById("root")!.remove(); const d = document.createElement("div"); d.id = "root"; document.body.append(d); (window as unknown as { __render: (...a: unknown[]) => void }).__render(true, false, x); },
        [{ 今天: "2000-01-11", 概览: [{ 态: "暂缓中", userId: "u1", 起日: "2000-01-01", 到期日: "2000-01-15", 续了几次: 0 }], 名们: { u1: "小甲" }, 候选: [] }, 回] as const);
      await page.getByRole("button", { name: /^撤\s?销$/ }).click();
      await page.getByText(有).first().waitFor();
      expect(await page.getByRole("dialog").count()).toBe(弹 ? 1 : 0);
      if (回 === "throw") expect(await page.getByRole("dialog").innerText()).not.toMatch(/\d+ 位/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[T-0892] 已到期、已回岗的那一段：有「填错了」，框里不再选原因，带上已结束；已回岗的不能续", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await open(true, undefined, w);
    try {
      await page.evaluate((x) => { document.getElementById("root")!.remove(); const d = document.createElement("div"); d.id = "root"; document.body.append(d); (window as unknown as { __render: (...a: unknown[]) => void }).__render(true, undefined, x); },
        { 今天: "2000-01-20", 概览: [{ 态: "已到期", userId: "u1", 起日: "2000-01-01", 到期日: "2000-01-15", 续了几次: 0 }, { 态: "已撤销", userId: "u2", 起日: "2000-01-10", 到期日: "2000-01-24", 续了几次: 0, 撤销日: "2000-01-18" }], 名们: { u1: "小甲", u2: "小乙" }, 候选: [] });
      const 钮 = page.getByRole("button", { name: "填错了", exact: true });
      await expect.poll(() => 钮.count()).toBe(2);
      expect(await page.getByRole("button", { name: "续 14 天" }).count()).toBe(1);
      expect(await page.getByTestId("onsite-status").nth(1).innerText()).toContain("2000-01-18 已回岗");
      for (const i of [0, 1]) {
        await 钮.nth(i).click();
        const 框 = page.getByRole("dialog");
        await 框.waitFor();
        expect(await 框.getByRole("radio").count()).toBe(0);
        expect(await 框.innerText()).toContain("补算回来");
        await 框.getByRole("button", { name: "填错了，去掉这一段" }).click();
        await 框.waitFor({ state: "detached" });
      }
      expect((await 调用们(page)).filter((c) => c[0] === "撤驻场暂缓").map((c) => c[1])).toEqual([["u1", "填错了", "2000-01-01", true], ["u2", "填错了", "2000-01-10", true]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[T-0971] 有前一段的：框里写前一段日期和到期日变成哪天，选了才带上；没算出来不给选", async () => {
  const 旧段 = { 起日: "1999-12-10", 止日: "1999-12-24" };
  const 连旧段 = { ...旧段, 影响: { 总数: 2, 最早日: "2000-01-12", 最早数: 1 }, 变化: [{ 原: "2000-02-20", 新: "2000-01-23", 数: 3 }] };
  for (const [w, 态, 起日, 连, 隔] of [[390, "暂缓中", "2000-01-11", 连旧段, 18], [1280, "已到期", "1999-12-25", 连旧段, 1], [1280, "暂缓中", "2000-01-01", null, 8]] as const) {
    const { page, errors } = await open(true, undefined, w);
    try {
      await page.evaluate(([x, y]) => { (window as unknown as Record<string, unknown>).__填错 = y; document.getElementById("root")!.remove(); const d = document.createElement("div"); d.id = "root"; document.body.append(d); (window as unknown as { __render: (...a: unknown[]) => void }).__render(true, false, x); },
        [{ 今天: "2000-01-11", 概览: [{ 态, userId: "u1", 起日, 到期日: "2000-01-15", 续了几次: 1, 旧段 }], 名们: { u1: "小甲" }, 候选: [] }, { ok: true, 影响: { 总数: 0, 最早日: null, 最早数: 0 }, 连旧段: 连 }] as const);
      await page.getByRole("button", { name: 态 === "已到期" ? "填错了" : /^撤\s?销$/ }).click();
      const 框 = page.getByRole("dialog");
      await 框.waitFor();
      const 字 = await 框.innerText();
      const 段话 = `前一段：12 月 10 日 – 12 月 24 日（离这段 ${隔} 天）`;
      const 选 = 框.getByRole("radio", { name: `${态 === "已到期" ? "前一段也去掉" : "填错了，前一段也去掉"}。${段话}` });
      if (!连) {
        expect(字).toContain(段话.slice(4));
        expect(字).toContain("先不能一起去掉");
        expect(await 选.count()).toBe(0);
      } else {
        expect(字).toContain("3 位从 2000-02-20 变成 2000-01-23");
        const 确认 = 框.getByRole("button", { name: 态 === "已到期" ? "填错了，去掉" : "撤销暂缓" });
        expect(await 选.isChecked()).toBe(false);
        expect(await 选.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true); // 手机上天数不被截掉
        expect(await 确认.isDisabled()).toBe(true);
        await 选.click();
        await 确认.click();
        await 框.waitFor({ state: "detached" });
        expect((await 调用们(page)).filter((c) => c[0] === "撤驻场暂缓").map((c) => c[1])).toEqual([["u1", "填错了", 起日, 态 === "已到期", 旧段]]);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[T-0857] 填错了撤成了但没通知到负责人：框关掉，卡片里留着请当面说一声", async () => {
  const { page, errors } = await open(true, undefined, 390);
  try {
    await page.evaluate((x) => { (window as unknown as Record<string, unknown>).__撤 = { ok: true, 到期日: "2000-01-15", 提示: "暂缓已撤销；没能通知到这位负责人，请当面说一声" }; document.getElementById("root")!.remove(); const d = document.createElement("div"); d.id = "root"; document.body.append(d); (window as unknown as { __render: (...a: unknown[]) => void }).__render(true, false, x); },
      { 今天: "2000-01-11", 概览: [{ 态: "暂缓中", userId: "u1", 起日: "2000-01-01", 到期日: "2000-01-15", 续了几次: 0 }], 名们: { u1: "小甲" }, 候选: [] });
    await page.getByRole("button", { name: /^撤\s?销$/ }).click();
    await page.getByRole("dialog").getByRole("radio", { name: "填错了" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "撤销暂缓" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await expect.poll(() => page.getByRole("alert").allInnerTexts()).toEqual(["暂缓已撤销；没能通知到这位负责人，请当面说一声"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[T-1005] 点「填错了」撤销：马上写「正在处理」，处理中连点只发一次；没成能再点；成了那一行当场去掉、整页只取一次", async () => {
  const { page, errors } = await open(true);
  try {
    const 设 = (x: Record<string, unknown>) => page.evaluate((y) => { Object.assign(window, y); }, x);
    const 放 = () => page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    const 数 = async (名: string) => (await 调用们(page)).filter((c) => c[0] === 名).length;
    const 刷了 = () => page.evaluate(() => (window as unknown as { __刷?: number }).__刷 ?? 0);
    const 甲 = { 态: "已到期", userId: "u1", 起日: "2000-01-01", 到期日: "2000-01-15", 续了几次: 0 }, 乙 = { ...甲, 态: "待开始", userId: "u2", 起日: "2000-02-01", 到期日: "2000-02-15" };
    await page.evaluate((x) => { document.getElementById("root")!.remove(); const d = document.createElement("div"); d.id = "root"; document.body.append(d); (window as unknown as { __render: (...a: unknown[]) => void }).__render(true, false, x); },
      { 今天: "2000-01-20", 概览: [甲, 乙], 名们: { u1: "小甲", u2: "小乙" }, 候选: [] });
    const 填错钮 = page.getByRole("button", { name: "填错了", exact: true });
    // 同一瞬间连点两下：只数一次，等着的时候看得到「正在处理」、按钮灰着
    await 设({ __等预览: true, __等撤: true });
    await 填错钮.evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    await page.getByText("正在处理…").waitFor();
    expect(await 填错钮.isDisabled()).toBe(true);
    expect(await 数("预览填错撤销")).toBe(1);
    await 放();
    const 框 = page.getByRole("dialog");
    const 确定 = 框.getByRole("button", { name: "填错了，去掉这一段" });
    // 没成：原因写在框里，不刷新，能再点
    await 设({ __撤: { ok: false, error: "这一段暂缓刚被改过，请刷新后再看" } });
    await 确定.click();
    await expect.poll(() => 数("撤驻场暂缓")).toBe(1);
    await 确定.click({ force: true });
    await 放();
    await 框.getByText("这一段暂缓刚被改过，请刷新后再看").waitFor();
    expect(await 数("撤驻场暂缓")).toBe(1);
    expect(await 刷了()).toBe(0);
    await 设({ __撤: { ok: true, 到期日: "2000-01-15", 概览: [乙] } });
    await 确定.click();
    await expect.poll(() => 数("撤驻场暂缓")).toBe(2);
    await 放();
    await 框.waitFor({ state: "detached" });
    await expect.poll(async () => (await page.getByTestId("onsite-status").allInnerTexts()).map((x) => x.slice(0, 2))).toEqual(["小乙"]);
    expect(await 刷了()).toBe(1);
    // 直接撤的那条路（不弹框）：同一瞬间连点两下只发一次
    await 设({ __撤: { ok: true, 到期日: "2000-02-15", 概览: [] } });
    await page.getByRole("button", { name: /^取\s?消$/ }).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    await page.getByText("正在处理…").waitFor();
    await 放();
    await expect.poll(() => page.getByTestId("onsite-status").count()).toBe(0);
    expect(await 数("撤驻场暂缓")).toBe(3);
    expect(await 刷了()).toBe(2);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
