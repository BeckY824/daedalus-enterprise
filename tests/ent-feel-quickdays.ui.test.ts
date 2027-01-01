/** T-1095：日期快捷选中的那颗看得出来——灰槽里浮起白底、墨色加粗；没选中的次级字、透明底。四处表单用同一个组件。 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
    import QuickDays from '@/components/QuickDays';
    function 页(){const [n,set]=useState(3);return <QuickDays 选中={(d)=>d===n} 点={set}/>}
    createRoot(document.getElementById('root')).render(<页/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("当前那颗字下短蓝线加粗、和没选中的不一样；点别的跟着走；不要灰槽；390 不横滚", async () => {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 700 } });
    await page.setContent("<!doctype html><meta charset='utf-8'><div id='root' style='padding:16px'></div>");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    const 组 = page.getByRole("group", { name: "快捷时间" });
    await 组.waitFor();
    const 量 = (名: string) => 组.getByRole("button", { name: 名 }).evaluate((e) => { const s = getComputedStyle(e); return { 底: s.backgroundColor, 线: `${s.backgroundImage} ${s.backgroundSize} ${s.backgroundPosition}`, 图: s.backgroundImage, 重: s.fontWeight, 字: s.color, 高: Math.round(e.getBoundingClientRect().height), 顶: Math.round(e.getBoundingClientRect().top) }; });
    const [a, b] = [await 量("3 天后"), await 量("明天")];
    expect(a.线).toBe("linear-gradient(rgb(10, 102, 216), rgb(10, 102, 216)) 18px 2px 50% 100%"); // 12-26：切换条改字下蓝线
    expect(a.重).toBe("600");
    expect(a.字).toBe("rgb(29, 29, 31)");
    expect([b.底, b.图]).toEqual(["rgba(0, 0, 0, 0)", "none"]);
    expect(b.重).not.toBe("600");
    expect(b.字).not.toBe(a.字);
    expect([a.高, a.顶]).toEqual([b.高, b.顶]);
    expect(await 组.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    await 组.getByRole("button", { name: "明天" }).click();
    await expect.poll(async () => (await 量("明天")).重).toBe("600");
    expect((await 量("3 天后")).图).toBe("none");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.close();
  }
}, 60_000);

it("记沟通、排计划、项目详情、建档向导都用它", () => {
  for (const p of ["customers/[id]/FollowUpForm.tsx", "../../components/customer/PlanForm.tsx", "projects/[id]/ProjectDetail.tsx", "projects/new/ProjectWizard.tsx"]) {
    expect(fs.readFileSync(path.resolve("src/app/(app)", p), "utf8"), p).toContain("<QuickDays");
  }
});
