/**
 * 看板左右滑动条挪到列头上面（T-1177）：项目看板、客户属性看板的真组件；看板最底下那根收起。
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "board-slider", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){(window.__去||=[]).push(u)},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "", 好));
  stub(/project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${好};export const 编辑项目=f,改项目画像Action=f,勾项目交付=f,补填项目底价=f;`);
  stub(/assign-actions$/, `const f=${好};export const 分配线索=f,自动分配线索=f,撤销自动分配=f,批量自动分配=f,分配候选人=async()=>({月:'2026-11',人:[]}),我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});`);
  stub(/blocker-actions$/, `const f=${好};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>null;");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),再看项目页一列=async()=>({ok:true,行:[],总:0}),项目标签筛选项=async()=>[];");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 图 = process.env.BOARD_SHOTS;
const 壳 = "<div class='shell has-ai-fab'><aside class='rail'></aside><main class='main app-content'><div id='root'></div></main></div>";
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Projects from '@/app/(app)/projects/ProjectsView';import CustomerBoard from '@/app/(app)/customers/CustomerBoard';import {themeConfig} from '@/lib/theme';import {PageHead} from '@/components/ui';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 节点=['需求沟通','方案报价','样品测试','商务谈判','合同签订','生产交付','验收回款','长期维护'];
    const 名=['智能仓储改造','产线视觉检测','冷链监控平台','门店数字化','园区能耗管理','设备联网升级','质量追溯系统','包装线扩产'];
    const 人=['王磊','李娜','张伟','陈静','刘洋','赵敏'];
    const 客=['示例甲公司','示例乙集团','示例丙科技','示例丁制造','示例戊物流'];
    const 列们=(数)=>数.map((n,k)=>({列:'节点'+k,名:节点[k%8],色:'线索',阶段:'线索',空态:'还没有',数:n,合计:n?[{币种:'CNY',合计:(k+1)*86000+n*3500}]:[],
      行:Array.from({length:n},(_,i)=>({id:'p'+k+'_'+i,name:名[(k+i)%8],customerId:'c'+i,customerName:客[(k*2+i)%5],ownerId:'u0',ownerName:人[(k+i)%6],phase:'线索',node:节点[k%8],result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:18000+((k*7+i*13)%40)*4200,currency:'CNY',updatedAt:new Date(0).toISOString()}))}));
    const root=createRoot(document.getElementById('root'));
    const 包一层=(子)=><ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>{子}</BusinessProvider></App></ConfigProvider>;
    window.__画=(o)=>root.render(包一层(<Projects 行={[]} 列={列们(o.数)} 每列={{}} 总数={o.数.reduce((a,b)=>a+b,0)} 页={1} 每页={20} users={[{id:'u0',name:'王磊',email:'a'}]}
        filters={{keyword:'',ownerId:'',pool:'',phase:''}} 企业版/>));
    const 属性=['直接客户','经销代理','系统集成','设备厂商','终端工厂','政府单位','大专院校','海外客户','合作伙伴','其他渠道'];
    window.__客户=()=>root.render(包一层(<><PageHead title="客户"/><div className="list wmod list-wmod"><CustomerBoard 行们={属性.flatMap((a,k)=>Array.from({length:(k%3)+1},(_,i)=>({id:'k'+k+'_'+i,name:客[(k+i)%5]+['华东','华南','北方'][i],shortName:'',customerAttr:a,level:'ABC'[(k+i)%3],customerStatus:['跟进中','已成交','待激活'][(k+i)%3],salesOwnerName:人[(k+i*2)%6],pool:false})))}
        字典={属性.map((name)=>({name,active:true}))} 加载中={false} 页={1} 每页={100} 总数={20} 翻页={()=>{}} 去={()=>{}}/></div></>));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 看: "项目" | "客户", 数 = [6, 9, 4, 3, 5, 2, 7, 1]): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 }, hasTouch: false });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://sb.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><html><body>${壳}</body></html>` }));
  await page.goto("http://sb.test/projects");
  await page.evaluate(() => { try { localStorage.setItem("projects-view", JSON.stringify("看板")); } catch { /* 默认 */ } });
  await page.addStyleTag({ content: 读全局样式() + 读样式文件("dark.css") });
  if (w < 768) await page.addStyleTag({ content: ".rail{display:none}" });
  await page.addScriptTag({ content: 包 });
  await page.evaluate(([看, 数]) => { const W = window as unknown as { __画: (x: object) => void; __客户: () => void }; if (看 === "客户") W.__客户(); else W.__画({ 数 }); }, [看, 数] as const);
  await page.locator(".pipe").waitFor();
  return { page, errors };
}
const 左 = (page: Page) => page.locator(".pipe").evaluate((el) => Math.round(el.scrollLeft));
const 块 = async (page: Page) => (await page.locator(".pipe-slider-thumb").boundingBox())!;

for (const 看 of ["项目", "客户"] as const) for (const w of [1366, 1024]) {
  it(`${看}看板 ${w}：滑动条在列头上面、只有这一根；拖、点轨道、键盘、看板自己滚都同步`, async () => {
    const { page, errors } = await 开(w, 看);
    try {
      const 条 = page.locator(".pipe-slider");
      await 条.waitFor();
      const b = (await 条.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(16);
      expect(b.y + b.height).toBeLessThanOrEqual((await page.locator(".pipe-col").first().boundingBox())!.y);
      expect(await page.locator(".pipe").evaluate((el) => [getComputedStyle(el).scrollbarWidth, (el as HTMLElement).offsetHeight - el.clientHeight])).toEqual(["none", 0]);
      expect(await 条.getAttribute("aria-controls")).toBe(await page.locator(".pipe").getAttribute("id"));
      expect(await 条.getAttribute("aria-valuenow")).toBe("0");
      const [见, 总] = await page.locator(".pipe").evaluate((el) => [el.clientWidth, el.scrollWidth]);
      expect((await 块(page)).width / b.width).toBeCloseTo(见 / 总, 2);
      // 拖滑块：看板跟着走
      const t = await 块(page);
      await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
      await page.mouse.down();
      await page.mouse.move(t.x + t.width / 2 + 100, t.y + t.height / 2, { steps: 4 });
      await page.mouse.up();
      expect(Math.abs((await 左(page)) - (100 * 总) / b.width)).toBeLessThan(3);
      // 点轨道右头跳到头
      await page.mouse.click(b.x + b.width - 2, b.y + b.height / 2);
      expect(await 左(page)).toBe(总 - 见);
      await expect.poll(() => 条.getAttribute("aria-valuenow")).toBe("100");
      await 条.press("Home"); expect(await 左(page)).toBe(0);
      await 条.press("ArrowRight"); expect(await 左(page)).toBeGreaterThan(200);
      await 条.press("ArrowLeft"); expect(await 左(page)).toBe(0);
      await 条.press("End"); expect(await 左(page)).toBe(总 - 见);
      // 看板自己滚（触控板、Shift+滚轮、「还有 N 列」）：滑块跟着走
      await page.locator(".pipe").evaluate((el) => { el.scrollLeft = 0; });
      await expect.poll(async () => Math.round((await 块(page)).x - b.x)).toBe(0);
      await page.locator(".pipe").evaluate((el) => { el.scrollLeft = 150; });
      await expect.poll(async () => Math.abs((await 块(page)).x - b.x - (150 * b.width) / 总)).toBeLessThan(1.5);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("页面往下滚：滑动条钉在顶上，仍然点得中", async () => {
  const { page, errors } = await 开(1366, "项目", [40, 30, 20, 12, 9, 8, 7, 6]);
  try {
    await page.evaluate(() => window.scrollTo(0, 800));
    await expect.poll(async () => Math.round((await page.locator(".pipe-slider").boundingBox())!.y)).toBe(0);
    const b = (await page.locator(".pipe-slider").boundingBox())!;
    if (图) await page.screenshot({ path: `${图}/项目-1366-滚下去.png` });
    await page.mouse.click(b.x + b.width - 2, b.y + 8);
    expect(await 左(page)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有横向溢出不占位；手机不摆；按住空白处能拖着走", async () => {
  const 少 = await 开(1366, "项目", [2, 1]);
  try { expect(await 少.page.locator(".pipe-slider").count()).toBe(0); } finally { await 少.page.close(); }
  const 手机 = await 开(390, "项目");
  try {
    expect(await 手机.page.locator(".pipe-slider").isVisible()).toBe(false);
    expect(await 手机.page.locator(".pipe").evaluate((el) => getComputedStyle(el).scrollbarWidth)).not.toBe("none");
  } finally { await 手机.page.close(); }
  const { page } = await 开(1366, "项目", [1, 1, 1, 1, 1, 1, 1, 1]);
  try {
    await page.locator(".pipe-slider").waitFor();
    const c = (await page.locator(".pipe-col").nth(2).boundingBox())!;
    await page.mouse.move(c.x + 20, c.y + c.height - 6);
    await page.mouse.down();
    await page.mouse.move(c.x - 100, c.y + c.height - 6, { steps: 4 });
    await page.mouse.up();
    expect(await 左(page)).toBe(120);
  } finally { await page.close(); }
});

it("客户属性看板：离开再回来，横向位置还在", async () => {
  const { page } = await 开(1366, "客户");
  try {
    await page.locator(".pipe").evaluate((el) => { el.scrollLeft = 300; });
    await expect.poll(() => page.evaluate(() => Object.values(sessionStorage).join(""))).toContain('"x":300');
    await page.evaluate(() => (window as unknown as { __画: (x: object) => void }).__画({ 数: [1] }));
    await page.locator(".cust-board").waitFor({ state: "detached" });
    await page.evaluate(() => (window as unknown as { __客户: () => void }).__客户());
    await expect.poll(() => 左(page)).toBe(300);
  } finally { await page.close(); }
});

it("深色：滑动条看得见（轨道、滑块和底色分得开）、能拖", async () => {
  const { page } = await 开(1366, "项目");
  try {
    await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; });
    const 条 = page.locator(".pipe-slider");
    await 条.waitFor();
    const 色 = await 条.evaluate((el) => [el, el.querySelector(".pipe-slider-track")!, el.querySelector(".pipe-slider-thumb")!].map((e) => getComputedStyle(e).backgroundColor));
    expect(new Set(色).size).toBe(3);
    expect(色).not.toContain("rgba(0, 0, 0, 0)");
    expect((await 块(page)).height).toBeGreaterThanOrEqual(6);
    const t = await 块(page);
    await page.mouse.move(t.x + 20, t.y + 3);
    await page.mouse.down();
    await page.mouse.move(t.x + 120, t.y + 3, { steps: 4 });
    await page.mouse.up();
    expect(await 左(page)).toBeGreaterThan(100);
    // 拖完拿着焦点，也不叠全站的焦点灰底（看着像多一条带子）
    expect(await 条.evaluate((el) => { (el as HTMLElement).focus(); return getComputedStyle(el).backgroundImage; })).toBe("none");
    if (图) await page.screenshot({ path: `${图}/项目-1366-深色.png` });
  } finally { await page.close(); }
});

it.runIf(图)("出图", async () => {
  for (const [看, w] of [["项目", 1366], ["项目", 1920], ["客户", 1366], ["客户", 1920]] as const) {
    const { page } = await 开(w, 看);
    try {
      await page.locator(".pipe-slider").or(page.locator(".pipe")).first().waitFor();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${图}/${看}-${w}.png` });
    } finally { await page.close(); }
  }
}, 60_000);

// 审查丙拿不准 2：贴顶的滑动条底色不能透出下面卡片的字；手机不摆这一条
for (const 深 of [false, true]) {
  it(`${深 ? "深色" : "玻璃"}：滑动条底是实色，往下滚盖得住卡片；手机不摆`, async () => {
    const { page } = await 开(1366, "项目", [30, 30, 30, 30, 30]);
    try {
      if (深) await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
      await page.evaluate(() => window.scrollTo(0, 600));
      const 底 = await page.locator(".pipe-slider").evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(底).toMatch(/^rgb\(/);
      await page.setViewportSize({ width: 390, height: 800 });
      expect(await page.locator(".pipe-slider").isVisible()).toBe(false);
    } finally { await page.close(); }
  });
}
