/**
 * 沟通被「须有联系人」拦下之后怎么续（T-0727）：换客户 / 项目清单跟着换、点人不能连点、没存上说原因、
 * 记为项目进程不丢下一步和卡点；在途锁输入、断网能再点、字还在。各入口渲染的是真组件，服务端动作一律换成桩（window.__回 定回话、window.__调 记参数）。
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { 北京日 } from "./helpers/beijing-date";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 导出名 } from "./helpers/action-stubs";

/** 永远没到期的那一天，由固定时刻推算 */
const 很远 = 北京日(new Date(32_472_144_000_000));

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "follow-contact-ask", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const r={push(){},refresh(){},replace(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>location.pathname;const q=new URLSearchParams();export const useSearchParams=()=>q;");
  // 所有 "use server" 文件换成桩
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use server["']/.test(源)) return undefined;
    return { loader: "js", contents: 导出名(源).map((n) => `export const ${n}=async(...a)=>{((window.__调||={})[${JSON.stringify(n)}]||=[]).push(a);const f=(window.__回||{})[${JSON.stringify(n)}];return f?f(...a):null;};`).join("\n") };
  });
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Form,Input,Button} from 'antd';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {useContactAskBox} from '@/app/(app)/customers/[id]/useContactAskBox';
    import {useQuickSave} from '@/app/(app)/customers/[id]/useQuickSave';
    import CompletePlanModal from '@/app/(app)/customers/[id]/CompletePlanModal';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
    import FollowCardContact from '@/components/FollowCardContact';
    import {装提交监听,记请求} from '@/lib/stale-submit';window.__认=(a)=>记请求(JSON.stringify(a,(_,v)=>v===undefined?'$undefined':v))();window.__装=装提交监听;
    import FeishuInboxView from '@/packs/feishu/ui/feishu-inbox/FeishuInboxView';import ProposalCandidates from '@/components/ProposalCandidates';
    const 画=(x)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>{x}</BusinessProvider></App>);
    function 大表单(){
      const [form]=Form.useForm();
      const q=useContactAskBox({form,async 再存(){},记了进程(){},带录音:false});
      window.__表=form;
      return <Form form={form} disabled={q.忙||undefined} initialValues={{customerId:'c1',projectId:'p1',type:'PHONE',content:'聊了报价'}}>
        <Form.Item name="customerId"><Input/></Form.Item><Form.Item name="projectId"><Input/></Form.Item>
        <Form.Item name="content"><Input/></Form.Item>
        <Button onClick={()=>{q.起?.();q.收(window.__拦)}}>拦一下</Button>{q.框}
      </Form>;
    }
    function 速记(){
      const [memo,setMemo]=React.useState('客户要新报价');
      const q=useQuickSave({customerId:'c1',memo,setMemo,setQuickSaving(){},set速记话(){},在推项目:[{id:'p1'}],存好了(){}});
      return <><button onClick={()=>q.quickSave()}>记一笔</button>{q.缺联系人框}</>;
    }
    function 速记2(){
      const [memo,setMemo]=React.useState('客户要新报价');const [转,set转]=React.useState(false);const [话,set话]=React.useState(null);
      const q=useQuickSave({customerId:'c1',memo,setMemo,setQuickSaving:set转,set速记话:set话,在推项目:[{id:'p1'}],存好了(){}});
      return <><textarea aria-label="速记" disabled={转} value={memo} onChange={(e)=>setMemo(e.target.value)}/><button data-zhuan={String(转)} onClick={()=>void q.quickSave()}>记一笔</button><p id="hua">{话?.话}</p>{q.缺联系人框}</>;
    }
    window.__速记2=()=>画(<速记2/>);
    const 行={id:'r1',发送人:'示例销售',时间:'2000-03-05T01:00:00.000Z',摘要:'聊了报价',客户:null,项目:null,状态:'unmatched',能挑:true,候选:[{id:'c1',name:'编造甲'},{id:'c2',name:'编造乙'}],附件数:0,附名们:[],文字条数:0,剩毫秒:null,能再总结:false,原因:'',昵称:'',总结首行:'',上次选的:''};
    window.__飞书=()=>画(<FeishuInboxView 行们={[行]}/>);
    function 换人卡(){
      const 同换={状态:{卡们:[{id:'x',现:'c2',候选:{态:'在问'}}]},读:()=>({卡们:[{id:'x',现:'c2',候选:{文们:{c2:'编造乙 · 2'}}}]}),发(){},新令:()=>1};
      return <ProposalCandidates 原="c1" 现={{kind:'add_followup',id:'x',customerId:'c1',contactId:'k1',projectId:'p1',content:'聊了报价',type:'PHONE'}} 忙={false} 换={(d)=>{window.__换=d}} 自己="x" 同换={同换}/>;
    }
    window.__换人=()=>画(<换人卡/>);
    window.__大表单=()=>画(<大表单/>);
    window.__速记=()=>画(<速记/>);
    window.__计划=()=>画(<CompletePlanModal plan={{id:'pl1',subject:'回访',customerId:'c1',customerName:'编造客户',method:'电话沟通',有WhatsApp:false}} onClose={()=>{}} onDone={(r)=>{window.__完=r.kind}}/>);
    window.__预警=()=>画(<BoardTodos 数={{计数:{overdue:0,today:0,week:0,all:0},总数:0,页:1,行:[]}} 卡="all" 只看自己={false} 看全员={true}
      回收={{开:true,总数:1,条:[{阶段:'商机',节点:'明确需求',天数:30,数:1}]}} 回收项目={[{id:'p1',名:'编造项目',阶段:'商机',节点:'明确需求',回收日:'${很远}'}]}/>);
    function 删人卡(){const [人,set人]=React.useState('k1');const [话,set话]=React.useState('');
      return <><FollowCardContact 按项目 没存上={话} customerId="" type="PHONE" contactId={人} projectId="p1" content="聊了报价" onPick={(id)=>{window.__选了=id;set人(id)}} onNoted={()=>{}}/><button onClick={()=>set话('请重新选一位')}>确认</button></>;}
    window.__删人卡=()=>画(<删人卡/>);
    window.__卡=(附)=>画(<FollowCardContact 按项目 customerId="" type="PHONE" projectId="p1" content="聊了报价" 附={附} onPick={()=>{}} onNoted={()=>{}} 记中={(忙)=>(window.__记中||=[]).push(忙)}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 缺 = (项目们 = [{ id: "p1", name: "一号项目" }], 联系人们 = [{ id: "k1", name: "联系人甲" }, { id: "k2", name: "联系人乙" }]) =>
  ({ ok: false, error: "请选一位联系人", 缺联系人: { 联系人们, 项目们 } });

/** 回话写成页面里的脚本（要在页面里拿着 Promise 控制快慢） */
async function 开(哪个: string, 回话: string, 参?: unknown): Promise<Page> {
  const page = await browser.newPage(); page.setDefaultTimeout(4000);
  await page.route("http://ask.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ask.test/");
  await page.addScriptTag({ content: `window.__缺=${JSON.stringify(缺())};window.__回=${回话};` });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, v]) => (window as unknown as Record<string, (x: unknown) => void>)[k as string](v), [哪个, 参] as const);
  return page;
}
const 调 = (page: Page, 名: string) => page.evaluate((n) => ((window as unknown as { __调?: Record<string, unknown[][]> }).__调?.[n] ?? []), 名);
const 清单 = (page: Page) => page.getByTestId("follow-contact-ask");
const 记进程钮 = (page: Page) => page.getByRole("button", { name: "记为项目进程" });
/** 同一下里连点两次：等不到重画 */
const 连点 = (page: Page, 名: string) => page.getByRole("button", { name: 名 }).evaluate((b: HTMLElement) => { b.click(); b.click(); });

describe("记跟进大表单：换客户 / 换项目", () => {
  const 回 = `{记项目进程Action:async()=>({ok:true}),读联系人闸:async(客,t,k,项)=>({ok:false,error:'请选',customerId:客,缺联系人:{联系人们:[{id:'n1',name:'新客户的人'},{id:'n2',name:'另一位'}],项目们:[{id:'p9',name:'九号项目'},{id:项||'p9',name:项==='p2'?'二号项目':'九号项目'}]}})}`;
  const 拦 = async () => {
    const page = await 开("__大表单", 回);
    await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__拦 = w.__缺; });
    await page.getByRole("button", { name: "拦一下" }).click();
    await expect.poll(() => 清单(page).textContent()).toContain("记到项目「一号项目」");
    return page;
  };
  const 改 = (page: Page, v: object) => page.evaluate((x) => (window as unknown as { __表: { setFieldsValue(v: object): void } }).__表.setFieldsValue(x), v);

  it("换客户：旧客户的联系人和项目当场没了，按新客户重取", async () => {
    const page = await 拦();
    try {
      await 改(page, { customerId: "c2", projectId: "p2" });
      await expect.poll(() => 清单(page).textContent()).toContain("新客户的人");
      expect(await 清单(page).textContent()).not.toContain("联系人甲");
      await 记进程钮(page).click();
      await expect.poll(() => 调(page, "记项目进程Action")).toMatchObject([["p2", {}]]);
    } finally { await page.close(); }
  }, 30_000);

  it("同一客户换项目：只能记到眼前这个项目，名字写出来", async () => {
    const page = await 拦();
    try {
      await 改(page, { projectId: "p2" });
      await expect.poll(() => 清单(page).textContent()).toContain("记到项目「二号项目」");
      await 记进程钮(page).click();
      await expect.poll(() => 调(page, "记项目进程Action")).toMatchObject([["p2", {}]]);
    } finally { await page.close(); }
  }, 30_000);
});

describe("在途不能再点", () => {
  it("速记框：联系人名字连点两下只存一条", async () => {
    const page = await 开("__速记", `{saveFollowUp:(x)=>x.contactId?new Promise(()=>{}):Promise.resolve(window.__缺)}`);
    try {
      await page.getByRole("button", { name: "记一笔" }).click();
      await 清单(page).waitFor();
      await 连点(page, "联系人甲");
      await expect.poll(() => page.getByRole("button", { name: "联系人乙" }).isDisabled()).toBe(true);
      expect((await 调(page, "saveFollowUp")).length).toBe(2);
    } finally { await page.close(); }
  }, 30_000);
});

describe("回收预警", () => {
  const 打开 = async (回话: string) => {
    const page = await 开("__预警", 回话);
    await page.locator(".ov-rc-head").click();
    await page.getByRole("button", { name: "记一条沟通" }).click();
    await page.getByLabel("和「编造项目」沟通了什么").fill("内部对过报价");
    await page.getByLabel("下一步计划").fill("周内回价");
    await page.getByRole("button", { name: /^记\s*下$/ }).click();
    await 清单(page).waitFor();
    return page;
  };

  it("联系人连点两下只存一条", async () => {
    const page = await 打开(`{记项目沟通Action:(id,x)=>x.额外?new Promise(()=>{}):Promise.resolve(window.__缺)}`);
    try {
      await 连点(page, "联系人甲");
      await expect.poll(() => page.getByRole("button", { name: "联系人乙" }).isDisabled()).toBe(true);
      expect((await 调(page, "记项目沟通Action")).length).toBe(2);
    } finally { await page.close(); }
  }, 30_000);

  it("点了联系人没存上：原因显示出来，清单和字留着", async () => {
    const page = await 打开(`{记项目沟通Action:async(id,x)=>x.额外?{ok:false,error:'内容看不出聊了什么'}:window.__缺}`);
    try {
      await page.getByRole("button", { name: "联系人甲" }).click();
      await expect.poll(() => 清单(page).getByRole("alert").textContent()).toContain("内容看不出聊了什么");
      expect(await page.getByLabel("和「编造项目」沟通了什么").inputValue()).toBe("内部对过报价");
    } finally { await page.close(); }
  }, 30_000);

  it("记为项目进程：下一步和日期写进去，点之前说清", async () => {
    const page = await 打开(`{记项目沟通Action:async()=>window.__缺,记项目进程Action:async()=>({ok:true})}`);
    try {
      expect(await 清单(page).textContent()).toContain("项目的下一步时间不改");
      await 记进程钮(page).click();
      await expect.poll(async () => String((await 调(page, "记项目进程Action"))[0] && ((await 调(page, "记项目进程Action"))[0][1] as { content: string }).content)).toMatch(/内部对过报价\n下一步计划：周内回价 · \d{4}-\d\d-\d\d \d\d:\d\d/);
    } finally { await page.close(); }
  }, 30_000);
});

describe("计划完成框", () => {
  const 打开 = async () => {
    const page = await 开("__计划", `{沟通可选项目:async()=>({ok:true,项目们:[{id:'p1',name:'一号项目'}]}),saveFollowUp:async(x)=>x.contactId?{ok:false,error:'内容看不出聊了什么'}:window.__缺,记项目进程Action:async()=>({ok:true}),savePlan:async()=>({ok:true,id:'n'})}`);
    await page.getByLabel("这次聊了什么").fill("内部对过报价");
    await page.getByRole("button", { name: "保存并完成" }).click();
    await 清单(page).waitFor();
    return page;
  };

  it("点了联系人没存上：原因显示出来，清单和字留着", async () => {
    const page = await 打开();
    try {
      await page.getByRole("button", { name: "联系人甲" }).click();
      await expect.poll(() => 清单(page).getByRole("alert").textContent()).toContain("内容看不出聊了什么");
      expect(await page.getByLabel("这次聊了什么").inputValue()).toBe("内部对过报价");
    } finally { await page.close(); }
  }, 30_000);

  it("记为项目进程：下次计划照排，也写进进程，再勾掉原计划", async () => {
    const page = await 打开();
    try {
      expect(await 清单(page).textContent()).toContain("下次计划照排");
      await 记进程钮(page).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __完?: string }).__完)).toBe("skip");
      const [[排]] = (await 调(page, "savePlan")) as [{ customerId: string; plannedAt: string; subject: string }][];
      expect(排).toMatchObject({ customerId: "c1", plannedAt: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
      expect(((await 调(page, "记项目进程Action"))[0][1] as { content: string }).content).toContain(`下一步计划：${排.subject} · ${排.plannedAt}`);
    } finally { await page.close(); }
  }, 30_000);
});

describe("X³ 项目卡", () => {
  it("记为项目进程：下一步、卡点一起写进去", async () => {
    const page = await 开("__卡", `{读联系人闸:async()=>({...window.__缺,customerId:'c1'}),记项目进程Action:async()=>({ok:true})}`, { 下一步: "周内回价", 下一步时间: `${很远} 09:00`, 卡点: "价格 · 高" });
    try {
      await 记进程钮(page).click();
      await expect.poll(async () => ((await 调(page, "记项目进程Action"))[0]?.[1] as { content?: string } | undefined)?.content).toBe(`聊了报价\n下一步计划：周内回价 · ${很远} 09:00\n卡点：价格 · 高`);
    } finally { await page.close(); }
  }, 30_000);

  it("客户没有联系人：出卡就说清、给加联系人入口；加完切回来按最新的算", async () => {
    const 没人 = JSON.stringify({ ...缺(undefined, []), customerId: "c1" });
    const page = await 开("__卡", `{读联系人闸:async()=>window.__新||${没人}}`, { 卡点: "价格 · 高" });
    try {
      const 话 = page.getByRole("note");
      await expect.poll(() => 话.textContent()).toContain("这位客户还没有联系人：确认后记成项目进程，卡点不会发");
      expect(await page.getByRole("link", { name: "去客户页加联系人" }).getAttribute("href")).toBe("/customers/c1");
      await page.evaluate(() => { (window as unknown as { __新: unknown }).__新 = { ok: true, contactId: "k1", 联系人名: "联系人甲", customerId: "c1" }; window.dispatchEvent(new Event("focus")); });
      await expect.poll(() => 话.textContent()).toBe("会记成沟通 · 联系人：联系人甲");
    } finally { await page.close(); }
  }, 30_000);
});

describe("X³ 项目卡：出卡后联系人被删（T-1583）", () => {
  it("确认被拦：不刷新、不切窗口，卡上当场换成清单，点了别人就写会记给那位", async () => {
    const page = await 开("__删人卡", `{读联系人闸:async(客,t,k)=>k==='k2'?{ok:true,contactId:'k2',联系人名:'联系人乙',customerId:'c1'}:window.__删了?{...window.__缺,缺联系人:{联系人们:[{id:'k2',name:'联系人乙'}],项目们:[]},customerId:'c1'}:{ok:true,contactId:'k1',联系人名:'联系人甲',customerId:'c1'}}`);
    try {
      await expect.poll(() => page.getByRole("note").textContent()).toContain("联系人甲");
      await page.evaluate(() => { (window as unknown as { __删了: boolean }).__删了 = true; });
      await page.getByRole("button", { name: /^确\s*认$/ }).click();
      await page.getByRole("button", { name: "联系人乙" }).click();
      await expect.poll(() => page.getByRole("note").textContent()).toBe("会记成沟通 · 联系人：联系人乙");
    } finally { await page.close(); }
  }, 30_000);
});

describe("X³ 项目卡：看不到联系人", () => {
  it("客户其实有联系人、只是这个人看不到：不说成客户没有，也不指去客户页", async () => {
    const 底 = 缺(undefined, []) as { 缺联系人: object };
    const page = await 开("__卡", `{读联系人闸:async()=>(${JSON.stringify({ ...底, 缺联系人: { ...底.缺联系人, 看不到: true }, customerId: "c1" })})}`, {});
    try {
      const 话 = page.getByRole("note");
      await expect.poll(() => 话.textContent()).toBe("你选不了这位客户的联系人：确认后记成项目进程，不重算跟进时间。要记成沟通，请系统管理员在项目上设一位主联系人");
      expect(await page.getByRole("link", { name: "去客户页加联系人" }).count()).toBe(0);
    } finally { await page.close(); }
  }, 30_000);

  it("记不了进程的（已结束项目的回访）：同一句话，也不摆去客户页的链接", async () => {
    const 话说 = "你选不了这位客户的联系人：要记成沟通，请系统管理员在项目上设一位主联系人";
    const page = await 开("__卡", `{读联系人闸:async()=>(${JSON.stringify({ ok: false, error: 话说, customerId: "c1", 缺联系人: { 联系人们: [], 项目们: [], 看不到: true } })})}`, {});
    try {
      await expect.poll(() => page.getByRole("note").textContent()).toBe(话说);
      expect(await page.getByRole("link", { name: "去客户页加联系人" }).count()).toBe(0);
    } finally { await page.close(); }
  }, 30_000);
});

type 窗 = { __放(v: unknown): void; __换?: Record<string, unknown>; __记中?: boolean[]; __缺: unknown };
/** 记进程的回话攥在手里：__放 之前一直在途 */
const 攥着 = "()=>new Promise((r)=>{window.__放=r})";
const 断网 = "async()=>{throw new TypeError('Failed to fetch')}";
type 入口 = { 名: string; 开到清单: (记进程: string) => Promise<Page>; 框?: (p: Page) => ReturnType<Page["locator"]> };
const 入口们: 入口[] = [
  { 名: "速记框", 框: (p) => p.getByLabel("速记"), 开到清单: async (记) => {
    const page = await 开("__速记2", `{saveFollowUp:async()=>window.__缺,记项目进程Action:${记}}`);
    await page.getByRole("button", { name: "记一笔" }).click();
    return page;
  } },
  { 名: "大表单", 框: (p) => p.locator("#content"), 开到清单: async (记) => {
    const page = await 开("__大表单", `{记项目进程Action:${记}}`);
    await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__拦 = w.__缺; });
    await page.getByRole("button", { name: "拦一下" }).click();
    return page;
  } },
  { 名: "计划完成框", 框: (p) => p.getByLabel("这次聊了什么"), 开到清单: async (记) => {
    const page = await 开("__计划", `{沟通可选项目:async()=>({ok:true,项目们:[{id:'p1',name:'一号项目'}]}),saveFollowUp:async()=>window.__缺,记项目进程Action:${记},savePlan:async()=>({ok:true,id:'n'})}`);
    await page.getByLabel("这次聊了什么").fill("内部对过报价");
    await page.getByRole("button", { name: "保存并完成" }).click();
    return page;
  } },
  { 名: "回收预警", 框: (p) => p.getByLabel("和「编造项目」沟通了什么"), 开到清单: async (记) => {
    const page = await 开("__预警", `{记项目沟通Action:async()=>window.__缺,记项目进程Action:${记}}`);
    await page.locator(".ov-rc-head").click();
    await page.getByRole("button", { name: "记一条沟通" }).click();
    await page.getByLabel("和「编造项目」沟通了什么").fill("内部对过报价");
    await page.getByLabel("下一步计划").fill("周内回价");
    await page.getByRole("button", { name: /^记\s*下$/ }).click();
    return page;
  } },
  { 名: "X³ 卡", 开到清单: (记) => 开("__卡", `{读联系人闸:async()=>({...window.__缺,customerId:'c1'}),记项目进程Action:${记}}`) },
  { 名: "飞书消息页", 开到清单: async (记) => {
    const page = await 开("__飞书", `{挑客户写入飞书入站:async()=>({ok:false,error:'请选',联系人:{客户id:'c1',项们:[{id:'k1',name:'联系人甲'}],进程项目们:[{id:'p1',name:'一号项目'}]}}),飞书入站记进程:${记}}`);
    await 挑客户(page, "编造甲");
    await page.getByRole("button", { name: /^写\s*入$/ }).click();
    return page;
  } },
];
const 挑客户 = async (page: Page, 名: string) => { await page.locator("td .ant-select").first().click(); await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: 名 }).click(); };

describe.each(入口们)("$名：记为项目进程", ({ 开到清单, 框 }) => {
  it("在途：连点只记一次、输入框锁住；没记上原因摆出来、字还在、能再点", async () => {
    const page = await 开到清单(攥着);
    try {
      await 清单(page).waitFor();
      const 原字 = 框 ? await 框(page).inputValue() : "";
      await 连点(page, "记为项目进程");
      await expect.poll(() => page.locator(".fca button").last().isDisabled()).toBe(true);
      if (框) await expect.poll(() => 框(page).isDisabled()).toBe(true);
      await page.evaluate(() => (window as unknown as 窗).__放({ ok: false, error: "项目刚结束了" }));
      await expect.poll(() => 清单(page).getByRole("alert").textContent()).toContain("项目刚结束了");
      if (框) { expect(await 框(page).isDisabled()).toBe(false); expect(await 框(page).inputValue()).toBe(原字); }
      expect(await page.locator(".fca button").last().isDisabled()).toBe(false);
    } finally { await page.close(); }
  }, 30_000);

  it("断网：有原因、能再点、字还在", async () => {
    const page = await 开到清单(断网);
    try {
      await 清单(page).waitFor();
      const 原字 = 框 ? await 框(page).inputValue() : "";
      await 记进程钮(page).click();
      await expect.poll(() => 清单(page).getByRole("alert").count()).toBe(1);
      expect(await 记进程钮(page).isDisabled()).toBe(false);
      if (框) expect(await 框(page).inputValue()).toBe(原字);
    } finally { await page.close(); }
  }, 30_000);
});

describe("换了客户 / 项目，记的是眼前这个", () => {
  const 两个 = "[{id:'p1',name:'一号项目'},{id:'p2',name:'二号项目'}]";
  it("计划完成框换关联项目：旧清单撤掉、按新项目重取", async () => {
    const 拦 = `({...window.__缺,缺联系人:{...window.__缺.缺联系人,项目们:${两个}}})`;
    const page = await 开("__计划", `{沟通可选项目:async()=>({ok:true,项目们:${两个}}),saveFollowUp:async()=>${拦},读联系人闸:async()=>${拦},记项目进程Action:async()=>({ok:true}),savePlan:async()=>({ok:true,id:'n'})}`);
    try {
      const 选 = async (n: string) => { await page.getByLabel("关联项目").click(); await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: n }).click(); };
      await 选("一号项目");
      await page.getByLabel("这次聊了什么").fill("内部对过报价");
      await page.getByRole("button", { name: "保存并完成" }).click();
      await 清单(page).waitFor();
      await 选("二号项目");
      await expect.poll(() => 清单(page).textContent()).toContain("记到项目「二号项目」");
      await 记进程钮(page).click();
      await expect.poll(async () => (await 调(page, "记项目进程Action"))[0]?.[0]).toBe("p2");
    } finally { await page.close(); }
  }, 30_000);

  it("飞书点过「再记一次」后选联系人：不问第二遍", async () => {
    const page = await 开("__飞书", `{挑客户写入飞书入站:async(...a)=>!a[4]?{ok:false,重复:true,error:'刚记过一样的'}:a[3]?{ok:true,message:'好',行:null}:{ok:false,error:'请选',联系人:{客户id:'c1',项们:[{id:'k1',name:'联系人甲'}],进程项目们:[]}}}`);
    try {
      await 挑客户(page, "编造甲");
      await page.getByRole("button", { name: /^写\s*入$/ }).click();
      await page.getByRole("button", { name: "再记一次" }).click();
      await 清单(page).getByText("联系人甲").click();
      await expect.poll(async () => (await 调(page, "挑客户写入飞书入站")).map((a) => [a[3] ?? null, a[4] ?? null])).toEqual([[null, null], [null, true], ["k1", true]]);
    } finally { await page.close(); }
  }, 30_000);

  it("飞书换客户：旧清单撤掉、按新客户重取，记到新客户名下", async () => {
    const page = await 开("__飞书", `{挑客户写入飞书入站:async()=>({ok:false,error:'请选',联系人:{客户id:'c1',项们:[{id:'k1',name:'联系人甲'}],进程项目们:[{id:'p1',name:'一号项目'}]}}),读联系人闸:async(客)=>({ok:false,error:'请选',customerId:客,缺联系人:{联系人们:[{id:'n1',name:'乙家的人'}],项目们:[{id:'p9',name:'九号项目'}]}}),飞书入站记进程:async()=>({ok:true,message:'好',行:null})}`);
    try {
      await 挑客户(page, "编造甲");
      await page.getByRole("button", { name: /^写\s*入$/ }).click();
      await 清单(page).waitFor();
      await 挑客户(page, "编造乙");
      await expect.poll(() => 清单(page).textContent()).toContain("乙家的人");
      await 记进程钮(page).click();
      await expect.poll(() => 调(page, "飞书入站记进程")).toMatchObject([["r1", "c2", "p9"]]);
    } finally { await page.close(); }
  }, 30_000);

  it("X³ 记跟进卡换客户：上一位的联系人和项目一起清掉", async () => {
    const page = await 开("__换人", "{}");
    try {
      await expect.poll(() => page.evaluate(() => (window as unknown as 窗).__换?.customerId)).toBe("c2");
      expect(await page.evaluate(() => Object.keys((window as unknown as 窗).__换!))).not.toEqual(expect.arrayContaining(["contactId"]));
      expect(await page.evaluate(() => Object.keys((window as unknown as 窗).__换!))).not.toContain("projectId");
    } finally { await page.close(); }
  }, 30_000);

  it("X³ 卡记进程在途：告诉卡片整张锁住，回来再放开", async () => {
    const page = await 开("__卡", `{读联系人闸:async()=>({...window.__缺,customerId:'c1'}),记项目进程Action:${攥着}}`);
    try {
      await 记进程钮(page).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as 窗).__记中)).toEqual([true]);
      await page.evaluate(() => (window as unknown as 窗).__放({ ok: true }));
      await expect.poll(() => page.evaluate(() => (window as unknown as 窗).__记中)).toEqual([true, false]);
    } finally { await page.close(); }
  }, 30_000);
});

describe("速记框直接记断网", () => {
  it("钮回到能点、写着原因、字还在", async () => {
    const page = await 开("__速记2", `{saveFollowUp:${断网}}`);
    try {
      await page.getByRole("button", { name: "记一笔" }).click();
      await expect.poll(() => page.locator("#hua").textContent()).not.toBe("");
      expect(await page.getByRole("button", { name: "记一笔" }).getAttribute("data-zhuan")).toBe("false");
      expect(await page.getByLabel("速记").inputValue()).toBe("客户要新报价");
    } finally { await page.close(); }
  }, 30_000);
});

describe("确认卡那一行：自动问的不算人点的提交", () => {
  it("刚点完钮又切回窗口：自动再问的那次撞上旧版本按后台算", async () => {
    const page = await 开("__卡", `{读联系人闸:async(...a)=>{(window.__认成||=[]).push(window.__认(a));return window.__缺}}`);
    try {
      await expect.poll(() => 调(page, "读联系人闸").then((x) => x.length)).toBe(1);
      await page.evaluate(() => { const w = window as unknown as { __装(): void }; w.__装(); document.body.insertAdjacentHTML("beforeend", "<button id='dian'>点一下</button>"); });
      await page.click("#dian");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect.poll(() => 调(page, "读联系人闸").then((x) => x.length)).toBe(2);
      expect(await page.evaluate(() => (window as unknown as { __认成: string[] }).__认成[1])).toBe("后台");
    } finally { await page.close(); }
  }, 30_000);
});
