// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：跟进计划整页铺满宽度、行是 .kit-row，手机动作收进「…」。
/**
 * 1214A-ui25：客户 / 项目页收尾，真组件 + 真全局 css 在 1440 / 1280 / 1024 / 390（流程条加量 360）各量一次。造数全是编的、不用日期。
 *   1 流程条（真 ProjectStages）：当前一步带「已停留 N 天」，长阶段名、三位数天数、窄宽都不压进出口
 *   2 T-0254 沟通元信息 / 只读沟通筛选栏：RecordView 渲不起来，直接挂真类名（结构由 ui25-sources 对源码守）+ 真全局 css
 */
import { readFileSync } from "node:fs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

vi.setConfig({ testTimeout: 90_000 }); // 每条要开好几张真页，CI 慢机默认 20 秒不够
let browser: Browser, 流包: string, 菜单包: string, 转让包: string, 页头包: string, 计划包: string;
const 桩: Plugin = { name: "ui25", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__pushed??=[]).push(u)},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,...p}){return <a {...p}/>}");
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/pick$/, "export const 搜客户=async()=>[{id:'x1',name:'某某客户',附注:null},{id:'x2',name:'某某集团二',附注:'乙'}];");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return null}");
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
  流包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ProjectStages from '@/app/(app)/projects/[id]/ProjectStages';import {字典of} from '@/lib/project/stage-dict';
    window.__render=(参)=>{const 典=字典of(true,{商机:[参.阶段名??'商机赢单赢得很长啊啊啊',null]});
      createRoot(document.getElementById('root')).render(<App><div id="box" style={{padding:'0 16px'}}>
      <div className="proj-stage-head"><ProjectStages 字典={典} 所在阶段="商机" 所在进程={典.节点们.商机[1]} 成功交付={false} 结局={null} 不摆阶段页签 停留天数={参.天} 动作={()=><button className="ant-btn">完成节点</button>} /></div></div></App>)};`);
  菜单包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Dropdown,Button} from 'antd';import {themeConfig} from '@/lib/theme';
    import {StartReviewButton} from '@/app/(app)/projects/[id]/CoachTopics';import {更多操作菜单} from '@/app/(app)/projects/[id]/project-menu';
    import LinkedCustomers from '@/app/(app)/customers/[id]/LinkedCustomers';
    const 数据={们:[],能发:true,填写人:null,负责人:null,项目名:'某某超长贸易进出口有限公司的长项目名称',当前节点:'方案敲定',待回复数:0,冻结:false,录音:null};
    const 项们=[{key:'transfer',字:'项目转让',注:'只转当前项目，客户不动'},{key:'release',字:'退回公海'},{key:'delete',字:'删除项目'}];
    const 更多=更多操作菜单({项目:{当前名:'某某项目',当前节点:'方案敲定',能建:true,开建(){},项们,忙:false},客户:[{key:'ct',label:'客户转让'}]});
    const 关联=[{id:'l1',otherId:'o1',otherName:'某某集团',note:'同一集团',看得到:true}];
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<ConfigProvider theme={themeConfig}><App><div style={{padding:'0 16px',minHeight:600,display:'flex',justifyContent:'flex-end',gap:8}}>
      {p.哪==='点评'&&<StartReviewButton 数据={数据} projectId="p1"/>}
      {p.哪==='更多'&&<Dropdown trigger={['click']} placement="bottomRight" menu={{items:更多,className:'rec-head-menu'}}><Button>更多操作</Button></Dropdown>}
      {p.哪==='关联'&&<div className="rec-page ui-v2" style={{width:320}}><LinkedCustomers customerId="c1" 关联们={关联} 只读={false} 起手 组织/></div>}
    </div></App></ConfigProvider>);`);
  转让包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import {themeConfig} from '@/lib/theme';
    import TransferDialog from '@/app/(app)/customers/TransferDialog';
    function W(){const [o,s]=React.useState(false);return <><button id="go" onClick={()=>s(true)}>转让</button>
      <TransferDialog open={o} onClose={()=>s(false)} 题="把客户转让给" 人们={[{value:'u1',label:'某某同事'},{value:'u2',label:'另一位同事'}]} 原因选项={['人员调整','其他']} 自己="me" 做={async()=>({ok:true})} /></>}
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider theme={themeConfig}><App><W/></App></ConfigProvider>);`);
  页头包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {PageHead} from '@/components/ui';import {条线范围Provider} from '@/lib/line-scope-client';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><条线范围Provider value={p.线}><div style={{padding:'0 16px'}}>
      <PageHead 条线范围={p.摆} title="客户" subtitle="全部客户" titleAside={<span className="cust-scope">客户 / 公海</span>} extra={<button className="ant-btn">新建客户</button>}/></div></条线范围Provider></App>);`);
  计划包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 天=864e5,iso=(ms)=>new Date(Date.now()+ms).toISOString(),各=(i,ms)=>({customerId:'c'+i,customerName:'某某客户'+i,ownerId:'me',ownerName:'小王',updatedAt:iso(0),...ms});
    const plans=[各(1,{id:'p1',subject:'电话回访报价',plannedAt:iso(2*36e5),method:'PHONE'}),各(2,{id:'p2',subject:'下周三前约好当面拜访',plannedAt:iso(天),method:'VISIT'})];
    const tasks=[各(3,{id:'t1',title:'发报价单',dueAt:iso(2*36e5)}),各(4,{id:'t2',title:'补合同附件',dueAt:iso(天)})];
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><div className="page-wrap"><PlansView plans={plans} tasks={tasks} done={[]} meId="me" 预选客户={null} 直接新建={false} 项目下一步={[{key:'n1',id:'x1',项目名:'某某项目',下一步:'约方案评审',时间:iso(天),能改下一步:false,ownerName:'小王'}]} /></div></App>);`);
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });
async function 开(包: string, width: number, 参: Record<string, unknown> = {}, 前置?: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: "Asia/Shanghai" }); if (参.固定) await page.clock.setFixedTime(参.固定 as number); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ui22.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://ui22.test/x"); await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: readFileSync(path.resolve("src/app/(app)/customers/[id]/detail-1210.css"), "utf8") }); // 页面里由 customers/[id]/page.tsx 引，这里照加
  if (前置) await page.evaluate(前置);
  await page.addScriptTag({ content: 包 });
  await page.evaluate((p) => (window as unknown as { __render: (x: unknown) => void }).__render(p), 参);
  return { page, errors };
}
const 四档 = [1440, 1280, 1024, 390];
const 流量 = (page: Page) => page.evaluate(() => {
  const 条 = document.querySelector(".proj-stage-nodes")!.getBoundingClientRect();
  const 出 = document.querySelector(".proj-stage-exit")?.getBoundingClientRect();
  const 当 = document.querySelector("[aria-current=step]")!.getBoundingClientRect();
  const 名 = document.querySelector<HTMLElement>("[aria-current=step] .proj-stage-name");
  return { 条左: 条.left, 条右: 条.right, 出左: 出?.left ?? 条.right, 出右: 出?.right ?? 条.right, 当左: 当.left, 当右: 当.right, 名省略: !!名 && 名.scrollWidth > 名.clientWidth, 横溢: document.documentElement.scrollWidth - innerWidth };
});

// 一档宽度一条用例（每条 6 页）：原来一条开 30 页，CI 慢机 20 秒跑不完
for (const w of [...四档, 360]) it(`流程条：当前一步带「已停留 N 天」，长阶段名 / 三位数天数都不压进出口、不被条左缘裁：宽 ${w}`, async () => {
  const 名们 = ["商机赢单赢得很长啊啊啊", "方案", "方案敲定与评审与签约前的风险评估全流程"];
  for (const 天 of [123, 7]) for (const 阶段名 of 名们) {
    const { page, errors } = await 开(流包, w, { 天, 阶段名 });
    try {
      await page.locator(".proj-stage-node").first().waitFor();
      await page.waitForTimeout(400); // 居中滚动落定（动画 / 字体 / 左右小箭头冒出来后重新居中）
      const r = await 流量(page);
      const 标 = `宽 ${w} / ${天} 天 / ${阶段名}`;
      expect(r.出右, 标).toBeLessThanOrEqual(r.条右 + 0.5);
      expect(r.当右, 标).toBeLessThanOrEqual(r.出左 + 0.5);
      expect(r.当左, 标).toBeGreaterThanOrEqual(r.条左 - 0.5);
      expect(r.横溢, 标).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/** RecordView 整个渲不起来（几十个服务端动作和上下文）：只摆沟通时间线那一块的真类名，结构同 RecordView 的 筛选条 / FollowItem（ui25-sources 守源码里这些类名还在） */
const 沟通页 = (汇总: boolean, 长: string) => {
  const 签 = ["全部", "电话", "微信", "拜访", "邮件", "会议", "提醒", "任务", "其他", "签约记录"].map((t, i) => `<button type="button" class="rec-chip${i === 0 ? " rec-chip-on" : ""}" aria-pressed="${i === 0}">${t}</button>`).join("");
  const 条 = (i: number) => 汇总
    ? `<div class="rec-tl-item rec-sum-item"><div class="rec-tl-dot"></div><div class="rec-tl-body"><div class="rec-tl-head"><span class="rec-sum-type">电话</span><span class="rec-tl-time">12-01 10:00</span></div><div class="rec-sum-title">${长}</div><div class="rec-tl-content">内容</div><div><span class="rec-sum-proj">项目：${长}</span></div><div class="rec-tl-meta"><span>${长.slice(0, 8)}</span><span>时长 3 分钟</span><span>${长.slice(0, 14)}（销售总监）</span><span>参与人：${长}</span><span>截止 12-02 10:00</span></div></div></div>`
    : `<div class="rec-tl-item"><div class="rec-tl-dot"></div><div class="rec-tl-body"><div class="rec-tl-head"><span class="rec-tl-type">电话</span><span class="rec-tl-title">· ${长}</span><span class="rec-tl-order">关联商机：${长}</span><span class="rec-tl-when">12-01 10:00</span></div><div class="rec-tl-content">内容${i}</div><div class="rec-tl-meta"><span>时长 3 分钟</span><span>${长.slice(0, 14)}（销售总监）</span><span>参与人：${长}</span><span>截止 12-02 10:00</span><span style="margin-left:auto">${长.slice(0, 8)}</span></div></div></div>`;
  return `<div class="rec-page ui-v2"><section class="${汇总 ? "rec-col rec-col-blocks rec-sum" : "rec-col rec-card"}" id="sec"><div class="rec-filters">${签}</div><div class="rec-tl">${条(1)}${条(2)}</div></section></div>`;
};
const 沟通包 = "window.__render=(p)=>{document.getElementById('root').innerHTML=p.html}";

it("T-0254 沟通元信息 / 只读沟通筛选栏：元信息折行不裁、不横溢；筛选胶囊一行、整颗在高度内、能滑到最后一颗", async () => {
  for (const w of [...四档, 360]) for (const 汇总 of [true, false]) for (const 长 of ["某某超长贸易进出口有限公司的长项目名称某某超长贸易进出口有限公司的长项目名称", "甲"]) {
    const { page, errors } = await 开(沟通包, w, { html: 沟通页(汇总, 长) });
    const 标 = `宽 ${w} / ${汇总 ? "只读汇总" : "普通"} / ${长.length} 字`;
    try {
      await page.locator(".rec-tl-meta").first().waitFor();
      const r = await page.evaluate(() => {
        const 体 = document.querySelector<HTMLElement>(".rec-tl-body")!.getBoundingClientRect();
        const 栏 = document.querySelector<HTMLElement>(".rec-filters")!;
        const 栏盒 = 栏.getBoundingClientRect();
        const 签们 = [...栏.querySelectorAll<HTMLElement>(".rec-chip")].map((c) => { const b = c.getBoundingClientRect(); return { 左: b.left, 右: b.right, 高: b.height, 上: b.top, 下: b.bottom, 字高: c.scrollHeight - c.clientHeight }; });
        const 元们 = [...document.querySelectorAll<HTMLElement>(".rec-tl-meta")].map((m) => {
          const 盒 = m.getBoundingClientRect();
          return { 右: 盒.right, 溢: m.scrollWidth - m.clientWidth, 子溢出: [...m.children].some((c) => c.getBoundingClientRect().right > 体.right + 0.5 || c.getBoundingClientRect().left < 体.left - 0.5) };
        });
        const 商机 = document.querySelector<HTMLElement>(".rec-tl-order");
        const 头 = document.querySelector<HTMLElement>(".rec-tl-head")!.getBoundingClientRect();
        const 时 = document.querySelector<HTMLElement>(".rec-tl-time, .rec-tl-when")!.getBoundingClientRect();
        栏.scrollLeft = 栏.scrollWidth;
        const 末 = 栏.querySelector<HTMLElement>(".rec-chip:last-child")!.getBoundingClientRect();
        return { 体右: 体.right, 栏左: 栏盒.left, 栏右: 栏盒.right, 栏上: 栏盒.top, 栏下: 栏盒.bottom, 签们, 元们, 末右: 末.right, 商机宽: 商机?.getBoundingClientRect().width ?? 0, 商机字号: 商机 ? parseFloat(getComputedStyle(商机).fontSize) : 0, 头右: 头.right, 时右: 时.right, 横溢: document.documentElement.scrollWidth - innerWidth };
      });
      for (const m of r.元们) { expect(m.溢, 标).toBeLessThanOrEqual(0); expect(m.子溢出, 标).toBe(false); expect(m.右, 标).toBeLessThanOrEqual(r.体右 + 0.5); }
      for (const c of r.签们) { expect(c.高, 标).toBeLessThanOrEqual(34); expect(c.字高, 标).toBeLessThanOrEqual(0); expect(c.上, 标).toBeGreaterThanOrEqual(r.栏上 - 0.5); expect(c.下, 标).toBeLessThanOrEqual(r.栏下 + 0.5); }
      expect(r.签们[0].左, 标).toBeGreaterThanOrEqual(r.栏左 - 0.5); // 最左一颗不被裁
      expect(r.末右, 标).toBeLessThanOrEqual(r.栏右 + 0.5); // 滑到头最后一颗整颗在栏内
      expect(new Set(r.签们.map((c) => Math.round(c.上))).size, `${标} 胶囊一行`).toBe(1);
      if (!汇总 && r.商机宽) expect(r.商机宽, `${标} 关联商机至少留 7em`).toBeGreaterThanOrEqual(r.商机字号 * 7 - 1);
      if (!汇总) expect(r.时右, `${标} 时间钉在条内`).toBeLessThanOrEqual(r.头右 + 0.5);
      expect(r.横溢, 标).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0257 详情页「发起点评」「更多操作」菜单和「关联组织」展开的选项：选项圆角 ≥ 8、悬停底不是尖角块，弹层仍是浮层圆角、没有蓝色聚焦框", async () => {
  for (const w of [1440, 390]) for (const 哪 of ["点评", "更多", "关联"]) {
    const { page, errors } = await 开(菜单包, w, { 哪 });
    try {
      if (哪 === "关联") { await page.locator(".ant-select").click(); await page.keyboard.type("某"); await page.locator(".ant-select-item-option").first().waitFor(); await page.locator(".ant-select-item-option").first().hover(); }
      else { await page.getByRole("button").first().click(); await page.locator(".ant-dropdown-menu-item").first().waitFor(); await page.locator(".ant-dropdown-menu-item").first().hover(); }
      const r = await page.evaluate((关联) => {
        const 项们 = [...document.querySelectorAll<HTMLElement>(关联 ? ".ant-select-item-option" : ".ant-dropdown-menu-item")];
        const 弹 = getComputedStyle(document.querySelector(关联 ? ".ant-select-dropdown" : ".ant-dropdown-menu")!);
        return { 数: 项们.length, 项圆角: 项们.map((x) => parseFloat(getComputedStyle(x).borderTopLeftRadius)), 弹圆角: parseFloat(弹.borderTopLeftRadius), 轮廓: 项们.map((x) => getComputedStyle(x).outlineStyle), 项右: Math.max(...项们.map((x) => x.getBoundingClientRect().right)) };
      }, 哪 === "关联");
      const 标 = `宽 ${w} / ${哪}`;
      expect(r.数, 标).toBeGreaterThan(0);
      for (const c of r.项圆角) expect(c, 标).toBeGreaterThanOrEqual(8);
      expect(r.弹圆角, 标).toBeGreaterThanOrEqual(10);
      expect(r.轮廓.every((o) => o === "none"), 标).toBe(true);
      expect(r.项右, 标).toBeLessThanOrEqual(w + 0.5);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0257 转让弹窗打开后（鼠标 / 键盘打开）：焦点留在弹窗里，刚打开没有蓝边 / 蓝晕，人一动手（键盘）焦点环恢复", async () => {
  for (const w of [1440, 390]) for (const 键盘 of [false, true]) {
    const { page, errors } = await 开(转让包, w);
    try {
      if (键盘) { await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); } else await page.locator("#go").click();
      await page.locator(".ant-modal").waitFor();
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const 活 = document.activeElement as HTMLElement | null;
        const 选 = document.querySelector<HTMLElement>(".cu-tr .ant-select");
        const 选样 = 选 ? getComputedStyle(选) : null;
        const 可见轮廓 = [...document.querySelectorAll(".ant-modal-root *")].filter((e) => { const c = getComputedStyle(e); return c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0; }).length;
        return { 类: 选?.className, 活可见: 活?.matches(":focus-visible"), 有可见: 选?.matches(":has(input:focus-visible)"), 在弹窗里: !!活?.closest(".ant-modal-root"), 影: 选样?.boxShadow ?? "none", 边: 选样?.borderColor ?? "", 可见轮廓 };
      });
      const 标 = `宽 ${w} / ${键盘 ? "键盘" : "鼠标"}打开 ${JSON.stringify(r)}`;
      expect(r.在弹窗里, 标).toBe(true); // 焦点锁还在
      expect(r.在弹窗里, 标).toBe(true); // 焦点锁还在
      expect(r.影, 标).toBe("none"); expect(r.边, 标).not.toBe("rgb(10, 102, 216)"); expect(r.可见轮廓, 标).toBe(0);
      await page.keyboard.press("ArrowDown"); // 人一动手（键盘）就恢复焦点环，键盘用户看得见焦点在哪
      expect(await page.evaluate(() => getComputedStyle(document.querySelector(".cu-tr .ant-select")!).boxShadow), 标).not.toBe("none");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-0275 条线总管理页头只读徽章：有值才摆；手机宽放不下就换行不裁、不横溢、不压到右边按钮；没值 / 页不要时不出", async () => {
  const 长线 = "某某超长业务线名称".repeat(4);
  for (const w of [...四档, 360]) for (const 线 of ["内贸", 长线, null]) for (const 摆 of [true, false]) {
    const { page, errors } = await 开(页头包, w, { 线, 摆 });
    const 标 = `宽 ${w} / ${线?.length ?? "无"} / 摆 ${摆}`;
    try {
      await page.locator(".page-head h1").waitFor();
      const r = await page.evaluate(() => {
        const 章 = document.querySelector<HTMLElement>(".line-scope-badge");
        const 头 = document.querySelector(".page-head")!.getBoundingClientRect();
        const 钮 = document.querySelector(".page-head-a")!.getBoundingClientRect();
        const 盒 = 章?.getBoundingClientRect();
        const c = 章 ? getComputedStyle(章) : null;
        return { 有: !!章, 字: 章?.textContent ?? "", 溢: 章 ? 章.scrollWidth - 章.clientWidth : 0, 右: 盒?.right ?? 0, 左: 盒?.left ?? 0, 下: 盒?.bottom ?? 0, 上: 盒?.top ?? 0, 头右: 头.right, 头左: 头.left, 钮左: 钮.left, 钮上: 钮.top, 钮下: 钮.bottom, 边: c?.borderTopStyle ?? "none", 折行: c?.whiteSpace ?? "", 横溢: document.documentElement.scrollWidth - innerWidth };
      });
      expect(r.有, 标).toBe(!!(线 && 摆));
      if (r.有) {
        expect(r.字, 标).toBe(`当前范围：${线}`);
        expect(r.溢, 标).toBeLessThanOrEqual(0); expect(r.左, 标).toBeGreaterThanOrEqual(r.头左 - 0.5); expect(r.右, 标).toBeLessThanOrEqual(r.头右 + 0.5);
        expect(r.边, 标).toBe("none"); expect(r.折行, 标).toBe("normal");
        const 同行 = r.上 < r.钮下 && r.下 > r.钮上; // 和右边按钮在同一水平带时不能压到它
        if (同行) expect(r.右, 标).toBeLessThanOrEqual(r.钮左 + 0.5);
      }
      expect(r.横溢, 标).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

const 固定周三 = (() => { const d = new Date(); d.setHours(10, 0, 0, 0); d.setDate(d.getDate() + ((3 - d.getDay() + 7) % 7)); return d.getTime(); })(); // 按真实现在推到某个星期三 10 点，不写日历日期

it("T-0261 计划页：计划行和待办行悬停出的「编辑 / 删除」位置、大小一致；内容铺满容器；手机不横溢", async () => {
  for (const w of [...四档, 360]) {
    // 真页面里这页坐在带内边距的纸上（UI-1226 我们的样子 §1），清单行左右各外扩 8px 落在内边距里；夹具照给，横溢仍按 0 判
    const { page, errors } = await 开(计划包, w, { 固定: 固定周三 }, "document.getElementById('root').style.padding='0 16px'");
    try {
      await page.locator(".kit-row").first().waitFor();
      const 取 = async (名: string) => {
        const 行 = page.locator(".kit-row", { hasText: 名 }).first();
        if (w <= 767) await 行.getByRole("button", { name: /^更多操作/ }).click(); else await 行.hover();
        await page.waitForTimeout(350); // 悬停出钮有 0.1 秒渐显
        return 行.evaluate((el, w宽) => {
          const 动 = el.querySelector<HTMLElement>(".kit-row-acts")!;
          const 钮们 = [...动.querySelectorAll("button")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
          const 行盒 = el.getBoundingClientRect(), 动盒 = 动.getBoundingClientRect();
          return { 透明: parseFloat(getComputedStyle(动).opacity), 钮们, 右距: Math.round((w宽 <= 767 ? 行盒.right : el.querySelector(".kit-row-when")!.getBoundingClientRect().left) - 动盒.right), 动宽: Math.round(动盒.width), 底: getComputedStyle(el).backgroundColor, 动在行内: 动盒.left >= 行盒.left - 0.5 && 动盒.right <= 行盒.right + 0.5 };
        }, w);
      };
      const 计 = await 取("电话回访报价"), 办 = await 取("发报价单"), 计2 = await 取("下周三前约好当面拜访");
      const 标 = `宽 ${w}`;
      for (const x of [计, 办, 计2]) { expect(x.透明, 标).toBe(1); expect(x.钮们.length, 标).toBe(2); expect(x.动在行内, 标).toBe(true); }
      expect(办.钮们, 标).toEqual(计.钮们); expect(办.右距, 标).toBe(计.右距); expect(办.动宽, 标).toBe(计.动宽); expect(办.底, 标).toBe(计.底);
      expect(计2.右距, 标).toBe(计.右距);
      const 宽 = await page.evaluate(() => { const p = document.querySelector<HTMLElement>(".plans-page")!, f = p.parentElement!, c = getComputedStyle(f); return { 页: p.getBoundingClientRect().width, 容器: f.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), 横溢: document.documentElement.scrollWidth - innerWidth }; });
      expect(Math.abs(宽.页 - 宽.容器), 标).toBeLessThanOrEqual(1); expect(宽.横溢, 标).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
