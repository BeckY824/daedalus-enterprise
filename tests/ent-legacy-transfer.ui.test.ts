/**
 * T-0219 历史留存划转的界面（projects/LegacyTransfer.tsx）：按钮给谁看、以他人视图时灰、签约日期预填和必填拦、撤回、批准 / 驳回。
 * 真浏览器，1280 和 390 两个宽度；数据编造，年份固定用 2001。谁能点由服务端给，规矩本身在 ent-legacy-transfer*.test.ts。
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 记 = (名: string) => `export const ${名}=async(...a)=>{(window.__调||(window.__调=[])).push(["${名}",...a]);return window.__回||{ok:true}};`;
const plugin: Plugin = { name: "legacy-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>};export const useLinkStatus=()=>({pending:false});");
  stub(/^\.\/legacy-actions$/, 补全动作桩("src/app/(app)/projects/legacy-actions.ts", ["申请划转", "撤回划转申请", "批准划转申请", "驳回划转申请"].map(记).join("")));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = "window.process={env:{}};\n" + (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import {LegacyTransferCard,LegacyTransferList} from '@/app/(app)/projects/LegacyTransfer';
      import {切换视图Provider} from '@/components/ViewAsContext';
      window.__画=({态,视图,行们})=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><切换视图Provider value={!!视图}>{行们?<LegacyTransferList 行们={行们}/>:<LegacyTransferCard projectId="p1" 态={态} 嵌入/>}</切换视图Provider></App></ConfigProvider>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" },
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 原 = "2001-06-10";
const 底 = {
  是负责人: true, 能申请: true, 不能的原因: null as string | null, 不能划出订单: null as string | null,
  可选: [{ 阶段: "商机", 进程们: ["需求确认", "商务谈判"] }, { 阶段: "订单", 进程们: ["合同签订", "尾款结算"] }],
  要问签约日期: true, 必填签约日期: true, 原签约日期: 原 as string | null, 不填签约话: null as string | null, 谁审: "直属上级审核", 没人可审: null as string | null, 待审核: null as unknown,
};
const 长名 = "某某超长名字的智能制造装备与工业自动化系统集成项目二期扩建";
const 待 = { id: "t1", 从: "商机·需求确认", 到: "订单·尾款结算", 理由: "编造理由", 申请人: "测试甲", 签约日期: 原 as string | null, 签约提示: null as string | null, 申请时间: "2001-07-01T02:00:00.000Z", 能撤回: false, 能审: false };
type 参 = { 态?: Partial<typeof 底>; 视图?: boolean; 行们?: unknown[]; 回?: unknown };
async function 开(w: number, { 态, 视图, 行们, 回 }: 参): Promise<{ page: Page; 完: () => Promise<void> }> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test");
  await page.addStyleTag({ content: 读全局样式() + readFileSync("src/components/customer/detail-1210.css", "utf8") });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => { const g = window as unknown as Record<string, (o: unknown) => void>; (g as Record<string, unknown>).__回 = x.回; g.__画(x); }, { 态: { ...底, ...态 }, 视图, 行们, 回 });
  await page.locator("[data-testid^=legacy-]").first().waitFor();
  return { page, 完: async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  } };
}
const 调了 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[] }).__调 ?? []);
const 选 = async (page: Page, 名: string, 值: string) => {
  await 选到(page, page.getByRole("combobox", { name: 名 }), 值);
};
const 提交 = (page: Page) => page.locator(".ant-modal-footer .ant-btn-primary").click();

describe.each([1280, 390])("%i 宽", (w) => {
  it("按钮给谁看：负责人有「申请划转」，别人只有标记；以他人视图时灰；不能申请时灰并写原因", async () => {
    const 甲 = await 开(w, {});
    expect(await 甲.page.getByTestId("legacy-apply").isEnabled()).toBe(true);
    await 甲.完();
    const 别 = await 开(w, { 态: { 是负责人: false, 能申请: false, 不能的原因: "只有项目负责人能发起划转申请" } });
    expect(await 别.page.getByText("历史留存").isVisible()).toBe(true);
    expect(await 别.page.getByRole("button").count()).toBe(0);
    expect(await 别.page.getByText("只有项目负责人").count()).toBe(0);
    await 别.完();
    const 视 = await 开(w, { 视图: true });
    expect(await 视.page.getByTestId("legacy-apply").isDisabled()).toBe(true);
    await 视.完();
    const 挡 = await 开(w, { 态: { 能申请: false, 不能的原因: "这位客户正在交接中" } });
    expect(await 挡.page.getByTestId("legacy-apply").isDisabled()).toBe(true);
    expect(await 挡.page.getByText("这位客户正在交接中").isVisible()).toBe(true);
    await 挡.完();
  });

  it("划到订单：预填原签约日期并写一句；改成新日期交出去的是新日期；划到商机不出日期格", async () => {
    const { page, 完 } = await 开(w, {});
    await page.getByTestId("legacy-apply").click();
    await 选(page, "阶段", "商机");
    expect(await page.getByTestId("legacy-sign-date").count()).toBe(0);
    await 选(page, "阶段", "订单");
    await 选(page, "进程", "尾款结算");
    const 框 = page.getByRole("textbox", { name: "签约日期" });
    expect(await 框.inputValue()).toBe(原);
    expect(await page.getByText("原来的签约日期，重新成交的请改成新日期").isVisible()).toBe(true);
    await page.getByLabel("划转理由").fill("编造理由");
    await 框.fill("2001-07-05");
    await 提交(page);
    await page.locator(".ant-modal").waitFor({ state: "hidden" });
    expect(await 调了(page)).toEqual([["申请划转", "p1", { phase: "订单", node: "尾款结算", result: null }, "编造理由", "2001-07-05"]]);
    await 完();
  });

  it("必填拦：没有原日期时不填交不出去；原日期清掉也交不出去；服务端不收时原因留在框里", async () => {
    const { page, 完 } = await 开(w, { 态: { 原签约日期: null }, 回: { ok: false, error: "这个项目已经有一条划转申请在审核中" } });
    await page.getByTestId("legacy-apply").click();
    await 选(page, "阶段", "订单");
    await 选(page, "进程", "合同签订");
    expect(await page.getByText("原来的签约日期").count()).toBe(0);
    await page.getByLabel("划转理由").fill("编造理由");
    await 提交(page);
    expect(await page.getByTestId("legacy-apply-error").innerText()).toContain("请填签约日期");
    expect(await 调了(page)).toEqual([]);
    await page.getByRole("textbox", { name: "签约日期" }).fill(原);
    await 提交(page);
    await page.getByText("已经有一条划转申请在审核中").waitFor();
    expect((await 调了(page)).length).toBe(1);
    await 完();
    const 清 = await 开(w, {});
    await 清.page.getByTestId("legacy-apply").click();
    await 选(清.page, "阶段", "订单");
    await 选(清.page, "进程", "合同签订");
    await 清.page.getByLabel("划转理由").fill("编造理由");
    await 清.page.getByRole("textbox", { name: "签约日期" }).fill("");
    await 提交(清.page);
    expect(await 清.page.getByTestId("legacy-apply-error").innerText()).toContain("请填签约日期");
    expect(await 调了(清.page)).toEqual([]);
    await 清.完();
  });

  it("首次进订单：签约日期选填，格子旁写不填会怎样，不填也交得出去；必填的不写这句", async () => {
    const { page, 完 } = await 开(w, { 态: { 必填签约日期: false, 原签约日期: null, 不填签约话: "不填就算进确认那个月" } });
    await page.getByTestId("legacy-apply").click();
    await 选(page, "阶段", "订单");
    await 选(page, "进程", "合同签订");
    expect(await page.getByTestId("legacy-sign-date").innerText()).toMatch(/签约日期（选填）[\s\S]*不填就算进确认那个月/);
    await page.getByLabel("划转理由").fill("编造理由");
    await 提交(page);
    await page.locator(".ant-modal").waitFor({ state: "hidden" });
    expect(await 调了(page)).toEqual([["申请划转", "p1", { phase: "订单", node: "合同签订", result: null }, "编造理由", null]]);
    await 完();
    const 必 = await 开(w, {});
    await 必.page.getByTestId("legacy-apply").click();
    await 选(必.page, "阶段", "订单");
    expect(await 必.page.getByTestId("legacy-sign-date").innerText()).not.toContain("不填");
    await 必.完();
  });

  it("审核人看得到有没有填签约日期：项目页和审核页，填了写日期，没填写那一句", async () => {
    const 没填 = "没填签约日期，不填就算进确认那个月";
    const 空 = { ...待, 能审: true, 签约日期: null, 签约提示: 没填 };
    for (const 参 of [{ 态: { 是负责人: false, 能申请: false, 待审核: 空 } }, { 行们: [{ ...空, projectId: "p1", 项目名: 长名 }] }]) {
      const { page, 完 } = await 开(w, 参);
      expect(await page.getByText(没填).isVisible()).toBe(true);
      await 完();
    }
    const 填 = await 开(w, { 行们: [{ ...待, projectId: "p1", 项目名: 长名 }] });
    expect(await 填.page.getByTestId("legacy-row").innerText()).toContain(`签约日期 ${原}`);
    expect(await 填.page.getByText("没填签约日期").count()).toBe(0);
    await 填.完();
  });

  it("批准、驳回、撤回没办成（别人已处理）：说原因并刷新页面", async () => {
    const 回 = { ok: false, error: "这条申请刚被处理过了，刷新看看" };
    const 刷了 = async (page: Page) => {
      await page.locator(".ant-message").getByText(回.error).waitFor();
      await page.waitForFunction(() => (window as unknown as { __刷?: number }).__刷 === 1);
    };
    const 行们 = [{ ...待, projectId: "p1", 项目名: 长名 }];
    const 批 = await 开(w, { 行们, 回 });
    await 批.page.getByTestId("legacy-approve").click();
    await 刷了(批.page); await 批.完();
    const 撤 = await 开(w, { 态: { 能申请: false, 待审核: { ...待, 能撤回: true } }, 回 });
    await 撤.page.getByTestId("legacy-withdraw").click();
    await 刷了(撤.page); await 撤.完();
    const 驳 = await 开(w, { 行们, 回 });
    await 驳.page.getByTestId("legacy-reject").click();
    await 驳.page.getByLabel("驳回原因").fill("编造原因");
    await 驳.page.locator(".ant-modal-footer .ant-btn-primary").click();
    await 刷了(驳.page);
    expect(await 驳.page.getByLabel("驳回原因").inputValue()).toBe("编造原因"); // 申请还在的（断网）能接着再驳
    await 驳.完();
  });

  it("没人审得了：框里写后端那句话，交不出去", async () => {
    const { page, 完 } = await 开(w, { 态: { 没人可审: "现在没有在岗的直属上级" } });
    await page.getByTestId("legacy-apply").click();
    await page.getByText("现在没有在岗的直属上级").waitFor();
    expect(await page.locator(".ant-modal-footer .ant-btn-primary").isDisabled()).toBe(true);
    await 完();
  });

  it("待审：申请人看进度、能撤回，看不到批准；别人只看进度", async () => {
    const { page, 完 } = await 开(w, { 态: { 能申请: false, 待审核: { ...待, 能撤回: true } } });
    expect(await page.getByTestId("legacy-pending").innerText()).toMatch(/划转待审核[\s\S]*商机·需求确认 → 订单·尾款结算，签约日期 2001-06-10[\s\S]*直属上级审核/);
    expect(await page.getByTestId("legacy-approve").count() + await page.getByTestId("legacy-apply").count()).toBe(0);
    await page.getByTestId("legacy-withdraw").click();
    await page.waitForFunction(() => (window as unknown as { __刷?: number }).__刷 === 1);
    expect(await 调了(page)).toEqual([["撤回划转申请", "t1"]]);
    await 完();
    const 别 = await 开(w, { 态: { 是负责人: false, 能申请: false, 待审核: 待 } });
    expect(await 别.page.getByRole("button").count()).toBe(0);
    await 别.完();
  });

  it("审核人：项目页和审核页都能批准、驳回，驳回要写原因；以他人视图时灰", async () => {
    const { page, 完 } = await 开(w, { 态: { 是负责人: false, 能申请: false, 待审核: { ...待, 能审: true } } });
    await page.getByTestId("legacy-approve").click();
    await page.waitForFunction(() => (window as unknown as { __刷?: number }).__刷 === 1);
    expect(await 调了(page)).toEqual([["批准划转申请", "t1"]]);
    await 完();
    const 列 = await 开(w, { 行们: [{ ...待, projectId: "p1", 项目名: 长名 }] });
    await 列.page.getByTestId("legacy-reject").click();
    const 确 = 列.page.locator(".ant-modal-footer .ant-btn-primary");
    expect(await 确.isDisabled()).toBe(true);
    await 列.page.getByLabel("驳回原因").fill("编造原因");
    await 确.click();
    await 列.page.locator(".ant-modal").waitFor({ state: "hidden" });
    expect(await 调了(列.page)).toEqual([["驳回划转申请", "t1", "编造原因"]]);
    await 列.完();
    const 视 = await 开(w, { 视图: true, 行们: [{ ...待, projectId: "p1", 项目名: 长名 }] });
    expect(await 视.page.getByTestId("legacy-approve").isDisabled() && await 视.page.getByTestId("legacy-reject").isDisabled()).toBe(true);
    await 视.完();
  });
});
