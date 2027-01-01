/**
 * 回车保存和点按钮走同一条路、同一个在存标记（T-0998）：主渠道名弹窗、阻碍原因「添加」。
 * T-1001：转让框选字回车不转出；不补建、阻碍原因改名快按两下只发一次。
 * 存着时回车不再发；存成了关框 / 清框并提示；没存成框和字都留着；输入法选字时的回车不算。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
/** 保存桩：记下每次交的字，等测试放行（window.__放(ok)）才回 */
const 桩 = "const 等=x=>new Promise(r=>{(window.__存=window.__存||[]).push(x);window.__放=ok=>r(ok?{ok:true}:{ok:false,error:'已存在'})});";
const plugin: Plugin = { name: "enter-save-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});");
  stub(/^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `${桩}export const setChannelBalanceLine=async()=>({ok:true});export const saveMainChannel=等,toggleMainChannel=等,deleteMainChannel=等,listChannelFunnel=等;`);
  stub(/^\.\/unbuilt-actions$/, `${桩}export const 补建待补建=等,不补建待补建=等;`);
  stub(/^\.\.\/org-actions$/, `${桩}export const 建部门=等,改部门=等,删部门=等,设指定人=等;`);
  stub(/projects\/blocker-actions$/, `${桩}export const 新增原因Action=等,改原因名Action=等,改原因状态Action=等,删原因Action=等,合并原因Action=等,卡点登记料Action=等;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {MainChannelEdit} from '@/packs/channels/ui/MainChannels';
    import BlockerReasons from '@/app/(app)/settings/seg/BlockerReasons';
    import TransferDialog from '@/app/(app)/customers/TransferDialog';
    import UnbuiltCard from '@/app/(app)/projects/attach/UnbuiltCard';
    import DictCard from '@/app/(app)/settings/seg/DictCard';
    import DeptTree from '@/app/(app)/settings/seg/DeptSeg';
    const 等=x=>new Promise(r=>{(window.__存=window.__存||[]).push(x);window.__放=ok=>r(ok?{ok:true}:{ok:false,error:'已存在'})});
    const 部门ctx={能改:true,忙:()=>false,跑:(_键,f,成了)=>跑(f,成了),树:[{d:{id:'d1',name:'甲组',parentId:null},层:1}],只看:null};
    const 记=async(x)=>{(window.__存=window.__存||[]).push(x);return null};
    const 栏={管:[{键:'k1',客户编号:'C-1',状态:'待补建'}],我交的:[]};
    function 主(){const [开,set]=useState(true);return 开?<MainChannelEdit 编辑={{name:'',allowSub:true,selfDev:false,category:null}} onClose={()=>set(false)}/>:<div id="关了"/>}
    const 跑=async(f,成了)=>{const r=await f();if(r.ok)window.__提示=成了;return r.ok};
    const root=createRoot(document.getElementById('root'));
    const 画={主:()=><主/>,阻:()=><BlockerReasons 们={[]} 挡={null} 忙={false} 跑={跑}/>,
      改:()=><BlockerReasons 们={[{id:'r1',name:'旧名',status:'启用'}]} 挡={null} 忙={false} 跑={跑}/>,
      转:()=><TransferDialog open onClose={()=>{}} 题='转让' 人们={[{value:'u2',label:'接手甲'}]} 原因选项={['原因甲','其他']} 做={记}/>,
      补:()=><UnbuiltCard 栏={栏}/>,
      部:()=><DeptTree ctx={部门ctx} 选中='' 选={()=>{}} 人数={new Map()} 全部数={0} 未分数={0}/>,
      典:()=><DictCard title='角色' 叫法='角色' 用的说法='人在用' 新的提示='新角色' 说明='' 停用说明='' 项们={[{id:'z1',name:'旧项',active:true,用的人:0}]} 挡={null} 跑={跑} 加={等} 改={等}/>};
    window.__render=(谁)=>{const C=画[谁];root.render(<App><C/></App>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(谁: "主" | "阻" | "改" | "转" | "补" | "部" | "典") {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __render: (x: string) => void }).__render(x), 谁);
  return page;
}
const 次数 = (page: Page) => page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存?.length ?? 0);
const 放 = (page: Page, ok: boolean) => page.evaluate((x) => (window as unknown as { __放: (x: boolean) => void }).__放(x), ok);
/** 输入法上屏那下：keyCode 229、isComposing 可能已是 false；松键要补上，antd 按住不放的回车只认一次 */
async function 选字回车(框: ReturnType<Page["locator"]>) {
  await 框.dispatchEvent("keydown", { key: "Enter", keyCode: 229, isComposing: false, bubbles: true });
  await 框.dispatchEvent("keyup", { key: "Enter", bubbles: true });
}

it("主渠道名：存着时再回车、再点按钮都不重发；没存上框和字留着；存成了提示后关框", async () => {
  const page = await open("主");
  try {
    const 框 = page.getByPlaceholder("如：阿里国际站");
    await 框.fill("某渠道");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 框.press("Enter");
    await page.locator('.save-btn[data-state="存着"]').waitFor();
    await 框.press("Enter");
    await page.locator(".save-btn").click();
    expect(await 次数(page)).toBe(1);
    await 放(page, false);
    await page.getByRole("tooltip").filter({ hasText: "已存在" }).waitFor();
    expect(await 框.inputValue()).toBe("某渠道");
    await 框.press("Enter");
    await page.waitForFunction(() => (window as unknown as { __存: unknown[] }).__存.length === 2);
    await 放(page, true);
    await page.locator('.save-btn[data-state="成了"]').waitFor();
    await 框.press("Enter");
    await page.locator("#关了").waitFor({ state: "attached" });
    expect(await 次数(page)).toBe(2);
  } finally { await page.close(); }
});

it("阻碍原因添加：存着时再回车不重发；没存上字留着；存成了清框并提示", async () => {
  const page = await open("阻");
  try {
    const 框 = page.getByLabel("新阻碍原因");
    await 框.fill("交期冲突");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 框.press("Enter");
    await 框.press("Enter");
    expect(await 次数(page)).toBe(1);
    await 放(page, false);
    await page.waitForTimeout(50);
    expect(await 框.inputValue()).toBe("交期冲突");
    await 框.press("Enter");
    expect(await 次数(page)).toBe(2);
    await 放(page, true);
    await page.waitForFunction(() => (window as unknown as { __提示?: string }).__提示 === "已添加");
    await expect.poll(() => 框.inputValue()).toBe("");
  } finally { await page.close(); }
});

it("转让框：原因框里选字回车不转出，真回车才转", async () => {
  const page = await open("转");
  try {
    await page.getByLabel("转给谁").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "接手甲" }).click();
    await page.getByRole("button", { name: "其他" }).or(page.getByRole("radio", { name: "其他" })).click();
    const 框 = page.getByLabel("转让原因：其他的具体内容");
    await 框.fill("某原因");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 框.press("Enter");
    await expect.poll(() => 次数(page)).toBe(1);
  } finally { await page.close(); }
});

it("不补建：快按两下只发一次，关掉的框不再弹出来", async () => {
  const page = await open("补");
  try {
    await page.getByRole("button", { name: "不补建" }).click();
    const 框 = page.getByPlaceholder("比如：客户只是问问价，已电话回过");
    await 框.fill("重复了");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 框.press("Enter");
    await 框.press("Enter");
    expect(await 次数(page)).toBe(1);
    await 放(page, true);
    await 框.waitFor({ state: "detached" });
  } finally { await page.close(); }
});

it("阻碍原因改名：选字回车不存，快按两下只发一次", async () => {
  const page = await open("改");
  try {
    await page.getByRole("button", { name: /^改\s*名$/ }).click();
    const 框 = page.getByLabel("新名字");
    await 框.fill("新的名");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 框.press("Enter");
    await 框.press("Enter");
    expect(await 次数(page)).toBe(1);
    await 放(page, true);
    await 框.waitFor({ state: "detached" });
  } finally { await page.close(); }
});

/** 真机连按两下、第二下赶在重画之前：同一拍里连发两次完整的按下 + 松开 */
const 连按两下 = (框: ReturnType<Page["locator"]>) => 框.evaluate((el) => {
  for (let i = 0; i < 2; i++) for (const 型 of ["keydown", "keyup"]) el.dispatchEvent(new KeyboardEvent(型, { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
});

it("部门改名：选字回车不存，快按两下只发一次；没存上字留着、还能再存", async () => {
  const page = await open("部");
  try {
    await page.locator('[data-set-id="org.dept.more"]').click();
    await page.getByRole("menuitem", { name: "改名、换上级" }).click();
    const 框 = page.getByLabel("部门名字", { exact: true });
    await 框.fill("乙组");
    await 选字回车(框);
    expect(await 次数(page)).toBe(0);
    await 连按两下(框);
    expect(await 次数(page)).toBe(1);
    await 放(page, false);
    expect(await 框.inputValue()).toBe("乙组");
    await 框.press("Enter");
    await expect.poll(() => 次数(page)).toBe(2);
    await 放(page, true);
    await 框.waitFor({ state: "detached" });
  } finally { await page.close(); }
});

it("字典卡：加新的、改名快按两下都只发一次", async () => {
  const page = await open("典");
  try {
    const 新 = page.getByLabel("新角色名");
    await 新.fill("新项");
    await 选字回车(新);
    expect(await 次数(page)).toBe(0);
    await 连按两下(新);
    expect(await 次数(page)).toBe(1);
    await 放(page, true);
    await expect.poll(() => 新.inputValue()).toBe("");
    await page.getByRole("button", { name: /^改\s*名$/ }).click();
    const 改 = page.getByLabel("「旧项」的新名字");
    await 改.fill("改后");
    await 连按两下(改);
    expect(await 次数(page)).toBe(2);
    await 放(page, true);
    await 改.waitFor({ state: "detached" });
  } finally { await page.close(); }
});
