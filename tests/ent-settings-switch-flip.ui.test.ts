/**
 * T-1128（U408）：设置里的开关点下去先变再存。动作换成「卡着不回」的假的，量的是回来之前的样子；
 * 存不上（{ ok:false }）弹回并说一句；有后果框的确认后才变、取消不变
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    window.__act=(n)=>n==='通讯录概况'||n==='飞书表概况'?{ok:false,error:'不测'}:{ok:true};
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><OrgTab value={{
      部门:[],成员:x.成员||[],新建限角色待拦ids:x.待拦,能改:x.能改!==false,是老板:true,线索不设配额:null,
      功能开关:x.没给?undefined:{market_judge:!!x.判,scan_detect:x.扫!==false,repeat_sleep_assign:!!x.沉睡,pending_claim_remind:!!x.待,pool_by_line:!!x.公海线,create_roles:!!x.建限,paste_direct_write:!!x.直写,paste_confirm_first:!!x.确认,paste_autofill:x.填入!==false,paste_autoadvance:x.推进!==false,feishu_inbound:!!x.飞书},直写授权未含:!!x.授权未含,
      规则开着:{按组织看客户:false,线索分配:!!x.分配,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡住 = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __act: (n: string) => unknown; __放?: (r: unknown) => void };
  w.__act = (n) => (n.startsWith("设") ? new Promise((r) => { w.__放 = r; }) : { ok: true });
});
const 回 = (page: Page, r: unknown) => page.evaluate((x) => (window as unknown as { __放: (r: unknown) => void }).__放(x), r);

it("慢请求下点开关立刻变；存不上弹回并说一句", async () => {
  const { page, errors } = await 开页(browser, 包, { 扫: true });
  try {
    await 卡住(page);
    const 开关 = page.getByTestId("feat-switch-scan-detect");
    await 开关.click();
    expect(await 开关.isChecked(), "慢请求下点开关立刻变").toBe(false);
    await 回(page, { ok: false, error: "这回没存上" });
    await expect.poll(() => 开关.isChecked(), { message: "存不上弹回", timeout: 3000 }).toBe(true);
    await page.getByText("这回没存上").waitFor();
    await 开关.click();
    await 回(page, { ok: true });
    await expect.poll(() => 开关.isEnabled()).toBe(true);
    expect(await 开关.isChecked(), "存上了停在拨后的样子").toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("有后果框的：取消不变；确认后不等服务端就变，存不上弹回（功能开关、组织规则各一颗）", async () => {
  const { page, errors } = await 开页(browser, 包, {});
  try {
    await 卡住(page);
    for (const [id, 是] of [["feat-switch-pending-claim", "确认打开"], ["org-rule-field-perm", "确认打开"]] as const) {
      const 开关 = page.getByTestId(id), 框 = page.getByRole("dialog");
      await 开关.click();
      await 框.getByRole("button", { name: /^取\s*消$/ }).click();
      await 框.waitFor({ state: "hidden" });
      expect(await 开关.isChecked(), `${id} 取消不变`).toBe(false);
      await 开关.click();
      await 框.getByRole("button", { name: 是 }).click();
      await expect.poll(() => 开关.isChecked(), { message: `${id} 确认后立刻变`, timeout: 3000 }).toBe(true);
      await 回(page, { ok: false, error: "这回没存上" });
      await expect.poll(() => 开关.isChecked(), { message: `${id} 存不上弹回`, timeout: 3000 }).toBe(false);
      await 框.getByRole("button", { name: /^取\s*消$/ }).click();
      await 框.waitFor({ state: "hidden" });
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
