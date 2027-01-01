import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";
/* T-0912 / T-0915：阶段条不露半个字（X6）、客户回收不重复标题且长说明收起（12、14） */
let browser: Browser, 阶段包: string;
/* 名单露没露着由 window.__露着 定；项目详情只是 ProjectZone 的另一半，这里不画 */
const 桩: Plugin = { name: "t0912", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/ProjectDetail$/, "export default ()=>null;");
  stub(/lib\/middle-pane$/, "export const useMiddlePane=()=>({露着:!!window.__露着,抽屉开着:false,收(){},放(){}});");
  stub(/^next\/navigation$/, "export const useRouter=()=>({replace(){},push(){},prefetch(){}}),usePathname=()=>'/customers/a',useSearchParams=()=>new URLSearchParams('');");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,...p}){return <a {...p} onClick={(e)=>{e.preventDefault();window.__去=p.href}}/>};export const useLinkStatus=()=>({pending:false});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 读 = (p: string) => readFileSync(p, "utf8");
beforeAll(async () => {
  阶段包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {企业版字典 as 典} from '@/lib/project-core/stage-dict';
    import ProjectStages from '@/app/(app)/projects/[id]/ProjectStages';
    import {ProjectSwitch} from '@/app/(app)/customers/[id]/ProjectZone';import PaneToggle from '@/components/PaneToggle';import BackToList from '@/components/BackToList';
    let root;const 画=(e)=>(root||=createRoot(document.getElementById('root'))).render(e);
    window.__阶段=({第=0,...p})=>画(<ProjectStages 字典={典} 所在进程={典.节点们.商机[第]} {...p}/>);
    window.__步数=典.节点们.商机.length;
    window.__返回行=(露)=>{window.__露着=露;画(<div className='back-to-list-row' data-露={String(露)}><PaneToggle 栏='roster' 位置='主区'/><BackToList/></div>)};
    window.__项目排=(名们)=>画(<div className='rec-zone'><div className='cd-proc'><div style={{display:'flex'}}><ProjectSwitch 数据={{customerId:'a',页签们:名们.map((name,i)=>({id:'p'+i,name,节点:'方案报价',阶段:'商机',结局:null})),锁数:0,当前:null}} 当前id='p0'/></div></div></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, plugins: [桩], write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function 开(宽: number, 视口 = 1440, 触屏 = false) {
  const page = await browser.newPage({ viewport: { width: 视口, height: 800 }, ...(触屏 ? { hasTouch: true, isMobile: true } : {}) });
  await page.setContent(`<meta charset='utf-8'><div id='root' style='width:${宽}px'></div>`);
  await page.addStyleTag({ content: 读全局样式() + 读("src/app/(app)/customers/[id]/detail-1210.css") + 读("src/app/(app)/settings/settings.css") });
  await page.addScriptTag({ content: 阶段包 });
  return page;
}

it("阶段条：滑到任意位置，被切到一半的那步都不显字，整格露出的照常显", async () => {
  const page = await 开(420);
  try {
    await page.evaluate((p) => (window as unknown as { __阶段: (p: object) => void }).__阶段(p), { 所在阶段: "商机", 结局: null, 成功交付: false, 不摆阶段页签: true, 停留天数: 3 });
    await page.locator(".proj-stage-exit").waitFor();
    // 人动过手以后才不再自动居中
    await page.locator(".proj-stage-nodes").dispatchEvent("pointerdown");
    let 切过 = 0;
    for (const x of [0, 25, 50, 75, 100, 130, 160, 200]) {
      const r = await page.evaluate(async (x) => {
        const ol = document.querySelector<HTMLElement>(".proj-stage-nodes")!;
        ol.scrollLeft = x;
        await new Promise((ok) => setTimeout(ok, 350));
        const { left: 左, right: 边 } = ol.getBoundingClientRect(), 右 = document.querySelector(".proj-stage-exit")!.getBoundingClientRect().left;
        return [...ol.querySelectorAll(".proj-stage-node:not([aria-current]) .proj-stage-name")].map((e) => { const b = e.getBoundingClientRect(); return { 半: (b.right > 右 + 1 && b.left < 边) || (b.left < 左 - 1 && b.right > 左), 显: getComputedStyle(e).opacity }; });
      }, x);
      for (const n of r) { expect(n.显, `滑到 ${x}`).toBe(n.半 ? "0" : "1"); if (n.半) 切过++; }
    }
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/T-0912-stage.png`, clip: { x: 0, y: 0, width: 560, height: 120 } });
    expect(切过, "确实量到过被切的格").toBeGreaterThan(0);
  } finally { await page.close(); }
});

it("阶段条：原来被切掉的那步变成当前（往前推、退回都一样），名字和勾都照常显", async () => {
  const page = await 开(420);
  try {
    const 画 = (第: number) => page.evaluate((第) => (window as unknown as { __阶段: (p: object) => void }).__阶段({ 第, 所在阶段: "商机", 结局: null, 成功交付: false, 不摆阶段页签: true, 停留天数: 3 }), 第);
    const 步数 = await page.evaluate(() => (window as unknown as { __步数: number }).__步数);
    let 量过 = 0;
    for (const 向 of [1, -1]) for (let i = 0; i < 步数; i++) {
      const 下 = i + 向;
      if (下 < 0 || 下 >= 步数) continue;
      await 画(i);
      await page.waitForFunction((i) => document.querySelectorAll(".proj-stage-node")[i]?.hasAttribute("aria-current"), i);
      // 人把下一步滑到只露半格，再推进 / 退回
      const 切 = await page.evaluate(async (下) => {
        const ol = document.querySelector<HTMLElement>(".proj-stage-nodes")!, 格 = ol.querySelectorAll<HTMLElement>(".proj-stage-node")[下];
        ol.dispatchEvent(new Event("pointerdown"));
        for (let x = 0; x <= ol.scrollWidth - ol.clientWidth; x += 10) {
          ol.scrollLeft = x;
          await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
          if (格.hasAttribute("data-cut")) return true;
        }
        return false;
      }, 下);
      if (!切) continue;
      量过++;
      await 画(下);
      await page.waitForFunction((下) => document.querySelectorAll(".proj-stage-node")[下]?.hasAttribute("aria-current"), 下);
      await page.waitForTimeout(700);
      const 今 = await page.evaluate(() => { const 格 = document.querySelector(".proj-stage-node[aria-current]")!; return { 切: 格.hasAttribute("data-cut"), 显: getComputedStyle(格.querySelector(".proj-stage-name")!).opacity }; });
      expect(今, `第 ${i} 步到第 ${下} 步`).toEqual({ 切: false, 显: "1" });
    }
    expect(量过, "两个方向都量到过").toBeGreaterThan(1);
  } finally { await page.close(); }
});

it("返回行：名单收起、放回一样高，不推下面；手机上那颗点击面积仍是 44", async () => {
  for (const [视口, 触屏, 边] of [[1280, false, 28], [1280, true, 44], [390, true, 44]] as const) {
    const page = await 开(视口, 视口, 触屏);
    try {
      const 高: number[] = [];
      for (const 露 of [true, false]) {
        await page.evaluate((露) => (window as unknown as { __返回行: (露: boolean) => void }).__返回行(露), 露);
        await page.locator(`.back-to-list-row[data-露=${露}]`).waitFor();
        高.push((await page.locator(".back-to-list-row").boundingBox())!.height);
      }
      expect(高[1], `${视口} 触屏 ${触屏}`).toBe(高[0]);
      const 框 = await page.locator(".back-to-list-row > .pane-toggle").boundingBox(); expect({ width: Math.round(框!.width), height: Math.round(框!.height) }).toEqual({ width: 边, height: 边 });
    } finally { await page.close(); }
  }
});

it("「怎么算」展开行：手机和触屏宽屏都高 44，鼠标宽屏不变", async () => {
  for (const [视口, 触屏, 高] of [[1280, false, 28], [1280, true, 44], [390, false, 44]] as const) {
    const page = await 开(视口, 视口, 触屏);
    try {
      await page.evaluate(() => { document.getElementById("root")!.innerHTML = "<details class='set-more'><summary>怎么算</summary><p>说明</p></details>"; });
      expect((await page.locator("summary").boundingBox())!.height, `${视口} 触屏 ${触屏}`).toBe(高);
    } finally { await page.close(); }
  }
});

it("项目排：两个超长项目名各自省略，字和阶段都不出自己那颗，第二颗点得到", async () => {
  for (const 宽 of [200, 260, 340, 480, 700]) {
    const page = await 开(宽);
    try {
      await page.evaluate(() => (window as unknown as { __项目排: (名们: string[]) => void }).__项目排(["一", "二"].map((x) => `项目${x}${"超长项目名字".repeat(6)}`)));
      await page.locator(".cd-pj-pill").nth(1).waitFor();
      const 们 = await page.evaluate(() => [...document.querySelectorAll(".cd-pj-pill")].map((e) => { const r = (x: Element) => x.getBoundingClientRect(), 名 = e.querySelector<HTMLElement>(".cd-pj-nm")!; return { 左: r(e).left, 右: r(e).right, 名右: r(名).right, 名宽: r(名).width, 段左: r(e.querySelector(".cd-pj-st")!).left, 段右: r(e.querySelector(".cd-pj-st")!).right, 省略: 名.scrollWidth > 名.clientWidth }; }));
      for (const x of 们) {
        expect(x.段右, `宽 ${宽} 阶段不出胶囊`).toBeLessThanOrEqual(x.右);
        expect(x.名右, `宽 ${宽} 名字不压阶段`).toBeLessThanOrEqual(x.段左);
        expect(x.名宽, `宽 ${宽} 名字还认得出`).toBeGreaterThan(40);
        expect(x.省略).toBe(true);
      }
      expect(们[1].左, `宽 ${宽} 两颗不叠`).toBeGreaterThanOrEqual(们[0].右);
      await page.locator(".cd-pj-pill").nth(1).click();
      expect(await page.evaluate(() => (window as unknown as { __去: string }).__去)).toContain("p1");
    } finally { await page.close(); }
  }
});

it("客户回收：卡头不再和段标题同名；两段长说明收进「怎么算」", () => {
  const 源 = 读("src/app/(app)/settings/RecycleTab.tsx");
  expect(源).not.toMatch(/title="客户回收"/);
  expect(源.match(/<details className="set-more">/g)).toHaveLength(2);
});
