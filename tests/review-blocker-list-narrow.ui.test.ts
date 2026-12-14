/* 复盘「卡点」列表手机宽（390、360）实量（1215A-20 第 4 条，T-0255）：真样式表 + 和 BlockerTable 同类名、同列的表格（长项目名、长原因），
   七列每个表头字都放得下、表格不被压进容器宽（外框 .rbk-tbl-wrap 自己横滚、页面不横滚）、每格一行。度量类以 PR CI 为准（mini 与 CI 字体度量不同）。 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import path from "node:path";
import { 展开导入 } from "./css-read";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

const 长 = "某某超长贸易进出口有限公司的第一个很长很长的项目名称".repeat(2);
const 表 = `<div class="rbk"><section class="rbk-card rbk-list-card"><div class="rbk-tbl-wrap"><table class="rbk-tbl">
<thead><tr><th>项目 / 客户</th><th>状态</th><th>级别与影响</th><th>阻碍原因</th><th>发布人</th><th>已开天数</th><th>操作</th></tr></thead>
<tbody>${[0, 1, 2].map((i) => `<tr><td class="rbk-tbl-proj"><a href="#">${长}${i}</a></td><td><span class="bk-st">处理中</span></td><td class="rbk-tbl-lvl"><span class="rbk-tbl-lvl-t">重要卡点 · 短期不影响</span></td><td class="rbk-tbl-why">${长}</td><td>李小明</td><td class="rbk-tbl-age">12 天</td><td><button>认领</button></td></tr>`).join("")}</tbody></table></div></section></div>`;

for (const 宽 of [390, 360]) {
  it(`卡点列表在 ${宽} 宽：表头字放得下、每格一行、页面不横滚，横滚在外框里`, async () => {
    const page = await browser.newPage({ viewport: { width: 宽, height: 800 } });
    try {
      await page.route("http://rbk.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><style>body{margin:0}#r{padding:0 12px}</style><div id='r'>${表}</div>` }));
      await page.goto("http://rbk.test");
      await page.addStyleTag({ content: 展开导入(path.resolve("src/app/globals.css")) });
      const 量 = await page.evaluate(() => {
        const 外 = document.querySelector<HTMLElement>(".rbk-tbl-wrap")!;
        const 表 = document.querySelector<HTMLElement>(".rbk-tbl")!;
        const 头们 = [...document.querySelectorAll<HTMLElement>(".rbk-tbl th")];
        return {
          页横滚: document.documentElement.scrollWidth - innerWidth,
          外内: 外.scrollWidth - 外.clientWidth,
          表宽: 表.getBoundingClientRect().width,
          头裁: 头们.filter((th) => th.scrollWidth - th.clientWidth > 1).map((th) => th.textContent),
          头高: Math.max(...头们.map((th) => th.getBoundingClientRect().height)),
          行高: Math.max(...[...document.querySelectorAll<HTMLElement>(".rbk-tbl tbody tr")].map((tr) => tr.getBoundingClientRect().height)),
        };
      });
      expect(量.页横滚, "页面不横滚").toBeLessThanOrEqual(0);
      expect(量.外内, "外框里横滚").toBeGreaterThan(0);
      expect(量.表宽, "表格不被压进容器宽").toBeGreaterThanOrEqual(760 - 1);
      expect(量.头裁).toEqual([]);
      expect(量.头高, "表头一行").toBeLessThan(48);
      expect(量.行高, "数据行一行").toBeLessThan(64);
    } finally { await page.close(); }
  });
}
