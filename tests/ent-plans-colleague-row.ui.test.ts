// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：行是 .kit-row，完成钮读屏名「标完成：X」，手机行内动作收进「…」；行上不再有头像和标签。
/**
 * E-1005 实操查出（int/1208-b）：计划页「全部成员」里，客户负责人看到同事名下的行只能看——编辑、删除入口不给（勾选框本来就不给）；
 * 本人名下的照旧能改能删；删除被服务端拒时，原因写在标题下面单独一行，窄宽度下标题仍一行省略、不被挤成竖排。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

const 排版 = 读全局样式();

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-plans-colleague-row", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(customers\/\[id\]\/|^\.\/)actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=async()=>({ok:false,error:'这条是同事名下的，你只能看，不能勾选、编辑或删除，请联系负责人处理后再试一次'}),saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/customers\/\[id\]\/(PlanForm|TaskForm)$/, "export default function C(p){if(p.open)window.__开过表单=true;return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 老 = '2020-01-01T00:00:00.000Z';
    const 基 = Date.parse(老) + 30 * 86400000; // 页面时钟也定在这一刻（见 打开）
    const 计划 = (id, 主, 负责) => ({ id, subject: '回访' + id, plannedAt: 老, plannedHasTime: true, method: '电话沟通', updatedAt: 老, customerId: 'c-' + id, customerName: id === 'p1' ? 'AlRashidTradingFreeZoneAuthority有限公司' : '客户' + id, ownerId: 负责, ownerName: 负责 === 'me' ? '我' : '同事', 客户负责人id: 'me' });
    const 待办 = (id, 负责) => ({ id, title: '这是一条很长很长很长很长很长很长很长很长很长的待办标题' + id, dueAt: 老, dueHasTime: true, updatedAt: 老, customerId: 'c-' + id, customerName: '某客户', ownerId: 负责, ownerName: 负责 === 'me' ? '我' : '同事', 客户负责人id: 'me' });
    // 只读角色：四组都有本人名下的计划、待办，项目下一步哪怕标着能改、给了存法，?new=1 进来，一样写按钮都没有
    const 天后 = (n) => new Date(基 + n * 86400000).toISOString();
    const 只读那份 = (选项) => {
      const 几天 = [-2, 0, 1, 30];
      return {
        只能看: true, 公海事项锁: false, 直接新建: true, 嵌入: !!选项.嵌入,
        plans: 几天.map((d) => ({ ...计划('r' + d, 0, 'me'), plannedAt: 天后(d) })),
        tasks: 几天.map((d) => ({ ...待办('k' + d, 'me'), dueAt: 天后(d) })),
        项目下一步: 几天.map((d) => ({ key: 'proj:x' + d, id: 'x' + d, 项目名: '项目' + d, 下一步: '下一步' + d, 时间: 天后(d), 能改下一步: true, ownerId: 'me', ownerName: '我' })),
        存下一步: async () => ({ ok: true }),
        done: [{ key: 'plan:z', kind: 'plan', 标题: '做完的那条', 计划时间: 老, 完成时间: 老, customerId: 'c-z', customerName: '客户z', ownerId: 'me', ownerName: '我' }],
      };
    };
    window.__画 = (选项 = {}) => createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>
        <PlansView meId="me" 公海事项锁={选项.锁 !== false} 我是系统管理员={!!选项.管理员} 全员={true} 预选客户={null} 直接新建={false}
          plans={[计划('p1', 0, 'me'), 计划('p2', 0, 'u1'), { ...计划('p3', 0, 'me'), 客户在公海: true }, { ...计划('p4', 0, 'u1'), 客户在公海: true }]}
          tasks={[待办('t1', 'me'), 待办('t2', 'u1'), { ...待办('t3', 'me'), 客户在公海: true }, { ...待办('t4', 'u1'), 客户在公海: true }]}
          done={[]} 项目下一步={[]} 进不了的客户={[]} 改不了的客户={[]} {...(选项.只读 ? 只读那份(选项) : {})} />
      </BusinessProvider></App></ConfigProvider>
    );
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number, 选项: { 锁?: boolean; 管理员?: boolean; 只读?: boolean; 嵌入?: boolean } = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><style>html,body{margin:0}#root{padding:16px;box-sizing:border-box}${排版}</style><div id='root'></div>` }));
  await page.clock.setFixedTime((18262 + 30) * 86400000); // 固定钟，和假数据里的 基 是同一刻
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((o) => { (window as unknown as { __画: (o: object) => void }).__画(o); }, 选项);
  await page.locator(".kit-row").first().waitFor();
  return { page, errors };
}

it("同事名下的计划、待办行：没有编辑、删除入口（也没有勾选框）；本人名下的都有", async () => {
  const { page, errors } = await 打开(1280);
  const 行 = (标题: string) => page.locator(".kit-row", { hasText: 标题 });
  for (const 他 of ["回访p2", "这是一条很长很长很长很长很长很长很长很长很长的待办标题t2"]) {
    expect(await 行(他).getByRole("button").count()).toBe(0);
  }
  for (const 我 of ["回访p1", "这是一条很长很长很长很长很长很长很长很长很长的待办标题t1"]) {
    expect(await 行(我).getByRole("button", { name: /^改 / }).count()).toBe(1);
    expect(await 行(我).getByRole("button", { name: /^删除 / }).count()).toBe(1);
    expect(await 行(我).getByRole("button", { name: /^标完成/ }).count()).toBe(1);
  }
  expect(errors).toEqual([]);
  await page.close();
});

it("删除被拒：原因在标题下单独一行，窄宽度标题最多两行省略、没被挤成竖排", async () => {
  const { page, errors } = await 打开(375);
  const 行 = page.locator(".kit-row", { hasText: "待办标题t1" });
  await 行.getByRole("button", { name: /^更多操作/ }).click();
  await 行.getByRole("button", { name: /^删除 / }).click();
  await 行.getByRole("button", { name: "删除", exact: true }).click({ force: true });
  const 错 = 行.getByRole("alert");
  await 错.waitFor();
  const m = await 行.evaluate((e) => {
    const t = e.querySelector(".kit-row-title") as HTMLElement; const a = e.querySelector("[role=alert]") as HTMLElement;
    const tr = t.getBoundingClientRect(); const ar = a.getBoundingClientRect();
    return { 行高: parseFloat(getComputedStyle(t).lineHeight), 标题高: tr.height, 标题宽: tr.width, 错顶: ar.top, 标题底: tr.bottom, 页: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  // 手机清单行标题给两行（公用件 TaskRow，长标题看得全）
  expect(m.标题高).toBeLessThanOrEqual(m.行高 * 2 + 1);
  expect(m.标题宽).toBeGreaterThan(80);
  expect(m.错顶).toBeGreaterThanOrEqual(m.标题底 - 1);
  expect(m.页).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("P-公海-36 公海客户上自己名下的计划、待办：没有勾选、编辑、删除（服务端一律先领取再改，两边同一句）", async () => {
  const { page, errors } = await 打开(1280);
  const 行 = (标题: string) => page.locator(".kit-row", { hasText: 标题 });
  for (const 我 of ["回访p3", "这是一条很长很长很长很长很长很长很长很长很长的待办标题t3"]) {
    expect(await 行(我).count()).toBe(1);
    expect(await 行(我).getByRole("button").count()).toBe(0);
  }
  expect(errors).toEqual([]);
  await page.close();
});

it("团队版（不传公海事项锁）：公海客户上自己名下的计划、待办照旧能完成 / 改 / 删", async () => {
  const { page, errors } = await 打开(1280, { 锁: false });
  const 行 = (标题: string) => page.locator(".kit-row", { hasText: 标题 });
  for (const 我 of ["回访p3", "这是一条很长很长很长很长很长很长很长很长很长的待办标题t3"]) {
    expect(await 行(我).getByRole("button", { name: /^改 / }).count()).toBe(1);
    expect(await 行(我).getByRole("button", { name: /^删除 / }).count()).toBe(1);
    expect(await 行(我).getByRole("button", { name: /^标完成/ }).count()).toBe(1);
  }
  expect(errors).toEqual([]);
  await page.close();
});

it("团队版（不传公海事项锁）：公海客户还留着客户负责人（我），同事名下的行不被判只读，和加公海字段之前一致", async () => {
  const { page, errors } = await 打开(1280, { 锁: false });
  const 行 = (标题: string) => page.locator(".kit-row", { hasText: 标题 });
  for (const 他 of ["回访p4", "这是一条很长很长很长很长很长很长很长很长很长的待办标题t4"]) {
    expect(await 行(他).getByRole("button", { name: /^改 / }).count()).toBe(1);
    expect(await 行(他).getByRole("button", { name: /^删除 / }).count()).toBe(1);
  }
  expect(errors).toEqual([]);
  await page.close();
});

it("系统管理员在公海客户上也不给勾 / 改 / 删（自己名下的、别人名下的公海行都一样）", async () => {
  const { page, errors } = await 打开(1280, { 管理员: true });
  for (const 标题 of ["回访p3", "待办标题t3"]) {
    expect(await page.locator(".kit-row", { hasText: 标题 }).getByRole("button").count()).toBe(0);
  }
  expect(errors).toEqual([]);
  await page.close();
});

it("计划页勾完成后点撤销：收起的行重新可见、回到未完成（不用刷新页面）", async () => {
  const { page, errors } = await 打开(1280);
  const 行 = page.locator(".kit-row", { hasText: "回访p1" });
  await 行.getByRole("button", { name: /^标完成/ }).click();
  await page.waitForFunction(() => document.querySelector(".kit-row[data-state=gone]"));
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await page.getByText("已撤销").waitFor();
  await page.waitForFunction(() => !document.querySelector(".kit-row[data-state=done]")); // 画勾那 800ms 放完
  expect(await 行.getAttribute("data-state")).toBeNull();
  expect(await 行.getByRole("button", { name: /^标完成/ }).count()).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
});

it("窄屏（390）全部成员视图本人行：客户名一行不竖排、标题有一段；点「…」后改期 / 删除换到第二行靠右，不横滚", async () => {
  const { page, errors } = await 打开(390);
  for (const 标题 of ["回访p1", "待办标题t1"]) {
    const 行 = page.locator(".kit-row", { hasText: 标题 });
    await 行.getByRole("button", { name: /^更多操作/ }).click();
    const m = await 行.evaluate((e) => {
      const r = (k: string) => e.querySelector<HTMLElement>(k)!.getBoundingClientRect();
      const 名 = e.querySelector<HTMLElement>(".kit-row-meta a")!;
      return { 名高: 名.getBoundingClientRect().height, 一行高: parseFloat(getComputedStyle(名).lineHeight) || 22, 标题宽: r(".kit-row-title").width, 标题底: r(".kit-row-title").bottom, 钮顶: r(".kit-row-acts").top, 钮右: r(".kit-row-act").right, 行右: e.getBoundingClientRect().right, 页: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    expect(m.名高).toBeLessThanOrEqual(m.一行高 + 1);
    expect(m.标题宽).toBeGreaterThan(80);
    expect(m.钮顶).toBeGreaterThanOrEqual(m.标题底 - 1);
    expect(m.行右 - m.钮右).toBeLessThan(24);
    expect(m.钮右).toBeLessThanOrEqual(m.行右 + 0.5);
    expect(m.页).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
  await page.close();
});

it("只读角色：计划页和抽屉里行上的完成 / 改 / 删 / 改时间、新建都不摆（每个分组）", async () => {
  for (const 嵌入 of [false, true]) {
    for (const 宽 of [1280, 375]) {
      const { page, errors } = await 打开(宽, { 只读: true, 嵌入 });
      // 抽屉默认在「逾期」页签，逐个页签过一遍
      for (const 页签 of 嵌入 ? ["逾期", "今天", "之后"] : [null]) {
        if (页签) await page.locator(".ant-segmented-item", { hasText: 页签 }).click();
        expect(await page.locator(".kit-row").count()).toBeGreaterThanOrEqual(3);
        expect(await page.locator(".kit-row button, .kit-row input").count()).toBe(0);
      }
      expect(await page.getByRole("button", { name: /标完成|^改|^删|更多操作|新建|排第一条/ }).count()).toBe(0);
      if (!嵌入) {
        await page.locator(".ant-segmented-item", { hasText: "已完成" }).click();
        await page.locator(".kit-row", { hasText: "做完的那条" }).waitFor();
        expect(await page.locator(".kit-row button").count()).toBe(0);
      }
      expect(await page.evaluate(() => (window as unknown as { __开过表单?: boolean }).__开过表单 ?? false)).toBe(false);
      expect(errors).toEqual([]);
      await page.close();
    }
  }
});
