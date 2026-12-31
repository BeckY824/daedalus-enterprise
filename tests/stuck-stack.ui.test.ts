import { expect, it } from "vitest";
import { chromium } from "playwright";
import { 备好现场 } from "./helpers/stuck-stack";
it("死循环时说得出停在哪个函数；没在跑脚本时说打断不了", async () => {
  const b = await chromium.launch();
  try {
    const page = await b.newPage();
    const 现场 = await 备好现场(page);
    expect(await 现场()).toContain("没在跑页面脚本");
    void page.evaluate(() => { function 转圈() { const 起 = performance.now(); while (performance.now() - 起 < 15_000) { /* 占住 */ } } 转圈(); }).catch(() => {});
    expect(await 现场()).toContain("转圈");
  } finally { await b.close(); }
}, 60_000);
