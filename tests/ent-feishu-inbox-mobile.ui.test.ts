/**
 * /feishu-inbox 手机排版（T-0488 第 4 条）：390 宽每行一张卡，外层不横滚、按钮高 ≥40、长摘要一行省略号；
 * 1280 宽版面不变（表头在、表格不窄于 900、按钮仍是小号）。真浏览器实量（playwright），server action 换假的；页面 css 由 page.tsx 引，这里照加。
 */
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import FeishuInboxView from '@/app/(app)/feishu-inbox/FeishuInboxView';
    const 长名='示例展会客户有限公司特别特别长的名字用来测试一行省略号是否生效-最终版本-再改一次';
    const 行=(id)=>({id,发送人:'示例销售甲乙丙丁戊己庚辛',时间:'2000-03-05T01:00:00.000Z',摘要:'示例展会客户有限公司报价聊了很长很长的一段内容用来撑满摘要这一列，还要再多写一些字确保比手机宽度长很多很多很多',客户:null,项目:null,状态:'draft',原因:'认出多位可能的客户，请挑一位',候选:[{id:'c1',name:长名},{id:'c2',name:'示例展会客户乙'}],能挑:true,跟进id:null,附件数:0,附名们:[]});
    window.__render=()=>{
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:16}}>
        <FeishuInboxView 行们={[行('a'),行('b')]}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 量 = () => {
  const 表 = document.querySelector("table.fi-table") as HTMLElement;
  const 外 = 表.parentElement as HTMLElement;
  const 摘 = [...表.querySelectorAll("tbody tr")][0].children[2] as HTMLElement;
  const 摘样 = getComputedStyle(摘);
  const 钮 = [...表.querySelectorAll("tbody tr")][0].querySelectorAll("button");
  return {
    文档溢出: document.documentElement.scrollWidth - window.innerWidth,
    外层横滚: 外.scrollWidth - 外.clientWidth,
    表宽: 表.getBoundingClientRect().width,
    表头可见: getComputedStyle(表.querySelector("thead")!).display !== "none",
    摘要省略: 摘样.textOverflow === "ellipsis" && 摘样.whiteSpace === "nowrap" && 摘.scrollWidth > 摘.clientWidth,
    按钮高: [...钮].map((b) => Math.round(b.getBoundingClientRect().height)),
    按钮们: 钮.length,
  };
};

describe("飞书消息页：手机排版", () => {
  it("390 宽：不横滚（文档和外层都不）、卡片式、按钮 ≥40 高、长摘要一行省略号", async () => {
    const { page, errors } = await 开页(browser, bundle, {}, 390);
    try {
      await page.addStyleTag({ path: path.resolve("src/app/(app)/feishu-inbox/feishu-inbox.css") });
      await page.locator("table tbody tr").first().waitFor();
      const r = await page.evaluate(量);
      expect(r.文档溢出, "文档横向溢出").toBeLessThanOrEqual(0);
      expect(r.外层横滚, "外层容器有横向滚动").toBeLessThanOrEqual(0);
      expect(r.表头可见).toBe(false);
      expect(r.表宽).toBeLessThanOrEqual(390);
      expect(r.摘要省略).toBe(true);
      expect(r.按钮们).toBe(3);
      for (const h of r.按钮高) expect(h).toBeGreaterThanOrEqual(40);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("1280 宽：版面不变（表头在、表宽 ≥900、按钮仍是小号 <32）", async () => {
    const { page } = await 开页(browser, bundle, {}, 1280);
    try {
      await page.addStyleTag({ path: path.resolve("src/app/(app)/feishu-inbox/feishu-inbox.css") });
      await page.locator("table tbody tr").first().waitFor();
      const r = await page.evaluate(量);
      expect(r.表头可见).toBe(true);
      expect(r.表宽).toBeGreaterThanOrEqual(900);
      expect(r.文档溢出).toBeLessThanOrEqual(0);
      for (const h of r.按钮高) expect(h).toBeLessThan(32);
    } finally { await page.close(); }
  });
});
