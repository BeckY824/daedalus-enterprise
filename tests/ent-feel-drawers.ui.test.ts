// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：跟进计划抽屉换公用 SideDrawer，宽 400。
/**
 * T-1095：右侧抽屉（通知、跟进计划）一个样——圆角 16（--r-pop）、离窗口边 8px、遮罩极轻；手机上占满宽的跟进计划抽屉不套。客户 AI 12-25 改版起是居中弹窗，不在这里。
 * 用真 antd Drawer + 真样式表量；三个组件挂没挂上类名另用源码断言。
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Drawer} from 'antd';
    window.__画=(cls,w)=>createRoot(document.getElementById('root')).render(
      <Drawer open placement="right" rootClassName={cls} size={w} title="抽屉">内容</Drawer>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 量(cls: string, width: number, w: number | string) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
  try {
    await page.setContent("<!doctype html><meta charset='utf-8'><div id='root'></div>");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(([c, s]) => (window as unknown as { __画: (c: string, w: unknown) => void }).__画(c as string, s), [cls, w] as const);
    const 壳 = page.locator(".ant-drawer-content-wrapper");
    await 壳.waitFor();
    await page.waitForFunction(() => { const r = document.querySelector(".ant-drawer-content-wrapper")!.getBoundingClientRect(); return Math.round(r.right) <= window.innerWidth; });
    const 框 = (await 壳.boundingBox())!;
    return {
      遮罩: await page.locator(".ant-drawer-mask").evaluate((e) => getComputedStyle(e).backgroundColor),
      圆角: await 壳.evaluate((e) => getComputedStyle(e).borderTopLeftRadius),
      上: Math.round(框.y), 右: Math.round(width - 框.x - 框.width), 下: Math.round(800 - 框.y - 框.height), 宽: Math.round(框.width),
    };
  } finally { await page.close(); }
}

it("1366：两个抽屉圆角 16、离边 8、遮罩 12% 黑", async () => {
  for (const [cls, w] of [["side-drawer kit-drawer notice-drawer", 400], ["side-drawer kit-drawer plans-drawer", 400]] as const) {
    expect(await 量(cls, 1366, w), cls).toEqual({ 遮罩: "rgba(0, 0, 0, 0.12)", 圆角: "16px", 上: 8, 右: 8, 下: 8, 宽: w });
  }
}, 90_000);

it("390：两个抽屉都走公用抽屉壳，手机全屏贴边无圆角", async () => {
  for (const cls of ["side-drawer kit-drawer plans-drawer", "side-drawer kit-drawer notice-drawer"]) {
    expect(await 量(cls, 390, "100%"), cls).toMatchObject({ 圆角: "0px", 上: 0, 右: 0, 下: 0, 宽: 390 });
  }
}, 60_000);

it("两个抽屉挂了 side-drawer；客户 AI 改居中弹窗", () => {
  const 读 = (p: string) => fs.readFileSync(path.resolve("src", p), "utf8");
  // 消息抽屉用公用件 SideDrawer，side-drawer 由壳挂上
  expect(读("components/NoticeBell.tsx")).toContain("<SideDrawer");
  expect(读("components/NoticeBell.tsx")).toContain('rootClassName="notice-drawer"');
  expect(读("app/(app)/follow-ups/plans/PlansDrawer.tsx")).toContain('rootClassName="plans-drawer"');
  expect(读("components/kit/SideDrawer.tsx")).toContain('["side-drawer kit-drawer", rootClassName]');
  expect(读("app/(app)/customers/[id]/RecordView.tsx")).toContain('className="crec-modal ai-modal" width={640}');
  // 12-25 改版（乙第 3 条）：客户 AI 不再是右侧抽屉，改居中弹窗（640，手机整屏）
  expect(读("app/(app)/customers/[id]/RecordView.tsx")).not.toContain("side-drawer ai-drawer");
});
