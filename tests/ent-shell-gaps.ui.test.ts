/**
 * 外壳四道缝都是 10（12-25 用户：对话列表和左侧导航栏间隔左右不一致、上下没留间隔）：
 * 左栏当前项右缘 → 第一张卡、卡与卡、卡到窗口上 / 右 / 下。页面结构只摆外壳要认的几个类名。
 */
import { expect, it } from "vitest";
import { chromium } from "playwright";
import { 读全局样式, 读样式文件 } from "./css-read";

const 壳 = (里: string) => `<div class="shell"><aside class="rail"><a class="rail-item on">首页</a></aside>${里}</div>`;
const 版式 = {
  首页: 壳(`<aside class="pane pane-chat"></aside><main class="main app-content"><div class="cli-ck"></div></main>`),
  客户页: 壳(`<aside class="pane pane-roster"></aside><main class="main app-content"><div class="rec-page"></div></main>`),
  没有中栏: 壳(`<main class="main app-content"><div class="slot-skel wmod-page"></div></main>`),
  设置: 壳(`<main class="main app-content" style="padding:var(--main-pad)"><div class="set-box"><div class="set set-frame"></div></div></main>`),
};

it("四道缝都是 10", async () => {
  const b = await chromium.launch();
  try {
    const css = 读全局样式() + 读样式文件("(app)/settings/settings.css") + 读样式文件("(app)/settings/settings-frame.css");
    for (const [名, html] of Object.entries(版式)) {
      const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
      await p.setContent(`<html><body style="margin:0">${html}</body></html>`);
      await p.addStyleTag({ content: css });
      const 缝 = await p.evaluate(() => {
        const R = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const 项 = R(".rail-item"), 卡 = [...document.querySelectorAll(".shell > .pane, .shell > .main:not(:has(.set-frame)), .set-frame")].map((e) => e.getBoundingClientRect());
        return { 左: [项.left, ...卡.map((c, i) => c.left - (i ? 卡[i - 1].right : 项.right))], 上: 卡.map((c) => c.top), 下: 卡.map((c) => innerHeight - c.bottom), 右: innerWidth - 卡[卡.length - 1].right };
      });
      const 全 = [...缝.左, ...缝.上, 缝.右, ...缝.下];
      expect({ 名, 不是10的: 全.filter((x) => Math.abs(x - 10) > 0.5), 缝 }).toMatchObject({ 名, 不是10的: [] });
      await p.close();
    }
  } finally { await b.close(); }
}, 60_000);
