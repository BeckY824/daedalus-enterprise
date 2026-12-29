/**
 * 手打日期不悄悄丢（T-1678）：有效的时间打完直接点别处、点保存都要收下；选不了的、认不出的要说明白；按 Esc 是不要了。
 * 日子全写死在 2000 年，和今天是哪天无关
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";
let browser: Browser, 包: string;
const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import dayjs from 'dayjs';
  import Picker from '@/components/BusinessDatePicker';import ProjectInlineField from '@/app/(app)/projects/[id]/ProjectInlineField';
  const 框={
    日:{disabledDate:(d)=>d.isBefore(dayjs('2000-03-05'),'day')},
    时:{showTime:{format:'HH:mm'},format:['YYYY-MM-DD HH:mm','MM-DD HH:mm'],disabledDate:(d)=>d.isBefore(dayjs('2000-03-05'),'day')},
  };
  function 壳({名}){const [v,set]=React.useState(null);const [存,set存]=React.useState('没点');return <App><Picker aria-label="框" {...框[名]} value={v} onChange={set}/><button onClick={()=>set存(v?v.format('YYYY-MM-DD HH:mm'):'空')}>保存</button><p id="存">{存}</p><p id="值">{v?v.format('YYYY-MM-DD HH:mm'):'空'}</p></App>}
  // 面板常开、一离开就收起、一改就写库的格子（客户详情日期格那种）；项目页就地改的那种用真组件
  function 常开(){const [v,set]=React.useState('2000-03-06');const [开,set开]=React.useState(false);const [次,set次]=React.useState(0);
    return <App>{开?<Picker aria-label="框" autoFocus open value={dayjs(v)} disabledDate={框.日.disabledDate} onChange={(d)=>{set(d?d.format('YYYY-MM-DD'):'空');set次(n=>n+1);set开(false)}} onOpenChange={(o)=>!o&&set开(false)}/>:<button onClick={()=>set开(true)}>改</button>}<input aria-label="另一格" style={{position:'absolute',left:800,top:600}}/><p id="值">{v}</p><p id="次">{次}</p></App>}
  function 就地(){const [v,set]=React.useState('2000-03-06');const [次,set次]=React.useState(0);
    return <App><ProjectInlineField 名="改" 值={v} 能改 显示={(x)=>x} 存={async(x)=>{set次(n=>n+1);set(x);return null}} 编辑器={({草稿,提交})=><Picker aria-label="框" autoFocus value={草稿?dayjs(草稿):null} disabledDate={框.日.disabledDate} onChange={(d)=>提交(d?d.format('YYYY-MM-DD'):null)}/>}/><input aria-label="另一格" style={{position:'absolute',left:800,top:600}}/><p id="值">{v}</p><p id="次">{次}</p></App>}
  window.__render=(名)=>createRoot(document.getElementById('root')).render(名==='常开'?<常开/>:名==='就地'?<就地/>:<壳 名={名}/>);`;
beforeAll(async () => { [包, browser] = await Promise.all([打包(入口), chromium.launch()]); }, 120_000);
afterAll(async () => { await browser?.close(); });
async function 打(名: "日" | "时", 字: string, 离: "Tab" | "点别处" | "点保存" | "Enter" | "Escape") {
  const { page, errors } = await 开页(browser, 包, 名, 1280);
  try {
    const 框 = page.getByLabel("框");
    await 框.click();
    await page.keyboard.type(字);
    if (离 === "点别处") await page.mouse.click(900, 700);
    else if (离 === "点保存") await page.getByRole("button", { name: "保存", exact: true }).click();
    else await page.keyboard.press(离);
    const 提示 = page.getByRole("alert");
    await page.waitForTimeout(400);
    const 出 = { 值: await page.locator("#值").innerText(), 存: await page.locator("#存").innerText(), 框: await 框.inputValue(), 话: await 提示.count() ? await 提示.innerText() : null };
    expect(errors).toEqual([]);
    return 出;
  } finally { await page.close(); }
}

describe("手打后离开日期框", () => {
  it("带钟点、有效：Tab、回车、点别处都收下，不出提示", async () => {
    for (const 离 of ["Tab", "Enter", "点别处"] as const)
      expect(await 打("时", "2000-03-09 10:00", 离), 离).toEqual({ 值: "2000-03-09 10:00", 存: "没点", 框: "2000-03-09 10:00", 话: null });
  }, 60_000);

  it("带钟点、有效：打完直接点保存，存下的就是打的那个", async () => {
    expect(await 打("时", "2000-03-09 10:00", "点保存")).toMatchObject({ 值: "2000-03-09 10:00", 存: "2000-03-09 10:00" });
  }, 60_000);

  it("选不了的日子：框里不留着没存上的字，说明是哪天不能选", async () => {
    for (const [名, 字] of [["日", "2000-03-01"], ["时", "2000-03-01 10:00"]] as const) for (const 离 of ["Tab", "Enter", "点别处"] as const)
      expect(await 打(名, 字, 离), `${名} ${离}`).toMatchObject({ 值: "空", 框: "", 话: "2000-03-01 这天不能选，没有改" });
  }, 60_000);

  it("认不出的写法、只打了日期没打钟点：说没认出并给样子", async () => {
    for (const [名, 字, 样] of [["日", "3月9日", /^没认出「3月9日」，没有改。请打成 \d{4}-\d\d-\d\d 这样$/], ["时", "2000-03-09", /^没认出「2000-03-09」，没有改。请打成 \d{4}-\d\d-\d\d \d\d:\d\d 这样$/]] as const) for (const 离 of ["Tab", "Enter", "点别处"] as const) {
      const r = await 打(名, 字, 离);
      expect(r.值, `${名} ${离}`).toBe("空");
      expect(r.话, `${名} ${离}`).toMatch(样);
    }
  }, 60_000);

  it("按 Esc：不收、不提示", async () => {
    expect(await 打("时", "2000-03-09 10:00", "Escape")).toMatchObject({ 值: "空", 话: null });
  }, 60_000);

  it("一改就写库的格子：打完点另一格，收下新值、只写一次、焦点留在后点的那格", async () => {
    for (const 名 of ["常开", "就地"] as const) {
      const r = await 改格(名, "2000-03-09");
      expect(r, 名).toEqual({ 值: "2000-03-09", 次: "1", 焦点: "另一格", 收起: true, 话: null });
    }
  }, 60_000);

  it("一改就写库的格子：打错了点另一格，不写、照常收起、说明还看得到", async () => {
    for (const 名 of ["常开", "就地"] as const) {
      const r = await 改格(名, "3月9日");
      expect(r, 名).toMatchObject({ 值: "2000-03-06", 次: "0", 焦点: "另一格", 收起: true });
      expect(r.话, 名).toContain("没认出「3月9日」");
    }
  }, 60_000);
});

async function 改格(名: "常开" | "就地", 字: string) {
  const { page, errors } = await 开页(browser, 包, 名, 1280);
  try {
    if (名 === "常开") await page.getByRole("button", { name: "改" }).click();
    else await page.locator("[data-inline-field]").click();
    await page.getByLabel("框").waitFor();
    await page.waitForTimeout(300);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(字);
    await page.getByLabel("另一格").click();
    await page.waitForTimeout(500);
    const 说明 = page.locator(".ant-message-notice, [role=alert]").filter({ hasText: "没" });
    const 出 = {
      值: await page.locator("#值").innerText(), 次: await page.locator("#次").innerText(),
      焦点: await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? ""),
      收起: await page.getByLabel("框", { exact: true }).count() === 0,
      话: await 说明.count() ? await 说明.first().innerText() : null,
    };
    expect(errors).toEqual([]);
    return 出;
  } finally { await page.close(); }
}
