/**
 * 设置页去框（12-08，用户 12-07：「设置页的框还是太多，参考飞书」）：
 *   整页只留 .set-body 一个外层面板；里面的卡片（antd Card）没有描边、阴影、底色、圆角，标题是小标题
 *   相邻两块之间只一条 1px 细线；卡里套卡不再加线
 *   搜索直达的高亮（.set-hit）只是浅底，不带光圈（box-shadow）
 *   1024 / 390：不横向撑出
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Card,Alert,Space} from 'antd';
    import PoolRouteCard from '@/app/(app)/settings/seg/PoolRoute';
    window.__render=({宽})=>createRoot(document.getElementById('root')).render(<App><div className="set"><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
      <section className="set-sec" data-testid="sec1"><h2 className="set-sec-h">甲组</h2><div className="set-body" data-testid="nested">里层内容</div></section>
      <section className="set-sec" data-testid="sec2"><h2 className="set-sec-h">乙组</h2></section>
      <Space orientation="vertical" size={16} style={{display:'flex'}}>
        <PoolRouteCard/>
        <Card title="第二块" extra={<span>只看</span>} data-testid="second"><Card title="里层" data-testid="inner">内容</Card><Card title="里层二" data-testid="inner2">内容</Card></Card>
        <Alert type="info" showIcon title="一句说明" data-testid="info"/>
        <Alert type="warning" showIcon title="一句警告" data-testid="warn"/>
        <Alert type="success" showIcon title="一句成功" data-testid="ok"/>
      </Space>
    </div></div></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样 = (page: Page, sel: string, ks: string[]) => page.locator(sel).first().evaluate((el, kk) => Object.fromEntries(kk.map((k) => [k, getComputedStyle(el).getPropertyValue(k)])), ks);

for (const w of [1024, 390]) {
  it(`${w} 宽：卡片无框无影无底，标题小标题，块间只留间距，不横向撑出`, async () => {
    const { page, errors } = await 开页(browser, bundle, { 宽: w >= 1024 ? 494 : w - 32 }, w);
    try {
      await page.locator("[data-set-id='project.multi_pool']").waitFor();
      const 卡 = await 样(page, "[data-set-id='project.multi_pool']", ["border-top-width", "border-bottom-width", "border-left-width", "box-shadow", "background-color", "border-top-left-radius"]);
      expect(卡["border-top-width"]).toBe("0px");
      expect(卡["border-bottom-width"]).toBe("0px");
      expect(卡["border-left-width"]).toBe("0px");
      expect(卡["box-shadow"]).toBe("none");
      expect(卡["background-color"]).toBe("rgba(0, 0, 0, 0)");
      expect(卡["border-top-left-radius"]).toBe("0px");
      const 题 = await 样(page, "[data-set-id='project.multi_pool'] .ant-card-head-title", ["font-size", "font-weight"]);
      expect(题["font-size"]).toBe("15px");
      expect(Number(题["font-weight"])).toBeGreaterThanOrEqual(600);
      const 头线 = await 样(page, "[data-set-id='project.multi_pool'] .ant-card-head", ["border-bottom-width"]);
      expect(头线["border-bottom-width"]).toBe("0px");
      // 第二块：顶上不画线，只留间距（12-08 去框：分组之间只用间距 + 小标题）
      expect((await 样(page, "[data-testid=second]", ["border-top-width"]))["border-top-width"]).toBe("0px");
      // 设置内容区与分组卡无边框：外层面板同首页白卡（--r-pop、无描边无影），里层 .set-body（个人资料等）没有框，分组之间没有横线
      const 外 = await 样(page, ".set > .set-body", ["border-top-width", "box-shadow", "border-top-left-radius"]);
      expect(外["border-top-width"]).toBe("0px");
      expect(外["box-shadow"]).toBe("none");
      expect(外["border-top-left-radius"]).toBe(await page.evaluate(() => { const d = document.createElement("div"); d.style.borderTopLeftRadius = "var(--r-pop)"; document.body.appendChild(d); const c = getComputedStyle(d).borderTopLeftRadius; d.remove(); return c; }));
      const 里 = await 样(page, "[data-testid=nested]", ["border-top-width", "box-shadow", "background-color", "padding-top"]);
      expect(里).toEqual({ "border-top-width": "0px", "box-shadow": "none", "background-color": "rgba(0, 0, 0, 0)", "padding-top": "0px" });
      expect((await 样(page, "[data-testid=sec2]", ["border-top-width"]))["border-top-width"]).toBe("0px");
      // 卡里套卡：里层不再加线
      expect((await 样(page, "[data-testid=inner]", ["border-top-width"]))["border-top-width"]).toBe("0px");
      expect((await 样(page, "[data-testid=inner2]", ["border-top-width"]))["border-top-width"]).toBe("0px");
      // 说明类提示条去底去框，警告保留
      expect((await 样(page, "[data-testid=info]", ["background-color"]))["background-color"]).toBe("rgba(0, 0, 0, 0)");
      expect((await 样(page, "[data-testid=warn]", ["background-color"]))["background-color"]).not.toBe("rgba(0, 0, 0, 0)");
      // 成功提示不压成灰字底：保留底色
      expect((await 样(page, "[data-testid=ok]", ["background-color"]))["background-color"]).not.toBe("rgba(0, 0, 0, 0)");
      // 能看见：标题和说明文字都在，且在视口宽里
      for (const t of ["多项目客户的公海走法", "第二块", "里层", "一句说明", "一句警告"]) await page.getByText(t, { exact: true }).first().waitFor();
      const 横 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(横).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("搜索直达高亮：.set-hit 是浅底闪一下，没有光圈", async () => {
  const { page, errors } = await 开页(browser, bundle, { 宽: 494 }, 1024);
  try {
    const 卡 = page.locator("[data-set-id='project.multi_pool']");
    await 卡.waitFor();
    await 卡.evaluate((e) => e.classList.add("set-hit"));
    const 关键帧 = await page.evaluate(() => {
      const 出: string[] = [];
      for (const s of Array.from(document.styleSheets)) for (const r of Array.from(s.cssRules)) if (r instanceof CSSKeyframesRule && ["set-flash", "set-hit2"].includes(r.name)) 出.push(r.cssText);
      return 出;
    });
    expect(关键帧.length).toBe(2);
    for (const k of 关键帧) { expect(k).not.toMatch(/box-shadow/); expect(k).toMatch(/background/); }
    expect(await 卡.evaluate((e) => getComputedStyle(e).animationName)).toBe("set-flash");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
