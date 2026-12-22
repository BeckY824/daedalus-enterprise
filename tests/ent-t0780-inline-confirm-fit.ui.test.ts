/**
 * T-0780 窄卡里点删除，「删掉」「取消」被卡片右边切掉。真浏览器 + 真组件 + 全站样式，量展开后问句和两个键都在卡片里、点得中。
 *   - 项目附件（带改类型下拉）、不带下拉的附件、沟通附件：260 / 300 / 340 / 390 / 560 宽
 *   - 卡片用 overflow: clip（滚不动）、不悬停：hidden 的卡会被 Playwright 滚过去，切掉的键反而量成在里面
 *   - 平时那一行：文件名看得见一截、悬停有全名；大小、下拉、删除键不出卡
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
const 名 = "示例项目整体方案说明最终确认版本.pdf";
const 件们 = [
  { id: "f1", name: 名, mime: "application/pdf", size: 2_800_000, 有文件: true, 可删: "总", 类型: "方案" },
  { id: "p1", name: "示例图.png", mime: "image/png", size: 1000, 有文件: true, 可删: "总" },
];
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import AttachmentsPanel from '@/components/AttachmentsPanel';
    import { AttachKindChange } from '@/app/(app)/projects/[id]/AttachKindChange';
    import FollowAttachments from '@/components/FollowAttachments';
    import InlineConfirm from '@/components/InlineConfirm';
    window.__render=(p)=>{
      const 块={
        项目附件:<AttachmentsPanel 归属={{projectId:'p1'}} 分类="方案" 紧凑 小标题="项目方案（2）" 行尾={(a)=><AttachKindChange id={a.id} 当前="方案" projectId="p1" 完成={()=>{}}/>}/>,
        普通附件:<AttachmentsPanel 归属={{projectId:'p1'}} 紧凑/>,
        沟通附件:<FollowAttachments followUpId="u1" 附件={p.件们} 能传/>,
        长问句:<div className="rec-contact-line rec-contact-links"><InlineConfirm 问="把主客户改成这位？原主客户「示例客户有限公司」那边仍关联着" 是="改" 做={()=>{}}><button aria-label="删掉 ${名}">改到这位名下</button></InlineConfirm></div>,
        项目组:<div className="proj-info-row pd-team-row"><span className="pd-team-who"><span className="pd-team-name">示例组员</span></span><span className="pd-team-ops"><InlineConfirm 问="拒绝示例组员的项目入组申请" 是="拒绝" 做={()=>{}}><button aria-label="删掉 ${名}">拒绝</button></InlineConfirm></span></div>,
        // 照客户页待办行 / 沟通时间线那一行的结构摆（RecordView 太大，不整页打）
        客户待办:<div className="rec-task"><input type="checkbox" style={{width:16,flex:'none',margin:0}}/><span className="rec-task-t">示例待办：把整体方案、报价明细和实施计划一起整理好，约对方项目负责人、采购和技术三方开会过一遍，会后把纪要和下一步安排发给所有人确认</span><span className="rec-task-due">明天 10:00</span><InlineConfirm 问="删除这条？" 做={()=>{}}><button style={{height:24}} aria-label="删掉 ${名}">删</button></InlineConfirm></div>,
        沟通记录:<div className="rec-tl-item"><div className="rec-tl-dot">o</div><div className="rec-tl-body"><div className="rec-tl-head"><span className="rec-tl-type">电话</span><span className="rec-tl-title">· 示例沟通标题比较长的一条</span><span className="rec-tl-when">昨天 10:00<span className="rec-tl-acts"><button style={{width:24}}>改</button><InlineConfirm 问="连同它的待办一起删？" 做={()=>{}}><button aria-label="删掉 ${名}">删</button></InlineConfirm></span></span></div></div></div>,
      }[p.哪块];
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div id="card" style={{width:p.宽,overflow:'clip'}}>{块}</div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 起(哪块: string, 宽: number, 触屏 = false) {
  // 390 那一档按手机屏开（触屏尺寸的下拉更宽更高），其余是桌面页里的窄卡
  const { page, errors } = await 开页(触屏 ? { newPage: (o: object) => browser.newPage({ ...o, isMobile: true, hasTouch: true }) } as Browser : browser, bundle, { 哪块, 宽, 件们 }, 宽 === 390 ? 390 : 1366, "", async (p) => {
    // 开页自带的路由后注册、先匹配（什么都回 HTML），所以在页面里换 fetch
    await p.addInitScript((们) => { window.fetch = async () => new Response(JSON.stringify({ 附件: 们 }), { headers: { "content-type": "application/json" } }); }, 件们);
  });
  await page.evaluate(() => { document.body.style.margin = "0"; });
  return { page, errors };
}
/** 各元素左右出卡片多少（<=0 = 在里面），以及中心点得中不中 */
const 量 = (page: Page, sel: string) => page.evaluate((s) => {
  const c = document.querySelector("#card")!.getBoundingClientRect();
  return [...document.querySelectorAll(s)].map((e) => {
    const r = e.getBoundingClientRect(), 中 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { 字: e.textContent, 宽: r.width, 出右: Math.round(r.right - c.right), 出左: Math.round(c.left - r.left), 点得中: !!中 && e.contains(中) };
  });
}, sel);
const 都在里面 = (们: Awaited<ReturnType<typeof 量>>, 话: string) => {
  for (const x of 们) {
    expect(x.出右, `${话}「${x.字}」右边出卡`).toBeLessThanOrEqual(0);
    expect(x.出左, `${话}「${x.字}」左边出卡`).toBeLessThanOrEqual(0);
    expect(x.点得中, `${话}「${x.字}」点不中`).toBe(true);
  }
};

describe("T-0780 就地确认在窄卡里不被切", () => {
  for (const 哪块 of ["项目附件", "普通附件", "沟通附件", "长问句", "项目组"]) {
    for (const 宽 of [260, 300, 340, 390, 560]) {
      it(`${哪块} · ${宽} 宽：问句、确认、取消都在卡片里`, async () => {
        const { page, errors } = await 起(哪块, 宽);
        try {
          await page.getByRole("button", { name: `删掉 ${名}` }).click();
          await expect.poll(() => page.locator(".inlc-ask").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
          const 们 = await 量(page, ".inlc-q, .inlc-yes, .inlc-no");
          expect(们).toHaveLength(3);
          都在里面(们, 哪块);
          expect(errors).toEqual([]);
        } finally { await page.close(); }
      });
    }
  }
  for (const 宽 of [260, 300, 340, 390, 560]) {
    it(`项目附件 · ${宽} 宽：平时文件名看得见、悬停有全名，下拉和删除键不出卡`, async () => {
      const { page } = await 起("项目附件", 宽);
      try {
        const 链 = page.locator(".att-files li > a");
        await 链.waitFor();
        expect((await 链.boundingBox())!.width).toBeGreaterThanOrEqual(100);
        expect(await 链.getAttribute("title")).toContain(名);
        都在里面(await 量(page, ".att-files li > a, .att-files .muted, .att-files .akind-chg-sel, .att-files .att-del button"), "平时");
      } finally { await page.close(); }
    });
  }
  for (const 哪块 of ["项目附件", "沟通附件"]) {
    it(`${哪块}：图片格里的问句和两个键不出图格左右`, async () => {
      const { page } = await 起(哪块, 260);
      try {
        await page.getByRole("button", { name: "删掉 示例图.png" }).click();
        await expect.poll(() => page.locator(".inlc-ask").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
        都在里面(await 量(page, ".inlc-q, .inlc-yes, .inlc-no"), 哪块);
      } finally { await page.close(); }
    });
  }
  for (const 宽 of [500, 700]) {
    it(`客户待办 · ${宽} 宽：标题很长时点删除，标题留在原行、行高不变`, async () => {
      const { page } = await 起("客户待办", 宽);
      try {
        const 高 = () => page.locator(".rec-task").evaluate((e) => e.getBoundingClientRect().height);
        const 前 = await 高();
        都在里面(await 量(page, ".rec-task button"), "平时的删除键");
        await page.getByRole("button", { name: `删掉 ${名}` }).click();
        await expect.poll(() => page.locator(".inlc-ask").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
        await page.locator(".inlc-btn").waitFor({ state: "detached" });
        都在里面(await 量(page, ".inlc-q, .inlc-yes, .inlc-no"), "客户待办");
        expect(await 高()).toBeLessThanOrEqual(前 + 2);
      } finally { await page.close(); }
    });
  }
  for (const 宽 of [260, 300, 340, 390]) {
    it(`触屏 · 沟通记录 · ${宽} 宽：连待办一起删的问句和两个键都在卡片里`, async () => {
      const { page } = await 起("沟通记录", 宽, true);
      try {
        expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);
        await page.getByRole("button", { name: `删掉 ${名}` }).tap();
        await expect.poll(() => page.locator(".inlc-ask").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
        都在里面(await 量(page, ".inlc-q, .inlc-yes, .inlc-no"), "沟通记录");
      } finally { await page.close(); }
    });
  }
});
