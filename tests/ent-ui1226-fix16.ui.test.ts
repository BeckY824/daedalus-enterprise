/**
 * UI-1226 看图修·辰四：手机「撑到 44」的热区返修。真 antd 组件、真渠道看板、真点击：
 * 多选标签的 × 点得到、「去补录」上下匀开、分段不能上下拖、小钮不抢上下的输入框、深色底栏和面板一个色
 */
import { 展开导入, 读全局样式 } from "./css-read";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const plugin: Plugin = { name: "fix16", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}export const useLinkStatus=()=>({pending:false});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,Button,ConfigProvider,Form,Input,Segmented,Select,Tag} from 'antd';
      import BizOptions from '@/app/(app)/settings/seg/BizOptions';
      import ChannelDash from '@/app/(app)/channels/ChannelDash';
      const 画=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider><App>{x}</App></ConfigProvider>);
      const 间={margin:'40px 20px',width:300};
      const 项=['甲','乙','丙'].map((v)=>({value:v,label:v}));
      function 多({id,...p}){const [v,s]=useState(['甲','乙','丙']);return <div id={id} style={间}><Select {...p} style={{width:300}} value={v} onChange={s} options={项}/><output>{v.join('')}</output></div>}
      // 阻碍原因框（ProjectProposalFields）：mode=tags、自画标签
      const 自画=({label,closable,onClose})=><Tag closable={closable} onClose={onClose} onMouseDown={(e)=>e.preventDefault()}>{label}</Tag>;
      function 设置(){const [f]=Form.useForm();const v=Form.useWatch([],f);return <div style={间}><Form form={f} initialValues={{grades:['甲','乙'],sources:['丙','丁'],industries:['戊','己']}}><BizOptions examples={{grades:['甲'],sources:['乙'],industries:['丙']}}/></Form><output id="form">{JSON.stringify(v)}</output></div>}
      window.__multi=()=>画(<div><设置/><多 id="multi" mode="multiple" allowClear/><多 id="reason" mode="tags" tagRender={自画} size="small"/></div>);
      const 空={线索:0,已判定:0,有效:0,商机:0,订单:0,成交:[],投入:[],起线索:0,起有效:0,起转商机:0,起有效转商机:0};
      const 实={...空,线索:10,已判定:5,有效:3,商机:4,订单:2,起线索:10,起有效:3,起转商机:4,起有效转商机:4,名单:{列表:6,公海:4,商机公海:0,订单公海:0}};
      const 渠道们=['c0','c1','c2'].map((id)=>({id,name:'渠道'+id,attr:null,channelOwnerName:'—',投入数:0}));
      const 份=Object.fromEntries(渠道们.map((c)=>[c.id,实]));
      window.__opened=[];
      window.__chan=()=>画(<div style={{padding:'40px 16px'}}><ChannelDash 渠道们={渠道们} 底数={{本月:份,本季:份,全部:份}} 筛了负责人={false} 能录={true} 期="全部" 看详情={(id,录)=>window.__opened.push([id,录])} 取名单={async()=>[]}/></div>);
      const 段=<Segmented options={['看板','列表']}/>;
      window.__seg=()=>画(<div><div className="btodo-head-r" style={间}>{段}</div><div className="rtalk-bar" style={间}>{段}</div><div className="rbk-scope" style={间}>{段}</div></div>);
      window.__small=()=>画(<div>
        <div style={间}><Input id="inp"/><div style={{marginTop:4}}><Button id="b1" size="small">删除</Button></div></div>
        <div style={间}><Button id="b3" size="small">删除</Button><div style={{marginTop:4}}><Input.TextArea id="area" rows={2}/></div></div>
      </div>);
      const 单=(cls,el='button')=>React.createElement(el,{className:cls,'data-hot':cls,style:{height:24,width:60,padding:0,border:0}},'字');
      window.__each=()=>画(<div>{['seg-pill-i','dock-b','dock-ctx-x','dock-x','member-name-btn','copy-val-b','proj-inline-pen','dt-sum','chan-num','btodo-col-more','chan-todo-go','chan-dash-fun-pool','plans-back','back-to-list','csq-chip','set-only-row'].map((c)=><div key={c} style={{margin:'40px 20px'}}>{单(c)}</div>)}
        <div style={{margin:'40px 20px'}} className="member-drawer-stats"><a data-hot="stats" style={{display:'inline-block',height:24}}>字</a></div></div>);
      window.__foot=()=>画(<div><div className="ant-drawer-body"><div className="member-drawer-foot"><Button>关闭</Button></div></div><div className="ant-modal-container"><div className="cr-foot">底</div></div></div>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(画: string, width = 390): Promise<Page> {
  const 手机 = width < 768;
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, isMobile: 手机, hasTouch: 手机 })).newPage(); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto("http://src.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: 展开导入("src/app/dark.css") });
  for (const f of ["src/app/(app)/channels/chan-kpi-cards.css", "src/app/(app)/settings/settings-drawer.css"]) await page.addStyleTag({ content: fs.readFileSync(f, "utf8") });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((n) => (window as unknown as Record<string, () => void>)[n](), 画);
  return page;
}
/** 点某元素正中那个屏幕点（手指点到谁算谁，不像 locator.click 会替人挑） */
async function 点(page: Page, 选: string, dy = 0) {
  const l = page.locator(选).first();
  await l.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const r = (await l.boundingBox())!;
  await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2 + dy);
}
/** 中线上点得到它的范围：比自己的盒子往上、往下各多出几像素 */
const 量伸 = (page: Page, 选: string) => page.locator(选).first().evaluate((el) => {
  el.scrollIntoView({ block: "center" });
  const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  const 中 = (yy: number) => { const h = document.elementFromPoint(x, yy); return !!h && el.contains(h); };
  let u = y, d = y; while (y - u < 50 && 中(u - 0.5)) u -= 0.5; while (d - y < 50 && 中(d + 0.5)) d += 0.5;
  return { 上: r.top - u, 下: d - r.bottom };
});

it("390 触屏：设置里三个选项框、多选、阻碍原因的标签 × 都点得掉", async () => {
  const page = await 开("__multi");
  await page.locator("#multi").waitFor();
  const 表 = async () => JSON.parse((await page.locator("#form").textContent()) || "{}");
  for (const [k, 剩] of [["grades", "乙"], ["sources", "丁"], ["industries", "己"]]) {
    await 点(page, `.ant-form-item:has([data-set-id='business.${k}'], #${k}) .ant-select-selection-item-remove`);
    await expect.poll(async () => (await 表())[k], { timeout: 2000 }).toEqual([剩]);
  }
  await 点(page, "#multi .ant-select-selection-item-remove");
  await expect.poll(() => page.locator("#multi output").textContent(), { timeout: 2000 }).toBe("乙丙");
  await 点(page, "#reason .ant-tag-close-icon");
  await expect.poll(() => page.locator("#reason output").textContent(), { timeout: 2000 }).toBe("乙丙");
  // 清除叉照旧；框上下撑出去的热区还在
  expect((await 量伸(page, "#multi .ant-select")).上).toBeGreaterThanOrEqual(4);
  await 点(page, "#multi .ant-select-clear");
  await expect.poll(() => page.locator("#multi output").textContent(), { timeout: 2000 }).toBe("");
  await page.context().close();
}, 60_000);

it("390 触屏：渠道看板「去补录」上下匀开，点上面那行不开补录；看板里的热区互不重叠", async () => {
  const page = await 开("__chan");
  const 钮 = page.locator(".chan-todo-go");
  await 钮.waitFor();
  const { 上, 下 } = await 量伸(page, ".chan-todo-go");
  expect(Math.abs(上 - 下)).toBeLessThanOrEqual(1);
  // 上面那行（「没录」那格的第一行字）正中不归「去补录」
  const 抢了 = await 钮.evaluate((el) => {
    el.scrollIntoView({ block: "center" });
    const 上行 = el.closest(".chan-dash-todo")!.previousElementSibling!.getBoundingClientRect(), r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, 上行.y + 上行.height / 2));
  });
  expect(抢了).toBe(false);
  await 点(page, ".chan-todo-go");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened.length)).toBe(1);
  const 叠 = await page.locator(".chan-dash").evaluate((root) => {
    const 们 = [...root.querySelectorAll<HTMLElement>("a, button, .sc-info")];
    const 区 = 们.map((el) => {
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect(), 中: [number, number][] = [];
      for (let x = Math.floor(r.left) - 24; x < r.right + 24; x += 2) for (let y = Math.floor(r.top) - 24; y < r.bottom + 24; y++) {
        const h = document.elementFromPoint(x + 0.5, y + 0.5);
        if (h && el.contains(h)) 中.push([x, y + scrollY]);
      }
      return { 名: el.className + " " + el.textContent, r: { l: r.left, r: r.right, t: r.top + scrollY, b: r.bottom + scrollY }, 中 };
    });
    // 别人点得到的点落进了我自己看得见的盒子里 = 抢点
    return 区.flatMap((a) => 区.filter((b) => b !== a && b.中.some(([x, y]) => x + 0.5 > a.r.l && x + 0.5 < a.r.r && y + 0.5 > a.r.t && y + 0.5 < a.r.b)).map((b) => `${b.名} 抢 ${a.名}`));
  });
  expect(叠).toEqual([]);
  await page.context().close();
}, 60_000);

it("390 触屏：通用件撑出去的热区上下匀开", async () => {
  const page = await 开("__each");
  await page.locator(".dock-x").waitFor();
  const 歪: string[] = [];
  for (const h of await page.locator("[data-hot]").evaluateAll((es) => es.map((e) => e.getAttribute("data-hot")!))) {
    const { 上, 下 } = await 量伸(page, `[data-hot='${h}']`);
    if (Math.abs(上 - 下) > 1.5 || 上 > 12) 歪.push(`${h} 上 ${上} 下 ${下}`);
  }
  expect(歪).toEqual([]);
  await page.context().close();
}, 60_000);

it("390 触屏：三处横滑分段不能上下拖", async () => {
  const page = await 开("__seg");
  await page.locator(".rbk-scope .ant-segmented").waitFor();
  const 拖 = await page.evaluate(() => [".btodo-head-r .ant-segmented", ".rtalk-bar .ant-segmented", ".rbk-scope"].map((s) => {
    const e = document.querySelector(s)!; return getComputedStyle(e).overflowY === "hidden" || e.scrollHeight <= e.clientHeight ? s : `${s} 能拖 ${e.scrollHeight - e.clientHeight}`;
  }));
  expect(拖).toEqual([".btodo-head-r .ant-segmented", ".rtalk-bar .ant-segmented", ".rbk-scope"]);
  await page.context().close();
}, 60_000);

it("390 触屏：小号钮隔 4px 时不抢上下的输入框、多行框", async () => {
  const page = await 开("__small");
  await page.locator("#area").waitFor();
  for (const [框, 钮] of [["#inp", "#b1"], ["#area", "#b3"]]) {
    const 抢 = await page.evaluate(([f, b]) => {
      const e = document.querySelector(f)!; e.scrollIntoView({ block: "center" });
      const r = e.getBoundingClientRect(), d = document.querySelector(b)!.getBoundingClientRect(); let n = 0;
      for (let y = r.top + 0.5; y < r.bottom; y++) if (document.querySelector(b)!.contains(document.elementFromPoint(d.x + d.width / 2, y))) n++;
      return n;
    }, [框, 钮]);
    expect({ 框, 抢 }).toEqual({ 框, 抢: 0 });
  }
  await page.context().close();
}, 60_000);

it("深色下抽屉、弹窗的吸底底栏和浮层面板一个色", async () => {
  const page = await 开("__foot", 1440);
  await page.locator(".cr-foot").waitFor();
  await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; });
  for (const s of [".member-drawer-foot", ".cr-foot"]) {
    const 图 = await page.locator(s).evaluate((e) => getComputedStyle(e).backgroundImage);
    const 面 = await page.evaluate(() => { const d = document.createElement("div"); d.style.backgroundColor = "var(--pop-bg)"; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
    expect(图).toContain(面);
    expect(await page.locator(s).evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(/);
  }
  await page.context().close();
}, 60_000);
