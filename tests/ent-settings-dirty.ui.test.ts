/**
 * PR9 原型 st.dirty：12-07 起设置不再是浮层（没有关闭前确认）。改了天数就浮出「改了 N 项，还没保存」保存条，「放弃」改回原值。
 * 认 role 和文字，不认 antd 类名
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import R from '@/app/(app)/settings/RecycleTab';import {默认三态规则} from '@/lib/project-core/org-rules';
    import {没存数,脏键们} from '@/lib/settings-dirty';
    const value={三态:{...默认三态规则,开:false},挡:null,占位词:[]};
    window.__没存=()=>[没存数(),脏键们()];
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><R value={value}/></App>);
    // 设置页把它拆两段各挂一份（沟通质量 = 词、公海与回收 = 回收），词那段可能后挂、也可能先卸
    function 两段(){const [词,set词]=React.useState(false);return <><button onClick={()=>set词(!词)}>切词段</button>{词&&<R value={value} 部分="词"/>}<R value={value} 部分="回收"/></>}
    window.__两段=()=>createRoot(document.getElementById('root')).render(<App><两段/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("「放弃」把天数改回原值，保存条收起", async () => {
  const { page } = await 开页(browser, 包, null);
  try {
    const 格 = page.getByRole("spinbutton", { name: "内贸客户进入沉睡待定的天数" });
    const 原 = await 格.inputValue();
    await 格.fill("45");
    await 格.blur();
    await page.getByRole("button", { name: /^放\s?弃$/ }).click();
    expect(await 格.inputValue()).toBe(原);
    expect(await page.getByText("还没保存").count()).toBe(0);
  } finally { await page.close(); }
});

it("天数改了没存：「沟通质量」那份后挂上、再卸掉，没存的登记都还在；放弃后清掉", async () => {
  const { page } = await 开页(browser, 包, null);
  try {
    await page.evaluate(() => { document.getElementById("root")!.replaceWith(Object.assign(document.createElement("div"), { id: "root" })); (window as unknown as { __两段: () => void }).__两段(); });
    const 没存 = () => page.evaluate(() => (window as unknown as { __没存: () => [number, string[]] }).__没存());
    const 格 = page.getByRole("spinbutton", { name: "内贸客户进入沉睡待定的天数" });
    await 格.fill("45");
    await 格.blur();
    await expect.poll(没存).toEqual([1, ["recycle-days"]]);
    await page.getByRole("button", { name: "切词段" }).click();
    await page.getByText("不算有效沟通的词").waitFor();
    expect(await 没存()).toEqual([1, ["recycle-days"]]);
    await page.getByRole("button", { name: "切词段" }).click();
    await page.getByText("不算有效沟通的词").waitFor({ state: "detached" });
    expect(await 没存()).toEqual([1, ["recycle-days"]]);
    await page.getByRole("button", { name: /^放\s?弃$/ }).click();
    await expect.poll(没存).toEqual([0, []]);
  } finally { await page.close(); }
});
