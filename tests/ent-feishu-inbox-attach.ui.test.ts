/**
 * /feishu-inbox 待挑行的附件个数（T-0389 第三段乙）：手机宽 360 / 390 页面不横向溢出；「附件 N」标签在格子里；
 * 悬停列出文件名，长文件名一行省略号（不撑破悬浮层）。用真浏览器实量（playwright），server action 换假的。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import FeishuInboxView from '@/packs/feishu/ui/feishu-inbox/FeishuInboxView';
    const 长名='这是一个特别特别长的微信聊天记录附件文件名用来测试一行省略号是否生效-最终版本-再改一次-真的最后一次.pdf';
    const 行=(id,附件数,附名们)=>({id,发送人:'示例销售',时间:'2000-03-05T01:00:00.000Z',摘要:'示例展会客户有限公司报价聊了很长很长的一段内容用来撑满摘要这一列',客户:null,项目:null,状态:'draft',原因:'认出多位可能的客户，请挑一位',候选:[{id:'c1',name:'示例展会客户甲'},{id:'c2',name:'示例展会客户乙'}],能挑:true,跟进id:null,附件数,附名们});
    window.__render=()=>{
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:16}}>
        <FeishuInboxView 行们={[行('a',3,['现场.png',长名,'报价.png']),行('b',0,[])]}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

describe("飞书消息页：附件个数", () => {
  for (const w of [360, 390]) {
    it(`${w} 宽：页面不横向溢出；有附件的行有「附件 3」标签且在格子内；没附件的行没有`, async () => {
      const { page, errors } = await 开页(browser, bundle, {}, w);
      try {
        await page.locator("table tbody tr").first().waitFor();
        const 溢出 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(溢出, `文档比视口宽 ${溢出}px`).toBeLessThanOrEqual(0);
        expect(await page.locator(".fi-attach-tag").allInnerTexts()).toEqual(["附件 3"]);
        const 伸出 = await page.evaluate(() => { const t = document.querySelector(".fi-attach-tag")!.getBoundingClientRect(); const td = document.querySelector(".fi-attach-tag")!.closest("td")!.getBoundingClientRect(); return t.right > td.right + 0.5 || t.left < td.left - 0.5; });
        expect(伸出).toBe(false);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
    it(`${w} 宽：悬停列文件名，长文件名一行省略号、悬浮层不宽于视口`, async () => {
      const { page } = await 开页(browser, bundle, {}, w);
      try {
        await page.locator(".fi-attach-tag").hover();
        const 层 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden) .ant-tooltip-container");
        await 层.waitFor().catch(async (e) => { throw new Error(`${e.message} TIP:${await page.evaluate(() => Array.from(document.querySelectorAll("[class*=ant-tooltip]")).map((n) => n.outerHTML.slice(0, 400)).join("|"))}`); });
        const r = await 层.evaluate((el) => {
          const 名们 = [...el.querySelectorAll("div > div")].filter((d) => !d.children.length) as HTMLElement[];
          const 长 = 名们.find((d) => d.innerText.includes("特别特别长"))!;
          const s = getComputedStyle(长);
          return { 宽: el.getBoundingClientRect().width, 视口: window.innerWidth, 省略: s.textOverflow === "ellipsis" && s.whiteSpace === "nowrap" && 长.scrollWidth > 长.clientWidth, 名: 名们.map((d) => d.innerText) };
        });
        expect(r.宽).toBeLessThanOrEqual(r.视口);
        expect(r.省略).toBe(true);
        expect(r.名.slice(0, 1)).toEqual(["现场.png"]);
      } finally { await page.close(); }
    });
  }
});
