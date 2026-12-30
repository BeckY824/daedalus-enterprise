/**
 * T-0812 灰按钮说明第二批：设置、话术库、首页发送键和查重、项目交接、弹框底栏。
 * 真浏览器点真组件，数据编造；说明外壳自己的行为（悬停、触屏、弹层里收键）见 ent-disabled-why。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Modal,Input} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import * as C from '@/components/SchemeC';import Roles from '@/packs/coach/ui/script-library/ScriptRolesCard';import Dict from '@/app/(app)/settings/seg/DictCard';
    import {ManualAssign} from '@/app/(app)/projects/handover/HandoverManual';import {SendKey} from '@/app/(app)/dashboard/ComposerParts';import DedupeKey from '@/app/(app)/dashboard/DedupeKey';
    function 底栏(){const [字,set字]=useState('');return <Modal open title='改接手人' okText='改' cancelText='取消' onOk={()=>{window.__改=1}} okButtonProps={{disabled:!字}} footer={C.说明脚?.(!字&&'先选新接手人')}><Input aria-label='接手人' value={字} onChange={(e)=>set字(e.target.value)}/></Modal>}
    const 景={
      话术:()=><Roles 可选={[{键:'a',名:'角色甲'},{键:'b',名:'角色乙'}]} 当前={['a']}/>,
      字典:()=><Dict title='行业' 叫法='行业' 用的说法='位在用' 新的提示='新行业' 说明='' 停用说明='停用？' 项们={[{id:'r1',name:'机械',active:true,用的人:0}]} 挡={null} 跑={async()=>true} 加={async()=>({ok:true})} 改={async()=>({ok:true})}/>,
      指定:()=><ManualAssign 人='u1' 候选={[{id:'u2',name:'小张',话:'暂停'}]} 单条等确认={0} 忙={false} 做={async()=>({ok:true})}/>,
      发送:()=><div className='cli-frame' style={{padding:60}}><SendKey 在跑={false} onStop={()=>{}} canSend={false} on发={()=>{window.__发=1}} 灰因='先写要问的，才能发'/></div>,
      查重:()=><div style={{padding:'400px 60px 0'}}><DedupeKey 宽/></div>,
      底栏:()=><底栏/>,
    };
    window.__render=(n)=>{const S=景[n];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><S/></App></ConfigProvider>)};
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 浮层 = (page: Page, 话: string) => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").filter({ hasText: 话 });
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** 按钮灰着；键盘 Tab 能到外壳、点一下也弹 */
async function 灰着说(page: Page, 钮: Locator, 话: string) {
  expect(await 钮.isDisabled()).toBe(true);
  const 壳 = 钮.locator("xpath=..");
  expect(await 壳.getAttribute("tabindex")).toBe("0");
  await 壳.click();
  await 浮层(page, 话).first().waitFor();
  await page.mouse.move(2, 2); // 浮层在按钮上方，会挡住上面那一格：移开、收了再往下点
  await 浮层(page, 话).first().waitFor({ state: "hidden" });
}
const 屏 = [390, 1024, 1280, 1366];

it("设置类「保存」：没改动说没改动，勾光了说至少选一个；改好了能点、不占 Tab", async () => {
  const { page, errors } = await 开页(browser, 包, "话术");
  try {
    const 钮 = page.getByTestId("script-roles-save");
    await 灰着说(page, 钮, "还没改动，改了才能保存");
    const 甲 = page.getByRole("checkbox", { name: "角色甲" }), 乙 = page.getByRole("checkbox", { name: "角色乙" });
    await 甲.click();
    await expect.poll(() => 甲.isChecked()).toBe(false);
    await 灰着说(page, 钮, "至少选一个角色");
    await 乙.click();
    await expect.poll(() => 乙.isChecked()).toBe(true);
    expect(await 钮.isEnabled()).toBe(true);
    expect(await 钮.locator("xpath=..").getAttribute("tabindex")).toBeNull();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each(屏)("%i 字典卡「加上」：说先写名字；输入框和按钮同一行、按钮贴右、不缩不横滚", async (宽) => {
  const { page, errors } = await 开页(browser, 包, "字典", 宽);
  try {
    await 灰着说(page, page.getByRole("button", { name: /^加\s*上$/ }), "先写新行业名");
    const 量 = await page.locator(".set-dict-add").evaluate((el) => {
      const 行 = el.getBoundingClientRect(), 入 = el.querySelector("input")!.getBoundingClientRect(), 钮 = el.querySelector("button")!, k = 钮.getBoundingClientRect();
      return { 同行: Math.abs(入.top + 入.height / 2 - k.top - k.height / 2) < 1, 右差: Math.abs(行.right - k.right), 溢: 钮.scrollWidth > 钮.clientWidth, 圆角: getComputedStyle(钮).borderRadius };
    });
    expect(量.同行).toBe(true);
    expect(量.右差).toBeLessThan(1);
    expect(量.溢).toBe(false);
    expect(量.圆角).toBe("10px");
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("人工指定：没选人、没写原因各说各的", async () => {
  const { page } = await 开页(browser, 包, "指定");
  try {
    const 钮 = page.getByRole("button", { name: "人工指定并全部交给" });
    await 灰着说(page, 钮, "先选接手人");
    await page.getByRole("combobox").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "小张" }).click();
    await 灰着说(page, 钮, "先写原因");
    await page.getByPlaceholder("原因（必填）").fill("都暂停了");
    expect(await 钮.isEnabled()).toBe(true);
  } finally { await page.close(); }
});

it("首页发送键、查重框的「查」：灰着点一下说要先写什么，发送不出去", async () => {
  const 甲 = await 开页(browser, 包, "发送", 390);
  try {
    await 灰着说(甲.page, 甲.page.getByRole("button", { name: "发送" }), "先写要问的，才能发");
    expect(await 甲.page.evaluate(() => (window as unknown as { __发?: number }).__发)).toBeUndefined();
    expect(甲.errors).toEqual([]);
  } finally { await 甲.page.close(); }
  const 乙 = await 开页(browser, 包, "查重", 390);
  try {
    await 乙.page.getByRole("button", { name: /查重/ }).click();
    const 钮 = 乙.page.getByRole("button", { name: /^查$/ });
    await 钮.waitFor();
    await 灰着说(乙.page, 钮, "先填号码");
    expect(await 不横滚(乙.page)).toBe(true);
  } finally { await 乙.page.close(); }
});

it.each(屏)("%i 弹框底栏：确认键灰着说原因，两颗同一行、间距 8、确认键贴右；填好了照常确认", async (宽) => {
  const { page, errors } = await 开页(browser, 包, "底栏", 宽);
  try {
    const 改 = page.locator(".ant-modal-footer .ant-btn-primary");
    await 改.waitFor();
    await page.waitForTimeout(400); // 弹框放大的动画走完再量
    const 量 = () => page.locator(".ant-modal-footer").evaluate((el) => {
      const [消, 定] = [...el.querySelectorAll(".ant-btn")].map((b) => b.getBoundingClientRect());
      return { 缝: Math.round(定.left - 消.right), 齐: Math.abs(定.top - 消.top) < 1, 右差: Math.abs(el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight) - 定.right) < 1 };
    });
    expect(await 量()).toEqual({ 缝: 8, 齐: true, 右差: true });
    await 灰着说(page, 改, "先选新接手人");
    await page.getByRole("textbox", { name: "接手人" }).fill("甲");
    expect(await 量()).toEqual({ 缝: 8, 齐: true, 右差: true });
    await 改.click();
    expect(await page.evaluate(() => (window as unknown as { __改?: number }).__改)).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
