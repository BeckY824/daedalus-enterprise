/**
 * T-0506 操作日志「加载更早的」按钮（界面）：到上限出按钮、点一次多一批且不重复、加载中禁用防连点、到底按钮消失、没有更早的不显示；手机宽也点得到。
 * 数据编造；server action 一律换假的（settings-ui-kit）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import A from '@/app/(app)/settings/AuditTab';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><A {...p}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 行 = (i: number) => ({ id: `r${i}`, at: new Date(1_700_000_000_000 - i * 1000).toISOString(), userName: "编造甲", action: "fee-field-value", entity: "Project", summary: `费用改动${i}`, detail: null });
const 一批 = (从: number, 条: number) => Array.from({ length: 条 }, (_, i) => 行(从 + i));
const 钮 = (page: Page) => page.getByRole("button", { name: /加载更早的/ });

async function 开(width: number, 更早: unknown, 脚本: string, logs = 一批(0, 3)) {
  return 开页(browser, 包, { logs, 更早 }, width, "", async (p) => { await p.addInitScript(脚本); });
}
// 假动作：第 1 次回 2 条 + 还有更早（带 300ms 延迟，测禁用）；第 2 次回 1 条（第 1 条重复）+ 到底
const 假 = `window.__act=async(n,a)=>{ if(n!=='加载更早费用日志Action') return {ok:true}; window.__n=(window.__n||0)+1;
  const mk=(i)=>({id:'r'+i,at:new Date(1700000000000-i*1000).toISOString(),userName:'编造甲',action:'fee-field-value',entity:'Project',summary:'费用改动'+i,detail:null});
  await new Promise(r=>setTimeout(r,300));
  return window.__n===1?{ok:true,行们:[mk(10),mk(11)],更早:{at:'2023-11-14T00:00:00.000Z',id:'r11'}}:{ok:true,行们:[mk(11),mk(12)],更早:null}; };`;

for (const 宽 of [1366, 375]) {
  it(`宽 ${宽}：到上限出按钮；点一次多一批不重复；加载中禁用；到底按钮消失`, async () => {
    const { page, errors } = await 开(宽, { at: "2023-11-14T22:13:20.000Z", id: "r2" }, 假);
    try {
      const b = 钮(page);
      await b.waitFor();
      await b.click();
      expect(await b.isDisabled()).toBe(true); // 加载中防连点
      await b.click({ force: true, timeout: 500 }).catch(() => {});
      await page.getByText("费用改动11", { exact: true }).waitFor();
      expect(await page.getByText("费用改动10", { exact: true }).count()).toBe(1);
      expect((await 调用们(page)).filter(([n]) => n === "加载更早费用日志Action")).toHaveLength(1);
      await page.getByText("已加载 2 条", { exact: true }).waitFor();
      expect(await 钮(page).isDisabled()).toBe(false);
      // 合并后按时间新到旧：费用改动10 在 费用改动2 之后（更旧）
      const 文 = await page.locator(宽 < 768 ? ".audit-cards" : "tbody").innerText(); // 手机宽是卡片
      expect(文.indexOf("费用改动2")).toBeLessThan(文.indexOf("费用改动10"));
      await 钮(page).click();
      await page.getByText("费用改动12", { exact: true }).waitFor();
      expect(await page.getByText("费用改动11", { exact: true }).count()).toBe(1); // 重复那条没有再出
      await 钮(page).waitFor({ state: "detached" });
      await page.getByText("已加载 1 条", { exact: true }).waitFor(); // 第二批 1 条重复 → 只新增 1 条
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("T-0881 设置页刷新后被挤出首屏的那条，点「加载更早的」加得回来", async () => {
  const { page } = await 开(1366, { at: 行(11).at, id: "r11" }, 假, 一批(9, 3));
  try {
    const 画 = (p: unknown) => page.evaluate((x) => (window as unknown as { __render: (p: unknown) => void }).__render(x), p);
    await 画({ logs: 一批(7, 3), 更早: { at: 行(9).at, id: "r9" } });
    await page.getByText("费用改动7", { exact: true }).waitFor();
    await 钮(page).click();
    await page.getByText("费用改动11", { exact: true }).waitFor({ timeout: 5000 });
    expect(await page.getByText("费用改动10", { exact: true }).count()).toBe(1);
  } finally { await page.close(); }
});

it("没有更早的：不显示按钮", async () => {
  const { page } = await 开(1366, null, 假);
  try {
    await page.getByText("费用改动0", { exact: true }).waitFor();
    expect(await 钮(page).count()).toBe(0);
  } finally { await page.close(); }
});
