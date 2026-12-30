// @vitest-environment node
/** UI-1225-卯：手机 390 三处——顶栏角标贴图标右上角（同底部四格）、首页接收状态与 28 天跟进同高左齐、复盘四张数字条有底。浅色（玻璃）/ 深色都量。 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import MetricStrip from '@/components/kit/MetricStrip';import {createRoot} from 'react-dom/client';
    import {Badge,Button,Layout} from 'antd';
    import {BellOutlined,CalendarOutlined} from '@ant-design/icons';
    const 状 = <div className="sc-status" data-tone="ok" role="status"><span className="sc-status-text">正常接收线索 · 夜间 22:00–08:30 免打扰</span></div>;
    const 卡 = [['逾期',14],['今天到期',2],['本周到期',4],['全部待办',32]];
    createRoot(document.getElementById('root')).render(
      <Layout style={{minHeight:'100vh',background:'var(--page-bg)'}}>
        <Layout.Header className="m-top" style={{display:'flex',alignItems:'center',padding:'0 12px',height:48}}>
          <span style={{flex:1}}/>
          <Badge dot><Button type="text" icon={<BellOutlined/>} aria-label="消息"/></Badge>
          <Badge count={28} size="small" color="var(--danger)"><Button type="text" icon={<CalendarOutlined/>} aria-label="跟进计划"/></Badge>
        </Layout.Header>
        <Layout.Content className="app-content" style={{padding:'16px 12px'}}>
          <div className="home-top">
            <a href="#" className="home-receive-status">{状}</a>
            <button type="button" className="home-dots"><span className="home-dots-l">28 天跟进</span><span className="home-dots-row">{Array.from({length:28},(_,i)=><i key={i}/>)}</span></button>
          </div>
          <div className="data-shell-body wmod-page"><div className="btodo-wrap"><div className="btodo-list btodo-strip">
            <MetricStrip label="按到期筛选" 项={卡.map(([k,n],i)=>({key:k,标签:k,数:n,选中:i===3,点:()=>{}}))}/>
          </div></div></div>
        </Layout.Content>
      </Layout>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(版: "light" | "dark"): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 390, height: 640 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const 属 = 版 === "dark" ? ` data-mode="dark"` : "";
  await page.setContent(`<!doctype html><html${属}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>`);
  for (const f of [null, "src/packs/board/ui/overview/review-cards.css", "src/app/dark.css"]) await page.addStyleTag({ content: f ? fs.readFileSync(path.resolve(f), "utf8") : 读全局样式() });
  page.setDefaultTimeout(8000);
  await page.addScriptTag({ content: bundle });
  await page.locator(".btodo-strip").waitFor();
  return page;
}
const 盒 = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

for (const 版 of ["light", "dark"] as const) {
  it(`${版}：角标贴图标、首页两条同高左齐、数字卡有卡底`, async () => {
    const page = await 打开(版);
    for (const [名, 标] of [["消息", ".ant-badge-dot"], ["跟进计划", ".ant-badge-count"]]) {
      const 图 = await 盒(page, `button[aria-label="${名}"] .anticon`);
      const b = await 盒(page, `.ant-badge:has(button[aria-label="${名}"]) ${标}`);
      expect(b.x < 图.x + 图.width && b.x + b.width > 图.x && b.y < 图.y + 图.height && b.y + b.height > 图.y, `${名}角标和图标相交`).toBe(true);
      expect(b.x + b.width / 2, `${名}角标在图标右半边`).toBeGreaterThan(图.x + 图.width / 2);
      expect(b.y + b.height / 2, `${名}角标在图标上半边`).toBeLessThan(图.y + 图.height / 2);
    }
    const 状 = await 盒(page, ".home-top .sc-status"), 点 = await 盒(page, ".home-top .home-dots");
    expect(Math.abs(状.x - 点.x), "左边对齐").toBeLessThanOrEqual(1);
    expect(Math.abs(状.height - 点.height), "等高").toBeLessThanOrEqual(1);
    expect(点.height).toBeGreaterThanOrEqual(44);
    // 数字条改成一张纸、不再单独套底框（用户 12-25 复盘那条），原来「底色不等于页底色」的断言随之去掉
    const 卡 = await page.locator(".kit-metric").evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().x)));
    expect(new Set(卡).size, "两列").toBe(2);
    await page.close();
  });
}
