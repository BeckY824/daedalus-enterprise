import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* 2026-10-29 P13：企业版联系人第二轮的三处界面——
   1. 级别：10-31 起（F-客户-01）去星标只显示字母徽标，读屏念「客户级别 A 重点」
   2. 联系人表单号码撞了：框顶黄条列出撞到的那位（看得到的可点进客户页、客户页上新建能「关联到本客户」），没有「仍然保存」（11-20 号码全公司唯一）；改了表单黄条收起
   3. 客户页联系人卡的挂靠一段：挂来的摆主客户 + 说明、能解除；自家的摆「也挂在」、看不到的客户不给链接
   4. 10-31：企业版联系人「职务」下拉 19 项、也能手填；字典外的老职务原样显示；非企业版照旧「与客户关系」 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "contact-v2-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){}});");
  stub(/^next\/link$/, "export default function L({href,children,...p}){return <a href={href} {...p}>{children}</a>}");
  // 联系人页上挑客户（没给 customerId 时才摆）：一颗键，点了挑 k5
  stub(/(^|\/)CustomerSearchSelect$/, "export default function S({value,onChange}){return <button type='button' data-testid='pick-k5' onClick={()=>onChange&&onChange('k5')}>{value||'挑客户'}</button>}");
  stub(/^\.\/pick$/, "export const 搜客户=async()=>[{id:'k9',name:'别的客户',附注:null}];");
  stub(/^\.\/actions$/, `
    export const saveUnassignedContact=async()=>({ok:true});
    // dt.contact：号码失焦先查（默认没撞；__先查撞 给了就撞那几位）
    export const 联系人号码先查=async(们,除了,客户)=>{(window.__先查=window.__先查||[]).push([们,除了,客户]);return {ok:true,撞了:window.__先查撞||[],...(window.__先查回收站?{回收站:window.__先查回收站}:{})};};
    export const saveContact=async(x)=>{(window.__存=window.__存||[]).push(x);
      if(x.照存) return {ok:true};
      return {ok:false,error:'撞了',撞了:[
        {contactId:'p1',name:'张三',customerId:'k1',customerName:'甲公司'.repeat(8),同事:'销售',kind:'phone',value:'13900000001'},
        {contactId:null,name:null,customerId:null,customerName:null,同事:'销售B',kind:'email',value:'a@x.com'}]};};
  `);
  stub(/^\.\/number-actions$/, "export const 从回收站捞回=async(类型,值)=>{window.__捞={类型,值};return {ok:true,提示:'已捞回',已不在:false,查:{}}};export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/^\.\/contact-link-actions$/, `
    const 记=(名)=>async(...a)=>{(window.__挂=window.__挂||[]).push([名,...a]);return {ok:true}};
    export const 挂到客户=记('挂'),改挂靠说明=记('说明'),解除挂靠=记('解除'),换主客户=记('换'),设为主号=记('主号');
  `);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ContactForm from '@/app/(app)/customers/[id]/ContactForm';
    import ContactLinks from '@/app/(app)/customers/[id]/ContactLinks';
    import { 我Provider } from '@/lib/me-client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    const 壳=(x)=><ConfigProvider locale={zhCN}><App><我Provider value={{id:'u1',name:'测试甲'}}><BusinessProvider value={DEFAULT_BUSINESS}>{x}</BusinessProvider></我Provider></App></ConfigProvider>;
    const 种类=[{名:'手机',kind:'phone',active:true},{名:'邮箱',kind:'email',active:true}];
    const 人={id:'c1',name:'王五',position:null,phone:null,email:null,wechat:null,isPrimary:false,remark:null,updatedAt:'2026-01-01T00:00:00.000Z'};
    window.__表单=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{window.__存好=1}} customerId='k0' record={null} 号码种类={种类}/>));
    window.__不能挂=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} customerId='k0' record={null} 号码种类={种类} 能挂到本客户={false}/>));
    // 10-31：企业版「职务」下拉（字典 contactTitle 的 19 项），也能手填；库里已有的字典外职务原样显示
    const 职务=['董事长','总经理','CEO','董事长秘书','总经理助理','分管副总','部门总监','业务负责人','项目经理','项目设计负责人','采购','财务','法务','技术','国企高管','店长','店员','运营主管','场馆经理'];
    window.__职务=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} customerId='k0' record={null} 号码种类={种类} 职务选项={职务}/>));
    window.__职务老=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} customerId='k0' record={{...人,position:'字典外的老职务'}} 号码种类={种类} 职务选项={职务}/>));
    // 审核 11-18 新建入口 P2-6：号码在回收站里的客户上——拦下，框顶上摆「从回收站捞回」
    window.__回收站=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{window.__存好=1}} customerId='k0' record={null} 号码种类={种类}
      存法={async(x)=>{(window.__存=window.__存||[]).push(x);return {ok:false,error:'这个号码在回收站里的客户上，本次没保存，可以从回收站捞回',回收站:{类型:'phone',值:'13900000009'}}}}/>));
    // 联系人页「添加联系人」：不给 customerId，客户在表单里挑
    window.__联系人页=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} record={null} 号码种类={种类}/>));
    window.__同名=(改)=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} customerId='k0' record={改||null} 号码种类={种类} 同名们={[人]} 改那位={(c)=>{window.__改=c;window.__同名(c)}}
      存法={async(x)=>{(window.__存=window.__存||[]).push(x);return {ok:true,id:'n1'}}}/>));
    window.__非企业=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} customerId='k0' record={null}/>));
    window.__挂靠=()=>root.render(壳(<div style={{width:300}}>
      <div data-t='挂来的'><ContactLinks customerId='k0' 只读={false} c={{...人,挂靠:{linkId:'L1',note:'采购对接',主客户Id:'k1',主客户名:'主客户甲',主客户看得到:true,能改:false}}}/></div>
      <div data-t='自家的'><ContactLinks customerId='k0' 只读={false} c={{...人,id:'c2',另挂:[{id:'k2',name:'看得到的',看得到:true},{id:'k3',name:'看不到的',看得到:false}]}}/></div>
      <div data-t='只读'><ContactLinks customerId='k0' 只读 c={{...人,id:'c3',另挂:[{id:'k2',name:'看得到的',看得到:true}]}}/></div>
    </div>));
    // D3 · M4-c：客户详情里组头右端一颗「⋯」，挂到别的客户 / 换主客户 / 改说明 / 解除挂靠都收进去，不再一排蓝字
    const 头=(名)=>(更多)=><div className='h'>{名}{更多}</div>;
    window.__挂靠头=()=>root.render(壳(<div style={{width:300}}>
      <div data-t='挂来的'><ContactLinks customerId='k0' 只读={false} 头={头('王五')} c={{...人,挂靠:{linkId:'L1',note:'采购对接',主客户Id:'k1',主客户名:'主客户甲',主客户看得到:true,能改:true}}}><div>号码行</div></ContactLinks></div>
      <div data-t='自家的'><ContactLinks customerId='k0' 只读={false} 头={头('王五二')} c={{...人,id:'c2'}}><div>号码行二</div></ContactLinks></div>
      <div data-t='只读'><ContactLinks customerId='k0' 只读 头={头('王五三')} c={{...人,id:'c3'}}><div>号码行三</div></ContactLinks></div>
      <div data-t='能合成'><ContactLinks customerId='k0' 只读={false} 头={头('王五四')} 合成={()=>{window.__合成=(window.__合成||0)+1}} c={{...人,id:'c4'}}><div>号码行四</div></ContactLinks></div>
    </div>));
    // 12-02：有权但合成不了的照样摆「和另一位合成」、置灰写原因（挂靠过来的、客户只有一位联系人）
    window.__合成灰=()=>root.render(壳(<div>
      <div data-t='挂来的'><ContactLinks customerId='k0' 只读={false} 头={头('王五')} 合成灰='关联过来的联系人请到他所属的客户里合成' c={{...人,挂靠:{linkId:'L1',note:null,主客户Id:'k1',主客户名:'主客户甲',主客户看得到:true,能改:false}}}><div>号码行</div></ContactLinks></div>
      <div data-t='只一位'><ContactLinks customerId='k0' 只读={false} 头={头('王五二')} 合成灰='这位客户只有一位自己的联系人，没有可合成的' c={{...人,id:'c2'}}><div>号码行二</div></ContactLinks></div>
    </div>));
    window.__新建=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{window.__存好=1}} customerId='k0' record={null} 号码种类={种类}
      存法={async(x)=>{(window.__存=window.__存||[]).push(x);return {ok:true}}}/>));
    // 12-15 第三批 B 主号：两个以上手机号时「⋯」里不是主号的每个号一项「设为主号：号码」（号码照页面给的打码样子，按号码行 id 设）
    const 两机=[{id:'m1',kind:'phone',value:'138****6001',默认:true},{id:'m2',kind:'phone',value:'138****6002'},{id:'m3',kind:'email',value:'qa@example.com'}];
    window.__主号=()=>root.render(壳(<div>
      <div data-t='两机'><ContactLinks customerId='k0' 只读={false} 头={头('王五')} c={{...人,id:'c5',号码们:两机}}><div>号码行</div></ContactLinks></div>
      <div data-t='一机'><ContactLinks customerId='k0' 只读={false} 头={头('王五二')} c={{...人,id:'c6',号码们:[两机[0],两机[2]]}}><div>号码行二</div></ContactLinks></div>
      <div data-t='挂来的'><ContactLinks customerId='k0' 只读={false} 头={头('王五三')} c={{...人,id:'c7',号码们:两机,挂靠:{linkId:'L1',note:null,主客户Id:'k1',主客户名:'主客户甲',主客户看得到:true,能改:true}}}><div>号码行三</div></ContactLinks></div>
      <div data-t='只读'><ContactLinks customerId='k0' 只读 头={头('王五四')} c={{...人,id:'c8',号码们:两机}}><div>号码行四</div></ContactLinks></div>
    </div>));
    window.__编无名=()=>root.render(壳(<ContactForm open onClose={()=>{}} onSaved={()=>{}} customerId='k0' record={{...人,name:''}} 号码种类={种类}/>));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(画: "__表单" | "__不能挂" | "__挂靠" | "__挂靠头" | "__合成灰" | "__主号" | "__新建" | "__编无名" | "__职务" | "__职务老" | "__非企业" | "__回收站" | "__联系人页" | "__同名", width = 1024) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://cv2.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://cv2.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/merge.css") }); await page.addScriptTag({ content: bundle });
  await page.evaluate(f => (window as unknown as Record<string, () => void>)[f](), 画);
  return page;
}

it("号码撞了：黄条列出撞到的人（可点、可关联到本客户）、看不到的只说负责人；没有仍然保存 / 仍然新建；改表单黄条收起", async () => {
  const page = await open("__表单");
  try {
    await page.getByLabel("姓名").fill("李四");
    // 号码那一行：类型默认手机，填号
    await page.getByPlaceholder(/号码/).first().fill("13900000001");
    await page.getByRole("button", { name: /^保\s?存$/ }).click();
    const 条 = page.locator(".ant-alert-warning");
    await 条.waitFor();
    expect(await 条.innerText()).toContain("这些号码已经记在别的联系人或客户身上，本次没保存");
    expect(await 条.getByRole("link", { name: /张三/ }).getAttribute("href")).toBe("/customers/k1");
    expect(await 条.innerText()).toContain("销售B名下的一位联系人（不在你的范围，可与他核实）");
    // 超长客户名不把弹框撑宽
    const [条宽, 框宽] = await page.evaluate(() => [document.querySelector(".ant-alert-warning")!.scrollWidth, document.querySelector(".ant-modal")!.clientWidth]);
    expect(条宽).toBeLessThanOrEqual(框宽);
    await 条.getByRole("button", { name: /关联到本/ }).click();
    await page.waitForFunction(() => (window as unknown as { __存好?: number }).__存好 === 1);
    expect(await page.evaluate(() => (window as unknown as { __挂: unknown[] }).__挂)).toEqual([["挂", "p1", "k0"]]);
  } finally { await page.close(); }

  const p2 = await open("__表单");
  try {
    await p2.getByLabel("姓名").fill("李四");
    await p2.getByPlaceholder(/号码/).first().fill("13900000001");
    await p2.getByRole("button", { name: /^保\s?存$/ }).click();
    await p2.locator(".ant-alert-warning").waitFor();
    // 号码全公司唯一（11-20）：没有「仍然新建 / 仍然保存」，黄条说清不能重复登记
    expect(await p2.getByRole("button", { name: /仍然/ }).count()).toBe(0);
    expect(await p2.locator(".ant-alert-warning").innerText()).toContain("号码全公司唯一，不能重复登记");
    const 存 = await p2.evaluate(() => (window as unknown as { __存: { 照存?: boolean }[] }).__存.map(x => !!x.照存));
    expect(存).toEqual([false]);
  } finally { await p2.close(); }

  const p3 = await open("__表单");
  try {
    await p3.getByLabel("姓名").fill("李四");
    await p3.getByPlaceholder(/号码/).first().fill("13900000001");
    await p3.getByRole("button", { name: /^保\s?存$/ }).click();
    await p3.locator(".ant-alert-warning").waitFor();
    await p3.getByPlaceholder(/号码/).first().fill("13900000002");
    await p3.locator(".ant-alert-warning").waitFor({ state: "detached" });
  } finally { await p3.close(); }
});

it("dt.contact：号码一失焦就查，撞了不等点保存就摆黄条（关联到本客户，没有仍然新建）；没撞不摆", async () => {
  const page = await open("__表单");
  try {
    await page.getByLabel("姓名").fill("李四");
    // 没撞：失焦查了一遍，不摆黄条
    await page.getByPlaceholder(/号码/).first().fill("13900000009");
    await page.getByLabel("姓名").click();
    await page.waitForFunction(() => ((window as unknown as { __先查?: unknown[] }).__先查 ?? []).length === 1);
    expect(await page.locator(".ant-alert-warning").count()).toBe(0);
    const 查的 = await page.evaluate(() => (window as unknown as { __先查: [{ kind: string; value: string }[], unknown][] }).__先查[0]);
    expect(查的[0]).toEqual([{ kind: "phone", value: "13900000009" }]);
    expect(查的[1]).toBeNull();
    // 撞了：失焦就摆，标题说先核对（还没保存）
    await page.evaluate(() => { (window as unknown as { __先查撞: unknown[] }).__先查撞 = [{ contactId: "p1", name: "张三", customerId: "k1", customerName: "甲公司", 同事: "销售", kind: "phone", value: "13900000001" }]; });
    await page.getByPlaceholder(/号码/).first().fill("13900000001");
    await page.getByLabel("姓名").click();
    const 条 = page.locator(".ant-alert-warning");
    await 条.waitFor();
    expect(await 条.innerText()).toContain("这个号码已经记在别的联系人或客户身上，先核对一下");
    expect(await page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存 ?? [])).toEqual([]);
    await 条.getByRole("button", { name: /关联到本/ }).waitFor();
    expect(await 条.getByRole("button", { name: /仍然/ }).count()).toBe(0);
  } finally { await page.close(); }
});

it("联系人页挑客户（3703 实操 #384）：失焦先查带上挑的客户；撞到这位客户自己没填姓名的联系人，说「本客户已有联系人」、链接写「未填姓名的联系人」", async () => {
  const page = await open("__联系人页");
  try {
    await page.getByTestId("pick-k5").click();
    await expect.poll(() => page.getByTestId("pick-k5").innerText()).toBe("k5");
    await page.evaluate(() => { Reflect.set(window, "__先查撞", [{ contactId: "p7", name: "", customerId: "k5", customerName: "本家", 同事: "销售", kind: "phone", value: "13900000001" }]); });
    await page.getByLabel("姓名").fill("李四");
    await page.getByPlaceholder(/号码/).first().fill("13900000001");
    await page.getByLabel("姓名").click();
    const 条 = page.locator(".ant-alert-warning");
    await 条.waitFor();
    const 查的 = await page.evaluate(() => (window as unknown as { __先查: unknown[][] }).__先查.at(-1));
    expect(查的?.[2]).toBe("k5");
    expect(await 条.getByRole("link").innerText()).toBe("未填姓名的联系人（本家）");
    expect(await page.getByTestId("contact-dup-advice").innerText()).toBe("本客户已有联系人（没填姓名）用了这个号码，号码全公司唯一，请改号码");
    // 联系人页没有「关联到本客户」这条路
    expect(await 条.getByRole("button", { name: /关联到本/ }).count()).toBe(0);
  } finally { await page.close(); }
});

it("D-52：非负责人撞号不摆「关联到本客户」，话里也不提关联；负责人（默认）看得到", async () => {
  const 撞 = [{ contactId: "p1", name: "张三", customerId: "k1", customerName: "甲公司", 同事: "销售", kind: "phone", value: "13900000001" }];
  const 负责人 = await open("__表单");
  try {
    await 负责人.evaluate((x) => { Reflect.set(window, "__先查撞", x); }, 撞);
    await 负责人.getByLabel("姓名").fill("李四");
    await 负责人.getByPlaceholder(/号码/).first().fill("13900000001");
    await 负责人.getByLabel("姓名").click();
    const 条 = 负责人.locator(".ant-alert-warning");
    await 条.waitFor();
    expect(await 条.getByRole("button", { name: /关联到本/ }).count()).toBe(1);
    expect(await 负责人.getByTestId("contact-dup-advice").innerText()).toContain("关联到本客户");
  } finally { await 负责人.close(); }
  const 非负责人 = await open("__不能挂");
  try {
    await 非负责人.evaluate((x) => { Reflect.set(window, "__先查撞", x); }, 撞);
    await 非负责人.getByLabel("姓名").fill("李四");
    await 非负责人.getByPlaceholder(/号码/).first().fill("13900000001");
    await 非负责人.getByLabel("姓名").click();
    const 条 = 非负责人.locator(".ant-alert-warning");
    await 条.waitFor();
    expect(await 条.getByRole("button", { name: /关联到本/ }).count()).toBe(0);
    expect(await 非负责人.getByTestId("contact-dup-advice").innerText()).toBe("号码全公司唯一，不能重复登记：核对后改号码");
  } finally { await 非负责人.close(); }
});

it("撞号那一句按真给得出的动作说（11-20 3703 实操）：看不到的 / 客户本身只叫改号码；本客户自己的联系人说清是哪位；看得到的别家才提挂", async () => {
  const 情形: [string, unknown[], RegExp | string, boolean][] = [
    ["看不到的", [{ contactId: null, name: null, customerId: null, customerName: null, 同事: "销售B", kind: "phone", value: "13900000001" }], "号码全公司唯一，不能重复登记：核对后改号码", false],
    ["客户本身", [{ contactId: null, name: null, customerId: "k1", customerName: "甲公司", 同事: "销售", kind: "phone", value: "13900000001", 客户本身: true }], "号码全公司唯一，不能重复登记：核对后改号码", false],
    ["本客户自己的", [{ contactId: "p2", name: "总机甲", customerId: "k0", customerName: "本家", 同事: "销售", kind: "phone", value: "13900000001" }], "本客户已有联系人「总机甲」用了这个号码，号码全公司唯一，请改号码", false],
    ["看得到的别家", [{ contactId: "p1", name: "张三", customerId: "k1", customerName: "甲公司", 同事: "销售", kind: "phone", value: "13900000001" }], "号码全公司唯一，不能重复登记：核对后改号码，或把那位关联到本客户", true],
  ];
  for (const [名, 撞, 话, 有挂] of 情形) {
    const page = await open("__表单");
    try {
      await page.evaluate((x) => { Reflect.set(window, "__先查撞", x); }, 撞);
      await page.getByLabel("姓名").fill("李四");
      await page.getByPlaceholder(/号码/).first().fill("13900000001");
      await page.getByLabel("姓名").click();
      const 条 = page.locator(".ant-alert-warning");
      await 条.waitFor();
      expect(await page.getByTestId("contact-dup-advice").innerText(), 名).toBe(话);
      expect(await 条.getByRole("button", { name: /关联到本/ }).count(), `${名} 挂键`).toBe(有挂 ? 1 : 0);
    } finally { await page.close(); }
  }
});

it("号码在回收站里（11-20 3703 实操）：失焦就摆「从回收站捞回」，不等点保存（同建档向导）；改号码收起", async () => {
  const page = await open("__表单");
  try {
    await page.evaluate(() => { Reflect.set(window, "__先查回收站", { 类型: "手机号", 值: "13900000009" }); });
    await page.getByLabel("姓名").fill("李四");
    await page.getByPlaceholder(/号码/).first().fill("13900000009");
    await page.getByLabel("姓名").click();
    const 条 = page.getByTestId("contact-trash-hit");
    await 条.waitFor();
    // 不说「捞回就能存」：号码全公司唯一，捞回后号码记在那位客户身上（复审 #384）
    expect(await 条.innerText()).toContain("这个号码在回收站里的客户上。号码全公司唯一：改号码，或从回收站捞回那位客户");
    expect(await 条.innerText()).not.toContain("本次没保存");
    await 条.getByTestId("rescue-from-trash").waitFor();
    // 还没点保存
    expect(await page.evaluate(() => Reflect.get(window, "__存") ?? [])).toEqual([]);
    await page.getByPlaceholder(/号码/).first().fill("13900000010");
    await 条.waitFor({ state: "detached" });
  } finally { await page.close(); }
});

it("撞号黄条和回收站黄条只摆一条（复审 #384）：失焦回收站后点保存撞了 → 只剩撞号；失焦撞了后点保存回收站 → 只剩回收站", async () => {
  const 撞 = [{ contactId: "p1", name: "张三", customerId: "k1", customerName: "甲公司", 同事: "销售", kind: "phone", value: "13900000001" }];
  const page = await open("__表单");
  try {
    await page.evaluate(() => { Reflect.set(window, "__先查回收站", { 类型: "手机号", 值: "13900000001" }); });
    await page.getByLabel("姓名").fill("李四");
    await page.getByPlaceholder(/号码/).first().fill("13900000001");
    await page.getByLabel("姓名").click();
    await page.getByTestId("contact-trash-hit").waitFor();
    await page.getByRole("button", { name: /^保\s?存$/ }).click();
    await page.getByTestId("contact-dup-advice").waitFor();
    expect(await page.getByTestId("contact-trash-hit").count()).toBe(0);
    expect(await page.locator(".ant-alert-warning").count()).toBe(1);
  } finally { await page.close(); }

  const p2 = await open("__回收站");
  try {
    await p2.evaluate((x) => { Reflect.set(window, "__先查撞", x); }, 撞);
    await p2.getByLabel("姓名").fill("李四");
    await p2.getByPlaceholder(/号码/).first().fill("13900000001");
    await p2.getByLabel("姓名").click();
    await p2.getByTestId("contact-dup-advice").waitFor();
    await p2.getByRole("button", { name: /^保\s?存$/ }).click();
    const 条 = p2.getByTestId("contact-trash-hit");
    await 条.waitFor();
    expect(await p2.getByTestId("contact-dup-advice").count()).toBe(0);
    expect(await p2.locator(".ant-alert-warning").count()).toBe(1);
    expect(await 条.innerText()).toContain("这个号码在回收站里的客户上，本次没保存。号码全公司唯一：改号码，或从回收站捞回那位客户");
  } finally { await p2.close(); }
});

it("挂靠一段：挂来的摆主客户和说明、能解除不能换；自家的摆也挂在、看不到的不给链接；只读不给按钮", async () => {
  const page = await open("__挂靠");
  try {
    const 挂来 = page.locator("[data-t='挂来的']");
    await 挂来.getByText("主客户甲").waitFor();
    expect(await 挂来.getByRole("link", { name: "主客户甲" }).getAttribute("href")).toBe("/customers/k1");
    expect(await 挂来.innerText()).toContain("采购对接");
    expect(await 挂来.getByRole("button", { name: "改到这位名下" }).count()).toBe(0);
    await 挂来.getByRole("button", { name: "解除关联" }).click();
    await 挂来.getByRole("button", { name: /^解\s?除$/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __挂?: unknown[] }).__挂 ?? []).length === 1);
    expect(await page.evaluate(() => (window as unknown as { __挂: unknown[] }).__挂)).toEqual([["解除", "L1"]]);

    const 自家 = page.locator("[data-t='自家的']");
    expect(await 自家.getByRole("link", { name: "看得到的" }).count()).toBe(1);
    expect(await 自家.getByRole("link", { name: "看不到的" }).count()).toBe(0);
    expect(await 自家.getByText("看不到的").getAttribute("title")).toContain("不在你的范围");
    expect(await 自家.getByRole("button", { name: "关联到别的客户" }).count()).toBe(1);
    expect(await 自家.getByRole("button", { name: "换主客户" }).count()).toBe(1);

    const 只读 = page.locator("[data-t='只读']");
    expect(await 只读.innerText()).toContain("也关联在");
    expect(await 只读.getByRole("button").count()).toBe(0);

    // 挂到别的客户：挑一位、填说明
    await 自家.getByRole("button", { name: "关联到别的客户" }).click();
    await 自家.getByRole("combobox").click();
    await page.locator(".ant-select-item-option", { hasText: "别的客户" }).click();
    await 自家.getByLabel("在那位客户那边的职务").fill("顾问");
    await 自家.getByRole("button", { name: /^关\s?联$/ }).click();
    await page.waitForFunction(() => (window as unknown as { __挂: unknown[] }).__挂.length === 2);
    expect(await page.evaluate(() => (window as unknown as { __挂: unknown[] }).__挂[1])).toEqual(["挂", "c2", "k9", "顾问"]);
  } finally { await page.close(); }
});

it("企业版「职务」：下拉给字典 19 项（打字筛）、选得上；也能手填字典外的；老职务原样显示；非企业版照旧", async () => {
  const page = await open("__职务");
  try {
    const 格 = page.getByRole("combobox", { name: "职务" });
    await 格.click();
    const 项 = page.locator(".ant-select-item-option");
    await 项.first().waitFor();
    expect(await 项.first().innerText()).toBe("董事长");
    // 下拉是虚拟列表，只渲染看得见的几行：打字筛到最后一项，证明 19 项都在
    await 格.fill("场馆");
    await page.locator(".ant-select-item-option", { hasText: "场馆经理" }).click();
    expect(await 格.inputValue()).toBe("场馆经理");
    // 手填字典外的叫法，提交时原样带上
    await 格.fill("外聘顾问");
    await page.keyboard.press("Escape");
    await page.getByLabel("姓名").fill("李四");
    await page.getByRole("button", { name: /^保\s?存$/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __存?: unknown[] }).__存 ?? []).length > 0);
    expect(await page.evaluate(() => (window as unknown as { __存: { position?: string }[] }).__存[0].position)).toBe("外聘顾问");
  } finally { await page.close(); }

  const p2 = await open("__职务老");
  try {
    expect(await p2.getByRole("combobox", { name: "职务" }).inputValue()).toBe("字典外的老职务");
  } finally { await p2.close(); }

  const p3 = await open("__非企业");
  try {
    await p3.getByLabel("姓名").waitFor();
    expect(await p3.getByText("职务", { exact: true }).count()).toBe(0);
    expect(await p3.getByText(/^与.+关系$/).count()).toBe(1);
  } finally { await p3.close(); }
});

it("号码在回收站里的客户上（审核 11-18 新建入口 P2-6）：没保存，框顶上说清并摆「从回收站捞回」；捞回带这个号；改表单提示收起；1024 / 1280 / 1366", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await open("__回收站", w);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.getByLabel("姓名").fill("李四");
      await page.getByPlaceholder(/号码/).first().fill("13900000009");
      await page.getByRole("button", { name: /^保\s?存$/ }).click();
      const 条 = page.getByTestId("contact-trash-hit");
      await 条.waitFor();
      expect(await 条.innerText()).toContain("这个号码在回收站里的客户上，本次没保存");
      expect(await page.evaluate(() => Reflect.get(window, "__存好") ?? null)).toBeNull();
      await 条.getByTestId("rescue-from-trash").click();
      await page.locator(".csq").getByRole("button", { name: /捞\s*回/ }).click();
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "__捞") ?? null)).toEqual({ 类型: "phone", 值: "13900000009" });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByLabel("姓名").fill("李四五");
      await expect.poll(() => 条.count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("D3 · M4-c 组头「⋯」：挂到别的客户 / 换主客户收进菜单，不摆蓝字；没挑客户点「关联」标红说原因；挂来的改到这位名下 / 解除挂靠原地确认；只读不给「⋯」", async () => {
  const page = await open("__挂靠头");
  try {
    const 自家 = page.locator("[data-t='自家的']");
    expect(await 自家.innerText()).toContain("号码行二");
    expect(await 自家.getByRole("button", { name: "关联到别的客户" }).count()).toBe(0);
    await 自家.getByRole("button", { name: "联系人 王五 的更多操作" }).click();
    const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
    expect((await 菜单.getByRole("menuitem").allInnerTexts()).map(t => t.trim())).toEqual(["关联到别的客户", "换主客户"]);
    await 菜单.getByRole("menuitem", { name: "关联到别的客户" }).click();
    // 就地表单：带标签、格子 32 高；「关联」一直能点，没挑点了标红
    expect(await 自家.getByText("关联到哪位客户").count()).toBe(1);
    expect(Math.round((await 自家.locator(".rec-contact-pick .ant-select").boundingBox())!.height)).toBe(32);
    await 自家.getByRole("button", { name: /^关\s?联$/ }).click();
    expect(await 自家.getByRole("alert").innerText()).toBe("先挑一位客户");
    expect(await 自家.locator(".ant-select-status-error").count()).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __挂?: unknown[] }).__挂 ?? [])).toEqual([]);
    await 自家.getByRole("combobox").click();
    await page.locator(".ant-select-item-option", { hasText: "别的客户" }).click();
    expect(await 自家.getByRole("alert").count()).toBe(0);
    await 自家.getByLabel("在那位客户那边的职务").fill("顾问");
    await 自家.getByRole("button", { name: /^关\s?联$/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __挂?: unknown[] }).__挂 ?? []).length === 1);
    expect(await page.evaluate(() => (window as unknown as { __挂: unknown[] }).__挂[0])).toEqual(["挂", "c2", "k9", "顾问"]);

    const 挂来 = page.locator("[data-t='挂来的']");
    await 挂来.getByRole("button", { name: "联系人 王五 的更多操作" }).click();
    const 菜单2 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
    expect((await 菜单2.getByRole("menuitem").allInnerTexts()).map(t => t.trim())).toEqual(["改说明", "改到这位名下", "解除关联"]);
    await 菜单2.getByRole("menuitem", { name: "解除关联" }).click();
    await 挂来.getByRole("group").getByRole("button", { name: /^解\s?除$/ }).click();
    await page.waitForFunction(() => (window as unknown as { __挂: unknown[] }).__挂.length === 2);
    expect(await page.evaluate(() => (window as unknown as { __挂: unknown[] }).__挂[1])).toEqual(["解除", "L1"]);

    const 只读 = page.locator("[data-t='只读']");
    expect(await 只读.getByRole("button").count()).toBe(0);
  } finally { await page.close(); }
});

it("D3 · M4-d 新建联系人：标题「新建联系人」、提交键「保存」一直能点；「姓名、联系方式至少填一项」在表上头；两格都空点保存两格一起红、不交；编辑没名字的标题不带「· —」", async () => {
  const page = await open("__新建");
  try {
    const 框 = page.getByRole("dialog");
    expect(await 框.locator(".ant-modal-title").innerText()).toBe("新建联系人");
    const 规矩 = 框.locator(".cf-rule");
    expect(await 规矩.innerText()).toBe("姓名、联系方式至少填一项");
    const 表 = await 框.locator("form").boundingBox();
    expect((await 规矩.boundingBox())!.y).toBeLessThan(表!.y + 40);
    const 存 = 框.getByRole("button", { name: /^保\s?存$/ });
    expect(await 存.isDisabled()).toBe(false);
    await 存.click();
    await 框.locator(".cf-two-err").waitFor();
    expect(await 框.locator(".cf-two-err").innerText()).toBe("联系人姓名和联系方式至少填一项");
    expect(await 框.locator(".ant-form-item-has-error").filter({ has: page.getByLabel("姓名") }).count()).toBe(1);
    expect(await 框.locator(".ant-input-status-error, .ant-input-affix-wrapper-status-error").count()).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存 ?? [])).toEqual([]);
    const 姓名格 = await 框.getByLabel("姓名").elementHandle();
    await page.waitForFunction((el) => document.activeElement === el, 姓名格, { timeout: 3000 });
    // 填了姓名红就退
    await 框.getByLabel("姓名").fill("李四");
    expect(await 框.locator(".cf-two-err").count()).toBe(0);
  } finally { await page.close(); }
  const p2 = await open("__编无名");
  try {
    expect(await p2.getByRole("dialog").locator(".ant-modal-title").innerText()).toBe("编辑联系人");
  } finally { await p2.close(); }
});

it("[合并客户第一批 11-25] 组头「⋯」：给了 合成 才多一项「和另一位合成」（分隔线隔开），点了交给客户页开框；没给的照旧只有两项", async () => {
  const page = await open("__挂靠头");
  try {
    const 能 = page.locator("[data-t='能合成']");
    await 能.getByRole("button", { name: "联系人 王五 的更多操作" }).click();
    const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
    expect((await 菜单.getByRole("menuitem").allInnerTexts()).map(t => t.trim())).toEqual(["关联到别的客户", "换主客户", "和另一位合成"]);
    expect(await 菜单.locator(".ant-dropdown-menu-item-divider").count()).toBe(1);
    await 菜单.getByRole("menuitem", { name: "和另一位合成" }).click();
    expect(await page.evaluate(() => (window as unknown as { __合成?: number }).__合成)).toBe(1);
    // 没打开别的就地表单
    expect(await 能.getByText("关联到哪位客户").count()).toBe(0);
  } finally { await page.close(); }
});

for (const 宽 of [1024, 390]) {
  it(`[12-02] ${宽}：「和另一位合成」合成不了照样摆、置灰写原因（挂靠过来的、只有一位）；${宽 < 768 ? "手机没有悬停，灰项下面一行小字" : "电脑悬停看原因，不另占一行"}；点了不开框`, async () => {
    for (const [t, 因, 前] of [
      ["挂来的", "关联过来的联系人请到他所属的客户里合成", ["加说明", "解除关联"]],
      ["只一位", "这位客户只有一位自己的联系人，没有可合成的", ["关联到别的客户", "换主客户"]],
    ] as const) {
      const page = await open("__合成灰", 宽);
      try {
        await page.locator(`[data-t='${t}']`).getByRole("button", { name: "联系人 王五 的更多操作" }).click();
        const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
        const 项 = 菜单.getByRole("menuitem").filter({ hasText: "和另一位合成" });
        await 项.waitFor();
        expect(await 项.getAttribute("aria-disabled")).toBe("true");
        // 悬停提示挂在菜单项本身（盖满整项），不只挂里层
        expect(await 项.getAttribute("title")).toBe(因);
        // 电脑上和同菜单其他项一样高（不套 menu-2l 的上下 2px / 行高 1.4）
        if (宽 >= 768) {
          const [高灰, 高他] = await Promise.all([项.boundingBox(), 菜单.getByRole("menuitem").first().boundingBox()]);
          expect(Math.abs(高灰!.height - 高他!.height)).toBeLessThanOrEqual(0.5);
        }
        const 注 = 项.locator(".mrg-gray-note");
        expect(await 注.evaluate((e) => getComputedStyle(e).display)).toBe(宽 < 768 ? "block" : "none");
        if (宽 < 768) expect(await 注.innerText()).toBe(因);
        const 全 = (await 菜单.getByRole("menuitem").allInnerTexts()).map((x) => x.split("\n")[0].trim());
        expect(全).toEqual([...前, "和另一位合成"]);
        // 菜单不出屏、页面不横滚
        const 框 = (await 菜单.boundingBox())!;
        expect(框.x).toBeGreaterThanOrEqual(0);
        expect(框.x + 框.width).toBeLessThanOrEqual(宽);
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
        await 项.evaluate((e) => (e as HTMLElement).click());
        expect(await page.evaluate(() => (window as unknown as { __合成?: number }).__合成 ?? 0)).toBe(0);
      } finally { await page.close(); }
    }
  });
}

for (const 宽 of [1280, 390]) {
  it(`[12-15 第三批 B] ${宽}：两个以上手机号，「⋯」里给不是主号的号「设为主号：号码」，点了按号码行 id 设、就地说「主号换好了」；一个手机、挂靠过来的不给；只读没有「⋯」`, async () => {
    const page = await open("__主号", 宽);
    try {
      await page.locator("[data-t='两机']").getByRole("button", { name: "联系人 王五 的更多操作" }).click();
      const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
      await 菜单.waitFor();
      expect((await 菜单.getByRole("menuitem").allInnerTexts()).map((t) => t.trim())).toEqual(["关联到别的客户", "换主客户", "设为主号：138****6002"]);
      const 框 = (await 菜单.boundingBox())!;
      expect(框.x).toBeGreaterThanOrEqual(0);
      expect(框.x + 框.width).toBeLessThanOrEqual(宽);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      await 菜单.getByRole("menuitem", { name: "设为主号：138****6002" }).click();
      await page.locator("[data-t='两机'] [role='status']").filter({ hasText: "主号换好了" }).waitFor();
      expect(await page.evaluate(() => (window as unknown as { __挂?: unknown[] }).__挂)).toEqual([["主号", "c5", "m2"]]);
      for (const [t, 名] of [["一机", "王五二"], ["挂来的", "王五三"]] as const) {
        await page.keyboard.press("Escape");
        await page.locator(`[data-t='${t}']`).getByRole("button", { name: "联系人 王五 的更多操作" }).click();
        const 开着 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").last();
        await 开着.waitFor();
        expect(await 开着.getByRole("menuitem").filter({ hasText: "设为主号" }).count(), 名).toBe(0);
      }
      expect(await page.locator("[data-t='只读']").getByRole("button", { name: /更多操作/ }).count()).toBe(0);
    } finally { await page.close(); }
  });
}

it("T-1101 钮序：联系人挂靠的就地框一律取消在左、主钮在右（改说明、改到这位名下）", async () => {
  const page = await open("__挂靠头");
  try {
    const 挂来 = page.locator("[data-t='挂来的']");
    for (const [项, 主] of [["改说明", "存"], ["改到这位名下", "改"]]) {
      await 挂来.getByRole("button", { name: "联系人 王五 的更多操作" }).click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").getByRole("menuitem", { name: 项 }).click();
      const 钮 = 挂来.locator(".rec-contact-form button");
      expect((await 钮.allInnerTexts()).map((t) => t.replace(/\s/g, ""))).toEqual(["取消", 主]);
      await 钮.first().click();
    }
  } finally { await page.close(); }
});

it("T-1207 同名又没号码的再建一次：先问是不是同一位；是 = 不新建、改那一位；不是 = 照建", async () => {
  for (const 答 of ["是同一位", "不是，另建一位"]) {
    const page = await open("__同名");
    try {
      const 框 = page.getByRole("dialog").first();
      await 框.locator("#name").fill("王五");
      await 框.locator("#hobby").fill("钓鱼");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await page.getByRole("button", { name: 答 }).waitFor();
      expect(await page.locator(".ant-modal-confirm").innerText()).toContain("已有一位「王五」还没号码，是同一位吗？");
      expect(await page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存 ?? null)).toBeNull();
      await page.getByRole("button", { name: 答 }).click();
      await page.waitForFunction((是) => {
        const w = window as unknown as { __存?: unknown[]; __改?: { id: string } };
        return 是 ? w.__改?.id === "c1" && !w.__存 : w.__存?.length === 1;
      }, 答 === "是同一位");
      // 刚填的别的格一起带到那一位，不丢
      if (答 === "是同一位") {
        await page.waitForFunction(() => (document.querySelector("#hobby") as HTMLInputElement | null)?.value === "钓鱼");
        // 换过去以后没存就关：草稿里也要有刚填的格
        await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.includes("编辑联系人:c1") && localStorage.getItem(k)!.includes("钓鱼")));
      }
    } finally { await page.close(); }
  }
});
