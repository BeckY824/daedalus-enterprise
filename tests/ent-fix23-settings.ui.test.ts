/**
 * 1214A-fix23 · T-0322：① 关「隐藏潜客培育」不弹确认（开着才有后果，开它仍先弹）；② 设置左栏搜别名：场景包页搜「轻量 / 协同 / 强管控 / 开关全览 / 一键 / 套用」、授权页搜「试验田」。
 * 数据全是编的，不用日期。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";
import { 栏别名 } from "@/lib/enterprise/settings-registry";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/seg/StageRule';import {默认组织规则} from '@/lib/project-core/org-rules';
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><C 规则={{...默认组织规则.阶段,隐藏潜客培育:x.开}} 挡={null} 忙={false} 跑={async(f)=>{await f();return true}} 存={async()=>true}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 调的 = async (page: Page, 名: string) => (await 调用们(page)).filter(([n]) => n === 名).map(([, a]) => a[0]);

it("T-0322①：隐藏潜客培育开着时关掉：不弹后果框、直接存 { 阶段: { 隐藏潜客培育: false } }", async () => {
  const { page, errors } = await 开页(browser, 包, { 开: true });
  try {
    await page.getByRole("switch", { name: "隐藏潜客培育" }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some(([n]) => n === "改组织规则"));
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(await 调的(page, "改组织规则")).toEqual([{ 阶段: { 隐藏潜客培育: false } }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0322①：隐藏潜客培育关着时打开：仍先弹后果框，没点确认前不存", async () => {
  const { page, errors } = await 开页(browser, 包, { 开: false });
  try {
    await page.getByRole("switch", { name: "隐藏潜客培育" }).click();
    await page.getByRole("dialog").first().waitFor();
    expect(await 调的(page, "改组织规则")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0322②：栏别名覆盖场景包 / 授权页要搜的词", () => {
  for (const 词 of ["轻量", "协同", "强管控", "开关全览", "一键", "套用"]) expect(栏别名.scene).toContain(词);
  expect(栏别名.license).toContain("试验田");
});
