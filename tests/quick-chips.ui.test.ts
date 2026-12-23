/** 常用筛选胶囊那一行（T-0860）：真 QuickChips + 真 UserPrefProvider + 全局样式，动作是假的（内存里走真的 改胶囊） */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import QuickChips,{SaveChip} from '@/components/QuickChips';import {Space} from 'antd';
    import {UserPrefProvider} from '@/lib/user-pref-client';
    import {改胶囊,认选项,都认} from '@/lib/quick-chips';
    const 认={salesOwnerId:认选项(['u1']),level:认选项(['A','B'],true),idleDays:都认,scope:认选项(['mine','visible'])};
    let n=0;
    function 页({p}){
      const [f,设]=useState({keyword:'某词',phone:'139',scope:'visible',level:'',salesOwnerId:'',...p.筛});
      window.__筛=f;window.__设=(x)=>设((o)=>({...o,...x}));
      const 料={页:'customers',筛:f,认,默认:{scope:'visible'},套:(x)=>{(window.__套??=[]).push(x);设((o)=>({...o,...x}))}};
      return <div id='box' style={{padding:16}}><div className='list-bar'><Space wrap><button id='原'>更多筛选</button><SaveChip {...料}/></Space></div>
        <QuickChips {...料}/><div id='表'>表</div></div>;
    }
    window.__render=(p)=>{
      window.__库=p.胶囊??[];
      const 改常用=async(页,操作)=>{const r=改胶囊(页,window.__库,操作,()=>'新'+(++n));if(r.ok)window.__库=r.值;return r.ok?r:{...r,值:window.__库}};
      createRoot(document.getElementById('root')).render(<App><UserPrefProvider value={p.个人版?null:{人:'甲',视图中:!!p.视图中,值:{'chips:customers':window.__库},存:async()=>({ok:true,值:null}),改常用}}><页 p={p}/></UserPrefProvider></App>);
    };
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 窗 = <T,>(page: Page, k: string) => page.evaluate((x) => (window as unknown as Record<string, unknown>)[x], k) as Promise<T>;
const 颗 = (id: string, 名: string, 筛: Record<string, string>) => ({ id, 名, 筛 });
const 开 = (p: unknown, 宽 = 1280) => 开页(browser, 包, p, 宽);

it("没存过：整行不摆，「存为常用」占着位看不见；筛了才看得见，起名存下、自己亮着；再点取消，搜索词和手机号不动", async () => {
  const { page, errors } = await 开({});
  await page.locator("#表").waitFor();
  expect(await page.locator(".qc-row").count()).toBe(0);
  await page.evaluate(() => (window as unknown as { __设: (x: unknown) => void }).__设({ level: "~A,B" }));
  await page.getByRole("button", { name: "存为常用" }).click();
  await page.getByRole("textbox", { name: "常用筛选的名字" }).fill("重点");
  await page.locator(".ant-modal-footer .ant-btn-primary").click();
  await page.locator(".qc-chip.is-on", { hasText: "重点" }).waitFor();
  expect(await 窗(page, "__库")).toEqual([颗("新1", "重点", { level: "~A,B" })]);
  expect(await page.getByRole("button", { name: "存为常用" }).count()).toBe(0);
  await page.locator(".ant-modal-wrap").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "重点", exact: true }).click();
  await page.locator(".qc-chip:not(.is-on)").waitFor();
  expect(await 窗(page, "__筛")).toMatchObject({ level: "", scope: "visible", keyword: "某词", phone: "139" });
  expect(errors).toEqual([]);
  await page.close();
});

it("套用换掉整组；停用或看不到的跳过并说一句、不带编号；全都用不了就不动", async () => {
  const { page } = await 开({ 筛: { idleDays: "30" }, 胶囊: [颗("a", "甲组", { level: "A", salesOwnerId: "走了的人" }), 颗("b", "乙组", { salesOwnerId: "走了的人" })] });
  await page.getByRole("button", { name: "甲组", exact: true }).click();
  await page.getByText("负责人里有现在选不到或看不到的，已跳过").waitFor();
  expect(await 窗(page, "__筛")).toMatchObject({ level: "A", salesOwnerId: "", idleDays: "", keyword: "某词" });
  await page.locator(".qc-chip.is-on", { hasText: "甲组" }).waitFor();
  await page.getByRole("button", { name: "乙组", exact: true }).click();
  await page.getByText("「乙组」里的条件现在都用不了").waitFor();
  expect(await 窗<unknown[]>(page, "__套")).toHaveLength(1);
  expect(await page.locator("body").innerText()).not.toContain("走了的人");
  await page.close();
});

it("改名、删除；切换视图只能点不能改；个人版不摆", async () => {
  const 胶囊 = [颗("a", "甲组", { level: "A" }), 颗("b", "乙组", { level: "B" })];
  const { page } = await 开({ 胶囊 });
  await page.getByRole("button", { name: "「甲组」改名或删除" }).click();
  await page.getByRole("menuitem", { name: "改名" }).click();
  const 框 = page.getByRole("textbox", { name: "常用筛选的名字" });
  await 框.fill("乙组"); await 框.press("Enter");
  await page.getByText("已经有一个同名的").waitFor();
  await 框.fill("丙组"); await 框.press("Enter");
  await page.getByRole("button", { name: "丙组", exact: true }).waitFor();
  await page.locator(".ant-modal-wrap").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "「乙组」改名或删除" }).click();
  await page.getByRole("menuitem", { name: "删除" }).click();
  await page.locator(".ant-modal-confirm-btns .ant-btn-dangerous").click();
  await expect.poll(() => page.locator(".qc-chip").count()).toBe(1);
  await page.close();
  const 看 = await 开({ 胶囊, 视图中: true, 筛: { idleDays: "7" } });
  await 看.page.locator(".qc-chip").first().waitFor();
  expect(await 看.page.locator(".qc-more, .qc-save").count()).toBe(0);
  await 看.page.close();
  const 个 = await 开({ 胶囊, 个人版: true, 筛: { level: "A" } });
  await 个.page.locator("#表").waitFor();
  expect(await 个.page.locator(".qc-row").count()).toBe(0);
  await 个.page.close();
});

it("八颗长名：390 一行里横滑，1280 换行、八颗都看得全；页面不出横滚条；键盘走到是浅灰底、没有框", async () => {
  const 胶囊 = Array.from({ length: 8 }, (_, i) => 颗(`x${i}`, `十二个字的常用筛选名称${i}`, { idleDays: String(i + 1) }));
  for (const 宽 of [390, 1280]) {
    const { page } = await 开({ 胶囊, 筛: { level: "A" } }, 宽);
    await page.locator(".qc-chip").first().waitFor();
    const 量 = await page.evaluate(() => {
      const 行 = document.querySelector(".qc-row")!, r = 行.getBoundingClientRect();
      return { 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 滑: 行.scrollWidth > 行.clientWidth, 右: r.right, 高: r.height, 上: r.top, 原下: document.querySelector("#原")!.getBoundingClientRect().bottom, 颗高: 行.querySelector(".qc-chip")!.getBoundingClientRect().height, 排: new Set([...行.querySelectorAll(".qc-chip")].map((x) => x.getBoundingClientRect().top)).size,
        看全: [...行.querySelectorAll(".qc-chip")].filter((x) => { const c = x.getBoundingClientRect(); return c.right <= r.right && c.bottom <= r.bottom; }).length };
    });
    expect(量.页, String(宽)).toBe(0); expect(量.右).toBeLessThanOrEqual(宽); expect(量.上).toBeGreaterThanOrEqual(量.原下 - 4);
    if (宽 === 390) { expect(量.滑).toBe(true); expect(量.高).toBeLessThanOrEqual(48); } else { expect(量.滑).toBe(false); expect(量.看全).toBe(8); expect(量.排).toBeLessThanOrEqual(2); expect(量.高).toBeLessThanOrEqual(量.颗高 * 2 + 16); }
    if (process.env.QC_SHOT) await page.screenshot({ path: `${process.env.QC_SHOT}/T-0860-${宽}.png`, clip: { x: 0, y: 0, width: 宽, height: 200 } });
    await page.locator(".qc-save").focus(); await page.keyboard.press("Tab");
    const 样 = await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return [document.activeElement!.className, s.outlineStyle, s.boxShadow, s.backgroundColor]; });
    expect(样).toEqual(["qc-go", "none", "none", "rgb(236, 236, 238)"]);
    await page.close();
  }
});
