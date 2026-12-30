/**
 * T-1238 面板收齐：右侧面板的模块左右留白各 16（滚动条在不在都一样）、首块距正文顶 12、底部按钮与模块右沿对齐且距底 12。
 * 合成结构 + 真样式表；启动浏览器去掉 --hide-scrollbars，滚动条占不占位才量得出。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 读全局样式, 读样式文件 } from "./css-read";

let browser: Browser; let css = "";
beforeAll(async () => {
  css = 读全局样式() + ["../packs/finance/ui/invoicing/board/drawer.css", "../packs/finance/ui/invoicing/board/batches.css", "(app)/settings/settings-drawer.css"].map((f) => 读样式文件(f)).join("\n");
  browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 钮 = (字: string, 类 = "ant-btn-primary") => `<button class="ant-btn ${类}">${字}</button>`;
const 行 = (n: number) => "<p>内容</p>".repeat(n);
const 正文样 = "flex:1;min-height:0";
/** 每种面板的正文和底栏 */
const 面板: Record<string, (n: number) => { 类?: string; 正: string }> = {
  普通: (n) => ({ 正: `<div class="ant-drawer-body" style="${正文样};overflow:auto"><div class="wmod kit-mod">${行(n)}</div></div><div class="ant-drawer-footer">${钮("保存")}</div>` }),
  成员: (n) => ({ 类: "member-drawer", 正: `<div class="ant-drawer-body" style="${正文样}"><div class="member-drawer-scroll"><div class="wmod kit-mod">${行(n)}</div></div><div class="member-drawer-foot kit-foot"><span class="member-drawer-gap" style="flex:1"></span>${钮("保存")}</div></div>` }),
  财务待办: (n) => ({ 类: "ftd-drawer", 正: `<div class="ant-drawer-body" style="${正文样}"><div class="ftd-dr"><div class="ftd-dr-body"><section class="wmod kit-mod">${行(n)}</section></div><div class="ftd-dr-foot">${钮("确认到账")}</div></div></div>` }),
  导入: (n) => ({ 正: `<div class="ant-drawer-body" style="${正文样};overflow:auto"><div class="wmod kit-mod">${行(n)}</div></div><div class="ant-drawer-footer"><div class="ant-space" style="display:flex;justify-content:flex-end"><div class="ant-space-item">${钮("上一步", "")}</div><div class="ant-space-item"><span>${钮("下一步")}</span></div></div></div>` }),
};

async function 开(width: number, 类: string, 正: string) {
  const page = await browser.newPage({ viewport: { width, height: 700 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  await page.setContent(`<!doctype html><meta charset='utf-8'><style>${css}</style><body style="margin:0"><div class="side-drawer kit-drawer ant-drawer ant-drawer-right ${类}">
    <div class="ant-drawer-content-wrapper" style="width:${Math.min(width, 480)}px"><div class="ant-drawer-section" style="display:flex;flex-direction:column;height:600px">${正}</div></div></div></body>`);
  return page;
}

for (const width of [1440, 390]) {
  it(`${width}：模块左右各 16、首块距顶 12、底部按钮右沿对齐模块且距底 12`, async () => {
    const 得: Record<string, number[]> = {};
    for (const [名, 造] of Object.entries(面板)) {
      for (const n of [1, 40]) {
        const { 类 = "", 正 } = 造(n);
        const page = await 开(width, 类, 正);
        得[`${名}/${n}`] = await page.evaluate(() => {
          const 取 = (s: string) => document.querySelector<HTMLElement>(s)!.getBoundingClientRect();
          const 壳 = 取(".ant-drawer-section"), 身 = 取(".ant-drawer-body"), 模 = 取(".kit-mod"), 主 = 取(".ant-btn-primary");
          return [模.left - 壳.left, 壳.right - 模.right, 模.top - 身.top, 模.right - 主.right, 壳.bottom - 主.bottom].map((v) => Math.round(v) || 0);
        });
        await page.close();
      }
    }
    expect(得).toEqual(Object.fromEntries(Object.keys(得).map((k) => [k, [16, 16, 12, 0, 12]])));
  }, 90_000);

  it(`${width}：联系人底栏三颗钮一样高；开票批次的作废钮靠内容右沿`, async () => {
    const 高 = width < 768 ? 44 : 36;
    let page = await 开(width, "", `<div class="ant-drawer-footer">${钮("彻底删除", "ant-btn-text ant-btn-dangerous")}${钮("取消", "")}${钮("保存")}</div>`);
    expect(await page.locator(".ant-btn").evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)))).toEqual([高, 高, 高]);
    await page.close();
    page = await 开(width, "", `<div class="ant-drawer-body"><div class="bt-drawer"><section class="wmod kit-mod"><div class="bt-line"><span class="bt-grow bt-one">开票 ¥ 50,000（和订单差 ¥ 13,000）</span></div></section><div class="bt-foot kit-foot">${钮("作废批次", "ant-btn-dangerous")}</div></div></div>`);
    const 量 = await page.evaluate(() => ({
      差: Math.round(document.querySelector(".kit-mod")!.getBoundingClientRect().right - document.querySelector(".bt-foot .ant-btn")!.getBoundingClientRect().right),
      换行: getComputedStyle(document.querySelector(".bt-line .bt-one")!).whiteSpace,
    }));
    expect(量).toEqual({ 差: 0, 换行: width < 768 ? "normal" : "nowrap" });
    await page.close();
  }, 60_000);
}
