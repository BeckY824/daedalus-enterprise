import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";
/* T-0912 / T-0915：阶段条不露半个字（X6）、合并台账说明条下有间距（X4）、客户回收不重复标题且长说明收起（12、14） */
let browser: Browser, 阶段包: string;
const 读 = (p: string) => readFileSync(p, "utf8");
beforeAll(async () => {
  阶段包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Alert} from 'antd';import {企业版字典 as 典} from '@/lib/project/stage-dict';
    import ProjectStages from '@/app/(app)/projects/[id]/ProjectStages';
    window.__阶段=(p)=>createRoot(document.getElementById('root')).render(<ProjectStages 字典={典} 所在进程={典.节点们.商机[0]} {...p}/>);
    window.__条=()=>createRoot(document.getElementById('root')).render(<div><Alert className='ml-tip' title='说明'/><div className='ml-bar'>筛选</div></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function 开(宽: number) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 } });
  await page.setContent(`<meta charset='utf-8'><div id='root' style='width:${宽}px'></div>`);
  await page.addStyleTag({ content: 读全局样式() + 读("src/app/(app)/customers/[id]/detail-1210.css") + 读("src/app/(app)/settings/settings.css") });
  await page.addScriptTag({ content: 阶段包 });
  return page;
}

it("合并台账：说明条和筛选行之间留 14", async () => {
  const page = await 开(900);
  try {
    await page.evaluate(() => (window as unknown as { __条: () => void }).__条());
    await page.locator(".ml-bar").waitFor();
    expect(await page.evaluate(() => document.querySelector(".ml-bar")!.getBoundingClientRect().top - document.querySelector(".ml-tip")!.getBoundingClientRect().bottom)).toBeCloseTo(14, 0);
  } finally { await page.close(); }
});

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

it("客户回收：卡头不再和段标题同名；两段长说明收进「怎么算」", () => {
  const 源 = 读("src/app/(app)/settings/RecycleTab.tsx");
  expect(源).not.toMatch(/title="客户回收"/);
  expect(源.match(/<details className="set-more">/g)).toHaveLength(2);
});
