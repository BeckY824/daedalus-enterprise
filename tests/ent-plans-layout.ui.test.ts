// 依据：用户 12-25 一轮审看（跟进计划、跟进计划抽屉换公用清单件）：圆圈完成和撤销、数字条筛选、行尾「⋯」里改期和删除（12-26 审看：删除不弹确认、给撤销）、抽屉三个胶囊
import fs from "node:fs";
import os from "node:os";
import { 读全局样式 } from "./css-read";
import { beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, webkit, type BrowserType, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

const 排版 = 读全局样式();

let bundle: string;
const plugin: Plugin = { name: "ent-plans-layout", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "const 记=(名,参)=>{(window.__calls??=[]).push([名,...参]);return {ok:true}};export const toggleTask=async(...a)=>记('toggleTask',a),completePlan=async(id,完成=true)=>记('completePlan',[id,完成]),deletePlan=async(...a)=>记('deletePlan',a),deleteTask=async(...a)=>记('deleteTask',a),saveFollowUp=async()=>({ok:true}),撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(p){return p.open&&p.record?<div data-testid='edit-form'>{p.record.id}</div>:null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 天 = 86400000;
    const 计划 = (id, 偏) => { const t = new Date(Date.now() + 偏).toISOString(); return { id, subject: '把分期方案发给对方财务' + id, plannedAt: t, plannedHasTime: true, method: '电话沟通', updatedAt: t, customerId: 'c-' + id, customerName: '示例客户' + id, ownerId: 'me', ownerName: '我' }; };
    const 下一步 = (id) => ({ key: 'p-' + id, id, 项目名: '示例项目' + id, 下一步: '约现场勘查', 时间: new Date(Date.now() - 2 * 天).toISOString(), ownerId: 'me', ownerName: '我', 能改下一步: false });
    function 壳({ 嵌入 }) {
      const [页签, set页签] = useState('逾期');
      return <PlansView meId="me" 预选客户={null} 直接新建={false} {...(嵌入 ? { 嵌入: true, 页签, set页签 } : {})}
        plans={[计划('a', -3 * 天), 计划('b', -2 * 天), 计划('c', 3600000)]} tasks={[]} done={[]} 项目下一步={[下一步('x'), 下一步('y')]} 进不了的客户={[]} 改不了的客户={['c-b']} />;
    }
    window.__画 = (嵌入) => createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}><div className="shell"><main className="main app-content" style={{ padding: "var(--main-pad, 22px 26px)" }}>{嵌入 ? <div className="kit-mod-list"><壳 嵌入 /></div> : <壳 />}</main></div></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text;
}, 120_000);

const 出图 = process.env.PLANS_SHOT; // 本机看图用：给了目录就两种内核各存一张

// 本机装的 Safari 内核；GitHub 上没装就跳过那两条
const 库 = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), "Library/Caches/ms-playwright");
const 苹果 = fs.existsSync(库) ? fs.readdirSync(库).filter((x) => /^webkit-\d+$/.test(x)).map((x) => path.join(库, x, "pw_run.sh")).find((x) => fs.existsSync(x)) : undefined;

async function 打开(引擎: BrowserType, 宽: number, 嵌入: boolean) {
  const browser = await 引擎.launch(引擎 === webkit ? { executablePath: 苹果 } : {});
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 }, timezoneId: "Asia/Shanghai" }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(1_700_000_000_000)); // 注入时钟
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><style>${排版}</style><div id='root'></div>` }));
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => { (window as unknown as { __画: (v: boolean) => void }).__画(v); }, 嵌入);
  await page.locator(".kit-row").first().waitFor();
  return { browser, page };
}

/** 各段内容离白卡左右边的距离 */
const 量 = (page: Page) => page.evaluate(() => {
  const q = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
  const 卡 = (q(".wmod-pad")[0] ?? q(".plans-embed")[0]).getBoundingClientRect();
  const 左 = (s: string) => q(s).map((e) => Math.round(e.getBoundingClientRect().left - 卡.left));
  const 右 = (s: string) => q(s).map((e) => Math.round(卡.right - e.getBoundingClientRect().right));
  const 行 = q(".kit-row").map((e) => e.getBoundingClientRect());
  const 字底 = (s: string) => { const e = q(s)[0]; if (!e) return 0; const i = document.createElement("i"); i.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline"; e.appendChild(i); const y = i.getBoundingClientRect().top; i.remove(); return y; };
  return {
    数字: 左(".kit-metric-k").slice(0, 1), 页签: q(".plans-bar .ant-segmented-item-label").slice(0, 1).map((e) => Math.round(e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft) - 卡.left)), 段头: 左(".kit-sec-h h2"),
    圆: 左(".kit-row-ck"), 段尾: 右(".plans-sec-t"), 钮右: 右(".kit-row-more"), 时间右: 右(".kit-row-when"),
    行左: 左(".kit-row"), 行右: 右(".kit-row"), 行高: 行.map((r) => Math.round(r.height)), 行距: 行.slice(1).map((r, i) => Math.round(r.top - 行[i].bottom)).filter((d) => d < 20),
    圆角: q(".kit-row").map((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius)),
    段头线: Math.abs(字底(".kit-sec-h h2") - 字底(".plans-sec-t")), 横溢: document.documentElement.scrollWidth - innerWidth,
  };
});

for (const [内核, 引擎] of [["Chrome", chromium], ["Safari", webkit]] as const) {
  it.skipIf(内核 === "Safari" && !苹果)(`${内核} 1440：四格数字、页签、段头、圆圈左边线对齐 16；行是离边 8 的圆角块、行间 4、高一致；时间右边线对齐`, async () => {
    const { browser, page } = await 打开(引擎, 1440, false);
    if (出图) await page.screenshot({ path: `${出图}/plans-${内核}-1440.png` });
    const m = await 量(page);
    for (const k of ["数字", "页签", "段头", "圆"] as const) for (const v of m[k]) expect(v, k).toBeCloseTo(17, -0.5);
    expect(new Set([...m.数字, ...m.页签, ...m.段头, ...m.圆]).size, JSON.stringify(m)).toBe(1);
    expect(new Set([...m.行左, ...m.行右]).size, "行左右一样").toBe(1);
    expect(m.圆[0] - m.行左[0]).toBe(8);
    expect(new Set(m.时间右).size, JSON.stringify(m.时间右)).toBe(1);
    for (const v of [...m.钮右, ...m.段尾]) expect(v).toBe(m.圆[0]);
    expect(new Set(m.行高).size, JSON.stringify(m.行高)).toBe(1);
    expect(new Set(m.行距), JSON.stringify(m.行距)).toEqual(new Set([4]));
    for (const v of m.圆角) expect(v).toBeGreaterThan(0);
    expect(m.段头线).toBeLessThanOrEqual(1);
    if (出图) {
      await page.locator(".kit-row-more").first().click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${出图}/plans-${内核}-menu.png` });
      await page.locator(".ant-dropdown-menu-item", { hasText: "删除" }).click();
      await page.getByText(/^已删除/).waitFor(); await page.waitForTimeout(400);
      await page.screenshot({ path: `${出图}/plans-${内核}-undo.png` });
    }
    await browser.close();
  });

  it.skipIf(内核 === "Safari" && !苹果)(`${内核} 390 与抽屉：圆圈和段头同一条左边线、时间右边对齐、不横滚`, async () => {
    for (const 嵌入 of [false, true]) {
      const { browser, page } = await 打开(引擎, 390, 嵌入);
      if (出图) await page.screenshot({ path: `${出图}/plans-${内核}-390${嵌入 ? "-抽屉" : ""}.png` });
      const m = await 量(page);
      expect(new Set([...m.圆, ...m.段头]).size, JSON.stringify(m)).toBe(1);
      expect(new Set(m.时间右).size, JSON.stringify(m.时间右)).toBe(1);
      expect(m.横溢, 嵌入 ? "抽屉" : "整页").toBeLessThanOrEqual(0);
      await browser.close();
    }
  });
}
