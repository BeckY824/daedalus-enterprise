/**
 * 1214A-ui22：客户 / 项目页剩下的几条，用真组件 + 真 css 在 1440 / 1280 / 1024 / 390 各量一次（造数全是编的、不用日期）。
 *   T-0254 项目切换胶囊（真 ProjectSwitch）、流程条右端（真 ProjectStages）、沟通元信息（真类名最小片段）
 *   T-0255 市场管理 / 只读行的固定列「只能看」（真 CustomersView）
 *   T-0278 每页条数点一下选 50 → 记下；再进页地址没带条数 → 按记的查一次
 *   T-0252 常用渠道行点一下选上（真 ChannelPicker）
 */
import { readFileSync } from "node:fs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 客户包: string, 签包: string, 渠道包: string;
const 桩: Plugin = { name: "ui22", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__pushed??=[]).push(u)},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,...p}){return <a {...p}/>}");
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/^\.\/pool-actions$/, `const f=${空跑};export const 放进公海=f,领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>[];`);
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/^\.\/form-data-action$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return null}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/^\.\/handover-actions$/, `const f=${空跑};export const 确认交接=f,拒收交接=f,撤回交接=f,改接手人=f;`);
  stub(/^(\.\/|\.\.\/)actions$/, `const f=${空跑};export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,bulkFollowStatus=f,撤销改负责人=f,saveChannel=f,供应商候选=async()=>[],assignSalesOwner=f,取全部客户ids=async()=>({ok:true,ids:[],只读:0}),deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=f,转走项目预览of=async()=>({项目数:0,项目:[]});`);
  // "use server" 文件：每个 export 换成假的（同设置页用例的做法）
  b.onLoad({ filter: /\/src\/.*\.tsx?$/ }, a => {
    const src = readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use server["']/.test(src)) return undefined;
    const 名们 = new Set([...src.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+([\p{L}\p{N}_$]+)/gmu)].map(m => m[1]));
    return { loader: "js", contents: [...名们].map(n => `export const ${n}=async(...a)=>({ok:true,ids:[],项目数:0,项目:[]});`).join("\n") };
  });
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 打包 = async (contents: string) => (await build({ stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "var process=globalThis.process??{env:{}};" }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;

beforeAll(async () => {
  客户包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';
    const root=createRoot(document.getElementById('root'));
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true}];
    const 名='某某超长贸易进出口有限公司'.repeat(4);
    const 行=(i)=>({id:'c'+i,name:名+i,phone:'138000000'+(10+i),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:'me',salesOwnerName:'小王',createdAt:'1970-01-02T00:00:00.000Z',updatedAt:'1970-01-02T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:'很长的备注'.repeat(20)});
    window.__render=(参)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={[1,2,3].map(行)} total={参.总??3} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{}} 客户数={参.总??3} 企业版 只能看={!!参.只能看} />
    </我Provider></BusinessProvider></App></ConfigProvider>);`);
  签包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {ProjectSwitch} from '@/app/(app)/customers/[id]/ProjectZone';import ProjectStages from '@/app/(app)/projects/[id]/ProjectStages';
    import {字典of} from '@/lib/project/stage-dict';
    const 长=(i)=>'某某超长贸易进出口有限公司的长项目名称'+i;
    window.__render=(参)=>createRoot(document.getElementById('root')).render(<App><div id="box" style={{padding:'0 16px'}}>
      {参.切&&<div className="cd-zh"><ProjectSwitch 当前id="p1" 计数={5} 数据={{customerId:'c1',锁数:2,同事项目行:null,页签们:[1,2,3,4,5].map(i=>({id:'p'+i,name:长(i),节点:'初次沟通',阶段:'商机',冷天数:i===2?30:undefined}))}} /></div>}
      {参.流&&<div className="proj-stage-head"><ProjectStages 字典={字典of(true,{商机:['商机赢单赢得很长啊啊啊',null]})} 所在阶段="商机" 所在进程="需求确认" 成功交付={false} 结局={null} 不摆阶段页签 停留天数={123} 动作={()=><button className="ant-btn">完成节点</button>} /></div>}
    </div></App>);`);
  渠道包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import ChannelPicker from '@/components/ChannelPicker';
    const cs=['甲','乙','丙','丁'].map((n,i)=>({id:'k'+i,name:n+'渠道',attr:'线上',platform:'平台',active:true,常用序:i<3?i+1:undefined}));
    function P(){const [v,s]=React.useState(null);return <div><ChannelPicker channels={cs} value={v} onChange={(x)=>{window.__chosen=x;s(x)}} ariaLabel="来源渠道"/></div>}
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><P/></App>);`);
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(包: string, width: number, 参: Record<string, unknown> = {}, 前置?: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ui22.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://ui22.test/x"); await page.addStyleTag({ content: 读全局样式() });
  if (前置) await page.evaluate(前置);
  await page.addScriptTag({ content: 包 });
  await page.evaluate((p) => (window as unknown as { __render: (x: unknown) => void }).__render(p), 参);
  return { page, errors };
}
const 四档 = [1440, 1280, 1024, 390];
const 关卡片 = (page: Page) => page.addStyleTag({ content: ".dl-cards{display:none}.dl-cards-on .ant-table{display:block}" });

it("T-0254 项目切换胶囊：长名字 5 颗，每颗不超出切换条、名字一行省略、「冷」标和阶段标不被裁", async () => {
  for (const w of 四档) {
    const { page, errors } = await 开(签包, w, { 切: true });
    try {
      await page.locator(".cd-pj-pill").first().waitFor();
      const r = await page.evaluate(() => {
        const 条 = document.querySelector(".cd-pj-pills")!.getBoundingClientRect(), 外 = document.querySelector("#box")!.getBoundingClientRect();
        const 当 = document.querySelector<HTMLElement>(".cd-pj-pill.on")!;
        const 当盒 = 当.getBoundingClientRect();
        const 标 = 当.querySelector<HTMLElement>(".cd-pj-st")!.getBoundingClientRect();
        const 名 = 当.querySelector<HTMLElement>(".cd-pj-nm")!;
        return { 条右: 条.right, 外右: 外.right, 当右: 当盒.right, 当左: 当盒.left, 条左: 条.left, 标右: 标.right, 标宽: 标.width, 名一行: 名.getBoundingClientRect().height < 24, 名省略: 名.scrollWidth > 名.clientWidth, 横溢: document.documentElement.scrollWidth - innerWidth };
      });
      expect(r.条右).toBeLessThanOrEqual(r.外右 + 0.5);
      expect(r.当右).toBeLessThanOrEqual(r.条右 + 0.5); expect(r.当左).toBeGreaterThanOrEqual(r.条左 - 0.5);
      expect(r.标右).toBeLessThanOrEqual(r.当右 + 0.5); expect(r.标宽).toBeGreaterThanOrEqual(24);
      expect(r.名一行).toBe(true); expect(r.名省略).toBe(true); expect(r.横溢).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0254 流程条右端：当前一步（已停留 N 天）不被右端出口盖住，出口整颗在条内", async () => {
  for (const w of 四档) {
    const { page, errors } = await 开(签包, w, { 流: true });
    try {
      await page.locator(".proj-stage-node").first().waitFor();
      await page.waitForTimeout(400); // 居中滚动落定（动画 / 字体）
      const r = await page.evaluate(() => {
        const 条 = document.querySelector(".proj-stage-nodes")!.getBoundingClientRect();
        const 出 = document.querySelector(".proj-stage-exit")?.getBoundingClientRect();
        const 当 = document.querySelector("[aria-current=step]")!.getBoundingClientRect();
        return { 条右: 条.right, 条左: 条.left, 出左: 出?.left ?? 条.right, 出右: 出?.right ?? 条.right, 当右: 当.right, 当左: 当.left, 横溢: document.documentElement.scrollWidth - innerWidth };
      });
      expect(r.出右).toBeLessThanOrEqual(r.条右 + 0.5);
      expect(r.当右).toBeLessThanOrEqual(r.出左 + 0.5);
      expect(r.当左).toBeGreaterThanOrEqual(r.条左 - 0.5);
      expect(r.横溢).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0255 只读 / 市场管理行：固定列「只能看」整字在格内（不右裁）", async () => {
  for (const w of 四档) {
    const { page, errors } = await 开(客户包, w, { 只能看: true });
    try {
      await 关卡片(page);
      await page.locator("tr.ant-table-row").first().waitFor();
      const r = await page.evaluate(() => [...document.querySelectorAll("tr.ant-table-row")].map((tr) => {
        const 字 = [...tr.querySelectorAll<HTMLElement>("span.muted.nowrap")].find((s) => s.textContent === "只能看")!;
        const 格 = 字.closest("td")!.getBoundingClientRect(), 盒 = 字.getBoundingClientRect();
        return { 字右: 盒.right, 格右: 格.right, 字左: 盒.left, 格左: 格.left, 视口: innerWidth, 溢: 字.scrollWidth - 字.clientWidth };
      }));
      for (const x of r) { expect(x.字右).toBeLessThanOrEqual(x.格右 + 0.5); expect(x.字左).toBeGreaterThanOrEqual(x.格左 - 0.5); expect(x.字右).toBeLessThanOrEqual(x.视口 + 0.5); expect(x.溢).toBeLessThanOrEqual(0); }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0278 客户列表每页条数：点选 50 条/页 → 记下并按 50 查；下次进页地址没带条数 → 按记的查一次", async () => {
  const { page } = await 开(客户包, 1280, { 总: 120 });
  try {
    await 关卡片(page);
    await page.locator(".ant-pagination .ant-select").first().click();
    await page.locator(".ant-select-item-option", { hasText: "50 条/页" }).click();
    expect(await page.evaluate(() => localStorage.getItem("list-size:customers"))).toBe("50");
    expect(await page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed ?? [])).toContainEqual(expect.stringContaining("pageSize=50"));
  } finally { await page.close(); }
  const 二 = await 开(客户包, 1280, { 总: 120 }, `localStorage.setItem("list-size:customers","50")`);
  try {
    await 二.page.waitForFunction(() => ((window as unknown as { __pushed?: string[] }).__pushed ?? []).length > 0);
    expect(await 二.page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed)).toEqual([expect.stringContaining("pageSize=50")]);
  } finally { await 二.page.close(); }
  const 三 = await 开(客户包, 1280, { 总: 120 }, `localStorage.setItem("list-size:customers","50")`);
  try { // 地址已带条数：不再恢复
    await 三.page.evaluate(() => history.replaceState(null, "", "/x?pageSize=20"));
    expect(await 三.page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed ?? [])).toHaveLength(1);
  } finally { await 三.page.close(); }
});

it("T-0252 选渠道弹层顶上「常用」行：点一下选上并收起；1440 / 390 都在视口内", async () => {
  for (const w of [1440, 390]) {
    const { page, errors } = await 开(渠道包, w);
    try {
      await page.locator(".ant-cascader").click();
      const 行 = page.getByRole("group", { name: "常用渠道" });
      await 行.waitFor();
      const 盒 = await 行.boundingBox();
      expect(盒!.x + 盒!.width).toBeLessThanOrEqual(w + 0.5);
      expect(await 行.locator(".chan-recent-i").count()).toBe(3);
      await 行.getByRole("button", { name: "乙渠道" }).click();
      expect(await page.evaluate(() => (window as unknown as { __chosen?: string }).__chosen)).toBe("k1");
      await 行.waitFor({ state: "hidden" });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
