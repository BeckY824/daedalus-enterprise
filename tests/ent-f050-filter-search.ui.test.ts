/**
 * F-050（11-25）+ UI-1208e A1（12-08）：列表页筛选下拉（components/FilterSelect.tsx，各列表页、复盘页筛选行统一用它）。
 *
 *   选项不多于 12 个：纯点选，选择框里没有可打字的输入框（无光标），任何宽度一样
 *   选项多于 12 个：选择框同样无光标，搜索框在弹出层顶部（placeholder「搜索负责人…」，点开即聚焦），打字按包含实时过滤（不分大小写、去首尾空格），清空恢复全部
 *   键盘：弹层里打字后回车选第一项（值照旧走 onChange）、Esc 关
 *   没对上：「没有匹配的选项」
 *   页面在顶层给的 filterOption / onSearch 照用（自定比法仍在选择框里打字），不被组件自带的比法盖掉
 *   摆在外面选中后变「名：值 ×」标签（CustomFilters 外露项）照旧，标签里换值也走弹层搜索
 *   390 宽：点开打字页面不横滚
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-f050-filter-search", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App, Space, Popover, Button} from 'antd';
    import MotionTheme from '@/components/MotionTheme';
    import FilterSelect from '@/components/FilterSelect';
    import {useCustomFilters} from '@/components/CustomFilters';
    // 编造的名字：13 个负责人（多于 12 个，搜索框在弹层里）、3 个状态（不出）
    const 人们=['李想','王一','王小二','Alice Wang','赵钱孙','周五','吴六','郑七','欧阳长长长长名字的同事','孙八','钱九','冯十','陈十一'];
    function 页(){
      const [f,setF]=useState({owner:'',status:'',src:'',dup:'',dyn:'',log:'',ch:'',cs:'',zone:''});
      const [动态们,set动态们]=useState(['甲','乙','丙','丁','戊','己','庚','辛','壬','癸','子','丑','寅']);
      const [显日志,set显日志]=useState(true);
      window.__值=f; if(!window.__序) window.__序=[];
      const {外露,更多按钮}=useCustomFilters('f050-test',[
        {键:'owner',名:'负责人',宽:150,默认外露:true,有值:!!f.owner,渲染:(style)=><FilterSelect style={style} placeholder="全部负责人" allowClear aria-label="负责人" value={f.owner||undefined} onChange={(v)=>setF({...f,owner:v??''})} options={人们.map(x=>({value:'id-'+x,label:x}))}/>},
        {键:'status',名:'状态',宽:130,默认外露:true,有值:!!f.status,渲染:(style)=><FilterSelect style={style} placeholder="全部状态" allowClear aria-label="状态" value={f.status||undefined} onChange={(v)=>setF({...f,status:v??''})} options={['跟进中','已成交','已流失'].map(x=>({value:x,label:x}))}/>},
        {键:'src',名:'来源',宽:140,默认外露:false,有值:!!f.src,渲染:(style)=><FilterSelect style={style} placeholder="全部来源" allowClear aria-label="来源" value={f.src||undefined} onChange={(v)=>setF({...f,src:v??''})} options={['展会','官网','老客户介绍','广告','邮件','电话','社媒'].map(x=>({value:x,label:x}))}/>},
      ]);
      // 顶层给 filterOption / onSearch：按值的开头比（不比看得见的字），打的字记到 __搜词
      const 自定=<FilterSelect style={{width:140}} placeholder="全部类型" aria-label="自定比法" onSearch={(v)=>{window.__搜词=v;}}
        filterOption={(输入,o)=>String(o?.value??'').startsWith(输入)} options={[{value:'b1',label:'甲'},{value:'b2',label:'乙'},{value:'c1',label:'丙'}]}/>;
      return <div style={{padding:16}}>
        <div className="list-bar"><Space wrap size={[10,10]}>{外露}{更多按钮}{自定}
          <FilterSelect style={{width:140}} placeholder="全部同名" allowClear aria-label="同名" value={f.dup||undefined} onChange={(v)=>setF({...f,dup:v??''})}
            popupRender={(menu)=><><div id="同名说明">同名说明文字</div>{menu}</>}
            options={[{value:'dup-1',label:'重名'},{value:'dup-2',label:'重名'},...['一','二','三','四','五','六','七','八','九','十','十一'].map(x=>({value:'d-'+x,label:'同'+x}))]}/>
          <FilterSelect style={{width:140}} placeholder="全部动态" allowClear aria-label="动态" value={f.dyn||undefined} onChange={(v)=>setF({...f,dyn:v??''})}
            options={动态们.map(x=>({value:'y-'+x,label:x}))}/>
          <Button onClick={()=>set动态们(a=>[...a,'新增项'])}>加选项</Button>
          <Button onClick={()=>set显日志(false)}>卸载日志</Button>
          {显日志&&<FilterSelect style={{width:140}} placeholder="全部日志" allowClear aria-label="日志" value={f.log||undefined} onChange={(v)=>{window.__序.push('change:'+(v??''));setF({...f,log:v??''});}}
            onOpenChange={(v)=>{window.__序.push(v?'open':'close');}}
            options={['一','二','三','四','五','六','七','八','九','十','十一','十二','十三'].map(x=>({value:'l-'+x,label:'日'+x}))}/>}
          <FilterSelect style={{width:140}} placeholder="全部渠道" allowClear aria-label="渠道" showSearch value={f.ch||undefined} onChange={(v)=>setF({...f,ch:v??''})}
            options={['渠一','渠二','渠三','渠四','渠五','渠六','渠七','渠八','渠九','渠十','渠十一','渠十二'].map(x=>({value:'ch-'+x,label:x}))}/>
          <FilterSelect style={{width:150}} placeholder="全部客户状态" allowClear aria-label="客户状态" value={f.cs||undefined} onChange={(v)=>setF({...f,cs:v??''})}
            options={[{value:'',label:'全部客户状态'},...['潜在','意向','洽谈','成交','复购','沉睡','流失','暂缓','黑名单','异常'].map(x=>({value:'cs-'+x,label:x}))]}/>
          <FilterSelect style={{width:140}} mode="multiple" placeholder="全部标签" aria-label="标签" onChange={(v)=>{window.__多值=v;}}
            options={['标甲','标乙','标丙'].map(x=>({value:x,label:x}))}/>
          <FilterSelect style={{width:140}} placeholder="全部大区" allowClear aria-label="大区" value={f.zone||undefined} onChange={(v)=>setF({...f,zone:v??''})}
            options={[{label:'华东',options:['沪','苏','浙','皖','闽','赣','鲁'].map(x=>({value:'z-'+x,label:x}))},{label:'华北',options:['京','津','冀','晋','蒙','辽'].map(x=>({value:'z-'+x,label:x}))}]}/>
        </Space></div>
        <Popover open content={<span>常开的气泡</span>} placement="bottom"><span>气泡锚点</span></Popover>
      </div>;
    }
    createRoot(document.getElementById('root')).render(<MotionTheme><App><页/></App></MotionTheme>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; // 无头默认藏滚动条，「点滚动条」要点到真滚动条上
  browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽 = 1280, 触屏 = false): Promise<{ page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 800 }, hasTouch: 触屏, isMobile: 触屏 });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.route("http://f050.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://f050.test/customers");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.getByText("全部负责人").waitFor();
  return { page, errors };
}
/** 下拉里看得见的那几行（antd 另有一份给读屏的 role=option，不算） */
const 看得见的项 = (page: Page) => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) :is(.fp-opt, .ant-select-item-option)").allInnerTexts();
const 值 = (page: Page) => page.evaluate(() => (window as unknown as { __值: Record<string, string> }).__值);

const 弹搜 = (page: Page) => page.getByPlaceholder("搜索负责人…");

it("多于 8 个：选择框无输入光标；搜索框在弹层顶部、点开即聚焦，打字按包含过滤（不分大小写、去首尾空格），清空恢复全部", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "负责人" });
  expect(await 框.evaluate((e) => (e as HTMLInputElement).readOnly), "选择框里没有可打字的输入").toBe(true);
  expect(await page.locator(".ant-select-suffix .anticon-search").count(), "箭头不变放大镜").toBe(0);
  await 框.click();
  await expect.poll(() => 弹搜(page).evaluate((e) => e === document.activeElement)).toBe(true);
  await expect.poll(() => 看得见的项(page).then((x) => x.length)).toBe(13);
  await page.keyboard.type("王");
  await expect.poll(() => 看得见的项(page)).toEqual(["王一", "王小二"]);
  await 弹搜(page).fill("  wang ");
  await expect.poll(() => 看得见的项(page)).toEqual(["Alice Wang"]);
  await 弹搜(page).fill("");
  await expect.poll(() => 看得见的项(page).then((x) => x.length)).toBe(13);
  // 只按值（id-…）比不该对上：比的是看得见的字
  await 弹搜(page).fill("id-");
  await expect.poll(() => 看得见的项(page)).toEqual([]);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("键盘：弹层里按下箭头移高亮，回车选高亮项", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await page.keyboard.type("王");
  await expect.poll(() => 看得见的项(page)).toEqual(["王一", "王小二"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => x.owner)).toBe("id-王小二");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("没对上写「没有匹配的选项」；Esc 关掉，值不变", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "负责人" });
  await 框.click();
  await 弹搜(page).waitFor();
  await page.keyboard.type("不存在的人");
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").getByText("没有匹配的选项").waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").count()).toBe(0);
  expect((await 值(page)).owner).toBe("");
  // 再点开：上次的字清掉了，全部都在、不再写没有匹配
  await 框.click();
  await expect.poll(() => 看得见的项(page).then((x) => x.length)).toBe(13);
  expect(await page.getByText("没有匹配的选项").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("键盘：弹层里打字后回车选第一项（值照旧走 onChange），变成「负责人 · …」标签；标签里也能换值", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "负责人" });
  await 框.click();
  await 弹搜(page).waitFor();
  await page.keyboard.type("王小");
  await expect.poll(() => 看得见的项(page)).toEqual(["王小二"]);
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => x.owner)).toBe("id-王小二");
  await expect.poll(() => page.locator(".cf-chip").textContent()).toBe("负责人 · 王小二");
  // 标签照旧能点开换值，也能打字；已选项被过滤掉时选择框上的字不退成原始值
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  // 中文输入法敲的字不走 keydown，焦点没到搜索框前落在选择框上会丢：等焦点到位再敲（英文字母另有接住，见降速用例）
  await expect.poll(() => 弹搜(page).evaluate((e) => e === document.activeElement)).toBe(true);
  await page.keyboard.type("李");
  await expect.poll(() => 看得见的项(page)).toEqual(["李想"]);
  expect(await page.locator(".cf-chip").textContent()).toBe("负责人 · 王小二");
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => x.owner)).toBe("id-李想");
  await expect.poll(() => page.locator(".cf-chip").textContent()).toBe("负责人 · 李想");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("390 宽、不多于 8 个：不出输入框，照旧点选", async () => {
  const { page, errors } = await 打开(390);
  const 框 = page.getByRole("combobox", { name: "状态", exact: true });
  expect(await 框.evaluate((e) => (e as HTMLInputElement).readOnly)).toBe(true);
  await 框.click();
  await page.getByTitle("已成交", { exact: true }).last().click();
  await expect.poll(() => 值(page).then((x) => x.status)).toBe("已成交");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("1280 宽、只有 3 个选项：纯点选，选择框无输入、无搜索框", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "状态", exact: true });
  expect(await 框.evaluate((e) => (e as HTMLInputElement).readOnly)).toBe(true);
  await 框.click();
  await page.getByTitle("已成交", { exact: true }).last().click();
  await expect.poll(() => 值(page).then((x) => x.status)).toBe("已成交");
  expect(await page.locator(".fp-pop-search").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("顶层给的 filterOption / onSearch 照用，不被组件自带的比法盖掉", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "自定比法" });
  await 框.click();
  await page.keyboard.type("b");
  // 自带的比法比看得见的字（甲乙丙），对不上「b」；页面的比法按值开头，对上 b1、b2
  await expect.poll(() => 看得见的项(page)).toEqual(["甲", "乙"]);
  expect(await page.evaluate(() => (window as unknown as { __搜词?: string }).__搜词)).toBe("b");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("收在「更多筛选」里的（7 项）也是纯点选，照样能选", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("button", { name: "更多筛选" }).click();
  const 框 = page.getByRole("combobox", { name: "来源" });
  expect(await 框.evaluate((e) => (e as HTMLInputElement).readOnly)).toBe(true);
  await 框.click();
  await page.getByTitle("老客户介绍", { exact: true }).last().click();
  await expect.poll(() => 值(page).then((x) => x.src)).toBe("老客户介绍");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("390 宽：点开打字、选上长名字，页面不横滚", async () => {
  const { page, errors } = await 打开(390);
  const 框 = page.getByRole("combobox", { name: "负责人" });
  await 框.click();
  await 弹搜(page).waitFor();
  await page.keyboard.type("欧阳");
  await expect.poll(() => 看得见的项(page)).toEqual(["欧阳长长长长名字的同事"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.locator(".cf-chip").textContent()).toContain("负责人 · ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(errors).toEqual([]);
  await page.context().close();
});

// ---- 12-08 A1b：弹层改自渲染列表后的用例 ----
const 弹层 = (page: Page) => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)");
const 序 = (page: Page) => page.evaluate(() => (window as unknown as { __序: string[] }).__序);

it("弹层根节点和列表计算样式 opacity 为 1（不再整层透明）", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  const 透明度 = await page.evaluate(() => {
    const 根 = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)") as HTMLElement;
    return [getComputedStyle(根).opacity, getComputedStyle(根.querySelector(".fp-list-wrap") as HTMLElement).opacity, getComputedStyle(根.querySelector(".fp-list") as HTMLElement).opacity];
  });
  expect(透明度.slice(1)).toEqual(["1", "1"]);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)") as HTMLElement).opacity)).toBe("1");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("CPU 降速 5 倍：点开立刻打字就过滤，同页开关 15 次次次都灵", async () => {
  const { page, errors } = await 打开();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 5 });
  const 框 = page.getByRole("combobox", { name: "负责人" });
  for (let i = 0; i < 15; i++) {
    await 框.click();
    await page.keyboard.type(i % 2 ? "wang" : "alice"); // 点开立刻敲：英文字母在焦点到位前由选择框的按键接住
    await expect.poll(() => 看得见的项(page)).toEqual(["Alice Wang"]);
    await page.keyboard.press("Escape");
    await expect.poll(() => 弹层(page).count()).toBe(0);
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  expect(errors).toEqual([]);
  await page.context().close();
});

it("弹层开着时外部 options 变化，列表跟着变；上键、连按下键、改词后高亮复位", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "动态" });
  await 框.click();
  await expect.poll(() => 看得见的项(page).then((x) => x.length)).toBe(13);
  await page.getByRole("button", { name: "加选项" }).dispatchEvent("click");
  await expect.poll(() => 看得见的项(page).then((x) => x.length)).toBe(14);
  await page.keyboard.type("新");
  await expect.poll(() => 看得见的项(page)).toEqual(["新增项"]);
  const 活的 = () => page.locator(".fp-opt-active").allInnerTexts();
  await page.keyboard.press("Backspace");
  await expect.poll(() => 活的()).toEqual(["甲"]);
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  await expect.poll(() => 活的()).toEqual(["丁"]);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => 活的()).toEqual(["丙"]);
  await page.keyboard.type("新");
  await expect.poll(() => 活的()).toEqual(["新增项"]);
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => (x as Record<string, string>).dyn)).toBe("y-新增项");
  // 关了再开，打字仍过滤
  await page.getByRole("combobox", { name: "动态" }).click();
  await page.keyboard.type("乙");
  await expect.poll(() => 看得见的项(page)).toEqual(["乙"]);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("两个同名不同值的选项：上下键选中回车，值正确", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "同名" }).click();
  await 弹层(page).locator(".fp-opt-active").waitFor();
  await page.keyboard.press("ArrowDown"); // 默认第 0 项（重名 dup-1）→ 第 1 项（重名 dup-2）
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => (x as Record<string, string>).dup)).toBe("dup-2");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("先开 A 再开 B：A 收起；页面上常开的气泡不被关", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await page.keyboard.type("王");
  await expect.poll(() => 看得见的项(page)).toEqual(["王一", "王小二"]);
  expect(await page.getByText("常开的气泡").isVisible()).toBe(true);
  await page.getByRole("combobox", { name: "同名" }).click();
  await expect.poll(() => 弹层(page).count()).toBe(1);
  await expect.poll(() => 看得见的项(page).then((x) => x[0])).toBe("重名");
  await page.keyboard.type("同三");
  await expect.poll(() => 看得见的项(page)).toEqual(["同三"]);
  expect(await page.getByText("常开的气泡").isVisible()).toBe(true);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("再点选择框自己收起；点外面收起", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "负责人" });
  await 框.click();
  await 弹搜(page).waitFor();
  await 框.click();
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await 框.click();
  await 弹搜(page).waitFor();
  await page.mouse.click(5, page.viewportSize()!.height - 5); // 点空白角：弹层会盖住锚点字，机器忙时点不到
  await expect.poll(() => 弹层(page).count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("390 宽 + 触屏：点外面收起、点选项选中", async () => {
  const { page, errors } = await 打开(390, true);
  const 框 = page.getByRole("combobox", { name: "负责人" });
  await 框.tap();
  await 弹搜(page).waitFor();
  await page.touchscreen.tap(5, 700);
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await 框.tap();
  await 弹搜(page).waitFor();
  await 弹层(page).locator(".fp-opt", { hasText: "周五" }).tap();
  await expect.poll(() => 值(page).then((x) => x.owner)).toBe("id-周五");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("onOpenChange 只在真开 / 关时报，次序：开、选中变更、关；Esc 也报关", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "日志" });
  await 框.click();
  await 弹层(page).locator(".fp-opt").first().waitFor();
  await page.keyboard.type("三");
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => (x as Record<string, string>).log)).toBe("l-三");
  expect(await 序(page)).toEqual(["open", "change:l-三", "close"]);
  await 框.click();
  await 弹层(page).locator(".fp-opt").first().waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => 序(page)).toEqual(["open", "change:l-三", "close", "open", "close"]);
  expect(errors).toEqual([]);
  await page.context().close();
});

// ---- 12-08 用户追加：五种关闭 / 同时只开一个 / 第一项不被裁 / 少选项一次放下 ----
it("再点胶囊严格开关，关时箭头还原；点搜索框不收起；选中后收起；Esc 收起", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "负责人" });
  const 开着数 = () => page.locator(".ant-select-open").count();
  await 框.click();
  await 弹搜(page).waitFor();
  expect(await 开着数()).toBe(1);
  await 弹搜(page).click();
  await 弹搜(page).click();
  expect(await 弹层(page).count(), "点搜索框本身不收起").toBe(1);
  await 框.click();
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await expect.poll(开着数).toBe(0);
  await 框.click();
  await 弹搜(page).waitFor();
  await 弹层(page).locator(".fp-opt", { hasText: "吴六" }).click();
  await expect.poll(() => 值(page).then((x) => x.owner)).toBe("id-吴六");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("全站同一时间只开一个：开 A 再点 B，A 关、B 开；含不同类型（弹层 / 纯点选）互相关", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await page.getByRole("combobox", { name: "同名" }).click();
  await expect.poll(() => page.locator(".ant-select-open").count()).toBe(1);
  await expect.poll(() => page.locator(".ant-select-open").getByRole("combobox").getAttribute("aria-label")).toBe("同名");
  await page.getByRole("combobox", { name: "状态", exact: true }).click();
  await expect.poll(() => page.locator(".ant-select-open").count()).toBe(1);
  await expect.poll(() => 弹层(page).locator(".fp-opt").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("打开后第一项完整可见（顶边不低于列表顶边）；列表回到顶", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  const 差 = () => page.evaluate(() => {
    const l = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .fp-list") as HTMLElement;
    const o = l.querySelector(".fp-opt") as HTMLElement;
    return { 顶差: o.getBoundingClientRect().top - l.getBoundingClientRect().top, scrollTop: l.scrollTop };
  });
  // 弹层在入场动画 / 离场节点还没清走时量位置会偶红：等量值稳定（顶边不低于列表顶边、scrollTop 为 0）再断言
  await expect.poll(async () => { const a = await 差(); return a.scrollTop === 0 && a.顶差 >= 0; }).toBe(true);
  // 滚到底再关再开：回到顶
  await page.evaluate(() => { const l = document.querySelector(".fp-list") as HTMLElement; l.style.maxHeight = "60px"; l.scrollTop = 999; });
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await expect.poll(async () => (await 差()).scrollTop).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("不多于 12 项：无搜索框、无滚动条，全部一次放下", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "状态", exact: true }).click();
  await 弹层(page).getByText("已流失").waitFor();
  expect(await page.locator(".fp-pop-search").count()).toBe(0);
  const 滚 = await page.evaluate(() => { const h = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden) [class$=-holder]") as HTMLElement; return h.scrollHeight > h.clientHeight; });
  expect(滚).toBe(false);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "更多筛选" }).click();
  await page.getByRole("combobox", { name: "来源" }).click(); // 7 项
  await 弹层(page).getByText("社媒").waitFor();
  expect(await page.evaluate(() => { const h = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden) [class$=-holder]") as HTMLElement; return h.scrollHeight > h.clientHeight; })).toBe(false);
  expect(errors).toEqual([]);
  await page.context().close();
});

// ---- 12-08 A1c：复审必改 + 总控实点追加 ----
it("popupRender 在列表外加的内容（下拉说明）点了不收起", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "同名" }).click();
  await page.getByPlaceholder("搜索同名…").waitFor();
  await 弹层(page).locator("#同名说明").click();
  await 弹层(page).locator("#同名说明").click();
  expect(await 弹层(page).count(), "点说明不收起").toBe(1);
  expect(await page.locator(".ant-select-open").count()).toBe(1);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("点滚动条 / 分组头不收起，之后打字仍进搜索框", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  // 按坐标点之前先等弹层动画落定（连续两帧位置不变）：弹出动画中量到的坐标，点下去时弹层已挪走，会点到弹层外而收起
  await 弹层(page).locator(".fp-list").evaluate((l) => new Promise<void>((ok) => { let 前 = ""; let 稳 = 0; const 帧 = () => { const r = l.getBoundingClientRect(); const now = `${r.left},${r.top},${r.right},${r.bottom}`; 稳 = now === 前 ? 稳 + 1 : 0; 前 = now; if (稳 >= 5) ok(); else requestAnimationFrame(帧); }; requestAnimationFrame(帧); }));
  const 条 = await 弹层(page).locator(".fp-list").evaluate((l) => { const r = l.getBoundingClientRect(); return { x: r.right - 3, y: r.top + r.height / 2, 滚: l.scrollHeight > l.clientHeight }; });
  expect(条.滚, "13 项带搜索框：有滚动条").toBe(true);
  expect(await 弹层(page).locator(".fp-list").evaluate((l) => (l as HTMLElement).offsetWidth - l.clientWidth), "下拉列表的滚动条槽 8px（04-common 丙）").toBe(8);
  await page.mouse.click(条.x, 条.y);
  expect(await 弹层(page).count(), "点滚动条不收起").toBe(1);
  await expect.poll(() => 弹搜(page).evaluate((e) => e === document.activeElement), { message: "焦点还给搜索框" }).toBe(true);
  await page.keyboard.type("王");
  await expect.poll(() => 看得见的项(page)).toEqual(["王一", "王小二"]);
  // 分组头（大区有分组、13 项）
  await page.keyboard.press("Escape");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await page.getByRole("combobox", { name: "大区" }).click();
  await page.getByPlaceholder("搜索大区…").waitFor();
  await 弹层(page).locator(".fp-group").first().click({ position: { x: 4, y: 4 } });
  expect(await 弹层(page).count(), "点分组头不收起").toBe(1);
  await expect.poll(() => page.getByPlaceholder("搜索大区…").evaluate((e) => e === document.activeElement), { message: "焦点还给搜索框" }).toBe(true);
  await page.keyboard.type("京");
  await expect.poll(() => page.getByPlaceholder("搜索大区…").inputValue()).toBe("京");
  await expect.poll(() => 看得见的项(page)).toEqual(["京"]);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("搜索框按 Tab：收起，焦点到胶囊后一个控件", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await expect.poll(() => 弹搜(page).evaluate((e) => e === document.activeElement)).toBe(true);
  await page.keyboard.press("Tab");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("状态");
  expect(errors).toEqual([]);
  await page.context().close();
});

it("不多于 12 项开着按 Tab：不选值、已收起、焦点离开弹层（单选与多选）", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "状态", exact: true }).click();
  await 看得见的项(page).then((x) => expect(x).toEqual(["跟进中", "已成交", "已流失"]));
  await page.keyboard.press("Tab");
  await expect.poll(() => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").count()).toBe(0);
  expect((await 值(page)).status, "Tab 不选高亮项").toBe("");
  expect(await page.evaluate(() => !!document.activeElement?.closest(".ant-select-dropdown")), "焦点不在弹层里").toBe(false);
  // 多选同理
  await page.getByRole("combobox", { name: "标签" }).click();
  await expect.poll(() => 看得见的项(page)).toEqual(["标甲", "标乙", "标丙"]);
  await page.keyboard.press("Tab");
  await expect.poll(() => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __多值?: unknown }).__多值), "多选 Tab 不选值").toBeUndefined();
  expect(await page.locator(".ant-select-selection-item").filter({ hasText: "标" }).count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("打开状态卸载组件后再开别的下拉正常，控制台无报错", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "日志" }).click();
  await 弹层(page).locator(".fp-opt").first().waitFor();
  await page.getByRole("button", { name: "卸载日志" }).dispatchEvent("click");
  await expect.poll(() => page.getByRole("combobox", { name: "日志" }).count()).toBe(0);
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  await page.keyboard.type("王");
  await expect.poll(() => 看得见的项(page)).toEqual(["王一", "王小二"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  expect(errors).toEqual([]);
  await page.context().close();
});

it("显式 showSearch 且 12 项：无搜索框、无滚动条；列表拿焦点，上下键 + 回车能选，aria-activedescendant 指向高亮项", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "渠道" }).click();
  await 弹层(page).locator(".fp-opt").first().waitFor();
  expect(await page.locator(".fp-pop-search").count()).toBe(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("listbox");
  const 指向 = () => page.evaluate(() => {
    const a = document.activeElement as HTMLElement; const id = a.getAttribute("aria-activedescendant");
    return { 有: !!id, 文字: id ? document.getElementById(id)?.textContent : null, 高亮: document.querySelector(".fp-opt-active")?.textContent };
  });
  await expect.poll(指向).toEqual({ 有: true, 文字: "渠一", 高亮: "渠一" });
  expect(await 弹层(page).locator(".fp-list").evaluate((l) => l.scrollHeight <= l.clientHeight), "12 项一次放下无滚动条").toBe(true);
  await page.keyboard.press("ArrowDown");
  await expect.poll(指向).toEqual({ 有: true, 文字: "渠二", 高亮: "渠二" });
  await page.keyboard.press("Enter");
  await expect.poll(() => 值(page).then((x) => (x as Record<string, string>).ch)).toBe("ch-渠二");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("胶囊 input 的 aria-controls 在页面上找得到对应 listbox；分组有 aria-label；listbox 有名字", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await 弹搜(page).waitFor();
  const 结果 = await page.evaluate(() => {
    const c = document.querySelector('[role="combobox"][aria-label="负责人"]') as HTMLElement;
    const el = document.getElementById(c.getAttribute("aria-controls") ?? "__无");
    return { role: el?.getAttribute("role"), 名: el?.getAttribute("aria-label") };
  });
  expect(结果).toEqual({ role: "listbox", 名: "负责人" });
  await page.keyboard.press("Escape");
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await page.getByRole("combobox", { name: "大区" }).click();
  await page.getByPlaceholder("搜索大区…").waitFor();
  expect(await 弹层(page).locator('[role="group"]').evaluateAll((g) => g.map((x) => x.getAttribute("aria-label")))).toEqual(["华东", "华北"]);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("开 A 立刻点 B 后立即 Esc：0 个开着（不等焦点进搜索框）", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "客户状态" }).click();
  await page.getByRole("combobox", { name: "负责人" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator(".ant-select-open").count()).toBe(0);
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await page.getByRole("combobox", { name: "渠道" }).click();
  await page.getByRole("combobox", { name: "同名" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator(".ant-select-open").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("10 项固定枚举（客户状态）：无搜索框、无滚动条、第一项完整可见", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("combobox", { name: "客户状态" }).click();
  await 弹层(page).getByText("异常").waitFor();
  expect(await page.locator(".fp-pop-search").count()).toBe(0);
  expect(await 弹层(page).locator("[class$=-holder]").first().evaluate((h) => h.scrollHeight <= h.clientHeight), "一次完整显示").toBe(true);
  expect(errors).toEqual([]);
  await page.context().close();
});

it("antd 点胶囊收起后触屏式「没有后续开」不会把下次键盘开吞掉", async () => {
  const { page, errors } = await 打开();
  const 框 = page.getByRole("combobox", { name: "负责人" });
  await 框.click();
  await 弹搜(page).waitFor();
  await page.evaluate(() => document.querySelector('[role="combobox"][aria-label="负责人"]')!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await expect.poll(() => 弹层(page).count()).toBe(0);
  await page.waitForTimeout(600); // 触屏拖动：没有后续的 click / 开，过期后键盘能正常开
  await 框.focus();
  await page.keyboard.press("ArrowDown");
  await 弹搜(page).waitFor();
  expect(errors).toEqual([]);
  await page.context().close();
});
