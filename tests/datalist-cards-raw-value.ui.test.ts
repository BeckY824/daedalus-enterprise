/**
 * T-0794：手机宽卡片的卡格写列 key、那一列没写 render 时，以前整格画「—」（冷项目列表的项目名），电脑表格却是显示原值。
 * 同一份列、同一行分别喂给 DataListCards 和 antd Table，钉两边显示一致；空值卡片写「—」；有 render 的照旧走 render。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Table} from 'antd';
    import DataListCards from '@/components/DataListCards';
    const 行=[
      {id:'a',项目:'项目甲',数:0,客户:{名:'客户甲'},'客户.名':'错取的键',对象:{x:1},状:'on'},
      {id:'b',项目:'',数:null,客户:null,'客户.名':'错取的键',对象:null,状:null},
    ];
    const 列=[
      {title:'项目',key:'项目',dataIndex:'项目'},
      {title:'数',key:'数',dataIndex:'数'},
      {title:'数组',key:'数组',dataIndex:['客户','名']},
      {title:'数组画',key:'数组画',dataIndex:['客户','名'],render:(v)=>v?'画'+v:null},
      {title:'对象',key:'对象',dataIndex:'对象'},
      {title:'有画',key:'有画',dataIndex:'状',render:(v)=>v==='on'?'开着':null},
      {title:'没取值',key:'没取值'},
    ];
    createRoot(document.getElementById('root')).render(<>
      <DataListCards 行={行} 列={列} 亮={[]} 去={()=>{}} 卡={{名:'项目',附:列.map((c)=>({标:c.title,格:c.key}))}}/>
      <Table rowKey="id" columns={列} dataSource={行} pagination={false}/>
    </>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("没 render 的列：卡片显示 dataIndex 的原值、数组按路径取，和电脑表格一致；空值写「—」；有 render 的照旧", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.setContent("<meta charset='utf-8'><div id='root'></div>");
    await page.addScriptTag({ content: bundle });
    await page.locator(".dl-card").first().waitFor();
    const r = await page.evaluate(() => ({
      名: [...document.querySelectorAll(".dl-card-name")].map((n) => n.textContent),
      卡: [...document.querySelectorAll(".dl-card")].map((c) => [...c.querySelectorAll(".dl-card-extra")].map((x) => (x.textContent ?? "").slice((x.querySelector("i")?.textContent ?? "").length))),
      表: [...document.querySelectorAll(".ant-table-row")].map((t) => [...t.querySelectorAll("td")].map((d) => d.textContent || "—")),
    }));
    expect(errors).toEqual([]);
    expect(r.名).toEqual(["项目甲", "—"]);
    expect(r.卡).toEqual([
      ["项目甲", "0", "客户甲", "画客户甲", "—", "开着", "—"],
      ["—", "—", "—", "—", "—", "—", "—"],
    ]);
    expect(r.卡, "卡片和电脑表格同一格显示同一个值").toEqual(r.表);
  } finally { await page.close(); }
});
