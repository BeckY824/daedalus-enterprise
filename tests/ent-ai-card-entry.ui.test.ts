/**
 * 1213A 项目详情「AI 复盘」/「战前速览」入口弹窗（AiCardEntry.tsx）：
 *   点了才生成（打开弹窗不调动作）；生成中 / 失败（含英文内部码换统一话）/ 资料不够 / 结果 / 重新生成 / 再打开还在上次结果 六种状态；
 *   页面写「AI 生成，仅供参考」；390 宽不横滚、超长项目名一行省略号；键盘能开能关。
 * 动作用桩（本机假模型），不连真模型。数据全是编的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ai-card-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/review-card-actions$/, 补全动作桩("src/app/(app)/projects/review-card-actions.ts", "export const 项目复盘卡Action=async(...a)=>{(window.__复盘调用||=[]).push(a);return window.__复盘回(...a)};"));
  stub(/prebrief-actions$/, 补全动作桩("src/app/(app)/agent/prebrief-actions.ts", "export const generatePrebrief=async(...a)=>{(window.__速览调用||=[]).push(a);return window.__速览回(...a)};"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import AiCardEntry from '@/app/(app)/projects/[id]/AiCardEntry';
    import {清AI卡上次结果} from '@/lib/ai-card-memory';
    window.__清=清AI卡上次结果;
    const root=createRoot(document.getElementById('root'));
    window.__画=(种,名,id,用户)=>root.render(<ConfigProvider locale={zhCN}><App><div style={{padding:8}}><AiCardEntry key={用户||'u1'} 种={种} projectId={id||'p1'} 用户id={用户||'u1'} 项目名={名||'编的项目甲'} /></div></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, plugins: [plugin], define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡 = { 结论: "编的结论：这单卡在报价后", 关键节点: ["节点一", "节点二"], 卡点: [], 下次可以怎么做: ["下次先约决策人"] };
const 览 = { 一句话现状: "编的现状", 上次聊到: "编的上次沟通", 对方关注点: ["交期"], 这次建议问: ["问预算", "问时间"], 风险提醒: [] };

async function 打开(宽 = 1024, 种: "复盘" | "速览" = "复盘", 名?: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://card.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://card.test/x");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: readFileSync(path.resolve("src/app/(app)/customers/[id]/detail-1210.css"), "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, n]) => {
    const w = window as unknown as Record<string, unknown>;
    w.__复盘回 = async () => ({ ok: true, 卡: null });
    w.__速览回 = async () => ({ ok: true, 速览: null });
    (w.__画 as (a: string, b?: string) => void)(k as string, n as string | undefined);
  }, [种, 名] as const);
  return { page, errors };
}
const 设回 = (page: Page, 名: "__复盘回" | "__速览回", 值: unknown) => page.evaluate(([n, v]) => { (window as unknown as Record<string, unknown>)[n as string] = async () => v; }, [名, 值] as const);
const 调用数 = (page: Page, 名: "__复盘调用" | "__速览调用") => page.evaluate((n) => ((window as unknown as Record<string, unknown[]>)[n] ?? []).length, 名);
const 开 = (page: Page, 钮: string) => page.getByRole("button", { name: 钮, exact: true }).click();

describe("复盘卡入口", () => {
  it("点开弹窗不调动作；写清 AI 生成仅供参考；点「生成复盘」才调；结果六块、空组写「—」", async () => {
    const { page, errors } = await 打开();
    await 设回(page, "__复盘回", { ok: true, 卡 });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).waitFor();
    expect(await 调用数(page, "__复盘调用"), "打开不自动跑").toBe(0);
    expect(await page.getByText("AI 生成，仅供参考", { exact: false }).count()).toBeGreaterThan(0);
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-result").waitFor();
    expect(await 调用数(page, "__复盘调用")).toBe(1);
    const 文 = await page.getByTestId("ai-card-result").innerText();
    for (const 字 of ["编的结论：这单卡在报价后", "关键节点", "节点二", "下次先约决策人", "卡点"]) expect(文).toContain(字);
    expect(文, "卡点是空组，写「—」").toMatch(/卡点\s*\n\s*—/);
    expect(文).not.toMatch(/[A-Za-z]{3,}Error|undefined|null/);
    expect(errors).toEqual([]);
    await page.close();
  });
  it("生成中：按钮收起、显示在做什么；点「重新生成」再调一次；关了再开还留着上次结果", async () => {
    const { page } = await 打开();
    await page.evaluate(() => { (window as unknown as Record<string, unknown>).__复盘回 = () => new Promise((r) => { (window as unknown as Record<string, unknown>).__放 = r; }); });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-running").waitFor();
    expect(await page.getByRole("button", { name: "生成复盘" }).count(), "生成中不能再点").toBe(0);
    await page.evaluate((c) => (window as unknown as { __放: (x: unknown) => void }).__放({ ok: true, 卡: c }), 卡);
    await page.getByTestId("ai-card-result").waitFor();
    await 设回(page, "__复盘回", { ok: true, 卡: { ...卡, 结论: "第二次的结论" } });
    await page.getByTestId("ai-card-regen").click();
    await page.getByText("第二次的结论").waitFor();
    expect(await 调用数(page, "__复盘调用")).toBe(2);
    await page.keyboard.press("Escape");
    await page.getByTestId("ai-card-result").waitFor({ state: "hidden" });
    await 开(page, "AI 复盘");
    await page.getByText("第二次的结论").waitFor();
    await page.close();
  });
  it("失败：中文原句照给，英文内部码换统一话；重试能再跑", async () => {
    const { page } = await 打开();
    await 设回(page, "__复盘回", { ok: false, error: "AI 这次没有给出可用的复盘，请稍后重试" });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-failed").getByText("AI 这次没有给出可用的复盘，请稍后重试").waitFor();
    await 设回(page, "__复盘回", { ok: false, error: "Error: LLM_TIMEOUT_60000" });
    await page.getByTestId("ai-card-retry").click();
    await page.getByTestId("ai-card-failed").getByText("AI 这次没有生成成功，请稍后重试").waitFor();
    expect(await page.getByTestId("ai-card-failed").innerText()).not.toContain("LLM_TIMEOUT");
    await 设回(page, "__复盘回", { ok: true, 卡 });
    await page.getByTestId("ai-card-retry").click();
    await page.getByTestId("ai-card-result").waitFor();
    await page.close();
  });
  it("资料不够：说原话，不给重试键", async () => {
    const { page } = await 打开();
    await 设回(page, "__复盘回", { ok: false, error: "这个项目还没有节点变更、沟通或卡点记录，没有可复盘的内容" });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-nodata").getByText("没有可复盘的内容", { exact: false }).waitFor();
    expect(await page.getByTestId("ai-card-retry").count()).toBe(0);
    await page.close();
  });
  it("「在忙」「资料不够」关掉弹窗再开：清回「还没生成」，能再点生成重试", async () => {
    for (const [话, 测试号] of [["这个项目的复盘正在生成中，请稍候", "ai-card-busy-only"], ["这个项目还没有节点变更、沟通或卡点记录，没有可复盘的内容", "ai-card-nodata"]] as const) {
      const { page } = await 打开();
      await 设回(page, "__复盘回", { ok: false, error: 话 });
      await 开(page, "AI 复盘");
      await page.getByRole("button", { name: "生成复盘" }).click();
      await page.getByTestId(测试号).waitFor();
      expect(await 调用数(page, "__复盘调用")).toBe(1);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await 开(page, "AI 复盘");
      expect(await page.getByTestId(测试号).count()).toBe(0);
      await 设回(page, "__复盘回", { ok: true, 卡 });
      await page.getByRole("button", { name: "生成复盘" }).click();
      await page.getByTestId("ai-card-result").waitFor();
      expect(await 调用数(page, "__复盘调用")).toBe(2);
      await page.close();
    }
  });
  it("键盘：Tab 到按钮 Enter 打开，Esc 关闭", async () => {
    const { page } = await 打开();
    await page.getByRole("button", { name: "AI 复盘", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.close();
  });
});

describe("1213A 审后修：换人不串、退出清掉、重新生成失败保留上一份、无障碍", () => {
  it("同一标签页换人：u1 生成的结果，u2 打开同一项目看不到（键带用户 id）", async () => {
    const { page } = await 打开();
    await 设回(page, "__复盘回", { ok: true, 卡 });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-result").waitFor();
    await page.keyboard.press("Escape");
    await page.evaluate(() => (window as unknown as { __画: (a: string, b: string, c: string, d: string) => void }).__画("复盘", "编的项目甲", "p1", "u2"));
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).waitFor();
    expect(await page.getByTestId("ai-card-result").count()).toBe(0);
    await page.close();
  });
  it("退出登录清掉上次结果；退出前发出、退出后才回来的在途结果不许写入", async () => {
    const { page } = await 打开();
    await page.evaluate(() => { (window as unknown as Record<string, unknown>).__复盘回 = () => new Promise((r) => { (window as unknown as Record<string, unknown>).__放 = r; }); });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-running").waitFor();
    await page.evaluate(() => (window as unknown as { __清: () => void }).__清());
    await page.evaluate((c) => (window as unknown as { __放: (x: unknown) => void }).__放({ ok: true, 卡: c }), 卡);
    await page.keyboard.press("Escape");
    // 同一个人换回来重挂（模拟退出后再登录）：在途结果没有写进记忆，看到的是「还没生成」
    await page.evaluate(() => (window as unknown as { __画: (a: string, b: string, c: string, d: string) => void }).__画("复盘", "编的项目甲", "p1", "u1"));
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).waitFor();
    await page.close();
  });
  it("重新生成失败：保留上一份，上面加失败话（不带模型名）；「正在生成中」不当失败、不带重试键", async () => {
    const { page } = await 打开();
    await 设回(page, "__复盘回", { ok: true, 卡 });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-result").waitFor();
    await 设回(page, "__复盘回", { ok: false, error: "deepseek-chat 调用失败，请稍后" });
    await page.getByTestId("ai-card-regen").click();
    await page.getByTestId("ai-card-regen-failed").waitFor();
    const 文 = await page.getByTestId("ai-card-result").innerText();
    expect(文).toContain("编的结论：这单卡在报价后");
    expect(文).toContain("AI 这次没有生成成功，请稍后重试");
    expect(文.toLowerCase()).not.toContain("deepseek");
    await 设回(page, "__复盘回", { ok: false, error: "这个项目的复盘正在生成中，请稍候" });
    await page.getByTestId("ai-card-regen").click();
    await page.getByTestId("ai-card-busy").waitFor();
    expect(await page.getByTestId("ai-card-regen").count(), "正在生成中不带重试键").toBe(0);
    expect(await page.getByTestId("ai-card-regen-failed").count(), "正在生成中不当失败").toBe(0);
    expect(await page.getByTestId("ai-card-result").innerText()).toContain("编的结论：这单卡在报价后");
    await page.close();
  });
  it("没有上一份时「正在生成中」也不当失败、不带重试键", async () => {
    const { page } = await 打开(1024, "速览");
    await 设回(page, "__速览回", { ok: false, error: "战前速览正在生成中，请稍候" });
    await 开(page, "战前速览");
    await page.getByRole("button", { name: "生成速览" }).click();
    await page.getByTestId("ai-card-busy-only").waitFor();
    expect(await page.getByTestId("ai-card-failed").count()).toBe(0);
    expect(await page.getByTestId("ai-card-retry").count()).toBe(0);
    await page.close();
  });
  it("无障碍：结果区在 aria-live 里；点「生成」后焦点不丢（落在弹窗里）；结果滚动区能键盘聚焦", async () => {
    const { page } = await 打开();
    await 设回(page, "__复盘回", { ok: true, 卡 });
    await 开(page, "AI 复盘");
    expect(await page.getByTestId("ai-card-live").getAttribute("aria-live")).toBe("polite");
    await page.getByRole("button", { name: "生成复盘" }).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("ai-card-result").waitFor();
    const 焦点在弹窗里 = await page.evaluate(() => !!document.activeElement && document.activeElement !== document.body && !!document.activeElement.closest("[role=dialog]"));
    expect(焦点在弹窗里).toBe(true);
    expect(await page.getByTestId("ai-card-result").getAttribute("tabindex")).toBe("0");
    await page.getByTestId("ai-card-result").focus();
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.testid)).toBe("ai-card-result");
    await page.close();
  });
});

describe("战前速览入口", () => {
  it("只带项目号调动作（不带客户号）；结果五块；空组「—」", async () => {
    const { page } = await 打开(1024, "速览");
    await 设回(page, "__速览回", { ok: true, 速览: 览 });
    await 开(page, "战前速览");
    await page.getByRole("button", { name: "生成速览" }).click();
    await page.getByTestId("ai-card-result").waitFor();
    const 参 = await page.evaluate(() => JSON.stringify((window as unknown as Record<string, unknown[][]>).__速览调用[0][0]));
    expect(JSON.parse(参)).toEqual({ projectId: "p1" });
    const 文 = await page.getByTestId("ai-card-result").innerText();
    for (const 字 of ["一句话现状", "编的现状", "上次聊到", "对方关注点", "这次建议问", "问预算", "风险提醒"]) expect(文).toContain(字);
    expect(文).toMatch(/风险提醒\s*\n\s*—/);
    await page.close();
  });
  it("资料不够 / 失败各一句", async () => {
    const { page } = await 打开(1024, "速览");
    await 设回(page, "__速览回", { ok: false, error: "还没有沟通记录和项目，暂时没有可速览的内容" });
    await 开(page, "战前速览");
    await page.getByRole("button", { name: "生成速览" }).click();
    await page.getByTestId("ai-card-nodata").waitFor();
    await page.close();
  });
});

describe("手机 390 / 窄宽度", () => {
  it("超长项目名 + 超长结果：不横滚，弹窗不超出视口，项目名一行省略号", async () => {
    const 长 = "超长项目名字".repeat(12) + "X".repeat(60);
    const { page } = await 打开(390, "复盘", 长);
    await 设回(page, "__复盘回", { ok: true, 卡: { ...卡, 结论: "很长的结论".repeat(30) + "Y".repeat(80), 关键节点: ["节点".repeat(60) + "Z".repeat(80)] } });
    await 开(page, "AI 复盘");
    await page.getByRole("button", { name: "生成复盘" }).click();
    await page.getByTestId("ai-card-result").waitFor();
    const 量 = await page.evaluate(() => {
      const m = document.querySelector("[role=dialog]")!.getBoundingClientRect();
      const n = document.querySelector(".aicard-name-t") as HTMLElement;
      return { 页横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth, 弹窗左: m.left, 弹窗右: m.right, 视口: window.innerWidth, 名溢出: n.scrollWidth > n.clientWidth, 名省略: getComputedStyle(n).textOverflow, 名换行: getComputedStyle(n).whiteSpace, 体横滚: (document.querySelector(".aicard-body") as HTMLElement).scrollWidth - (document.querySelector(".aicard-body") as HTMLElement).clientWidth };
    });
    expect(量.页横滚).toBeLessThanOrEqual(0);
    expect(量.弹窗左).toBeGreaterThanOrEqual(0);
    expect(量.弹窗右).toBeLessThanOrEqual(量.视口);
    expect(量.体横滚).toBeLessThanOrEqual(0);
    expect(量.名省略).toBe("ellipsis");
    expect(量.名换行).toBe("nowrap");
    expect(量.名溢出).toBe(true);
    await page.close();
  });
});
