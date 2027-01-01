/**
 * 滚动条不贴边、内容左右留白一致（用户 12-26）：逐类滚动框量左右留白、条离边、横滚。
 * 启动浏览器要去掉 --hide-scrollbars，不然量不到滚动条。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式, 读样式文件, 源 } from "./css-read";

let browser: Browser; let bundle = ""; let css = "";
const 页面样式 = ["../components/customer/merge.css", "(app)/customers/[id]/history-changes.css", "../components/customer/detail-1210.css", "../packs/finance/ui/invoicing/invoicing-page.css",
  "../packs/finance/ui/invoicing/board/batches.css", "../packs/finance/ui/invoicing/board/todo.css", "../packs/board/ui/overview/review-cards.css", "../packs/coach/ui/script-library/script-library-page.css",
  "(app)/settings/settings.css", "(app)/settings/settings-frame.css", "../packs/channels/ui/chan-kpi-cards.css", "dark.css"];

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {ConfigProvider, Modal, Drawer, Table, Button} from 'antd';
    import {themeConfig} from '@/lib/theme';
    const 行 = (n) => Array.from({length:n},(_,i)=><p key={i} className="t">内容{i}</p>);
    function 页(){
      const {类, n} = window.__参;
      if (类 === 'modal') return <Modal open title="弹窗" footer={<Button id="ok">确定</Button>}>{行(n)}</Modal>;
      if (类 === 'drawer') return <Drawer open title="抽屉">{行(n)}</Drawer>;
      return <Table rowKey="k" pagination={false} scroll={{y:200}} columns={[{title:'名称',dataIndex:'k'},{title:'数量',dataIndex:'k',align:'right'}]} dataSource={Array.from({length:n},(_,i)=>({k:i}))}/>;
    }
    window.__渲染 = () => createRoot(document.getElementById('root')).render(<ConfigProvider theme={themeConfig} button={{autoInsertSpace:false}}><页/></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text;
  css = 读全局样式() + 页面样式.filter((f) => fs.existsSync(path.join(源, "app", f))).map((f) => 读样式文件(f)).join("\n");
  browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 合成结构：[名字, 外层开标签…, 滚动框类名] */
const 框: [string, string, string][] = [
  ["命令面板列表", "", "cmdk-list"], ["中栏名单", "shell pane-chat", "pane-rows"], ["设置页正文", "set set-frame", "set-body"],
  ["对话记录", "cli-paper", "cli-log"], ["补填浮层", "", "pd-fill-pop-body"], ["带符号名单", "", "cu-carry-list"],
  ["小名单", "", "pool-pick-list"], ["原话框", "", "sum-src-text"],
];
type 量值 = { 左: number; 右: number; 条: number; 横滚: number };
const 量 = `(el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); const t = el.querySelector('.t').getBoundingClientRect();
  const 槽 = el.offsetWidth - el.clientWidth - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth);
  return { 左: t.left - r.left - parseFloat(s.borderLeftWidth), 右: r.right - parseFloat(s.borderRightWidth) - t.right, 条: 槽, 横滚: el.scrollWidth - el.clientWidth }; }`;

for (const [宽, 色] of [[1440, "light"], [1440, "dark"], [390, "light"], [390, "dark"]] as const) {
  it(`各类滚动框左右留白一致、不出横滚（${宽} ${色}）`, async () => {
    const ctx = await browser.newContext({ viewport: { width: 宽, height: 700 }, reducedMotion: "reduce" });
    const 坏: string[] = []; const 表: Record<string, 量值> = {};
    for (const n of [2, 40]) {
      for (const [名, 外, 类] of 框) {
        if (宽 < 768 && 类 === "set-body") continue;
        const page = await ctx.newPage(); page.setDefaultTimeout(5000);
        const 块 = `<div class="${类}" style="height:300px;max-height:300px;width:320px;display:block;position:static;overflow-y:auto">${"<div class='t'>内容</div>".repeat(n)}</div>`;
        await page.setContent(`<!doctype html><html data-mode="${色}"><head><meta charset='utf-8'></head><body><div class="${外}">${块}</div></body></html>`);
        await page.addStyleTag({ content: css });
        表[`${名}/${n}`] = await page.locator(`.${类}`).last().evaluate((el, f) => (0, eval)(f)(el) as 量值, 量);
        await page.close();
      }
      for (const 类 of ["modal", "drawer", "table"]) {
        const page = await ctx.newPage(); page.setDefaultTimeout(5000);
        await page.route("http://sg.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html data-mode="${色}"><meta charset='utf-8'><div id='root'></div></html>` }));
        await page.goto("http://sg.test/x");
        await page.addStyleTag({ content: css });
        await page.evaluate((p) => { (window as unknown as { __参: unknown }).__参 = p; }, { 类, n });
        await page.addScriptTag({ content: bundle });
        await page.evaluate(() => (window as unknown as { __渲染: () => void }).__渲染());
        const sel = 类 === "table" ? ".ant-table-body" : `.ant-${类}-body`;
        await page.locator(sel).first().waitFor(); await page.waitForTimeout(400);
        if (类 === "table") {
          表[`表格/${n}`] = await page.locator(sel).evaluate((el) => {
            const r = el.getBoundingClientRect(); const 格 = el.querySelectorAll("tbody tr.ant-table-row td");
            const 头 = el.parentElement!.querySelectorAll("thead th"); const 左 = (e: Element) => e.getBoundingClientRect().left;
            const 文 = (e: Element) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
            return { 左: 文(格[0]).left - r.left, 右: r.right - 文(格[1]).right, 条: (el as HTMLElement).offsetWidth - el.clientWidth, 横滚: Math.max(el.scrollWidth - el.clientWidth, Math.abs(左(头[0]) - 左(格[0])), Math.abs(左(头[1]) - 左(格[1]))) };
          });
        } else {
          const l = page.locator(sel);
          表[`${类}/${n}`] = await l.evaluate((el, f) => { el.querySelector("p")!.classList.add("t"); return (0, eval)(f)(el) as 量值; }, 量);
          if (类 === "modal") {
            const 差 = await page.evaluate(() => document.querySelector("#ok")!.getBoundingClientRect().right - document.querySelector(".ant-modal-body p")!.getBoundingClientRect().right);
            if (Math.abs(差) > 1) 坏.push(`弹窗底部按钮和内容右沿差 ${差}`);
          }
        }
        if (process.env.SCROLL_DUMP && n === 40 && !process.env.SCROLL_OLD) await page.screenshot({ path: `${process.env.SCROLL_DUMP}-${类}-${宽}-${色}.png` });
        await page.close();
      }
    }
    for (const k of ["表格/2", "表格/40"]) expect([Math.round(表[k]!.左), Math.round(表[k]!.右)], k).toEqual([14, 14]); // 表格不许整表往里缩
    for (const [k, v] of Object.entries(表)) if (Math.abs(v.左 - v.右) > 1 || v.横滚 > 1) 坏.push(`${k} ${JSON.stringify(v)}`);
    if (process.env.SCROLL_DUMP) fs.writeFileSync(`${process.env.SCROLL_DUMP}-${宽}-${色}.json`, JSON.stringify(表));
    await ctx.close();
    expect(坏).toEqual([]);
  }, 120_000);
}

it("竖条槽宽 14 / 弹窗 18、整页那条仍是 6", async () => {
  const page = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage();
  await page.setContent(`<!doctype html><html><body><div id="a" style="height:100px;overflow:auto"><div style="height:400px"></div></div><div style="height:2000px"></div></body></html>`);
  await page.addStyleTag({ content: css });
  expect(await page.evaluate(() => { const a = document.getElementById("a")!; return { 框: a.offsetWidth - a.clientWidth, 页: innerWidth - document.documentElement.clientWidth }; })).toEqual({ 框: 14, 页: 6 });
}, 30_000);
